import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { ABUSE_CLOSES_FREE, DAY_BUDGET_MICRO, LOST, OPERATOR, RESERVE_MICRO } from "@/config/limits";
import type { Account } from "@/lib/credits";
import { MISSING_CHARGE_MICRO } from "@/lib/enclave/meter";
import { RpcError } from "@/lib/feeds/rpc";
import { TestEnclave, sealFor, sendTo } from "../../../testing/enclave";
import { testStore } from "../../../testing/store";
import { lostMicro, missingList, owesStill, recover, usedMicro } from "./booking";
import { dayOf, isRefusal, keys, runChat, type ChatDeps, type Payer } from "./chat";
import { sender } from "./enclave";
import { refusalOf, walletNote } from "./operator";
import { decide, settleAll } from "./settle";

/* A server that stops, a store that goes away, a provider that is slow or says no: what is booked, who pays, and what opens again. */

const PAIR = { operator: `0x${"0b".repeat(20)}`, payee: `0x${"0c".repeat(20)}` } as const;
const NOW = 1_800_000_000_000;
const day = dayOf(NOW);
const wallet = (i: number) => `0x${i.toString(16).padStart(40, "a")}` as `0x${string}`;
const cheap = "prompt=100,completion=40,total=140,model=x,cost_usd=0.000039";
const free = (i: number, block = i): Payer => ({ kind: "free", visitor: [`v${i}`], block: `b${block}` });
const paid = (i: number): Payer => ({ kind: "paid", address: wallet(i), asset: "usdg" });

async function setup(over: Partial<ChatDeps> = {}) {
  const enclave = await TestEnclave.create();
  enclave.reply = () => ({ parts: ["x"], usage: cheap });
  const server = await enclave.listen();
  const store = testStore();
  const account: Account = { balance: 30_000_000n, unlockAt: 0, epoch: 0, spentUsd: 0 };
  const clock = { now: NOW };
  let n = 0;
  const deps: ChatDeps = {
    apiKey: "k", freeApiKey: "f", store, send: sendTo(server.port), now: () => clock.now, random: () => `r${n++}`,
    credit: async () => ({ account, worthMicro: 30_000_000, pair: PAIR }), charging: async () => true, hosts: async () => ["router-0.tinfoil.sh"], waits: { answerMs: 60, reportMs: 5_000, retryMs: [10, 20, 40] }, ...over,
  };
  const start = async (payer: Payer) => {
    const sealed = await sealFor(enclave.publicHex, "hi");
    return runChat({ headers: new Headers({ "x-tinfoil-enclave-url": "https://router-0.tinfoil.sh", "ehbp-encapsulated-key": sealed.key }), body: sealed.body, payer }, deps);
  };
  const ask = async (payer: Payer) => {
    const out = await start(payer);
    if (!isRefusal(out)) await new Response(out.body).arrayBuffer().catch(() => undefined);
    await out.done;
    return isRefusal(out) ? out.code : "sent";
  };
  await store.set(keys.limit(wallet(1), "usdg"), JSON.stringify({ limit: { user: wallet(1), asset: "usdg", epoch: 0, maxUsd: 20_000_000, validUntil: NOW / 1000 + 864_000, ...PAIR }, signature: "0x" }));
  const num = (k: string) => Number(store.map.get(k) ?? 0);
  const locks = () => [...store.map.keys()].filter((k) => /^(busy|running):/.test(k));
  const owed = (i = 1, from = store) => usedMicro(from, wallet(i), "usdg", 0);
  const lostSum = (kind: "free" | "paid", from = store) => lostMicro(from, kind, day);
  /** What a killed server leaves behind: the store as it was in that moment, with the sign of life run out. */
  const killed = async () => {
    const copy = store.copy();
    for (const k of copy.map.keys()) if (k.startsWith("alive:")) copy.map.delete(k);
    return copy;
  };
  return { enclave, server, store, deps, account, clock, start, ask, num, locks, owed, lostSum, killed };
}

