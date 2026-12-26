import type { AssetName, SpendLimit } from "@/lib/credits";

export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const DAY = 86_400;
export const TWO_DAYS = 2 * DAY;

/* Store keys. Amounts are millionths of a dollar. */
export const keys = {
  paidSpend: (day: string) => `paid-spend:${day}`,
  freeSpend: (day: string) => `free-spend:${day}`,
  /** Sets of entries, one per lost message. */
  freeLost: (day: string) => `free-lost:${day}`,
  paidLost: (day: string) => `paid-lost:${day}`,
  freeCount: (day: string) => `free-count:${day}`,
  freeVisitor: (day: string, who: string) => `free:${day}:${who}`,
  /** [sum, round], and the entries of that round. Read them with usedMicro in booking.ts. */
  used: (address: string, asset: AssetName, epoch: number) => `used:${address}:${asset}:${epoch}`,
  bill: (address: string, asset: AssetName, epoch: number, round: number) => `bill:${address}:${asset}:${epoch}:${round}`,
  limit: (address: string, asset: AssetName) => `limit:${address}:${asset}`,
  last: (address: string) => `last:${address}`,
  /** Messages charged without a usage report: time and sum, nothing else. */
  missing: (address: string) => `missing:${address}`,
  open: "open-accounts",
  busy: (who: string) => `busy:${who}`,
  blocked: (who: string) => `blocked:${who}`,
  abuse: (day: string) => `abuse:${day}`,
  running: (kind: "free" | "paid", i: number) => `running:${kind}:${i}`,
  errors: (day: string, address: string) => `errors:${day}:${address}`,
  /** `who`: a visitor, a network block or a wallet. */
  unreported: (day: string, who: string) => `unreported:${day}:${who}`,
  refusals: (member: string) => `charge-refusals:${member}`,
  retryAt: (member: string) => `charge-wait:${member}`,
  /** Charges that failed without a word from the contract. Such an account goes to the end of the line for a while. */
  late: (member: string) => `charge-late:${member}`,
  /** A set with one note per message on its way (Held in booking.ts). The reserves of a day are counted from it. */
  held: "held",
  /** Renewed while a server works on the message. Gone = that server is gone. */
  alive: (mark: string) => `alive:${mark}`,
  /** recover() was at this message. */
  recovered: (mark: string) => `recovered:${mark}`,
  /** Part of an answer was passed on. */
  started: (mark: string) => `started:${mark}`,
  /** Set after the provider refused our key, our balance or our rate without opening the message. */
  pause: (kind: "free" | "paid") => `provider-pause:${kind}`,
  abuseFrom: (day: string, block: string) => `abuse-from:${day}:${block}`,
  /** Set after such a refusal of an opened message: only its sender waits. */
  pauseSender: (who: string) => `provider-pause:sender:${who}`,
  /** The last such refusal, for /api/health: status and time. */
  refused: (kind: "free" | "paid") => `provider-refused:${kind}`,
  dearer: "price-above-list",
};
export type Missing = { at: number; micro: number; /** The mark of the message, so it is listed once. */ id?: string };
export type StoredLimit = { limit: SpendLimit; signature: `0x${string}`; openedAt?: number };
