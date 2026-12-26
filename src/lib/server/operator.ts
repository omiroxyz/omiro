import "server-only";
import { randomBytes } from "node:crypto";
import { encodeFunctionData, formatEther, keccak256, toFunctionSelector, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CHAIN } from "@/config/brand";
import { CREDITS, creditsLive } from "@/config/contracts";
import { RECOVER_EVERY_MS, recover } from "@/lib/server/booking";
import { OPERATOR, SETTLE_EVERY_MS } from "@/config/limits";
import { CREDITS_ABI, accountCall, decodeAccount, decodePair, limitArg, pairCalls } from "@/lib/credits";
import { RpcError, rpc, rpcBatch } from "@/lib/feeds/rpc";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { settleAll, type SettleResult } from "@/lib/server/settle";
import { getStore } from "@/lib/server/store";

/*
 * The operator wallet. It can call one function of one contract: OmiroCredits.charge. It needs a little ETH for gas and nothing else;
 * a charge pays the contract's payee, never this wallet. The key is read from the environment when it is used and never logged.
 */

const key = () => {
  const k = process.env.OMIRO_OPERATOR_KEY ?? "";
  return /^0x[0-9a-fA-F]{64}$/.test(k) ? (k as Hex) : null;
};
export const operatorConfigured = () => key() !== null;
const today = () => `operator-tx:${new Date().toISOString().slice(0, 10)}`;

/** The contract said no: trying again at once is pointless. */
class ChargeRefused extends Error {
  readonly refused = true;
}
const BAD_PRICE = toFunctionSelector("BadPrice()");
/** What a failed try means. An old price at Chainlink stops charges for a while, but it says nothing about the account. */
export function refusalOf(error: unknown): Error & { refused?: true } {
  if (error instanceof RpcError && error.revert && !error.data?.toLowerCase().startsWith(BAD_PRICE)) return new ChargeRefused("the contract refuses this charge");
  return error instanceof Error ? error : new Error("no answer");
}
const readPair = async () => {
  const [operator, payee] = await rpcBatch<string>(pairCalls(CREDITS));
  return decodePair(operator, payee);
};

type OperatorState = { is: boolean; wei: string };
/** The wallet as the chain shows it, kept for half a minute. */
async function operatorState(k: Hex): Promise<OperatorState> {
  const hit = await cacheGet("operator:1");
  if (hit) return JSON.parse(hit) as OperatorState;
  const address = privateKeyToAccount(k).address;
  const [pair, balance] = await Promise.all([readPair(), rpc<string>("eth_getBalance", [address, "latest"])]);
  const state = { is: pair.operator === address.toLowerCase(), wei: BigInt(balance).toString() };
  await cacheSet("operator:1", JSON.stringify(state), 30);
  return state;
}

/** True when a charge could be made now: a key, still the contract's operator, enough gas money, and room under today's ceiling. */
export async function chargingReady(): Promise<boolean> {
  const k = key();
  const store = getStore();
  if (!k || !store || !creditsLive) return false;
  if (Number((await store.get(today())) ?? 0) >= OPERATOR.txPerDay - OPERATOR.keptForLeaving) return false;
  const { is, wei } = await operatorState(k);
  return is && BigInt(wei) >= OPERATOR.minBalanceWei;
}

/** For the owner: what the operator wallet holds and what to do about it. Its balance is the most that gas can ever cost. */
export async function operatorWallet(): Promise<{ eth: string; note: "ok" | "too little: charging is off" | "too much: keep 0.005 ETH, move the rest" } | null> {
  const k = key();
  if (!k || !creditsLive) return null;
  const { wei } = await operatorState(k);
  return { eth: formatEther(BigInt(wei)), note: walletNote(BigInt(wei)) };
}
export const walletNote = (wei: bigint) => (wei < OPERATOR.minBalanceWei ? "too little: charging is off" : wei > OPERATOR.maxBalanceWei ? "too much: keep 0.005 ETH, move the rest" : "ok");

