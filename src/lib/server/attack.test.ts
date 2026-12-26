import { missingList } from "./booking";
import { test } from "node:test";
import assert from "node:assert/strict";
import { MISSING_CHARGE_MICRO, missingCharge } from "@/lib/enclave/meter";
import { DAY_BUDGET_MICRO, FREE, LOST, PAID_DAY_MICRO, RESERVE_MICRO, RUNNING } from "@/config/limits";
import type { Account } from "@/lib/credits";
import { TestEnclave, sealFor, sendTo } from "../../../testing/enclave";
import { testStore } from "../../../testing/store";
import { dayOf, isRefusal, keys, runChat, type ChatDeps, type Payer } from "./chat";
import { settleAll } from "./settle";

/* Attacks that once worked, run against the real server code. Each one names the money or the promise it went after. */

const PAIR = { operator: `0x${"0b".repeat(20)}`, payee: `0x${"0c".repeat(20)}` } as const;
const NOW = 1_800_000_000_000;
const day = dayOf(NOW);
const wallet = (i: number) => `0x${i.toString(16).padStart(40, "a")}` as `0x${string}`;
const dear = "prompt=600000,completion=2000,total=602000,model=x,cost_usd=0.420000,web_search_calls=1";
const cheap = "prompt=100,completion=40,total=140,model=x,cost_usd=0.000039";

async function setup(over: Partial<ChatDeps> = {}) {
  const enclave = await TestEnclave.create();
  enclave.reply = () => ({ parts: ["x"], usage: cheap });
  const server = await enclave.listen();
  const store = testStore();
  const account: Account = { balance: 30_000_000n, unlockAt: 0, epoch: 0, spentUsd: 0 };
  let n = 0;
  const deps: ChatDeps = {
    apiKey: "k", freeApiKey: "f", store, send: sendTo(server.port), now: () => NOW, random: () => `r${n++}`,
    credit: async () => ({ account, worthMicro: 30_000_000, pair: PAIR }), charging: async () => true, hosts: async () => ["router-0.tinfoil.sh"], ...over,
  } as ChatDeps;
  const ask = async (payer: Payer) => {
    const sealed = await sealFor(enclave.publicHex, "hi");
    const out = await runChat({ headers: new Headers({ "x-tinfoil-enclave-url": "https://router-0.tinfoil.sh", "ehbp-encapsulated-key": sealed.key }), body: sealed.body, payer }, deps);
    if (isRefusal(out)) return { code: out.code, text: "" };
    const text = await new Response(out.body).arrayBuffer().then((b) => Buffer.from(b).toString("latin1"), () => "cut");
    await out.done;
    return { code: "sent", text };
  };
  const limit = (a: string, max = 20_000_000) => store.set(keys.limit(a, "usdg"), JSON.stringify({ limit: { user: a, asset: "usdg", epoch: 0, maxUsd: max, validUntil: NOW / 1000 + 86_400, ...PAIR }, signature: "0x" }));
  const num = store.total;
  return { enclave, server, store, deps, account, ask, limit, num };
}
const free = (i: number): Payer => ({ kind: "free", visitor: [`v${i}`] });
const paid = (i: number): Payer => ({ kind: "paid", address: wallet(i), asset: "usdg" });

test("T1: a crowd of free messages with tools switched on cannot spend more than the free budget", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["x"], usage: dear, delayMs: 30 });
  for (let round = 0; round < 3; round++) await Promise.all(Array.from({ length: 40 }, (_, i) => s.ask(free(round * 40 + i))));
  const bill = s.enclave.seen.length * 0.42;
  assert.ok(bill > 0 && bill <= FREE.dayBudgetMicro / 1e6, `the bill was $${bill.toFixed(2)}`);
  await s.server.close();
});

