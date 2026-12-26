import { ABUSE_CLOSES_FREE, ANSWER_TIMEOUT_MS, BLOCK_SEC, BOOKING_RETRY_MS, FREE, LIMIT_MARGIN_SEC, LOST, MAX_ANSWER_BYTES, MAX_OUTPUT_TOKENS, MAX_SEALED_BYTES, MODEL, OPEN_MAX_MICRO, PAID_DAY_MICRO, PAID_ERRORS, PROVIDER_PAUSE_SEC, REPORT_TIMEOUT_MS, RESERVE_MICRO, RUNNING } from "@/config/limits";
import { samePair, type Account, type AssetName, type Pair } from "@/lib/credits";
import { routerFromUrl } from "@/lib/enclave/hosts";
import { PAID_RESERVE_MICRO, PAID_RESERVE_USD, chargeFor, overListPrice, parseUsage, usedTools, type Usage } from "@/lib/enclave/meter";
import { ALIVE_SEC, BEAT_MS, again, beyondPot, finish as finishNote, heldMicro, loseReserve, lostMicro, nextRound, owe, oweFixed, usedMicro, type Again, type Held } from "@/lib/server/booking";
import type { Send, Upstream } from "@/lib/server/enclave";
import { DAY, TWO_DAYS, dayOf, keys, type StoredLimit } from "@/lib/server/keys";
import type { Store } from "@/lib/server/store";

/*
 * One sealed message, from the browser to the enclave and back.
 *
 * This code never sees the text: `body` is ciphertext for a key that only the enclave holds, and so is the answer. It decides who
 * pays, holds the ceilings, sets the headers the enclave enforces, passes bytes on, and books the reported cost afterwards.
 *
 * What a sealed message will cost cannot be known before it is sent: the sender may have switched tools on inside it. So the most it
 * could cost (RESERVE_MICRO) is counted first and replaced by the real cost when the provider reports it. Without a report it stays
 * counted, unless the answer proves that the enclave never opened the message (neverOpened), or the provider refused our key, our balance
 * or our rate before the message was opened. The note that holds the reserve
 * also lets a restarted server finish the booking (booking.ts).
 *
 * Free and paid messages have separate counters, and free messages without a report a third one, so nobody who pays nothing can use up
 * what paying people need. Each sender can lose only a few messages that way in a day (LOST).
 *
 * Everything it touches comes in through `deps`, so the tests run the same code against an enclave of their own.
 */

export type Payer = { kind: "free"; visitor: string[]; /** The network block around the visitor. */ block?: string; /** The same visitor under yesterday's name, so a block lasts past midnight. */ before?: string } | { kind: "paid"; address: `0x${string}`; asset: AssetName };

export type ChatDeps = {
  apiKey: string | null;
  /** A key of its own for free messages, so its spending limit at the provider covers them alone. Without it free messages are closed. */
  freeApiKey: string | null;
  store: Store | null;
  send: Send;
  now: () => number;
  /** On-chain credit of a wallet and its worth in millionths of a dollar. Null while the contract is not deployed. Throws when the chain does not answer. */
  credit: (address: string, asset: AssetName) => Promise<{ account: Account; worthMicro: number; pair: Pair } | null>;
  /** False while charges cannot be made on chain: no operator key, not the operator any more, no gas, or its ceiling reached. */
  charging: () => Promise<boolean>;
  /** The routers the provider lists now. */
  hosts: () => Promise<string[]>;
  random: () => string;
  /** Shorter waits, for tests. */
  waits?: { answerMs: number; reportMs: number; retryMs?: number[] };
};

/** `done`: the booking, which can go on after the visitor was answered. The server must not stop before it is through. */
export type Refusal = { status: number; code: string; error: string; done?: Promise<void> };
export type Accepted = { status: number; headers: Record<string, string>; body: ReadableStream<Uint8Array>; done: Promise<void> };

const no = (status: number, code: string, error: string): Refusal => ({ status, code, error });
export { dayOf, keys, type Missing, type StoredLimit } from "@/lib/server/keys";
export const isRefusal = (r: Refusal | Accepted): r is Refusal => "error" in r;