test("P1: a 504 hands back the booking, so the server can wait for it", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["a"], usage: cheap, thinkMs: 200 });
  const out = await s.start(paid(1));
  assert.ok(isRefusal(out) && out.code === "too_slow");
  assert.ok(out.done instanceof Promise);
  assert.equal(await s.owed(), 0);
  await out.done;
  assert.equal(await s.owed(), 49);
  assert.deepEqual(s.locks(), []);
  assert.equal((await s.store.members(keys.held)).length, 0);
  await s.server.close();
});

test("P1: killed before an answer started: the wallet owes nothing, the lock and the place are free", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["a"], usage: cheap, thinkMs: 150 });
  const out = await s.start(paid(1));
  const after = await s.killed();
  assert.equal(await recover(after, () => NOW), 1);
  assert.equal(await s.owed(1, after), 0);
  assert.equal(await s.lostSum("paid", after), RESERVE_MICRO, "what it may have cost stays counted");
  assert.deepEqual([...after.map.keys()].filter((k) => /^(busy|running|started|alive):/.test(k)), []);
  assert.equal(await recover(after, () => NOW), 0, "once");
  await out.done;
  await s.server.close();
});

test("P1: killed while an answer was being written: the small fixed sum, once, and it is listed", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["a", "b", "c"], usage: cheap, delayMs: 100 });
  s.deps.waits = { answerMs: 5_000, reportMs: 5_000 };
  const out = await s.start(paid(1));
  assert.ok(!isRefusal(out));
  const reader = out.body.getReader();
  await reader.read();
  const after = await s.killed();
  await Promise.all([recover(after, () => NOW), recover(after, () => NOW)]);
  assert.equal(await s.owed(1, after), MISSING_CHARGE_MICRO);
  assert.equal((await missingList(after, wallet(1), NOW)).length, 1);
  assert.deepEqual(await after.members(keys.open), [`${wallet(1)}:usdg`]);
  assert.equal(await s.lostSum("paid", after), RESERVE_MICRO);
  await reader.cancel();
  await out.done;
  await s.server.close();
});

test("P1: one restart with a free message running does not close the free chat", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["a"], usage: cheap, thinkMs: 150 });
  const out = await s.start(free(1));
  const after = await s.killed();
  s.deps.store = after;
  s.enclave.reply = () => ({ parts: ["x"], usage: cheap });
  assert.equal(await s.ask(free(2)), "site_busy", "until the old message is settled, not until midnight");
  await recover(after, () => NOW);
  for (const who of [2, 1, 3]) assert.equal(await s.ask(free(who)), "sent", "also for the one whose message was lost");
  s.deps.store = s.store;
  await out.done;
  await s.server.close();
});

test("P1: a message of a server that still runs is left alone, one older than any lock is not", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["a"], usage: cheap, thinkMs: 200 });
  const out = await s.start(paid(1));
  assert.equal(await recover(s.store, () => NOW), 0);
  await out.done;
  assert.equal(await s.owed(), 49);
  const [stuck] = [s.store.copy()];
  await stuck.addMember(keys.held, JSON.stringify({ mark: "old", kind: "free", day, at: NOW, reserve: RESERVE_MICRO, locks: [] }));
  await stuck.setEx(keys.alive("old"), "1", 1);
  assert.equal(await recover(stuck, () => NOW + 400_000), 1);
  await s.server.close();
});

