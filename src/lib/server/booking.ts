import { ANSWER_TIMEOUT_MS, LOST, REPORT_TIMEOUT_MS } from "@/config/limits";
import type { AssetName } from "@/lib/credits";
import { missingCharge } from "@/lib/enclave/meter";
import { DAY, TWO_DAYS, keys, type Missing } from "@/lib/server/keys";
import type { Store } from "@/lib/server/store";

/*
 * What is written down about a message on its way, and how it is closed when the server that sent it is gone.
 *
 * The note is written before anything is sent, in one step: it is the reserve of the day (the sum of all notes counts) and the only
 * thing needed to finish the booking later. It holds who pays and which locks are taken, never anything about the content. Each step
 * can be repeated: what a wallet owes and what was lost are entries under the mark of the message, so doing it twice is doing it once.
 * Only the reported cost of a day is a plain counter. It grows before the note goes, so after a stop it can hold too much, never too little.
 */

export type Held = {
  mark: string;
  kind: "free" | "paid";
  /** The UTC day whose ceilings it counts for. */
  day: string;
  at: number;
  reserve: number;
  locks: string[];
  /** `round`: the set of entries that this message is written into, fixed before it is sent. */
  wallet?: { address: string; asset: AssetName; epoch: number; round: number; left: number };
};

/** The sign of life of a message is renewed this often and runs out after ALIVE_SEC. */
export const BEAT_MS = 8_000;
export const ALIVE_SEC = 30;
export const RECOVER_EVERY_MS = 10_000;
/** Longest a message can hold its locks: the wait for the report, and repeating the booking. */
export const LOCK_SEC = Math.ceil(Math.max(REPORT_TIMEOUT_MS, ANSWER_TIMEOUT_MS) / 1000) + 30;

const parse = (raw: string): Held | null => {
  try {
    const v = JSON.parse(raw) as Held;
    return typeof v.mark === "string" && (v.kind === "free" || v.kind === "paid") && Number.isSafeInteger(v.reserve) && Array.isArray(v.locks) ? v : null;
  } catch {
    return null;
  }
};

/** What running messages of one kind have set aside. All of them, also those that began before midnight. */
export const heldMicro = async (store: Store, kind: Held["kind"]): Promise<number> =>
  (await store.members(keys.held)).map(parse).reduce((n, h) => n + (h?.kind === kind ? h.reserve : 0), 0);

export type Again = <T>(step: (attempt: number) => Promise<T>) => Promise<T>;
/** Repeats a step after each of these waits, then gives up. */
export const again = (waits: number[]): Again => async (step) => {
  for (let i = 0; i < waits.length; i++) {
    try {
      return await step(i);
    } catch {
      await new Promise((r) => setTimeout(r, waits[i]));
    }
  }
  return step(waits.length);
};
export const once: Again = (step) => step(0);

/* ------------------------------------------------------------------ entries */

/**
 * What a wallet used, and what was lost, is a set of entries "mark:micro", one per message. Adding the same entry again changes
 * nothing, so a write whose answer got lost can simply be repeated. If a message ever had two entries, the smaller one counts.
 * Entries written by recover() end in BY_RECOVERY, so the server that sent the message can take exactly those back when it finishes.
 */
const BY_RECOVERY = ":r";
export const sumEntries = (entries: string[]) => {
  const by = new Map<string, number>();
  for (const e of entries) {
    const [mark, value = ""] = e.split(":");
    const micro = Number(value);
    if (mark && /^\d+$/.test(value) && Number.isSafeInteger(micro)) by.set(mark, Math.min(by.get(mark) ?? micro, micro));
  }
  return [...by.values()].reduce((n, m) => n + m, 0);
};

/** `used:…` holds [sum, round]: everything folded so far, and the number of the set that takes the entries since then. */
export const foldedOf = (raw: string | null): [sum: number, round: number] => {
  const v: unknown = raw === null ? 0 : JSON.parse(raw);
  return Array.isArray(v) ? [Number(v[0]), Number(v[1])] : [Number(v), 0];
};
type Wallet = { address: string; asset: AssetName; epoch: number };
const FOLD_AT = 100;

