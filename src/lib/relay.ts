import { CREDITS, ETH_USD_FEED, USDG } from "@/config/contracts";

/*
 * Rules of the read relay (/api/rpc), kept apart from the route so they can be tested. The relay serves this site only:
 *   - eth_call and eth_estimateGas to OmiroCredits, and to USDG for the three functions a deposit needs;
 *   - eth_call of the ETH price feed;
 *   - receipts, balances, fees, chain id and block headers.
 * It never forwards a signed transaction: those leave through the visitor's own wallet. Every request has a price in units.
 */

export const MAX_CALLS = 12;
export const MAX_BODY = 60_000;
export const MAX_GAS = 3_000_000;
export const MAX_CALL_DATA = 2_000;
export const BUDGET = { units: 1_500, windowSec: 600, siteUnits: 40_000 };

const COST: Record<string, number> = {
  eth_call: 2,
  eth_estimateGas: 6,
  eth_getTransactionReceipt: 1,
  eth_blockNumber: 1,
  eth_getBalance: 1,
  eth_chainId: 1,
  eth_gasPrice: 1,
  eth_getBlockByNumber: 1,
};
const TX_KEYS = new Set(["from", "to", "value", "data"]);
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const HASH = /^0x[0-9a-fA-F]{64}$/;
const QUANTITY = /^0x[0-9a-fA-F]{1,16}$/;
/** balanceOf, allowance, approve. */
const USDG_CALLS = /^0x(70a08231|dd62ed3e|095ea7b3)/i;

export type Call = { id?: unknown; method: string; params?: unknown[] };
export type Rules = {
  credits: string;
};
const RULES: Rules = { credits: CREDITS };

const plain = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function checkTx(method: string, params: unknown[], rules: Rules): unknown[] | string {
  const tx = params[0];
  if (!plain(tx) || params.length > 2) return "Unsupported call shape.";
  if (Object.keys(tx).some((k) => !TX_KEYS.has(k))) return "Unsupported call field.";
  if (params[1] !== undefined && params[1] !== "latest") return "Only the latest block is served.";
  const { from, to, value, data } = tx;
  if (from !== undefined && !(typeof from === "string" && ADDRESS.test(from))) return "Bad sender.";
  if (value !== undefined && !(typeof value === "string" && /^0x[0-9a-fA-F]{1,32}$/.test(value))) return "Bad value.";
  if (typeof data !== "string" || !/^0x([0-9a-fA-F]{2})*$/.test(data)) return "Call data must be hex.";
  if (typeof to !== "string" || !ADDRESS.test(to)) return "A target address is needed.";
  if (data.length > MAX_CALL_DATA) return "Call data too large.";
  const target = to.toLowerCase();
  const ok =
    (rules.credits && target === rules.credits.toLowerCase()) ||
    (target === USDG.toLowerCase() && USDG_CALLS.test(data)) ||
    (target === ETH_USD_FEED.toLowerCase() && data.toLowerCase() === "0xfeaf968c" && method === "eth_call");
  if (!ok) return "This address is not one this site reads.";
  return [{ ...tx, gas: `0x${MAX_GAS.toString(16)}` }, "latest"];
}

/** Checks a batch without any I/O. */
export function checkBatch(calls: Call[], rules: Rules = RULES): { units: number; calls: { method: string; params: unknown[] }[] } | { error: string } {
  if (calls.length === 0 || calls.length > MAX_CALLS) return { error: `Between 1 and ${MAX_CALLS} calls per request.` };
  let units = 0;
  const out: { method: string; params: unknown[] }[] = [];
  for (const c of calls) {
    if (!plain(c) || typeof c.method !== "string" || !Object.hasOwn(COST, c.method)) return { error: "Method not served." };
    let params = c.params ?? [];
    if (!Array.isArray(params)) return { error: "params must be an array." };
    if (c.method === "eth_call" || c.method === "eth_estimateGas") {
      const r = checkTx(c.method, params, rules);
      if (typeof r === "string") return { error: r };
      params = r;
    } else if (c.method === "eth_getBlockByNumber") {
      if (params.length !== 2 || params[1] !== false || !(params[0] === "latest" || (typeof params[0] === "string" && QUANTITY.test(params[0])))) return { error: "Only block headers are served." };
    } else if (c.method === "eth_getTransactionReceipt") {
      if (params.length !== 1 || typeof params[0] !== "string" || !HASH.test(params[0])) return { error: "A transaction hash is needed." };
    } else if (c.method === "eth_getBalance") {
      if (params.length !== 2 || typeof params[0] !== "string" || !ADDRESS.test(params[0]) || params[1] !== "latest") return { error: "An address is needed." };
    } else if (params.length !== 0) return { error: "Unexpected params." };
    units += COST[c.method];
    out.push({ method: c.method, params });
  }
  return { units, calls: out };
}

export type RpcAnswer = { result: unknown } | { error: { code: number; message: string; data?: string } } | { down: true };
export type RelayDeps = {
  /** Charges the caller's budgets; returns the refusal, or null when allowed. */
  charge: (units: number) => Promise<string | null>;
  one: (method: string, params: unknown[]) => Promise<RpcAnswer>;
  many: (calls: { method: string; params: unknown[] }[]) => Promise<(unknown | null)[]>;
};

/** The whole decision: shape and price first, then the budget, and only then the chain. */
export async function runRelay(body: Call | Call[], deps: RelayDeps, rules: Rules = RULES): Promise<{ status: number; body: unknown }> {
  const list = Array.isArray(body) ? body : [body];
  const checked = checkBatch(list, rules);
  if ("error" in checked) return { status: 400, body: { error: checked.error } };
  const refused = await deps.charge(checked.units);
  if (refused) return { status: 429, body: { error: refused } };
  const down = { status: 502, body: { error: "The chain could not be reached." } };
  try {
    if (!Array.isArray(body)) {
      const a = await deps.one(checked.calls[0].method, checked.calls[0].params);
      return "down" in a ? down : { status: 200, body: { jsonrpc: "2.0", id: body.id ?? null, ...a } };
    }
    const results = await deps.many(checked.calls);
    return {
      status: 200,
      body: list.map((c, i) => ({ jsonrpc: "2.0", id: c.id ?? null, ...(results[i] === null ? { error: { code: -32000, message: "RPC refused the request" } } : { result: results[i] }) })),
    };
  } catch {
    return down;
  }
}