test("P1: a store that is away for a moment: the booking is repeated, nothing twice", async () => {
  const s = await setup();
  for (let step = 0; step < 14; step++) {
    s.store.reset();
    const before = await s.owed();
    let armed = false;
    let calls = 0;
    // Fails once, at each step of the booking in turn; every other time after the write had arrived.
    s.store.fail = () => (armed && calls++ === step ? (step % 2 ? "after" : "before") : null);
    s.enclave.reply = () => ({ parts: ["a"], usage: cheap, thinkMs: 0, delayMs: 30 });
    s.deps.waits = { answerMs: 5_000, reportMs: 5_000, retryMs: [5, 5, 5] };
    const out = await s.start(paid(1));
    assert.ok(!isRefusal(out));
    const reader = out.body.getReader();
    await reader.read();
    await new Promise((r) => setTimeout(r, 10));
    armed = true;
    while (!(await reader.read()).done);
    await out.done;
    armed = false;
    assert.equal(await s.owed() - before, 49, `step ${step}`);
    assert.deepEqual([(await s.store.members(keys.held)).length, s.locks().length], [0, 0], `step ${step}`);
    assert.ok(s.num(keys.paidSpend(day)) >= 39, "never below the bill");
  }
  await s.server.close();
});

test("P1: a store that stays away: the note settles it later", async () => {
  const s = await setup();
  const errors: unknown[][] = [];
  const saved = console.error;
  console.error = (...a: unknown[]) => void errors.push(a);
  s.enclave.reply = () => ({ parts: ["a"], usage: cheap, thinkMs: 120 });
  const out = await s.start(paid(1));
  s.store.broken = true;
  await out.done;
  console.error = saved;
  assert.equal(errors.length, 1);
  assert.ok(!JSON.stringify(errors).includes(wallet(1)));
  s.store.broken = false;
  s.store.map.delete([...s.store.map.keys()].find((k) => k.startsWith("alive:")) ?? "");
  assert.equal(await recover(s.store, () => NOW), 1);
  assert.equal(await s.owed(), 0, "no answer had started");
  assert.deepEqual(s.locks(), []);
  assert.equal(await s.ask(paid(1)).then((c) => c === "sent" || c === "too_slow"), true);
  await s.server.close();
});

test("P1: whatever fails and whenever it is killed, the pots never hold less than the bill", async () => {
  for (let at = 0; at < 30; at++) {
    const s = await setup();
    s.deps.waits = { answerMs: 5_000, reportMs: 5_000, retryMs: [1] };
    s.enclave.reply = () => ({ parts: ["a"], usage: "prompt=600000,completion=2000,total=602000,model=x,cost_usd=0.420000,web_search_calls=1" });
    let calls = 0;
    // From this call on the store is gone, as after a kill.
    s.store.fail = () => (++calls > at ? "before" : null);
    const saved = console.error;
    console.error = () => undefined;
    await s.ask(paid(1));
    console.error = saved;
    s.store.fail = null;
    for (const k of [...s.store.map.keys()]) if (k.startsWith("alive:")) s.store.map.delete(k);
    await recover(s.store, () => NOW);
    const bill = s.enclave.seen.length * 420_000;
    assert.ok(s.num(keys.paidSpend(day)) + (await s.lostSum("paid")) >= bill, `call ${at}`);
    assert.ok([0, MISSING_CHARGE_MICRO, 525_000].includes(await s.owed()), `call ${at}: owes ${await s.owed()}`);
    assert.equal((await s.store.members(keys.held)).length, 0);
    await s.server.close();
  }
});

test("P2: a connection that never opens costs nobody anything, however late it fails", async () => {
  const s = await setup({ send: () => new Promise((_, no) => setTimeout(() => no(Object.assign(new Error("t"), { unsent: true })), 150)) });
  for (let i = 0; i < 6; i++) assert.equal(await s.ask(free(1)), "too_slow");
  assert.equal(s.num(keys.freeSpend(day)) + (await s.lostSum("free")) + s.num(keys.freeVisitor(day, "v1")) + s.num(keys.unreported(day, "v1")), 0);
  assert.deepEqual(s.locks(), []);
  await s.server.close();
});

