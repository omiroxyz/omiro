import { test } from "node:test";
import assert from "node:assert/strict";
import { MISSING_CHARGE_MICRO } from "@/lib/enclave/meter";
import { PAID_DAY_MICRO, FREE, MARKUP_BPS, MAX_SEALED_BYTES } from "@/config/limits";
import type { Account } from "@/lib/credits";
import { TestEnclave, sealFor, sendTo } from "../../../testing/enclave";
import { testStore } from "../../../testing/store";
import { dayOf, isRefusal, keys, runChat, type ChatDeps, type Payer } from "./chat";
import { settleAll } from "./settle";

const SECRET = "my seed plan: MARKER-7f3a buy at 3";
const A = `0x${"a1".repeat(20)}` as const;
const PAIR = { operator: `0x${"0b".repeat(20)}`, payee: `0x${"0c".repeat(20)}` } as const;
const NOW = 1_800_000_000_000;
const USAGE = "prompt=100,completion=40,total=140,model=gpt-oss-120b,cost_usd=0.000118";

async function setup(over: Partial<ChatDeps> = {}) {
  const enclave = await TestEnclave.create();
  enclave.reply = () => ({ parts: ["data: one\n\n", "data: two\n\n"], usage: USAGE });
  const server = await enclave.listen();
  const store = testStore();
  const account: Account = { balance: 10_000_000n, unlockAt: 0, epoch: 0, spentUsd: 0 };
  let n = 0;
  const deps: ChatDeps = {
    apiKey: "key-for-tests-only", freeApiKey: "free-key-for-tests", store, send: sendTo(server.port), now: () => NOW,
    credit: async () => ({ account, worthMicro: 10_000_000, pair: PAIR }), charging: async () => true, hosts: async () => ["router-0.tinfoil.sh", "inference.tinfoil.sh"], random: () => `r${n++}`, ...over,
  };
  const ask = async (payer: Payer, extra: Record<string, string> = {}, text = SECRET) => {
    const sealed = await sealFor(enclave.publicHex, text);
    const headers = new Headers({
      "x-tinfoil-enclave-url": "https://router-0.tinfoil.sh", "ehbp-encapsulated-key": sealed.key, cookie: "om_session=abc", "x-forwarded-for": "203.0.113.9", "cf-connecting-ip": "203.0.113.9", "user-agent": "UA-MARK", ...extra,
    });
    const out = await runChat({ headers, body: sealed.body, payer }, deps);
    if (isRefusal(out)) return { out, text: "", raw: Buffer.alloc(0) };
    const raw = Buffer.from(await new Response(out.body).arrayBuffer());
    await out.done;
    return { out, raw, text: await (await sealed.open(new Response(new Uint8Array(raw), { headers: out.headers }))).text() };
  };
  const setLimit = (max = 5_000_000, epoch = 0, validUntil = NOW / 1000 + 86_400) =>
    store.set(keys.limit(A, "usdg"), JSON.stringify({ limit: { user: A, asset: "usdg", epoch, maxUsd: max, validUntil, ...PAIR }, signature: "0x" }));
  return { enclave, server, store, deps, account, ask, setLimit };
}
const free: Payer = { kind: "free", visitor: ["v1"] };
const paid: Payer = { kind: "paid", address: A, asset: "usdg" };
const day = dayOf(NOW);

test("a sealed message goes through, and nothing on this server ever holds its text", async () => {
  const printed: string[] = [];
  const saved = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(saved) as (keyof typeof saved)[]) console[k] = (...a: unknown[]) => void printed.push(a.map(String).join(" "));
  const s = await setup();
  try {
    const r = await s.ask(free);
    assert.equal(r.text, "data: one\n\ndata: two\n\n");
    assert.equal(s.enclave.opened[0], SECRET, "the enclave can read it");
    const wire = s.enclave.seen[0];
    assert.ok(!wire.body.includes("MARKER"), "what this server passes on is sealed");
    assert.ok(!r.raw.includes("data: one"), "so is the answer on its way back");
    assert.ok(!s.store.dump().includes("MARKER") && !s.store.dump().includes("one"), "the store never sees it");
  } finally {
    Object.assign(console, saved);
    await s.server.close();
  }
  assert.deepEqual(printed, [], "nothing was logged");
});

test("cookies and addresses stay here; the ceilings are set by this server", async () => {
  const s = await setup();
  await s.ask(free, { "x-tinfoil-model": "expensive", "x-tinfoil-max-output-tokens": "999999", authorization: "Bearer stolen" });
  const h = s.enclave.seen[0].headers;
  assert.deepEqual(Object.keys(h).sort(), ["accept", "authorization", "connection", "content-length", "content-type", "ehbp-encapsulated-key", "host", "te", "x-tinfoil-completion-count", "x-tinfoil-max-output-tokens", "x-tinfoil-model", "x-tinfoil-request-usage-metrics"]);
  assert.equal(h["x-tinfoil-model"], "gpt-oss-120b");
  assert.equal(h["x-tinfoil-max-output-tokens"], "2048");
  assert.equal(h.authorization, "Bearer free-key-for-tests");
  await s.server.close();
});