test("T1: a crowd of paid messages cannot spend more than the day budget, and each pays its own cost", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["x"], usage: dear, delayMs: 30 });
  for (let i = 0; i < 120; i++) await s.limit(wallet(i));
  for (let round = 0; round < 3; round++) await Promise.all(Array.from({ length: 40 }, (_, i) => s.ask(paid(round * 40 + i))));
  assert.ok(s.enclave.seen.length > 0 && s.enclave.seen.length * 0.42 <= 20, `${s.enclave.seen.length} messages`);
  for (let i = 0; i < 120; i++) assert.ok([0, 525_000].includes(s.num(keys.used(wallet(i), "usdg", 0))));
  await s.server.close();
});

test("T1: half a cent of credit does not open a message that may cost far more", async () => {
  const s = await setup({ credit: async () => ({ account: { balance: 5_000n, unlockAt: 0, epoch: 0, spentUsd: 0 }, worthMicro: 5_000, pair: PAIR }) });
  await s.limit(wallet(1));
  assert.equal((await s.ask(paid(1))).code, "no_credit");
  await s.limit(wallet(1), 5_000);
  s.deps.credit = async () => ({ account: s.account, worthMicro: 30_000_000, pair: PAIR });
  assert.equal((await s.ask(paid(1))).code, "limit_used");
  assert.equal(s.enclave.seen.length, 0);
  await s.server.close();
});

test("T1: whoever switches tools on is out for a day, free or paid", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["x"], usage: `${cheap},web_search_calls=1` });
  await s.limit(wallet(1));
  assert.equal((await s.ask(free(1))).code, "sent");
  assert.equal((await s.ask(paid(1))).code, "sent");
  s.enclave.reply = () => ({ parts: ["x"], usage: cheap });
  assert.equal((await s.ask(free(1))).code, "blocked");
  assert.equal((await s.ask(paid(1))).code, "blocked");
  assert.equal((await s.ask(free(2))).code, "sent");
  await s.server.close();
});

test("T2: messages that end in an error stay counted", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ status: 500, parts: ["no"], usage: null });
  for (let i = 0; i < 60; i++) await s.ask(free(1));
  assert.ok(s.enclave.seen.length <= 5, `${s.enclave.seen.length} were sent`);
  assert.ok(s.num(keys.freeVisitor(day, "v1")) >= 1);
  assert.ok(s.num(keys.freeLost(day)) >= 300_000, "and so is what they may have cost");
  await s.server.close();
});

test("T2: a connection that drops after sending counts too, one that never opened does not", async () => {
  const drop = Object.assign(new Error("socket hang up"), { unsent: false });
  const s = await setup({ send: async () => Promise.reject(drop) });
  assert.equal((await s.ask(free(1))).code, "unreachable");
  assert.ok(s.num(keys.freeLost(day)) > 0 && s.num(keys.freeVisitor(day, "v1")) === 1);
  const u = await setup({ send: async () => Promise.reject(Object.assign(new Error("refused"), { unsent: true })) });
  assert.equal((await u.ask(free(1))).code, "unreachable");
  assert.equal(u.num(keys.freeSpend(day)) + u.num(keys.freeLost(day)) + u.num(keys.freeVisitor(day, "v1")), 0);
  await s.server.close();
  await u.server.close();
});

test("T2: a wallet gets few errors a day at our cost, not sixty", async () => {
  const s = await setup();
  await s.limit(wallet(1));
  s.enclave.reply = () => ({ status: 500, parts: ["no"], usage: null });
  for (let i = 0; i < 60; i++) await s.ask(paid(1));
  assert.ok(s.enclave.seen.length <= 5, `${s.enclave.seen.length} were sent`);
  assert.equal(s.num(keys.used(wallet(1), "usdg", 0)), 0, "and pays for none of them");
  await s.server.close();
});

