import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { hashTypedData } from "viem";
import { CREDITS, RULES, creditsLive } from "@/config/contracts";
import { LIMIT_MIN_LIFE_SEC } from "@/config/limits";
import { limitTypedData, parseLimit, samePair } from "@/lib/credits";
import { allow, badBody, readJson, tooMany } from "@/lib/guard";
import { walletKey } from "@/lib/netkey";
import { owesStill, usedMicro } from "@/lib/server/booking";
import { keys, type StoredLimit } from "@/lib/server/chat";
import { contractAccepts, readCredit } from "@/lib/server/ledger";
import { isSignature, plainSignature, sameOrigin, sessionAddress } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
const say = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "cache-control": "no-store" } });

/* POST /api/credits/limit { limit, signature }: keeps the spending limit a wallet signed, after checking it like the contract will. */
export async function POST(request: Request) {
  if (!sameOrigin(request.headers)) return say({ error: "Sign from this site's own page." }, 403);
  const store = getStore();
  if (!store || !creditsLive) return say({ error: "Paid messages open when the credits contract is deployed." }, 503);
  let unlock = async () => {};
  try {
    const address = await sessionAddress(store, request.headers);
    if (!address) return say({ error: "Sign in first." }, 401);
    if (!(await allow(store, "limit", [walletKey(address)], 10, 60))) return tooMany();
    const body = await readJson<{ limit?: unknown; signature?: unknown }>(request, 8_192);
    const limit = parseLimit(body?.limit);
    if (!limit || !isSignature(body?.signature)) return badBody();
    if (limit.user !== address) return say({ error: "This limit was signed for another wallet." }, 403);
    const now = Date.now() / 1000;
    if (limit.validUntil > now + RULES.maxLimitSec || limit.validUntil < now + LIMIT_MIN_LIFE_SEC) return say({ error: "The end date must be between one day and 30 days from now." }, 400);
    // The same lock a message holds, so the limit cannot change under a message that is still running.
    const mark = randomBytes(16).toString("hex");
    if (!(await store.setNx(keys.busy(address), mark, 30))) return say({ error: "A message of yours is still running. Sign again when its answer is there." }, 409);
    unlock = async () => void (await store.delIf(keys.busy(address), mark).catch(() => undefined));
    const credit = await readCredit(address, limit.asset);
    if (!credit || credit.account.epoch !== limit.epoch) return say({ error: "Your account changed since you signed. Reload and sign again." }, 409);
    if (!samePair(limit, credit.pair)) return say({ error: "The wallet that charges, or the address that is paid, has changed since you signed. Reload and sign again." }, 409);
    const used = Math.max(credit.account.spentUsd, await usedMicro(store, address, limit.asset, limit.epoch));
    // A lower limit than what was already used would leave past messages without a signature behind them.
    if (limit.maxUsd <= used) return say({ error: "The new limit must be higher than what you already used." }, 400);
    // Only a signature of the wallet's own key. A contract wallet could tell us yes and the credits contract no.
    const signature = await plainSignature(address, hashTypedData(limitTypedData(limit, CREDITS as `0x${string}`)), body.signature);
    if (!signature) return say({ error: "The signature does not fit this limit. Wallets that are contracts cannot set a limit here yet." }, 400);
    const saved: StoredLimit = { limit, signature };
    // The contract has the last word. When it cannot be asked, this throws and nothing is saved.
    if (!(await contractAccepts(saved, credit.account.spentUsd))) return say({ error: "The credits contract would not take a charge under this limit now, so it was not saved. Reload and sign again." }, 409);
    await store.setEx(keys.limit(address, limit.asset), JSON.stringify(saved), 31 * 86_400);
    await owesStill(store, { address, asset: limit.asset, epoch: limit.epoch }, credit.account.spentUsd, Date.now());
    return say({ ok: true });
  } catch {
    return say({ error: "The limit could not be saved. Try again in a moment." }, 503);
  } finally {
    await unlock();
  }
}