/**
 * True only for answers that prove the message was never opened, so no model and no tool can have run. The sealing layer in front of the
 * router answers in the clear, without a response nonce, when it cannot open a body; everything written after opening carries that
 * nonce. The router reads the whole body before it does anything, so a body with a broken end has not started any work either. Checked
 * on the live enclave (26 Dec 2026) and in the public code: encrypted-http-body-protocol v0.8.0 identity/middleware.go, cvmimage tinfoil/cmd/shim, router v0.0.193 main.go.
 */
export async function neverOpened(up: Upstream): Promise<boolean> {
  if (up.header("ehbp-response-nonce") || ![400, 422, 503].includes(up.status)) return false;
  let text = "";
  try {
    for await (const c of up.chunks) {
      text += Buffer.from(c).toString("latin1");
      if (text.length > 4_096) return false;
    }
  } catch {
    return false;
  }
  if (up.status === 400) return /^failed to (decrypt request|read decrypted request body)\n?$/.test(text);
  try {
    const v = JSON.parse(text) as { type?: unknown; error?: { code?: unknown } };
    return up.status === 422 ? v.type === "urn:ietf:params:ehbp:error:key-config" : v.error?.code === "service_starting" || v.error?.code === "service_failed";
  } catch {
    return false;
  }
}

/** Our key, our balance or our rate was refused. */
const PROVIDER_SAYS_NO: readonly number[] = [401, 402, 429];
const PAUSED = "The provider of the model is not taking messages from this site at the moment, so sending is paused for a few minutes. This message was not answered, costs you nothing and is not counted.";

/** Reads to the end, as far as it goes: a report can come after the last byte. */
async function drain(up: Upstream) {
  try {
    for await (const chunk of up.chunks) void chunk;
  } catch {
    // cut off
  }
}

const ENCAPSULATED = /^(?:[0-9a-f]{64}|[0-9a-f]{2240})$/;