test("T3: one account that always fails neither stops nor delays charging the others", async () => {
  const s = await setup();
  const sent: string[] = [];
  let now = NOW;
  const run = () => settleAll({
    pair: async () => PAIR,
    store: s.store, now: () => now, random: () => Math.random().toString(),
    account: async (a) => ({ balance: 9_000_000n, unlockAt: a === wallet(3) ? 5 : 0, epoch: 0, spentUsd: 0 }),
    charge: async (saved) => {
      sent.push(saved.limit.user);
      if (saved.limit.user === wallet(1)) throw Object.assign(new Error("no"), { refused: true });
      return "0x";
    },
  });
  for (const [i, used] of [[1, 5_000_000], [2, 300_000], [3, 20_000], [4, 900_000]] as const) {
    await s.limit(wallet(i));
    await s.store.set(keys.used(wallet(i), "usdg", 0), String(used));
    await s.store.addMember(keys.open, `${wallet(i)}:usdg`);
  }
  await run();
  assert.deepEqual(sent, [wallet(3), wallet(1), wallet(4), wallet(2)], "leaving first, then the largest");
  sent.length = 0;
  for (let i = 0; i < 20; i++) await run();
  assert.ok(sent.filter((a) => a === wallet(1)).length <= 2, `${sent.length} tries`);
  assert.equal((await s.ask(paid(1))).code, "charging_failed", "and it cannot chat on credit that cannot be charged");
  now += 3_700_000;
  sent.length = 0;
  s.store.map.delete(keys.retryAt(`${wallet(1)}:usdg`));
  await run();
  assert.ok(sent.includes(wallet(1)), "after an hour it is tried again");
  await s.server.close();
});

test("S2: no paid message while charges cannot be made, or while too much is open", async () => {
  const s = await setup({ charging: async () => false } as Partial<ChatDeps>);
  await s.limit(wallet(1));
  assert.equal((await s.ask(paid(1))).code, "charging_off");
  s.deps.charging = async () => true;
  await s.store.set(keys.used(wallet(1), "usdg", 0), "500000");
  assert.equal((await s.ask(paid(1))).code, "settling");
  assert.equal(s.enclave.seen.length, 0);
  await s.server.close();
});

test("S3: a report without a price is charged from the list price; no report at all is allowed twice", async () => {
  const s = await setup();
  await s.limit(wallet(1));
  s.enclave.reply = () => ({ parts: ["x"], usage: "prompt=1000,completion=500,total=1500,model=x" });
  await s.ask(paid(1));
  const owed = s.num(keys.used(wallet(1), "usdg", 0));
  assert.ok(owed > 100, `owes ${owed}`);
  s.enclave.reply = () => ({ parts: ["x"], usage: null });
  for (let i = 0; i < 20; i++) await s.ask(paid(1));
  assert.equal(s.enclave.seen.length, 3);
  assert.equal(s.num(keys.used(wallet(1), "usdg", 0)), owed + 2 * MISSING_CHARGE_MICRO);
  await s.server.close();
});

test("S3: an answer larger than we pass on is still paid for", async () => {
  const s = await setup();
  await s.limit(wallet(1));
  s.enclave.reply = () => ({ parts: Array(6).fill("y".repeat(1024 * 1024)), usage: cheap });
  assert.equal((await s.ask(paid(1))).text, "cut");
  assert.ok(s.num(keys.used(wallet(1), "usdg", 0)) > 0);
  await s.server.close();
});

test("R3: only the routers the provider lists get our key", async () => {
  const s = await setup({ hosts: async () => ["inference.tinfoil.sh"] } as Partial<ChatDeps>);
  assert.equal((await s.ask(free(1))).code, "bad_host");
  await s.server.close();
});