async function charge(data: Hex, leaving: boolean): Promise<string> {
  const k = key();
  const store = getStore();
  if (!k || !store || !creditsLive) throw new Error("operator not configured");
  const account = privateKeyToAccount(k);
  const call = { from: account.address, to: CREDITS, data };
  // Refused by the contract = thrown here, nothing is sent and no gas is spent.
  await rpc("eth_call", [call, "latest"]).catch((e) => {
    throw refusalOf(e);
  });
  const [gasHex, block, nonce, chainId] = await Promise.all([
    rpc<string>("eth_estimateGas", [call]),
    rpc<{ baseFeePerGas?: string }>("eth_getBlockByNumber", ["latest", false]),
    rpc<string>("eth_getTransactionCount", [account.address, "pending"]),
    rpc<string>("eth_chainId", []),
  ]);
  if (Number(chainId) !== CHAIN.id) throw new Error("wrong chain");
  const gas = (BigInt(gasHex) * 13n) / 10n;
  const base = BigInt(block.baseFeePerGas ?? "0x5f5e100");
  const maxFeePerGas = base * 2n + 1_000_000n;
  if (gas > OPERATOR.gas) throw new ChargeRefused("this charge needs too much gas");
  if (maxFeePerGas > OPERATOR.maxFeeWei) throw new Error("gas above the ceiling");
  const raw = await account.signTransaction({ type: "eip1559", chainId: CHAIN.id, to: CREDITS as Hex, data, gas, maxFeePerGas, maxPriorityFeePerGas: 1_000_000n, nonce: Number(nonce), value: 0n });
  const hash = keccak256(raw);
  // Counted here, right before it is sent: a charge that was refused above used nothing.
  if ((await store.incrEx(today(), 2 * 86_400)) > OPERATOR.txPerDay - (leaving ? 0 : OPERATOR.keptForLeaving)) {
    await store.incrByEx(today(), -1, 2 * 86_400);
    throw new Error("operator daily ceiling");
  }
  await rpc("eth_sendRawTransaction", [raw]).catch(() => undefined); // it may have arrived anyway; the receipt decides
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1_500));
    const receipt = await rpc<{ status: string } | null>("eth_getTransactionReceipt", [hash]).catch(() => null);
    if (receipt) {
      if (receipt.status !== "0x1") throw new ChargeRefused("charge reverted");
      return hash;
    }
  }
  throw new Error("no receipt yet");
}

export async function settle(only?: string): Promise<SettleResult | null> {
  const store = getStore();
  if (!store || !creditsLive || !operatorConfigured()) return null;
  return settleAll(
    {
      store,
      now: Date.now,
      random: () => randomBytes(16).toString("hex"),
      pair: readPair,
      account: async (address, asset) => {
        const c = accountCall(CREDITS, address, asset);
        return decodeAccount(await rpc<string>(c.method, c.params));
      },
      charge: (saved, total, leaving) => charge(encodeFunctionData({ abi: CREDITS_ABI, functionName: "charge", args: [limitArg(saved.limit), BigInt(total), saved.signature] }), leaving),
    },
    only,
  );
}

/** Started once by src/instrumentation.ts. Only counts are logged. */
export function startSettling() {
  const g = globalThis as typeof globalThis & { __omiroSettle?: NodeJS.Timeout };
  if (g.__omiroSettle || !operatorConfigured()) return;
  g.__omiroSettle = setInterval(() => {
    settle()
      .then((r) => {
        if (r && (r.charged || r.failed)) console.log(`[omiro] settle: ${r.charged} charged, ${r.failed} failed, ${r.waiting} waiting`);
      })
      .catch(() => console.error("[omiro] settle: run failed"));
  }, SETTLE_EVERY_MS);
  g.__omiroSettle.unref();
}

/** Closes messages that a stopped server left open. Runs with or without an operator key, from the first seconds of the server on. */
export function startRecovering() {
  const g = globalThis as typeof globalThis & { __omiroRecover?: NodeJS.Timeout };
  const store = getStore();
  if (g.__omiroRecover || !store) return;
  let running = false;
  const round = async () => {
    if (running) return;
    running = true;
    try {
      const n = await recover(store, Date.now);
      if (n) console.log(`[omiro] closed ${n} message(s) that a stopped server had left open`);
    } catch {
      // the store is away; the next round tries again
    } finally {
      running = false;
    }
  };
  g.__omiroRecover = setInterval(() => void round(), RECOVER_EVERY_MS);
  g.__omiroRecover.unref();
  void round();
}