test("an altered answer does not open", async () => {
  const s = await setup();
  const sealed = await sealFor(s.enclave.publicHex, SECRET);
  const out = await runChat({ headers: new Headers({ "x-tinfoil-enclave-url": "https://inference.tinfoil.sh", "ehbp-encapsulated-key": sealed.key }), body: sealed.body, payer: free }, s.deps);
  assert.ok(!isRefusal(out));
  const raw = Buffer.from(await new Response(out.body).arrayBuffer());
  raw[raw.length - 3] ^= 1;
  await assert.rejects(async () => (await sealed.open(new Response(new Uint8Array(raw), { headers: out.headers }))).text());
  await s.server.close();
});

test("no key, no store, foreign hosts and unsealed bodies: nothing is sent", async () => {
  const cases: [Partial<ChatDeps>, Record<string, string>, string][] = [
    [{ freeApiKey: null }, {}, "no_key"], [{ store: null }, {}, "no_store"],
    [{}, { "x-tinfoil-enclave-url": "https://evil.example" }, "bad_host"], [{}, { "x-tinfoil-enclave-url": "https://x.tinfoil.sh" }, "bad_host"],
    [{}, { "ehbp-encapsulated-key": "" }, "not_sealed"], [{}, { "ehbp-encapsulated-key": "zz" }, "not_sealed"],
  ];
  for (const [over, headers, code] of cases) {
    const s = await setup(over);
    const { out } = await s.ask(free, headers);
    assert.ok(isRefusal(out) && out.code === code, code);
    assert.equal(s.enclave.seen.length, 0);
    await s.server.close();
  }
  const s = await setup();
  const { out } = await s.ask(free, {}, "x".repeat(MAX_SEALED_BYTES));
  assert.ok(isRefusal(out) && out.status === 413);
  s.store.broken = true;
  const b = await s.ask(free);
  assert.ok(isRefusal(b.out) && b.out.status === 503, "a store that fails closes the chat");
  assert.equal(s.enclave.seen.length, 0);
  await s.server.close();
});

test("free messages: five per visitor and day, and a ceiling for the whole site", async () => {
  const s = await setup();
  for (let i = 0; i < FREE.perVisitor; i++) assert.ok(!isRefusal((await s.ask(free)).out));
  const sixth = await s.ask(free);
  assert.ok(isRefusal(sixth.out) && sixth.out.code === "free_used");
  assert.ok(!isRefusal((await s.ask({ kind: "free", visitor: ["v2"] })).out), "someone else still can");
  assert.equal(Number(s.store.map.get(keys.freeSpend(day))), 118 * 6, "the real cost replaces the worst case");
  await s.store.set(keys.freeCount(day), String(FREE.perSite));
  const full = await s.ask({ kind: "free", visitor: ["v3"] });
  assert.ok(isRefusal(full.out) && full.out.code === "free_day");
  assert.equal(s.store.map.get(keys.freeVisitor(day, "v3")), "0", "a refused try is not counted");
  await s.server.close();
});

test("a web search hidden in a free message ends the free messages of that visitor", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["x"], usage: `${USAGE},web_search_calls=1` });
  await s.ask(free);
  assert.ok(isRefusal((await s.ask(free)).out));
  await s.server.close();
});

test("one message at a time, also with many sent at once", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["x"], usage: USAGE, delayMs: 60 });
  const all = await Promise.all(Array.from({ length: 6 }, () => s.ask(free)));
  assert.equal(all.filter((r) => !isRefusal(r.out)).length, 1);
  assert.ok(!isRefusal((await s.ask(free)).out), "the next one works again");
  await s.server.close();
});

test("a paid message is booked at cost plus markup, from trailer or header", async () => {
  const s = await setup();
  await s.setLimit();
  await s.ask(paid);
  const each = Math.ceil(118 * (1 + MARKUP_BPS / 10_000));
  assert.equal(s.store.total(keys.used(A, "usdg", 0)), each);
  s.enclave.reply = () => ({ parts: ["x"], usage: USAGE, usageAs: "header" });
  await s.ask(paid);
  assert.equal(s.store.total(keys.used(A, "usdg", 0)), each * 2);
  assert.deepEqual(await s.store.members(keys.open), [`${A}:usdg`]);
  s.enclave.reply = () => ({ parts: ["x"], usage: null });
  const before = Number(s.store.map.get(keys.paidSpend(day)));
  await s.ask(paid);
  assert.equal(s.store.total(keys.used(A, "usdg", 0)), each * 2 + MISSING_CHARGE_MICRO, "no report: the small fixed sum");
  assert.equal(Number(s.store.map.get(keys.paidSpend(day))), before);
  assert.ok(s.store.total(keys.paidLost(day)) > 1_000, "and the worst case stays set aside");
  await s.server.close();
});