test("P2: a late answer that proves the message was never opened gives the reserve back", async () => {
  const s = await setup();
  s.enclave.refuseAll = true;
  s.enclave.refuseMs = 150;
  for (const p of [free(1), paid(1)]) assert.equal(await s.ask(p), "too_slow");
  assert.equal(s.num(keys.freeSpend(day)) + (await s.lostSum("free")) + s.num(keys.paidSpend(day)) + (await s.lostSum("paid")), 0);
  assert.equal(s.num(keys.unreported(day, "v1")), 0);
  await s.server.close();
});

test("P2: the real client gives up after the connect limit, and says that nothing was sent", async () => {
  // Takes the connection and never answers the handshake.
  const mute = net.createServer((c) => c.on("error", () => undefined)).listen(0, "127.0.0.1");
  await new Promise((r) => mute.once("listening", r));
  const at = Date.now();
  await assert.rejects(sender((mute.address() as net.AddressInfo).port, 200)({ host: "127.0.0.1", path: "/", method: "POST", headers: {}, body: new Uint8Array(3), timeoutMs: 5_000 }), (e: { unsent?: boolean }) => e.unsent === true);
  assert.ok(Date.now() - at < 2_000);
  mute.close();
});

/** An answer as the network brings it. */
const answer = (o: { status?: number; nonce?: boolean; usage?: string | null; parts?: number }) => async () => ({
  status: o.status ?? 200,
  header: (n: string) => (n === "ehbp-response-nonce" && o.nonce !== false ? "aa" : null),
  trailer: (n: string) => (n === "x-tinfoil-usage-metrics" ? (o.usage ?? null) : null),
  destroy: () => undefined,
  chunks: (async function* () {
    for (let i = 0; i < (o.parts ?? 1); i++) yield new Uint8Array(3);
  })(),
});

for (const status of [401, 402, 429]) {
  test(`P3: ${status} before the message was opened pauses sending and uses up nothing`, async () => {
    const s = await setup();
    s.deps.waits = { answerMs: 5_000, reportMs: 5_000 };
    let sent = 0;
    const no = answer({ status, nonce: false });
    s.deps.send = () => (sent++, no());
    assert.equal(await s.ask(free(1)), "provider_pause");
    assert.equal(await s.ask(free(2)), "provider_pause");
    assert.equal(sent, 1, "the second was not sent");
    for (let i = 0; i < 20; i++) {
      s.store.map.delete(keys.pause("free"));
      s.store.map.delete(keys.pause("paid"));
      assert.equal(await s.ask(free(1)), "provider_pause");
      assert.equal(await s.ask(paid(1)), "provider_pause");
    }
    for (const k of [keys.freeSpend(day), keys.paidSpend(day), keys.freeCount(day), keys.freeVisitor(day, "v1"), keys.unreported(day, "v1"), keys.unreported(day, wallet(1)), keys.errors(day, wallet(1))]) assert.equal(s.num(k), 0, k);
    assert.equal(await s.lostSum("free"), 0);
    assert.equal(await s.lostSum("paid"), 0);
    s.store.map.delete(keys.pause("free"));
    s.deps.send = answer({ usage: cheap });
    assert.equal(await s.ask(free(1)), "sent");
    await s.server.close();
  });

  test(`N4: ${status} after the message was opened may follow paid work: it is counted in full and stops only its sender`, async () => {
    const s = await setup();
    s.deps.waits = { answerMs: 5_000, reportMs: 5_000 };
    s.deps.send = answer({ status });
    assert.equal(await s.ask(paid(1)), "provider_no");
    assert.equal(await s.lostSum("paid"), RESERVE_MICRO);
    assert.equal(s.num(keys.unreported(day, wallet(1))), 1);
    assert.equal(await s.owed(), 0, "the wallet got no answer and pays nothing");
    assert.equal(await s.ask(free(1)), "provider_no");
    assert.equal(await s.lostSum("free"), RESERVE_MICRO);
    s.deps.send = answer({ usage: cheap });
    assert.equal(await s.ask(paid(1)), "sender_pause");
    assert.equal(await s.ask(free(2)), "sent", "others go on");
    await s.store.set(keys.limit(wallet(2), "usdg"), s.store.map.get(keys.limit(wallet(1), "usdg")) ?? "");
    assert.equal(await s.ask(paid(2)), "sent");
    s.store.map.delete(keys.pauseSender(wallet(1)));
    assert.equal(await s.ask(paid(1)), "sent");
    s.deps.send = answer({ status, usage: "prompt=600000,completion=2000,total=602000,model=x,cost_usd=0.420000,web_search_calls=1" });
    const before = s.num(keys.paidSpend(day));
    await s.ask(paid(2));
    assert.equal(s.num(keys.paidSpend(day)) - before, 420_000, "a report at the end is booked");
    await s.server.close();
  });
}

