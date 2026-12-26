import "server-only";
import { readCappedResponse } from "@/lib/server/capped";
import { endpointsFor, isLocalUrl as isLocal } from "@/lib/feeds/endpoints";
import { GENERIC_REFUSAL, upstreamError } from "@/lib/feeds/rpc-errors";

/*
 * JSON-RPC reads from the server against Robinhood Chain. The configured endpoint is tried first,
 * then the public fallbacks. Nothing here signs. The only transactions that pass are the operator's, already signed (operator.ts).
 *
 * Error rule (the browser sees these through /api/rpc): only a real revert (code 3 or a "revert" message) is passed on, with its
 * revert data (fixed message, validated hex). Any other upstream error is reported with a fixed message, never the node's own
 * words, which can carry the provider URL or key. See rpc-errors.ts.
 */

export class RpcError extends Error {
  constructor(message: string, readonly revert = false, readonly data: string | null = null, readonly status = 0, readonly final = false) {
    super(message);
  }
}

const timeoutFor = (url: string, live: number) => (isLocal(url) ? 45_000 : live);
const BUSY_RETRIES = [500, 1500, 3500];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const MAX_RESPONSE_BYTES = 2_000_000;
let preferred = 0;

/** Most upstream calls one relayed request may cause, over all endpoints, retries and lookups together. */
export const MAX_ATTEMPTS = 6;
/** `hurry`: do not wait for a busy endpoint, ask the next one at once. */
export type Attempts = { left: number; hurry?: boolean };
export const attempts = (): Attempts => ({ left: MAX_ATTEMPTS });

const isHex = (v: unknown) => typeof v === "string" && /^0x/i.test(v);
/** A contract writes its own revert text, so a revert is recognised before any text is read. */
const isRevert = (e: { code?: number; message?: string; data?: unknown }) =>
  e.code === 3 || isHex(e.data) || isHex((e.data as { data?: unknown } | null | undefined)?.data) || /^execution reverted/i.test(e.message ?? "");

/** A JSON-RPC answer whose error is a rate limit (code 429 or "too many requests"). A revert never is. */
export function isBusyBody(body: unknown): boolean {
  const e = (body as { error?: { code?: number; message?: string; data?: unknown } } | null)?.error;
  return Boolean(e && !isRevert(e) && (e.code === 429 || /too many requests|rate limit/i.test(e.message ?? "")));
}

async function post(url: string, body: unknown, maxBytes = MAX_RESPONSE_BYTES) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutFor(url, 9_000));
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal: ctrl.signal });
    if (!res.ok || !res.body) {
      if (res.body) await res.body.cancel().catch(() => undefined);
      throw new RpcError(`RPC HTTP ${res.status}`, false, null, res.status);
    }
    const text = await readCappedResponse(res, maxBytes);
    if (text === null) {
      ctrl.abort();
      throw new RpcError("Upstream response too large.", false, null, 0, true);
    }
    const parsed = JSON.parse(text);
    if (isBusyBody(parsed)) throw new RpcError("RPC 429", false, null, 429);
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

async function postPatient(url: string, body: unknown, budget: Attempts, maxBytes?: number) {
  for (let k = 0; ; k++) {
    if (budget.left <= 0) throw new RpcError(GENERIC_REFUSAL, false, null, 0, true);
    budget.left--;
    try {
      return await post(url, body, maxBytes);
    } catch (e) {
      if (!(e instanceof RpcError && e.status === 429) || budget.hurry || k >= BUSY_RETRIES.length || budget.left <= 0) throw e;
      await sleep(BUSY_RETRIES[k] + Math.floor(Math.random() * 200));
    }
  }
}

export async function rpc<T>(method: string, params: unknown[], maxBytes?: number, budget: Attempts = attempts()): Promise<T> {
  const list = endpointsFor(method);
  let last: unknown;
  for (let n = 0; n < list.length; n++) {
    const i = (preferred + n) % list.length;
    try {
      const body = (await postPatient(list[i], { jsonrpc: "2.0", id: 1, method, params }, budget, maxBytes)) as {
        result?: T;
        error?: { message?: string; code?: number; data?: unknown };
      };
      if (body.error) throw upstreamError(body.error, RpcError, method);
      preferred = i;
      return body.result as T;
    } catch (error) {
      if (error instanceof RpcError && (error.revert || error.final)) throw error;
      last = error;
    }
  }
  throw last instanceof RpcError && last.message === GENERIC_REFUSAL ? last : new RpcError(GENERIC_REFUSAL);
}

export async function rpcBatch<T>(calls: { method: string; params: unknown[] }[], budget: Attempts = attempts()): Promise<(T | null)[]> {
  if (calls.length === 0) return [];
  const list = endpointsFor(calls.some((c) => c.method === "eth_getLogs") ? "eth_getLogs" : "");
  let last: unknown;
  for (let n = 0; n < list.length; n++) {
    const i = (preferred + n) % list.length;
    try {
      const body = (await postPatient(list[i], calls.map((c, id) => ({ jsonrpc: "2.0", id, ...c })), budget)) as { id: number; result?: T; error?: unknown }[];
      if (!Array.isArray(body)) throw new RpcError("batch unsupported");
      preferred = i;
      const out: (T | null)[] = calls.map(() => null);
      for (const entry of body) if (typeof entry.id === "number" && !entry.error && entry.result !== undefined) out[entry.id] = entry.result;
      return out;
    } catch (error) {
      last = error;
    }
  }
  void last;
  throw new RpcError(GENERIC_REFUSAL);
}

