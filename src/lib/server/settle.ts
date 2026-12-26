import { LIMIT_MARGIN_SEC, SETTLE_AT_MICRO, SETTLE_MAX_WAIT_SEC, SETTLE_MIN_MICRO, SETTLE_RETRY, SETTLE_SMALL_MICRO } from "@/config/limits";
import { isAsset, samePair, type Account, type AssetName, type Pair } from "@/lib/credits";
import { usedMicro } from "@/lib/server/booking";
import { keys, type StoredLimit } from "@/lib/server/keys";
import type { Store } from "@/lib/server/store";

/*
 * Turning what was used into charges on chain. Totals are cumulative per epoch, so a repeated or lost transaction can never charge
 * twice. One run at a time (store lock), one transaction after the other, so the operator has one nonce queue.
 *
 * Order: accounts that are leaving, then the largest sums, then those that failed before. An account the contract refused three times
 * in a row waits an hour, and cannot send paid messages meanwhile. So no account can hold up the others. Whoever is withdrawing is
 * charged at once and tried again in every round, because the credit is gone after an hour.
 */

export type SettleDeps = {
  store: Store;
  now: () => number;
  account: (address: string, asset: AssetName) => Promise<Account>;
  /** The operator and payee in place now. A limit signed for another pair cannot be charged. */
  pair: () => Promise<Pair>;
  /** Simulates, signs and sends charge(); resolves once it is in a block, throws otherwise. `refused: true` on the error when the contract said no. */
  charge: (saved: StoredLimit, totalMicro: number, leaving: boolean) => Promise<string>;
  random: () => string;
};
export type SettleResult = { charged: number; dropped: number; waiting: number; failed: number; busy: boolean };

type Due = { due: boolean; close: boolean; total: number; owed?: number; leaving?: boolean };

/** Pure decision for one account. `close`: nothing more can or needs to be charged. */
export function decide(p: { used: number; saved: StoredLimit | null; account: Account; openSince: number; nowSec: number; pair: Pair }): Due {
  const { used, saved, account, openSince, nowSec } = p;
  if (!saved || saved.limit.epoch !== account.epoch || saved.limit.validUntil <= nowSec) return { due: false, close: true, total: 0 };
  // Kept, not dropped: the usage is charged under the next limit this person signs, which counts from the start of the period.
  if (!samePair(saved.limit, p.pair)) return { due: false, close: false, total: 0 };
  const total = Math.min(used, saved.limit.maxUsd);
  const owed = total - account.spentUsd;
  if (owed <= 0 || account.balance === 0n) return { due: false, close: true, total };
  const leaving = account.unlockAt !== 0;
  // From LIMIT_MARGIN_SEC before its end a limit takes no new message, so this happens once per limit.
  const last = saved.limit.validUntil - nowSec < LIMIT_MARGIN_SEC || nowSec - openSince > SETTLE_MAX_WAIT_SEC;
  if (owed < SETTLE_MIN_MICRO) return { due: false, close: leaving, total };
  return { due: owed >= SETTLE_AT_MICRO || leaving || (last && owed >= SETTLE_SMALL_MICRO), close: false, total, owed, leaving };
}

export async function settleAll(d: SettleDeps, only?: string): Promise<SettleResult> {
  const r: SettleResult = { charged: 0, dropped: 0, waiting: 0, failed: 0, busy: false };
  const mark = d.random();
  if (!(await d.store.setNx("settle-lock", mark, 600))) return { ...r, busy: true };
  const started = d.now();
  try {
    const pair = await d.pair();
    const read = async (member: string) => {
      const [address, asset] = member.split(":");
      if (!isAsset(asset) || (only && address !== only)) return null;
      try {
        const [rawLimit, since, refusals, wait, late] = await d.store.mget([keys.limit(address, asset), `open-since:${address}:${asset}`, keys.refusals(member), keys.retryAt(member), keys.late(member)]);
        const account = await d.account(address, asset);
        const saved = rawLimit ? (JSON.parse(rawLimit) as StoredLimit) : null;
        const used = await usedMicro(d.store, address, asset, account.epoch);
        const nowSec = Math.floor(d.now() / 1000);
        return { member, address, asset, saved, epoch: account.epoch, wait: Number(wait ?? 0) > nowSec, failing: Number(refusals ?? 0) > 0 || Boolean(late), x: decide({ used, saved, account, openSince: Number(since ?? nowSec), nowSec, pair }) };
      } catch {
        r.failed++;
        return null;
      }
    };
    const members = await d.store.members(keys.open);
    const all: NonNullable<Awaited<ReturnType<typeof read>>>[] = [];
    for (let i = 0; i < members.length; i += 10) all.push(...(await Promise.all(members.slice(i, i + 10).map(read))).filter((m) => m !== null));
    all.sort((a, b) => Number(a.failing) - Number(b.failing) || Number(b.x.leaving ?? false) - Number(a.x.leaving ?? false) || (b.x.owed ?? 0) - (a.x.owed ?? 0));

    for (const { member, address, asset, saved, epoch, wait, x } of all) {
      if (d.now() - started > 480_000) break;
      try {
        if (x.close) {
          await d.store.dropMember(keys.open, member);
          await d.store.del(`open-since:${address}:${asset}`);
          r.dropped++;
        } else if (x.due && saved && (!wait || x.leaving)) {
          await d.charge(saved, x.total, x.leaving === true);
          r.charged++;
          await d.store.del(keys.refusals(member));
          await d.store.del(keys.retryAt(member));
          await d.store.del(keys.late(member));
          // The next message opens it again; a message booked in between keeps its place because used > spent is read then.
          await d.store.del(`open-since:${address}:${asset}`);
          const again = await usedMicro(d.store, address, asset, epoch);
          if (again <= x.total) await d.store.dropMember(keys.open, member);
          else await d.store.setNx(`open-since:${address}:${asset}`, String(Math.floor(d.now() / 1000)), 60 * 86_400);
        } else r.waiting++;
      } catch (error) {
        r.failed++;
        if ((error as { refused?: unknown } | null)?.refused !== true) {
          // A silent chain or an old price is not the account's fault; it just goes to the end of the line.
          await d.store.setEx(keys.late(member), "1", 3_600).catch(() => undefined);
          continue;
        }
        const n = await d.store.incrByEx(keys.refusals(member), 1, 86_400).catch(() => 0);
        if (n >= SETTLE_RETRY.after) await d.store.setEx(keys.retryAt(member), String(Math.floor(d.now() / 1000) + SETTLE_RETRY.waitSec), SETTLE_RETRY.waitSec).catch(() => undefined);
      }
    }
  } finally {
    await d.store.delIf("settle-lock", mark).catch(() => undefined);
  }
  return r;
}