test("paid messages need a valid limit, credit, and no withdrawal", async () => {
  const s = await setup();
  const code = async () => {
    const { out } = await s.ask(paid);
    return isRefusal(out) ? out.code : "sent";
  };
  assert.equal(await code(), "no_limit");
  await s.setLimit(5_000_000, 1);
  assert.equal(await code(), "no_limit", "a limit of another epoch");
  await s.setLimit(5_000_000, 0, NOW / 1000 + 60);
  assert.equal(await code(), "limit_ended");
  await s.setLimit(1_000);
  assert.equal(await code(), "limit_used");
  await s.setLimit();
  s.account.unlockAt = 5;
  assert.equal(await code(), "leaving");
  s.account.unlockAt = 0;
  await s.store.set(keys.used(A, "usdg", 0), "4999000");
  s.account.spentUsd = 4_999_000;
  assert.equal(await code(), "limit_used");
  await s.setLimit(20_000_000);
  await s.store.set(keys.used(A, "usdg", 0), "9999000");
  s.account.spentUsd = 9_999_000;
  s.account.balance = 1n;
  s.deps.credit = async () => ({ account: s.account, worthMicro: 500_000, pair: PAIR });
  assert.equal(await code(), "no_credit");
  s.account.spentUsd = 0;
  s.deps.credit = async () => ({ account: s.account, worthMicro: 10_000_000, pair: PAIR });
  await s.store.set(keys.used(A, "usdg", 0), "0");
  await s.store.set(keys.paidSpend(day), String(PAID_DAY_MICRO));
  assert.equal(await code(), "day_budget");
  assert.equal(Number(s.store.map.get(keys.paidSpend(day))), PAID_DAY_MICRO, "a refused message holds no reserve");
  assert.equal(s.enclave.seen.length, 0);
  await s.server.close();
});

test("after a provider error the next message can go, and nothing stays locked", async () => {
  const s = await setup();
  await s.setLimit();
  s.enclave.reply = () => ({ status: 500, parts: ["no"], usage: null });
  assert.ok(isRefusal((await s.ask(paid)).out));
  assert.deepEqual([...s.store.map.keys()].filter((k) => /^(busy|running):/.test(k)), []);
  s.enclave.reply = () => ({ parts: ["x"], usage: USAGE });
  assert.ok(!isRefusal((await s.ask(paid)).out));
  await s.server.close();
});

test("free messages use their own key, and are closed without one", async () => {
  const s = await setup();
  await s.setLimit();
  await s.ask(free);
  await s.ask(paid);
  s.deps.freeApiKey = null;
  const closed = await s.ask(free);
  assert.ok(isRefusal(closed.out) && closed.out.code === "no_key");
  assert.deepEqual(s.enclave.seen.map((x) => x.headers.authorization), ["Bearer free-key-for-tests", "Bearer key-for-tests-only"]);
  await s.server.close();
});

test("closing the page does not stop the booking", async () => {
  const s = await setup();
  await s.setLimit();
  s.enclave.reply = () => ({ parts: ["a", "b", "c"], usage: USAGE, delayMs: 20 });
  const sealed = await sealFor(s.enclave.publicHex, SECRET);
  const out = await runChat({ headers: new Headers({ "x-tinfoil-enclave-url": "https://inference.tinfoil.sh", "ehbp-encapsulated-key": sealed.key }), body: sealed.body, payer: paid }, s.deps);
  assert.ok(!isRefusal(out));
  await out.body.cancel();
  await out.done;
  assert.ok(s.store.total(keys.used(A, "usdg", 0)) > 0);
  await s.server.close();
});

test("charging run: large, old or leaving accounts are charged once, small ones wait", async () => {
  const s = await setup();
  await s.setLimit(3_000_000);
  const sent: number[] = [];
  let nowMs = NOW;
  let failing = false;
  const run = () =>
    settleAll({
      pair: async () => PAIR, store: s.store, now: () => nowMs, random: () => Math.random().toString(), account: async () => s.account,
      charge: async (_, total) => {
        if (failing) throw new Error("rpc");
        sent.push(total);
        s.account.spentUsd = total;
        return "0x";
      },
    });
  const use = async (n: number) => {
    await s.store.set(keys.used(A, "usdg", 0), String(n));
    await s.store.addMember(keys.open, `${A}:usdg`);
    await s.store.setNx(`open-since:${A}:usdg`, String(NOW / 1000), 1);
  };
  await use(100_000);
  assert.equal((await run()).waiting, 1);
  await use(300_000);
  failing = true;
  assert.equal((await run()).failed, 1);
  failing = false;
  assert.equal((await run()).charged, 1);
  assert.equal((await run()).charged, 0, "nothing is charged twice");
  await use(330_000);
  s.account.unlockAt = 9;
  await run();
  s.account.unlockAt = 0;
  await use(390_000);
  await run();
  nowMs = NOW + 90_000_000;
  await s.setLimit(3_000_000, 0, nowMs / 1000 + 86_400);
  await run();
  await use(9_000_000);
  await run();
  assert.deepEqual(sent, [300_000, 330_000, 390_000, 3_000_000], "never above the signed limit");
  s.account.epoch = 1;
  await s.store.addMember(keys.open, `${A}:usdg`);
  assert.equal((await run()).dropped, 1);
  await s.store.set("settle-lock", "someone");
  assert.equal((await run()).busy, true);
  await s.server.close();
});
