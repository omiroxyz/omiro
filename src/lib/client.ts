import { decodeErrorResult, type Hex } from "viem";
import { CHAIN } from "@/config/brand";
import { CREDITS_ABI, REFUSALS } from "@/lib/credits";
import { buildTxFees, gasShortfall, type TxFees } from "@/lib/txfees";

/* Chain reads from the browser. They go through this site's relay only, so the page contacts no other host. */

export class ChainError extends Error {
  constructor(message: string, readonly data: Hex | null = null) {
    super(message);
  }
}
type Body = { id?: number; result?: unknown; error?: { message?: string; data?: unknown; code?: number } | string };
const UNREACHABLE = "The chain could not be reached. Try again in a moment.";
const post = async (body: unknown) => {
  const res = await fetch("/api/rpc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as Body | Body[] | null;
  if (!json) throw new Error(UNREACHABLE);
  return json;
};
const hexData = (d: unknown): Hex | null => (typeof d === "string" && /^0x[0-9a-fA-F]*$/.test(d) ? (d as Hex) : null);

export async function rpcCall<T>(method: string, params: unknown[]): Promise<T> {
  const b = (await post({ jsonrpc: "2.0", id: 1, method, params })) as Body;
  if (typeof b.error === "string") throw new Error(b.error);
  if (b.error) throw new ChainError(b.error.code === 3 ? "The contract refused this." : UNREACHABLE, hexData(b.error.data));
  return b.result as T;
}

export async function rpcMany(calls: { method: string; params: unknown[] }[]): Promise<unknown[]> {
  const b = await post(calls.map((c, id) => ({ jsonrpc: "2.0", id, ...c })));
  if (!Array.isArray(b)) throw new Error(typeof b.error === "string" ? b.error : UNREACHABLE);
  const out: unknown[] = new Array(calls.length).fill(undefined);
  for (const e of b) if (typeof e.id === "number" && !e.error) out[e.id] = e.result;
  if (out.some((x) => x === undefined)) throw new Error("The chain answered only part of the question. Try again.");
  return out;
}

/**
 * Gas and fees for a write, estimated on the site's own read path. A refusal by the contract is thrown here in plain words, so
 * the wallet never opens for a transaction that would fail.
 */
export async function prepareTx(tx: { from: string; to?: string; data: string; value?: string }): Promise<TxFees> {
  const estimate = await rpcCall<string>("eth_estimateGas", [tx, "latest"]);
  const block = await rpcCall<{ baseFeePerGas?: string }>("eth_getBlockByNumber", ["latest", false]);
  const fees = buildTxFees(estimate, block.baseFeePerGas ?? (await rpcCall<string>("eth_gasPrice", [])));
  const balance = await rpcCall<string>("eth_getBalance", [tx.from, "latest"]).catch(() => null);
  if (balance !== null) {
    const left = BigInt(balance) - BigInt(tx.value ?? "0x0");
    const short = left < 0n ? `This wallet does not hold that much ETH on ${CHAIN.name}.` : gasShortfall(left, fees, CHAIN.name);
    if (short) throw new ChainError(short);
  }
  return fees;
}

export async function waitForReceipt(hash: string, timeoutMs = 120_000): Promise<{ ok: boolean; block: number; contract: string | null }> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const r = await rpcCall<{ status: string; blockNumber: string; contractAddress: string | null } | null>("eth_getTransactionReceipt", [hash]).catch(() => null);
    if (r) return { ok: r.status === "0x1", block: Number(r.blockNumber), contract: r.contractAddress };
    await new Promise((res) => setTimeout(res, 1_200));
  }
  throw new Error("No receipt yet. The transaction may still land: check it on the explorer before you try again.");
}

/** Plain words for a refusal by the contract, or the wallet's own message. */
export function explain(cause: unknown): string {
  const data = cause instanceof ChainError ? cause.data : null;
  if (data && data.length >= 10) {
    try {
      const { errorName } = decodeErrorResult({ abi: CREDITS_ABI, data });
      return REFUSALS[errorName] ?? `The contract refused: ${errorName}.`;
    } catch {
      // not one of ours
    }
  }
  const m = cause instanceof Error && cause.message ? cause.message : "Something went wrong. Nothing was sent.";
  return m.length > 240 ? `${m.slice(0, 240)}…` : m;
}