test("P4: limits that end soon do not use up the operator's transactions", async () => {
  const nowSec = NOW / 1000;
  const saved = (left: number) => ({ limit: { user: wallet(1), asset: "usdg" as const, epoch: 0, maxUsd: 9_000_000, validUntil: nowSec + left, ...PAIR }, signature: "0x" as const });
  const account: Account = { balance: 9n, unlockAt: 0, epoch: 0, spentUsd: 0 };
  const at = (used: number, left: number, over: Partial<Account> = {}, openSince = nowSec) => decide({ used, saved: saved(left), account: { ...account, ...over }, openSince, nowSec, pair: PAIR });
  assert.equal(at(12_000, 7_000).due, false, "one cent and a bit waits");
  assert.equal(at(60_000, 7_000).due, true);
  assert.equal(at(12_000, 86_400, { unlockAt: 5 }).due, true, "a withdrawal never waits");
  assert.equal(at(12_000, 86_400, {}, nowSec - 100_000).due, false);
  assert.equal(at(60_000, 86_400, {}, nowSec - 100_000).due, true);
  assert.ok(OPERATOR.keptForLeaving >= 50 && OPERATOR.keptForLeaving < OPERATOR.txPerDay);
});

test("P5: a dearer provider does not lock anyone out; tools still do", async () => {
  const s = await setup();
  s.deps.waits = { answerMs: 5_000, reportMs: 5_000 };
  s.enclave.reply = () => ({ parts: ["x"], usage: "prompt=100,completion=2048,total=2148,model=x,cost_usd=0.009000" });
  for (let i = 1; i < 5; i++) assert.equal(await s.ask(free(i)), "sent");
  assert.equal(await s.ask(free(1)), "sent");
  assert.equal(s.num(keys.abuse(day)), 0);
  s.enclave.reply = () => ({ parts: ["x"], usage: "prompt=100,completion=2049,total=2149,model=x,cost_usd=0.000001" });
  await s.ask(free(6));
  assert.equal(await s.ask(free(6)), "blocked");
  await s.server.close();
});

test("P6: visitors of one network count once against the free chat", async () => {
  const s = await setup();
  s.deps.waits = { answerMs: 5_000, reportMs: 5_000 };
  s.enclave.reply = () => ({ parts: ["x"], usage: `${cheap},web_search_calls=1` });
  for (let i = 0; i < 6; i++) assert.equal(await s.ask(free(i, 1)), "sent");
  assert.equal(s.num(keys.abuse(day)), 1);
  for (let i = 10; i < 9 + ABUSE_CLOSES_FREE; i++) assert.equal(await s.ask(free(i)), "sent");
  assert.equal(await s.ask(free(50)), "free_day");
  await s.server.close();
});