test("S1b: a limit signed for another operator or payee is no good, for chatting and for charging", async () => {
  const s = await setup();
  await s.limit(wallet(1));
  let pair: { operator: `0x${string}`; payee: `0x${string}` } = { ...PAIR, payee: wallet(9) };
  s.deps.credit = async () => ({ account: s.account, worthMicro: 30_000_000, pair });
  assert.equal((await s.ask(paid(1))).code, "pair_changed");
  await s.store.set(keys.used(wallet(1), "usdg", 0), "400000");
  await s.store.addMember(keys.open, `${wallet(1)}:usdg`);
  let sent = 0;
  const run = () => settleAll({ store: s.store, now: () => NOW, random: () => Math.random().toString(), pair: async () => pair, account: async () => s.account, charge: async () => (sent++, "0x") });
  assert.equal((await run()).waiting, 1, "kept for a new signature, and not tried");
  pair = { ...PAIR, operator: wallet(8) };
  await run();
  assert.equal(sent, 0);
  pair = PAIR;
  assert.equal((await run()).charged, 1, "the exact pair that was signed still works");
  assert.equal(sent, 1);
  await s.server.close();
});

test("T1: three senders with tools in a day close the free messages for everybody", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["x"], usage: `${cheap},web_search_calls=1` });
  for (let i = 1; i <= 3; i++) assert.equal((await s.ask(free(i))).code, "sent");
  assert.equal((await s.ask(free(4))).code, "free_day");
  await s.server.close();
});

/* N2: garbage from people who pay nothing. `broken` is a body the enclave cannot open, `lost` one that ends without any report. */
type Way = "broken" | "lost";
const nobody = (i: number, block = i): Payer => ({ kind: "free", visitor: [`v${i}`], block: `b${block}` });
const how = (s: Awaited<ReturnType<typeof setup>>, way: Way) => {
  if (way === "broken") s.enclave.refuseAll = true;
  else s.enclave.reply = () => ({ status: 500, parts: ["no"], usage: null });
};
const honest = (s: Awaited<ReturnType<typeof setup>>) => {
  s.enclave.refuseAll = false;
  s.enclave.reply = () => ({ parts: ["x"], usage: cheap });
};

for (const way of ["broken", "lost"] as const) {
  test(`N2: one visitor sending ${way} messages takes little, and nothing from paying users`, async () => {
    const s = await setup();
    await s.limit(wallet(1));
    how(s, way);
    for (let i = 0; i < 60; i++) await s.ask(nobody(1));
    assert.ok(s.enclave.seen.length <= 5, `${s.enclave.seen.length} were sent`);
    assert.equal(s.num(keys.paidSpend(day)), 0, "the paid ceiling is untouched");
    assert.equal(s.num(keys.freeLost(day)), way === "lost" ? RESERVE_MICRO : 0);
    honest(s);
    assert.equal((await s.ask(nobody(2))).code, "sent", "free messages of others go on");
    assert.equal((await s.ask(paid(1))).code, "sent");
    await s.server.close();
  });

  test(`N2: a hundred addresses sending ${way} messages cost a bounded sum and never close paid messages`, async () => {
    const s = await setup();
    for (let i = 0; i < 30; i++) await s.limit(wallet(i));
    how(s, way);
    for (let round = 0; round < 6; round++) for (let i = 0; i < 100; i++) await s.ask(nobody(i));
    const most = way === "lost" ? LOST.freePotMicro : 0;
    assert.equal(s.num(keys.freeLost(day)), most);
    assert.equal(s.num(keys.paidSpend(day)), 0);
    if (way === "lost") assert.equal(s.enclave.seen.length * RESERVE_MICRO, LOST.freePotMicro, "each one that was sent is set aside in full");
    honest(s);
    for (let i = 0; i < 30; i++) assert.equal((await s.ask(paid(i))).code, "sent");
    assert.equal((await s.ask(nobody(500))).code, way === "lost" ? "free_day" : "sent");
    await s.server.close();
  });
}

test("N2: many addresses of one network block count as one sender", async () => {
  const s = await setup();
  how(s, "lost");
  for (let i = 0; i < 40; i++) await s.ask(nobody(i, 1));
  assert.equal(s.enclave.seen.length, 1);
  honest(s);
  assert.equal((await s.ask(nobody(41, 1))).code, "too_many_errors");
  assert.equal((await s.ask(nobody(42, 2))).code, "sent");
  await s.server.close();
});

