import "server-only";
import { randomBytes } from "node:crypto";
import { CREDITS, creditsLive } from "@/config/contracts";
import { ABUSE_CLOSES_FREE, FREE, LOST, RESERVE_MICRO, RUNNING } from "@/config/limits";
import { encodeFunctionData } from "viem";
import { CREDITS_ABI, accountCall, decodeAccount, decodeFeed, decodePair, feedCall, limitArg, pairCalls, worthMicro, type Account, type AssetName, type Pair } from "@/lib/credits";
import { rpc, rpcBatch } from "@/lib/feeds/rpc";
import { lostMicro, usedMicro } from "@/lib/server/booking";
import { dayOf, keys, type ChatDeps, type StoredLimit } from "@/lib/server/chat";
import { send } from "@/lib/server/enclave";
import { chargingReady } from "@/lib/server/operator";
import { listedRouters } from "@/lib/server/routers";
import { getStore, type Store } from "@/lib/server/store";

const MAX_AGE = 90_000;

/** Credit of one wallet, its worth now, and who may charge it. ETH without a fresh price counts as worthless, because the contract could not charge it either. */
export async function readCredit(address: string, asset: AssetName): Promise<{ account: Account; worthMicro: number; pair: Pair } | null> {
  if (!creditsLive) return null;
  const [raw, operator, payee, feed] = await rpcBatch<string>([accountCall(CREDITS, address, asset), ...pairCalls(CREDITS), feedCall]);
  if (!raw || !operator || !payee || (asset === "eth" && !feed)) throw new Error("no answer");
  const account = decodeAccount(raw);
  const { price, updatedAt } = feed ? decodeFeed(feed) : { price: 0n, updatedAt: 0 };
  const fresh = price > 0n && Date.now() / 1000 - updatedAt < MAX_AGE;
  return { account, pair: decodePair(operator, payee), worthMicro: asset === "eth" && !fresh ? 0 : worthMicro(asset, account.balance, price) };
}

/**
 * The contract's own answer to "could a charge under this limit be made now": charge() itself, tried by eth_call at the newest block in
 * the name of the operator, for one millionth of a dollar more than was charged so far. False when the contract refuses; throws when
 * nobody answered, so silence is never taken for a yes.
 */
export async function contractAccepts(saved: StoredLimit, spentMicro: number, call: (method: string, params: unknown[]) => Promise<string> = (m, p) => rpc<string>(m, p)): Promise<boolean> {
  const data = encodeFunctionData({ abi: CREDITS_ABI, functionName: "charge", args: [limitArg(saved.limit), BigInt(spentMicro + 1), saved.signature] });
  try {
    if (typeof (await call("eth_call", [{ from: saved.limit.operator, to: CREDITS, data }, "latest"])) !== "string") throw new Error("no answer");
    return true;
  } catch (error) {
    if ((error as { revert?: unknown } | null)?.revert === true) return false;
    throw error;
  }
}

/** Free messages have their own key at the provider. The same key twice would let them use up what paid messages need. */
const freeKey = () => (process.env.TINFOIL_API_KEY_FREE && process.env.TINFOIL_API_KEY_FREE !== process.env.TINFOIL_API_KEY ? process.env.TINFOIL_API_KEY_FREE : null);
export const freeOpen = () => Boolean(freeKey() && getStore());
export const paidKey = () => Boolean(process.env.TINFOIL_API_KEY && getStore());

export const chatDeps = (): ChatDeps => ({
  apiKey: process.env.TINFOIL_API_KEY || null,
  freeApiKey: freeKey(),
  store: getStore(),
  send,
  now: Date.now,
  credit: readCredit,
  charging: chargingReady,
  hosts: listedRouters,
  random: () => randomBytes(16).toString("hex"),
});

export async function freeLeft(store: Store, visitor: string[], block: string): Promise<number> {
  const day = dayOf(Date.now());
  const lost = await lostMicro(store, "free", day);
  const [site, spent, near, abuse, running, ...rest] = await store.mget([keys.freeCount(day), keys.freeSpend(day), keys.unreported(day, block), keys.abuse(day), keys.running("free", 0), ...visitor.map(keys.blocked), ...visitor.map((v) => keys.freeVisitor(day, v))]);
  const own = rest.slice(visitor.length);
  if (Number(site ?? 0) >= FREE.perSite || Number(abuse ?? 0) >= ABUSE_CLOSES_FREE || rest.slice(0, visitor.length).some(Boolean)) return 0;
  if (Number(near ?? 0) >= LOST.perBlock || lost + RUNNING.free * RESERVE_MICRO > LOST.freePotMicro) return 0;
  // A running message holds a reserve that mostly comes back; otherwise a full reserve must still fit into the budget.
  if (!running && Number(spent ?? 0) + RESERVE_MICRO > FREE.dayBudgetMicro) return 0;
  return Math.max(0, FREE.perVisitor - Math.max(...own.map((v) => Number(v ?? 0))));
}

/** What a signed-in wallet sees about one asset: chain numbers plus what was used and not charged yet. */
export async function readLedger(store: Store, address: string, asset: AssetName) {
  const [credit, rawLimit] = await Promise.all([readCredit(address, asset), store.get(keys.limit(address, asset))]);
  if (!credit) return null;
  const saved = rawLimit ? (JSON.parse(rawLimit) as StoredLimit) : null;
  const used = await usedMicro(store, address, asset, credit.account.epoch);
  const current = saved && saved.limit.epoch === credit.account.epoch ? saved.limit : null;
  return {
    asset,
    pair: credit.pair,
    balance: credit.account.balance.toString(),
    worthMicro: credit.worthMicro,
    unlockAt: credit.account.unlockAt,
    epoch: credit.account.epoch,
    chargedMicro: credit.account.spentUsd,
    openMicro: Math.max(0, used - credit.account.spentUsd),
    usedMicro: Math.max(used, credit.account.spentUsd),
    limit: current,
  };
}