test("P7: an old price is nobody's refusal, and whoever withdraws is tried again every round", async () => {
  assert.equal(refusalOf(new RpcError("x", true, "0x01c65dda")).refused, true);
  const s = await setup();
  s.account.unlockAt = 5;
  await s.store.set(keys.used(wallet(1), "usdg", 0), "1400000");
  await s.store.addMember(keys.open, `${wallet(1)}:usdg`);
  let error: Error | null = refusalOf(new RpcError("x", true, BAD_PRICE));
  assert.notEqual((error as { refused?: boolean }).refused, true);
  const run = () => settleAll({ store: s.store, now: () => NOW, random: () => Math.random().toString(), pair: async () => PAIR, account: async () => s.account, charge: async () => {
    if (error) throw error;
    return "0x";
  } });
  for (let i = 0; i < 5; i++) assert.equal((await run()).failed, 1);
  assert.equal(s.num(keys.retryAt(`${wallet(1)}:usdg`)), 0);
  error = Object.assign(new Error("no"), { refused: true });
  for (let i = 0; i < 5; i++) assert.equal((await run()).failed, 1, "tried in every round");
  error = null;
  assert.equal((await run()).charged, 1);
  await s.server.close();
});

test("midnight: a message still running counts on the new day too", async () => {
  const s = await setup();
  s.enclave.reply = () => ({ parts: ["a"], usage: cheap, thinkMs: 900 });
  const out = await s.start(paid(1));
  s.clock.now = NOW + 86_400_000;
  const next = dayOf(s.clock.now);
  await s.store.set(keys.limit(wallet(2), "usdg"), JSON.stringify({ limit: { user: wallet(2), asset: "usdg", epoch: 0, maxUsd: 20_000_000, validUntil: s.clock.now / 1000 + 864_000, ...PAIR }, signature: "0x" }));
  const { PAID_DAY_MICRO } = await import("@/config/limits");
  await s.store.set(keys.paidSpend(next), String(PAID_DAY_MICRO - RESERVE_MICRO));
  assert.equal(await s.ask(paid(2)), "site_busy");
  await out.done;
  s.enclave.reply = () => ({ parts: ["a"], usage: cheap });
  assert.equal(await s.ask(paid(2)), "sent");
  assert.ok(LOST.freePotMicro >= 2 * RESERVE_MICRO, "one lost to a restart leaves room for the next");
  await s.server.close();
});

const BAD_PRICE = "0xfd1ee349";

test("the owner is told when the operator wallet holds too little or too much", () => {
  assert.equal(walletNote(5_000_000_000_000_000n), "ok");
  assert.match(walletNote(10_000_000_000_000_001n), /too much/);
  assert.match(walletNote(1n), /too little/);
});

test("the ceiling holds while many messages end and begin at the same moment", async () => {
  const s = await setup();
  s.deps.waits = { answerMs: 5_000, reportMs: 5_000 };
  let bill = 0;
  // Every message costs all it can and reports nothing.
  s.deps.send = async () => {
    bill += RESERVE_MICRO;
    await new Promise((r) => setTimeout(r, Math.random() * 3));
    return { status: 200, header: (n: string) => (n === "ehbp-response-nonce" ? "aa" : null), trailer: () => null, destroy: () => undefined, chunks: (async function* () { yield new Uint8Array(3); })() };
  };
  for (let i = 0; i < 60; i++) await s.store.set(keys.limit(wallet(i), "usdg"), s.store.map.get(keys.limit(wallet(1), "usdg")) ?? "");
  for (let round = 0; round < 8; round++) await Promise.all(Array.from({ length: 20 }, (_, i) => s.ask(i % 4 ? paid((round * 20 + i) % 60) : free(round * 20 + i))));
  assert.ok(bill > 15_000_000 && bill <= DAY_BUDGET_MICRO, `the bill was ${bill}`);
  await s.server.close();
});