test("N2: only the sealing layer's own refusal, or a refused key, balance or rate in front of the seal, counts as nothing done", async () => {
  const s = await setup();
  await s.limit(wallet(1));
  const answers: [Partial<Raw>, boolean][] = [
    [{ status: 400, text: "failed to decrypt request\n" }, true],
    [{ status: 400, text: "failed to read decrypted request body\n" }, true],
    [{ status: 422, type: "application/problem+json", text: '{"type":"urn:ietf:params:ehbp:error:key-config","title":"failed to decrypt request"}' }, true],
    [{ status: 503, type: "application/json", text: '{"error":{"message":"m","type":"service_unavailable_error","param":null,"code":"service_starting"}}' }, true],
    [{ status: 400, text: "failed to decrypt request\n", nonce: "ab" }, false],
    [{ status: 400, text: "bad request" }, false],
    [{ status: 429, text: "" }, true],
    [{ status: 401, text: "failed to decrypt" }, true],
    [{ status: 429, text: "", nonce: "ab" }, false],
    [{ status: 401, text: "", nonce: "ab" }, false],
    [{ status: 403, text: "failed to decrypt" }, false],
    [{ status: 500, text: "failed to decrypt request\n" }, false],
    [{ status: 200, text: "failed to decrypt request\n" }, false],
    [{ status: 502, type: "text/html", text: "<html>" }, false],
  ];
  for (const [i, [a, nothing]] of answers.entries()) {
    s.deps.send = async () => raw(a);
    const w = 40 + i;
    await s.limit(wallet(w));
    s.store.map.delete(keys.pause("paid"));
    const held = () => s.num(keys.paidSpend(day)) + s.num(keys.paidLost(day));
    const before = held();
    await s.ask(paid(w));
    assert.equal(held() - before, nothing ? 0 : RESERVE_MICRO, JSON.stringify(a));
  }
  await s.server.close();
});
type Raw = { status: number; type: string; text: string; nonce: string | null };
const raw = ({ status = 400, type = "text/plain; charset=utf-8", text = "", nonce = null }: Partial<Raw>) => ({
  status,
  header: (n: string) => (n === "content-type" ? type : n === "ehbp-response-nonce" ? nonce : null),
  chunks: (async function* () { yield new TextEncoder().encode(text); })(),
  trailer: () => null,
  destroy: () => undefined,
});

test("N2: a wallet can lose two unreported messages a day, and not from the budget of others", async () => {
  const s = await setup();
  await s.limit(wallet(1));
  how(s, "lost");
  for (let i = 0; i < 20; i++) await s.ask(paid(1));
  assert.equal(s.enclave.seen.length, 2);
  assert.equal(s.num(keys.paidLost(day)), 2 * RESERVE_MICRO);
  assert.equal(s.num(keys.paidSpend(day)), 0);
  assert.equal(s.num(keys.freeSpend(day)) + s.num(keys.freeLost(day)), 0);
  await s.server.close();
});

test("N2: the four pots together are the ceiling of the day", () => {
  assert.equal(FREE.dayBudgetMicro + LOST.freePotMicro + LOST.paidPotMicro + PAID_DAY_MICRO, DAY_BUDGET_MICRO);
  assert.ok(LOST.freePotMicro % RESERVE_MICRO === 0 && PAID_DAY_MICRO >= RUNNING.paid * RESERVE_MICRO);
});

const until = async (f: () => boolean) => {
  for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 20));
};

