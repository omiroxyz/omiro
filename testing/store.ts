import { foldedOf, sumEntries } from "@/lib/server/booking";
import type { Store } from "@/lib/server/store";

/** An in-memory store with the same promises as the real one (expiry is not simulated). `dump` shows everything it was given. */
export type TestStore = Store & {
  dump: () => string;
  map: Map<string, string>;
  broken: boolean;
  /** Asked at every call: fail before the call does anything, or after it did (the answer got lost). */
  fail: (() => "before" | "after" | null) | null;
  /** The value of a counter, or the sum behind a key that is kept as entries. */
  total: (key: string) => number;
  copy: () => TestStore;
  /** Forgets everything but the signed limits. */
  reset: () => void;
};

export function testStore(map = new Map<string, string>(), sets = new Map<string, Set<string>>()): TestStore {
  const log: string[] = [];
  const s: { broken: boolean; fail: TestStore["fail"] } = { broken: false, fail: null };
  const w = <T>(f: () => T) => {
    const how = s.broken ? "before" : s.fail?.();
    if (how === "before") throw new Error("store down");
    const out = f();
    if (how === "after") throw new Error("answer lost");
    return out;
  };
  const incr = (k: string, by: number) => w(() => {
    const n = Number(map.get(k) ?? 0) + by;
    map.set(k, String(n));
    log.push(`${k}=${n}`);
    return n;
  });
  const put = (k: string, v: string) => w(() => void (map.set(k, v), log.push(`${k}=${v}`)));
  return {
    map,
    get fail() {
      return s.fail;
    },
    set fail(f) {
      s.fail = f;
    },
    total: (k) => {
      const entries = (set: string) => sumEntries([...(sets.get(set) ?? [])]);
      if (/^(free|paid)-lost:/.test(k)) return entries(k);
      if (!k.startsWith("used:")) return Number(map.get(k) ?? 0);
      const [sum, round] = foldedOf(map.get(k) ?? null);
      return sum + entries(`${k.replace("used:", "bill:")}:${round}`);
    },
    copy: () => testStore(new Map(map), new Map([...sets].map(([k, v]) => [k, new Set(v)]))),
    reset: () => {
      sets.clear();
      for (const k of [...map.keys()]) if (!k.startsWith("limit:")) map.delete(k);
    },
    dump: () => log.join("\n"),
    get broken() {
      return s.broken;
    },
    set broken(v: boolean) {
      s.broken = v;
    },
    get: async (k) => w(() => map.get(k) ?? null),
    setEx: async (k, v) => put(k, v),
    set: async (k, v) => put(k, v),
    setNx: async (k, v) => w(() => (map.has(k) ? false : (map.set(k, v), log.push(`${k}=${v}`), true))),
    del: async (k) => w(() => void map.delete(k)),
    take: async (k) => w(() => {
      const v = map.get(k) ?? null;
      map.delete(k);
      return v;
    }),
    delIf: async (k, v) => w(() => map.get(k) === v && map.delete(k)),
    incr: async (k) => incr(k, 1),
    incrBy: async (k, by) => incr(k, by),
    incrEx: async (k) => incr(k, 1),
    incrByEx: async (k, by) => incr(k, by),
    mget: async (ks) => w(() => ks.map((k) => map.get(k) ?? null)),
    pushCapped: async () => undefined,
    range: async () => [],
    addMember: async (k, m) => w(() => void (sets.get(k) ?? sets.set(k, new Set()).get(k)!).add(m)),
    dropMember: async (k, m) => w(() => void sets.get(k)?.delete(m)),
    members: async (k) => w(() => [...(sets.get(k) ?? [])]),
  };
}