test("N5: every store call fails before or after it took effect, with a kill at every step: a wallet pays each message once at most", { timeout: 120_000 }, async () => {
  const saved = [console.error, console.log];
  console.error = console.log = () => undefined;
  try {
    const REAL = 49;
    type Fault = "before" | "after";
    const failAt = (step: number, how: Fault, dead: boolean) => {
      let calls = 0;
      return () => (calls++ === step ? how : dead && calls > step ? ("before" as const) : null);
    };
    const s = await setup();
    s.deps.waits = { answerMs: 5_000, reportMs: 5_000, retryMs: [0, 0, 0] };
    let cases = 0;
    for (const how of ["before", "after"] as const)
      for (const usage of [cheap, null])
        for (let step = 0; step < 40; step++)
          for (const kill of [false, true])
            for (let again = kill ? 0 : 99; again < (kill ? 14 : 100); again++)
              for (const how2 of kill ? (["before", "after"] as const) : [how]) {
                cases++;
                s.store.fail = null;
                s.store.reset();
                s.deps.send = answer({ usage: cheap });
                assert.equal(await s.ask(paid(1)), "sent");
                assert.equal(await s.owed(), REAL);
                let went = false;
                const reply = answer({ usage });
                s.deps.send = () => ((went = true), reply());
                s.store.fail = failAt(step, how, kill);
                await s.ask(paid(1));
                s.store.fail = null;
                for (const k of [...s.store.map.keys()]) if (/^(alive|recover):/.test(k)) s.store.map.delete(k);
                // The next server is stopped too, in the middle of its own work, and then a third one comes.
                s.store.fail = failAt(again, how2, true);
                await recover(s.store, () => NOW).catch(() => undefined);
                s.store.fail = null;
                for (const k of [...s.store.map.keys()]) if (k.startsWith("recover:")) s.store.map.delete(k);
                await recover(s.store, () => NOW);
                await recover(s.store, () => NOW);
                const at = `${how} ${usage ? "report" : "no report"} step ${step} kill ${kill} then ${how2} ${again}`;
                const more = (await s.owed()) - REAL;
                const right = usage ? REAL : MISSING_CHARGE_MICRO;
                assert.ok(kill ? [0, REAL, MISSING_CHARGE_MICRO].includes(more) && more <= MISSING_CHARGE_MICRO : more === (went ? right : 0) || (!went && more === 0), `${at}: ${more} more`);
                if (!usage) assert.ok(more !== REAL, at);
                assert.equal((await s.store.members(keys.held)).length, 0, at);
                const [spend, lost] = [s.num(keys.paidSpend(day)), await s.lostSum("paid")];
                assert.ok(spend >= 39 && [0, RESERVE_MICRO].includes(lost), `${at}: ${spend} ${lost}`);
                if (went) assert.ok(spend + lost >= 39 + (usage ? 39 : RESERVE_MICRO), `${at}: below the bill`);
                for (const [k, v] of s.store.map) if (/^(paid|free)-|^free:|^used:/.test(k)) assert.ok(Number(v) >= 0 || v.startsWith("["), `${k}=${v}`);
              }
    assert.ok(cases > 4_000);
    await s.server.close();
  } finally {
    [console.error, console.log] = saved;
  }
});

test("N5: old entries are folded into one number without changing the total", async () => {
  const s = await setup();
  s.deps.waits = { answerMs: 5_000, reportMs: 5_000, retryMs: [0] };
  s.deps.send = answer({ usage: cheap });
  for (let i = 1; i <= 230; i++) assert.equal(await s.ask(paid(1)), "sent");
  assert.equal(s.store.map.get(keys.used(wallet(1), "usdg", 0)), JSON.stringify([200 * 49, 2]));
  assert.equal(await s.owed(), 230 * 49);
  await s.server.close();
});