test("N3: an answer without a usage report costs the wallet a small fixed sum, and is listed; no answer costs nothing", async () => {
  const s = await setup();
  await s.limit(wallet(1));
  s.enclave.reply = () => ({ parts: ["some answer"], usage: null });
  assert.equal((await s.ask(paid(1))).code, "sent");
  assert.equal(s.num(keys.used(wallet(1), "usdg", 0)), MISSING_CHARGE_MICRO);
  assert.deepEqual(await s.store.members(keys.open), [`${wallet(1)}:usdg`], "and it is charged like any other");
  assert.deepEqual(await missingList(s.store, wallet(1), NOW), [{ at: NOW, micro: MISSING_CHARGE_MICRO }]);
  await s.limit(wallet(2));
  s.enclave.reply = () => ({ parts: [], usage: null });
  await s.ask(paid(2));
  s.enclave.reply = () => ({ status: 500, parts: ["no"], usage: null });
  await s.ask(paid(2));
  assert.equal(s.num(keys.used(wallet(2), "usdg", 0)), 0, "no answer started");
  assert.equal(missingCharge(100), 100, "never more than what is left");
  await s.server.close();
});

test("N3: the report of a slow answer still counts after the visitor was cut off, or has left", async () => {
  const s = await setup();
  s.deps.waits = { answerMs: 60, reportMs: 5_000 };
  await s.limit(wallet(1));
  s.enclave.reply = () => ({ parts: ["a", "b", "c", "d"], usage: dear, delayMs: 60 });
  assert.equal((await s.ask(paid(1))).text, "cut", "the visitor does not wait longer");
  assert.equal(s.num(keys.used(wallet(1), "usdg", 0)), 525_000, "the real cost, not the fixed sum");
  await s.limit(wallet(2));
  s.enclave.reply = () => ({ parts: ["a"], usage: cheap, thinkMs: 250 });
  assert.equal((await s.ask(paid(2))).code, "too_slow", "nothing came in time");
  await until(() => s.num(keys.used(wallet(2), "usdg", 0)) > 0);
  assert.equal(s.num(keys.used(wallet(2), "usdg", 0)), 49);
  await until(() => ![...s.store.map.keys()].some((k) => /^(busy|running):/.test(k)));
  assert.equal(s.num(keys.unreported(day, wallet(2))), 0);
  await s.server.close();
});

test("N3: at the hard limit reading ends, and the message counts as one without a report", async () => {
  const s = await setup();
  s.deps.waits = { answerMs: 40, reportMs: 200 };
  await s.limit(wallet(1));
  s.enclave.reply = () => ({ parts: Array(40).fill("x"), usage: dear, delayMs: 40 });
  await s.ask(paid(1));
  assert.equal(s.num(keys.used(wallet(1), "usdg", 0)), MISSING_CHARGE_MICRO);
  assert.equal(s.num(keys.unreported(day, wallet(1))), 1);
  assert.equal(s.num(keys.paidLost(day)), RESERVE_MICRO);
  await s.server.close();
});

test("N3: an empty pot pauses only wallets that lost reports; the ceiling of the day holds either way", async () => {
  const s = await setup();
  for (let i = 0; i < 60; i++) await s.limit(wallet(i));
  s.enclave.reply = () => ({ parts: ["x"], usage: null });
  const many = LOST.paidPotMicro / RESERVE_MICRO;
  for (let i = 0; i < many; i++) await s.ask(paid(i));
  assert.equal(s.num(keys.paidLost(day)), LOST.paidPotMicro);
  assert.equal(s.num(keys.paidSpend(day)), 0, "the budget of paying people is untouched");
  s.enclave.reply = () => ({ parts: ["x"], usage: cheap });
  assert.equal((await s.ask(paid(0))).code, "too_many_errors");
  for (let i = 40; i < 60; i++) assert.equal((await s.ask(paid(i))).code, "sent");
  s.enclave.reply = () => ({ parts: ["x"], usage: null });
  for (let round = 0; round < 3; round++) for (let i = 0; i < 40; i++) await s.ask(paid(i));
  assert.ok(s.num(keys.paidLost(day)) + s.num(keys.paidSpend(day)) <= LOST.paidPotMicro + PAID_DAY_MICRO);
  await s.server.close();
});