/** Everything this wallet used in this period, in millionths of a dollar. */
export async function usedMicro(store: Store, address: string, asset: AssetName, epoch: number): Promise<number> {
  const [sum, round] = foldedOf(await store.get(keys.used(address, asset, epoch)));
  return sum + sumEntries(await store.members(keys.bill(address, asset, epoch, round)));
}

/**
 * Names the set for the next entry, and keeps sets short: many entries become one number and a new set, in a single write. Only while
 * the wallet's lock is held and no note of that wallet is open. Whoever still wants to add to the old set changes nothing any more,
 * so nothing can be counted twice. The old set stays for an hour for those who are just reading.
 */
export async function nextRound(store: Store, w: Wallet): Promise<number> {
  const [sum, round] = foldedOf(await store.get(keys.used(w.address, w.asset, w.epoch)));
  const set = keys.bill(w.address, w.asset, w.epoch, round);
  const entries = await store.members(set);
  if (entries.length < FOLD_AT) return round;
  const open = (await store.members(keys.held)).map(parse).some((h) => h?.wallet?.address === w.address && h.wallet.asset === w.asset);
  if (open) return round;
  await store.set(keys.used(w.address, w.asset, w.epoch), JSON.stringify([sum + sumEntries(entries), round + 1]));
  await store.addMember(set, entries[0], 3_600);
  return round + 1;
}

/** Books what a wallet owes for one message. Charged on chain later, with everything else. */
export async function owe(store: Store, h: Held, micro: number, last: object | null, now: number, repeat: Again, by = "") {
  const w = h.wallet;
  if (!w || micro <= 0) return;
  await repeat(() => store.addMember(keys.bill(w.address, w.asset, w.epoch, w.round), `${h.mark}:${micro}${by}`));
  if (last) await repeat(() => store.setEx(keys.last(w.address), JSON.stringify({ micro, ...last }), DAY));
  await chargeLater(store, w, now, repeat);
}
async function chargeLater(store: Store, w: Wallet, now: number, repeat: Again) {
  await repeat(() => store.setNx(`open-since:${w.address}:${w.asset}`, String(Math.floor(now / 1000)), 60 * DAY));
  await repeat(() => store.addMember(keys.open, `${w.address}:${w.asset}`));
}

/** An answer began and no report came: the small fixed sum, shown to the wallet with its time. */
export async function oweFixed(store: Store, h: Held, now: number, repeat: Again, by = "") {
  if (!h.wallet) return;
  const micro = missingCharge(h.wallet.left);
  await owe(store, h, micro, by ? null : { prompt: 0, completion: 0, missing: true }, now, repeat, by);
  const key = keys.missing(h.wallet.address);
  for (const old of await repeat(() => store.members(key))) if ((JSON.parse(old) as Missing).at < now - 7 * DAY * 1000) await store.dropMember(key, old).catch(() => undefined);
  await repeat(() => store.addMember(key, missingRow(h, micro, by), 7 * DAY));
}
const missingRow = (h: Held, micro: number, by: string) => JSON.stringify({ at: h.at, micro, id: h.mark + by } satisfies Missing);
/** Messages of the last seven days that were charged without a report, newest first. */
export const missingList = async (store: Store, address: string, now: number) =>
  (await store.members(keys.missing(address))).map((m) => JSON.parse(m) as Missing).filter((m) => m.at >= now - 7 * DAY * 1000).sort((x, y) => y.at - x.at).slice(0, 14).map(({ at, micro }) => ({ at, micro }));