test("N6: the server that sent a message and the one that closes its note can meet at any step: the result is that of the sender", { timeout: 60_000 }, async () => {
  const dear = "prompt=100,completion=2000,total=2100,model=x,cost_usd=0.200000";
  for (const usage of [cheap, dear, null])
    for (const first of ["sender", "recovery"] as const)
      for (let at = 0; at < 45; at++) {
        const s = await setup();
        s.deps.waits = { answerMs: 5_000, reportMs: 5_000, retryMs: [0] };
        /** The same store, but the other side runs through just before call number `at`. */
        const gated = (other: () => Promise<unknown>) => {
          let calls = 0;
          return new Proxy(s.store, { get: (t, k) => {
            const f = t[k as keyof typeof t] as unknown;
            return typeof f !== "function" ? f : async (...a: unknown[]) => {
              if (calls++ === at) await other();
              return (f as (...x: unknown[]) => unknown).apply(t, a);
            };
          } });
        };
        let release = () => {};
        const gate = new Promise<void>((r) => (release = r));
        const sending = answer({ usage });
        s.deps.send = async () => {
          const up = await sending();
          return { ...up, chunks: (async function* () { yield new Uint8Array(3); await gate; })() };
        };
        const noSign = () => [...s.store.map.keys()].filter((k) => k.startsWith("alive:")).forEach((k) => s.store.map.delete(k));
        let out: Awaited<ReturnType<typeof s.start>>;
        if (first === "recovery") {
          out = await s.start(paid(1));
          const end = async () => { release(); await out.done; };
          noSign();
          await recover(gated(end), () => NOW);
          await end();
        } else {
          let on = false;
          const wrapped = gated(async () => { noSign(); await recover(s.store, () => NOW); });
          s.deps.store = new Proxy(s.store, { get: (t, k) => (on ? wrapped : t)[k as keyof typeof t] });
          out = await s.start(paid(1));
          await new Promise((r) => setTimeout(r, 2));
          on = true;
          release();
          await out.done;
        }
        const where = `${first} ${usage} ${at}`;
        assert.equal(await s.owed(), usage === cheap ? 49 : usage === dear ? 250_000 : MISSING_CHARGE_MICRO, where);
        assert.equal(await s.lostSum("paid"), usage ? 0 : RESERVE_MICRO, where);
        assert.equal(s.num(keys.paidSpend(day)), usage === cheap ? 39 : usage === dear ? 200_000 : 0, where);
        assert.equal((await missingList(s.store, wallet(1), NOW)).length, usage ? 0 : 1, where);
        assert.equal((await s.store.members(keys.held)).length, 0, where);
        await s.server.close();
      }
});

test("N7: a small debt outlives the limit it was made under, and the next limit covers it", async () => {
  const s = await setup();
  const member = `${wallet(1)}:usdg`;
  const nowSec = NOW / 1000;
  const sign = (max: number, until: number) => s.store.set(keys.limit(wallet(1), "usdg"), JSON.stringify({ limit: { user: wallet(1), asset: "usdg", epoch: 0, maxUsd: max, validUntil: until, ...PAIR }, signature: "0x" }));
  const totals: number[] = [];
  const run = (at: number) => settleAll({ store: s.store, now: () => at * 1000, random: () => Math.random().toString(), pair: async () => PAIR, account: async () => s.account, charge: async (_, total) => (totals.push(total), (s.account.spentUsd = total), "0x") });
  await s.store.set(keys.used(wallet(1), "usdg", 0), "40000");
  await s.store.addMember(keys.open, member);
  await sign(1_000_000, nowSec + 3_600);
  assert.equal((await run(nowSec)).waiting, 1);
  await run(nowSec + 4_000);
  assert.equal(await s.owed(), 40_000, "still with the account");
  await sign(2_000_000, nowSec + 864_000);
  await owesStill(s.store, { address: wallet(1), asset: "usdg", epoch: 0 }, s.account.spentUsd, NOW);
  assert.equal((await run(nowSec + 5_000)).charged, 0, "not worth a transaction yet");
  s.account.unlockAt = 5;
  assert.equal((await run(nowSec + 5_100)).charged, 1, "charged when that person withdraws");
  assert.deepEqual(totals, [40_000]);
  await s.server.close();
});