export async function runChat(request: { headers: Headers; body: Uint8Array | null; payer: Payer }, deps: ChatDeps): Promise<Refusal | Accepted> {
  const { headers, body, payer } = request;
  const { store } = deps;
  const key = payer.kind === "free" ? deps.freeApiKey : deps.apiKey;
  if (!key) return no(503, "no_key", "The chat is not configured on this site yet. Checking the enclave works without it.");
  if (!store) return no(503, "no_store", "The chat is closed: the counter store of this site is not configured.");

  const host = routerFromUrl(headers.get("x-tinfoil-enclave-url"));
  const encapsulated = headers.get("ehbp-encapsulated-key") ?? "";
  const listed = host ? await deps.hosts().catch((): string[] => []) : [];
  if (!host || !listed.includes(host)) return no(400, "bad_host", "This is not an enclave address this site sends to.");
  // A body without this header would be readable here. It is refused, never forwarded.
  if (!ENCAPSULATED.test(encapsulated)) return no(400, "not_sealed", "The message was not sealed, so it was not sent.");
  if (!body || body.byteLength === 0) return no(400, "empty", "The message is empty.");
  if (body.byteLength > MAX_SEALED_BYTES) return no(413, "too_long", "The conversation is too long for one message. Start a new one.");

  const day = dayOf(deps.now());
  const { answerMs, reportMs, retryMs = BOOKING_RETRY_MS } = deps.waits ?? { answerMs: ANSWER_TIMEOUT_MS, reportMs: REPORT_TIMEOUT_MS };
  const repeat = again([...retryMs]);
  const undo: (() => Promise<unknown>)[] = [];
  /** Only while it is certain that nothing was sent, or that it cost nothing. */
  const rollback = async (how: Again = (f) => f(0)) => void (await Promise.all(undo.splice(0).map((f) => how(f).catch(() => undefined))));
  const add = async (key: string, by: number) => {
    const total = await store.incrByEx(key, by, TWO_DAYS);
    undo.push(() => store.incrByEx(key, -by, TWO_DAYS));
    return total;
  };
  const mark = deps.random();
  const locks: string[] = [];
  /** A lock with an end of its own, so a crashed server cannot keep it. */
  const hold = async (key: string) => {
    // Noted first: when the answer of the store gets lost, the lock may be ours all the same.
    locks.push(key);
    if (await store.setNx(key, mark, Math.ceil(reportMs / 1000) + 30)) return true;
    locks.pop();
    return false;
  };
  let note: { raw: string; held: Held } | null = null;
  let beat: ReturnType<typeof setInterval> | undefined;
  /** Writes the note that sets the reserve aside, and starts the sign of life. */
  const setAside = async (wallet?: Held["wallet"]) => {
    const held: Held = { mark, kind: payer.kind, day, at: deps.now(), reserve: RESERVE_MICRO, locks, wallet };
    const live = () => store.setEx(keys.alive(mark), "1", ALIVE_SEC);
    await live();
    note = { raw: JSON.stringify(held), held };
    beat = setInterval(() => void live().catch(() => undefined), BEAT_MS);
    beat.unref?.();
    await store.addMember(keys.held, note.raw);
  };
  /**
   * Whether this message fits, with everything set aside. The notes are read before the sums: a message that ends in between is then
   * counted twice, never left out. A message that just ended opens its locks a moment before its note goes, so look twice more.
   */
  const room = async (fits: (heldMicros: number) => Promise<boolean>) => {
    for (let i = 0; ; i++) {
      if (await fits(await heldMicro(store, payer.kind))) return true;
      if (i === 2) return false;
      await new Promise((r) => setTimeout(r, 200));
    }
  };
  const release = async (how: Again = (f) => f(0)) => {
    clearInterval(beat);
    if (note) await finishNote(store, note.raw, note.held, how);
    else await Promise.all(locks.map((k) => store.delIf(k, mark).catch(() => undefined)));
  };
  const refuse = async (status: number, code: string, error: string) => {
    await rollback();
    await release().catch(() => undefined);
    return no(status, code, error);
  };

  const who = payer.kind === "free" ? payer.visitor : [payer.address];
  const pot = payer.kind === "free" ? keys.freeSpend(day) : keys.paidSpend(day);
  let leftMicro = 0;
  let epoch = 0;
  try {
    const [paused, waits] = await store.mget([keys.pause(payer.kind), keys.pauseSender(who[0])]);
    if (paused) return no(503, "provider_pause", PAUSED);
    if (waits) return no(503, "sender_pause", "The provider refused your last message, so you can send the next one in a few minutes. Nothing was sent now, and nothing was counted.");
    if (!(await hold(keys.busy(who[0])))) return no(409, "busy", "One message at a time. Your last one is still being finished: try again in a moment.");
    const names = payer.kind === "free" && payer.before ? [...who, payer.before] : who;
    if ((await store.mget(names.map(keys.blocked))).some(Boolean)) return refuse(403, "blocked", "A message from here used more than this chat allows, so sending is closed for 24 hours. Your credit can be withdrawn as always.");

    if (payer.kind === "free") {
      const [abuse, near, ...own] = await store.mget([keys.abuse(day), keys.unreported(day, payer.block ?? who[0]), ...who.map((v) => keys.unreported(day, v))]);
      if (Number(abuse ?? 0) >= ABUSE_CLOSES_FREE) return refuse(429, "free_day", "Free messages are closed for today. They come back at 00:00 UTC.");
      if (Number(near ?? 0) >= LOST.perBlock || own.some((n) => Number(n ?? 0) >= LOST.perVisitor)) return refuse(429, "too_many_errors", "A free message from your network broke off today and may have cost us its full price, so free messages are closed for it. They come back at 00:00 UTC.");
    } else {
      const member = `${payer.address}:${payer.asset}`;
      const [raw, waiting, errors, unreported] = await store.mget([keys.limit(payer.address, payer.asset), keys.retryAt(member), keys.errors(day, payer.address), keys.unreported(day, payer.address)]);
      const credit = await deps.credit(payer.address, payer.asset);
      const saved = raw ? (JSON.parse(raw) as StoredLimit) : null;
      if (!credit) return refuse(503, "no_contract", "Paid messages open when the credits contract is deployed.");
      if (credit.account.unlockAt !== 0) return refuse(402, "leaving", "You asked to withdraw this credit. Cancel the withdrawal to keep chatting with it.");
      if (!saved || saved.limit.epoch !== credit.account.epoch) return refuse(402, "no_limit", "Sign a spending limit first.");
      if (!samePair(saved.limit, credit.pair)) return refuse(402, "pair_changed", "The wallet that charges, or the address that is paid, has changed. Your old limit no longer works. Sign a new one to go on.");
      if (saved.limit.validUntil < deps.now() / 1000 + LIMIT_MARGIN_SEC) return refuse(402, "limit_ended", "Your spending limit has ended. Sign a new one.");
      const tooMany = Number(unreported ?? 0) >= LOST.perWallet || (Number(unreported ?? 0) > 0 && (await lostMicro(store, "paid", day)) + RESERVE_MICRO > LOST.paidPotMicro);
      if (tooMany || Number(errors ?? 0) >= PAID_ERRORS) return refuse(429, "too_many_errors", "Too many of your messages ended today with an error or without a usage report. Paid messages come back at 00:00 UTC. Your credit can be withdrawn as always.");
      if (waiting) return refuse(503, "charging_failed", "The contract refused our last charges for your credit, so paid messages wait. We try again within the hour.");
      if (!(await deps.charging())) return refuse(503, "charging_off", "Paid messages are paused: this site cannot make charges right now. Your credit is untouched and can be withdrawn.");
      epoch = saved.limit.epoch;
      const used = await usedMicro(store, payer.address, payer.asset, epoch);
      const open = Math.max(0, used - credit.account.spentUsd);
      if (open >= OPEN_MAX_MICRO) return refuse(429, "settling", "Your earlier messages are being charged on chain first. Try again in a few minutes.");
      const [leftLimit, leftCredit] = [saved.limit.maxUsd - used, credit.worthMicro - open];
      leftMicro = Math.min(leftLimit, leftCredit);
      if (leftLimit < PAID_RESERVE_MICRO) return refuse(402, "limit_used", `At least ${PAID_RESERVE_USD} of your signed limit must be left to start a message. Only the real cost is taken. Sign a higher limit.`);
      if (leftCredit < PAID_RESERVE_MICRO) return refuse(402, "no_credit", `At least ${PAID_RESERVE_USD} of credit must be left to start a message. Only the real cost is taken. Add credit, or withdraw the rest.`);
    }

    let slot = false;
    for (let i = 0; i < RUNNING[payer.kind] && !slot; i++) slot = await hold(keys.running(payer.kind, i));
    if (!slot) return refuse(429, "site_busy", payer.kind === "free" && RUNNING.free > 0 ? "The free line is busy with someone else's message. Try again in a minute." : "The chat is busy. Try again in a minute.");

    const crowded = () => refuse(429, "site_busy", "Other messages are still being finished. Try again in a minute.");
    if (payer.kind === "free") {
      for (const v of who) if ((await add(keys.freeVisitor(day, v), 1)) > FREE.perVisitor) return refuse(402, "free_used", `Your ${FREE.perVisitor} free messages for today are used. They come back at 00:00 UTC.`);
      const count = await add(keys.freeCount(day), 1);
      await setAside();
      // Every message that runs must still fit into the pot for lost ones.
      const fits = async (held: number) => {
        const [spent, gone] = [Number((await store.get(pot)) ?? 0), await lostMicro(store, "free", day)];
        return spent + held <= FREE.dayBudgetMicro && gone + held <= LOST.freePotMicro;
      };
      if (count > FREE.perSite || !(await fits(RESERVE_MICRO))) return refuse(429, "free_day", "The free messages of this site are used for today. They come back at 00:00 UTC.");
      if (!(await room(fits))) return crowded();
    } else {
      const wallet = { address: payer.address, asset: payer.asset, epoch };
      await setAside({ ...wallet, round: await nextRound(store, wallet), left: leftMicro });
      const fits = async (held: number) => Number((await store.get(pot)) ?? 0) + beyondPot(await lostMicro(store, "paid", day)) + held <= PAID_DAY_MICRO;
      if (!(await fits(RESERVE_MICRO))) return refuse(429, "day_budget", "Paid messages have reached this site's spending ceiling for today. It opens again at 00:00 UTC.");
      if (!(await room(fits))) return crowded();
    }
  } catch {
    await rollback();
    await release().catch(() => undefined);
    return no(503, "unavailable", "The site could not check your credit or your free messages, so nothing was sent.");
  }

  const { held } = note as unknown as { held: Held };
  /**
   * Every booking ends here: the steps, then the note and the locks go. When the store stays away the note stays, its sign of life runs
   * out, and recover() closes it later.
   */
  const close = async (steps: () => Promise<unknown>) => {
    try {
      await steps();
      await release(repeat);
    } catch {
      clearInterval(beat);
      console.error("[omiro] the store did not take the booking of a finished message; it is closed from its note later");
    }
  };
  /** Counts the reported cost. The reserve goes with the note. */
  const settle = async (usage: Usage) => {
    await repeat(() => store.incrByEx(pot, Math.ceil(usage.costMicro), TWO_DAYS));
    if (overListPrice(usage)) await store.setEx(keys.dearer, "1", DAY).catch(() => undefined);
    // Our page never asks for tools, so this was written by someone's own program.
    if (usedTools(usage, body.byteLength)) {
      for (const v of who) await repeat(() => store.setEx(keys.blocked(v), "1", BLOCK_SEC));
      // One network counts once, so its visitors cannot close the free messages of everybody.
      if (payer.kind === "free" && (await repeat(() => store.setNx(keys.abuseFrom(day, payer.block ?? who[0]), "1", TWO_DAYS)))) await repeat(() => store.incrEx(keys.abuse(day), TWO_DAYS));
    }
  };
  /** No report: it may have cost the full reserve. `answered`: part of an answer came, so a paying user owes the fixed sum. */
  const lost = async (answered: boolean) => {
    const senders = payer.kind === "free" ? new Set([...who, payer.block ?? who[0]]) : who;
    for (const v of senders) await repeat(() => store.incrEx(keys.unreported(day, v), TWO_DAYS));
    if (answered) await oweFixed(store, held, deps.now(), repeat);
    await loseReserve(store, held, repeat);
  };
  const usageOf = (from: Upstream) => parseUsage(from.trailer("x-tinfoil-usage-metrics") ?? from.header("x-tinfoil-usage-metrics"));
  const book = (usage: Usage | null, answered: boolean) =>
    close(async () => {
      if (!usage) return lost(answered);
      await owe(store, held, chargeFor(usage, leftMicro), { prompt: usage.prompt, completion: usage.completion }, deps.now(), repeat);
      await settle(usage);
    });
  /**
   * It cost nothing: the reserve goes with the note. `whole`: the try does not count for its sender either. Taking a count back is tried
   * once only: when that fails a try too many stays counted, never one too few.
   */
  const nothing = (whole: boolean) =>
    close(async () => {
      if (whole) await rollback();
      else if (payer.kind === "free") await store.incrByEx(keys.freeCount(day), -1, TWO_DAYS).catch(() => undefined);
    });
  /**
   * An answer other than 200. What it cost comes from the report, or from proof that nothing ran, or it is the full reserve. Proof is
   * only an answer from in front of the seal, without a response nonce. After opening, a tool round that was paid for can end in a 429
   * as well, and a sender could bring that about: so it counts in full, and only this sender waits.
   */
  const failed = async (from: Upstream): Promise<"unopened" | "paused" | "refused" | "lost"> => {
    const opened = Boolean(from.header("ehbp-response-nonce"));
    const unopened = await neverOpened(from);
    if (!unopened) await drain(from);
    from.destroy();
    const usage = usageOf(from);
    const refused = !unopened && PROVIDER_SAYS_NO.includes(from.status);
    const paused = refused && !opened;
    if (refused) {
      await repeat(() => store.setEx(opened ? keys.pauseSender(who[0]) : keys.pause(payer.kind), "1", PROVIDER_PAUSE_SEC)).catch(() => undefined);
      await store.setEx(keys.refused(payer.kind), JSON.stringify({ status: from.status, at: new Date(deps.now()).toISOString() }), DAY).catch(() => undefined);
    }
    if (paused && !usage) await nothing(true);
    else {
      if (payer.kind === "paid" && !paused && (usage || unopened)) await repeat(() => store.incrEx(keys.errors(day, payer.address), TWO_DAYS)).catch(() => undefined);
      await (unopened && !usage ? nothing(false) : close(() => (usage ? settle(usage) : lost(false))));
    }
    return unopened ? "unopened" : paused ? "paused" : refused ? "refused" : "lost";
  };
  const isUnsent = (error: unknown) => (error as { unsent?: unknown } | null)?.unsent === true;
  const cost = payer.kind === "paid" ? "You pay nothing for it." : "It counts as one of your free messages, because the enclave may have started.";

  const sending = deps.send({
    host,
    path: "/v1/chat/completions",
    method: "POST",
    // Written from scratch: no cookie, no address, no browser header of the visitor travels on.
    headers: {
      "content-type": "application/json",
      accept: "text/event-stream, application/json",
      te: "trailers",
      authorization: `Bearer ${key}`,
      "ehbp-encapsulated-key": encapsulated,
      "x-tinfoil-request-usage-metrics": "true",
      "x-tinfoil-model": MODEL.id,
      "x-tinfoil-max-output-tokens": String(MAX_OUTPUT_TOKENS),
      "x-tinfoil-completion-count": "1",
    },
    body,
    timeoutMs: reportMs,
  });
  let hurry: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => (hurry = setTimeout(() => r(null), answerMs)));
  /** Set once the visitor gets a body; ends that body when the time is up, while reading goes on. */
  let tooLate: (() => void) | null = null;
  void late.then(() => tooLate?.());

  const tooSlow = (done: Promise<void>): Refusal => ({
    ...no(504, "too_slow", `No answer came in ${Math.round(answerMs / 1000)} seconds. ${payer.kind === "paid" ? "If the enclave still finishes it, its real cost is taken from your credit; otherwise you pay nothing." : "It counts as one of your free messages, unless it turns out that it was never sent."}`),
    done,
  });

  let up: Upstream | null;
  try {
    up = await Promise.race([sending, late]);
  } catch (error) {
    clearTimeout(hurry);
    // Counted back only when the connection never opened, so not one byte can have arrived.
    if (isUnsent(error)) {
      await nothing(true);
      return no(502, "unreachable", "The enclave could not be reached. Nothing was sent, and nothing was counted.");
    }
    await close(() => lost(false));
    return no(502, "unreachable", `The connection to the enclave broke off. ${cost}`);
  }
  if (!up) {
    // Nobody waits any more, but the report may still come. No part of an answer was passed on, so without a report the user owes nothing.
    const done = sending.then(
      async (slow) => {
        if (slow.status !== 200) return void (await failed(slow));
        await drain(slow);
        await book(usageOf(slow), false);
      },
      (error) => (isUnsent(error) ? nothing(true) : close(() => lost(false))),
    );
    return tooSlow(done);
  }

  const nonce = up.header("ehbp-response-nonce");
  if (up.status !== 200 || !nonce) {
    const work = failed(up);
    const end = await Promise.race([work, late]);
    clearTimeout(hurry);
    if (!end) return tooSlow(work.then(() => undefined));
    if (end === "paused") return no(503, "provider_pause", PAUSED);
    if (end === "unopened") return no(502, "not_opened", `The enclave could not open this message, so nothing ran. Reload the page and try again. ${payer.kind === "paid" ? "You pay nothing for it." : "The try counts as one of your free messages."}`);
    if (end === "refused") return no(503, "provider_no", `The provider refused this message. You can send the next one in a few minutes. ${cost}`);
    if (up.status === 400) return no(400, "provider_refused", `The enclave refused this message. ${cost}`);
    return no(502, "provider_error", `The provider did not answer this message. ${cost}`);
  }

  let finish!: () => void;
  const done = new Promise<void>((r) => (finish = r));
  const answer = up;
  let listening = true;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let size = 0;
      let whole = false;
      tooLate = () => {
        if (!listening) return;
        listening = false;
        controller.error(new Error("The answer took too long and was cut off."));
      };
      try {
        for await (const chunk of answer.chunks) {
          if (size === 0 && chunk.byteLength > 0) void store.setEx(keys.started(mark), "1", DAY).catch(() => undefined);
          size += chunk.byteLength;
          if (size > MAX_ANSWER_BYTES && listening) {
            // Passed on no further, but read to the end: the usage report comes after the last byte.
            listening = false;
            controller.error(new Error("The answer was too long and was cut off."));
          }
          if (listening) controller.enqueue(new Uint8Array(chunk));
        }
        whole = true;
      } catch {
        if (listening) controller.error(new Error("The answer was cut off."));
      }
      // The report is read even when the reader has left: closing the tab does not make a message free.
      clearTimeout(hurry);
      await book(usageOf(answer), size > 0);
      if (whole && listening) controller.close();
      finish();
    },
    cancel() {
      listening = false;
    },
  });
  return {
    status: 200,
    headers: { "content-type": up.header("content-type") ?? "application/octet-stream", "ehbp-response-nonce": nonce, "cache-control": "no-store, no-transform", "x-accel-buffering": "no" },
    body: stream,
    done,
  };
}