/** Reserves of messages without a report. Beyond LOST.paidPotMicro the paid ones count against the paid budget (beyondPot). */
export const lostMicro = async (store: Store, kind: Held["kind"], day: string) => sumEntries(await store.members(kind === "free" ? keys.freeLost(day) : keys.paidLost(day)));
export const beyondPot = (lost: number) => Math.max(0, lost - LOST.paidPotMicro);
export const loseReserve = (store: Store, h: Held, repeat: Again, by = "") => repeat(() => store.addMember(h.kind === "free" ? keys.freeLost(h.day) : keys.paidLost(h.day), `${h.mark}:${h.reserve}${by}`, TWO_DAYS));

/** The note goes last: as long as it is there, a server that comes later can still open the locks. */
async function letGo(store: Store, raw: string, h: Held, repeat: Again) {
  await Promise.all(h.locks.map((k) => repeat(() => store.delIf(k, h.mark))));
  await repeat(() => store.dropMember(keys.held, raw));
  // The sign of life runs out by itself, so nobody who still has an old list takes this message for an abandoned one.
}

/** Takes back what recover() wrote for a message that its own server did finish. */
async function undoRecovery(store: Store, h: Held, repeat: Again) {
  const w = h.wallet;
  await repeat(() => store.dropMember(h.kind === "free" ? keys.freeLost(h.day) : keys.paidLost(h.day), `${h.mark}:${h.reserve}${BY_RECOVERY}`));
  if (!w) return;
  await repeat(() => store.dropMember(keys.bill(w.address, w.asset, w.epoch, w.round), `${h.mark}:${missingCharge(w.left)}${BY_RECOVERY}`));
  await repeat(() => store.dropMember(keys.missing(w.address), missingRow(h, missingCharge(w.left), BY_RECOVERY)));
}

/** The end of a message at the server that sent it. What it found out stands, also if recover() was here first or is at it now. */
export async function finish(store: Store, raw: string, h: Held, repeat: Again) {
  await letGo(store, raw, h, repeat);
  if (await repeat(() => store.get(keys.recovered(h.mark)))) await undoRecovery(store, h, repeat);
}

/**
 * Closes messages whose server is gone: no sign of life, or older than any lock. The reserve stays counted. A wallet pays the small
 * fixed sum if part of an answer had been passed on, otherwise nothing. The stop was ours, so nothing is held against the sender.
 */
export async function recover(store: Store, now: () => number): Promise<number> {
  let closed = 0;
  for (const raw of await store.members(keys.held)) {
    const h = parse(raw);
    if (!h) {
      await store.dropMember(keys.held, raw);
      continue;
    }
    const [alive, started] = await store.mget([keys.alive(h.mark), keys.started(h.mark)]);
    if (alive && now() - h.at < LOCK_SEC * 1000) continue;
    if (!(await store.setNx(`recover:${h.mark}`, "1", 60))) continue;
    // The list above may be old. A message whose note is gone was finished by its own server.
    const open = async () => (await store.members(keys.held)).includes(raw);
    if (!(await open())) continue;
    await store.setEx(keys.recovered(h.mark), "1", DAY);
    if (h.wallet) {
      const w = h.wallet;
      const booked = (await store.members(keys.bill(w.address, w.asset, w.epoch, w.round))).some((e) => e.startsWith(`${h.mark}:`) && !e.endsWith(BY_RECOVERY));
      if (booked) await chargeLater(store, w, now(), once);
      else if (started) await oweFixed(store, h, now(), once, BY_RECOVERY);
    }
    await loseReserve(store, h, once, BY_RECOVERY);
    // Finished in the meantime after all.
    if (!(await open())) {
      await undoRecovery(store, h, once);
      continue;
    }
    await letGo(store, raw, h, once);
    closed++;
  }
  return closed;
}

/** A new limit covers what is still open in this period, so the account is looked at again even before its next message. */
export async function owesStill(store: Store, w: Wallet, spentMicro: number, now: number) {
  if ((await usedMicro(store, w.address, w.asset, w.epoch)) > spentMicro) await chargeLater(store, w, now, once);
}
