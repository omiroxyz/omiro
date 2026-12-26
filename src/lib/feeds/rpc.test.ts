import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_ATTEMPTS, attempts, isBusyBody, rpc, rpcBatch } from "./rpc";

test("a revert is never read as a busy node, whatever its text says", () => {
  const err = (error: unknown) => isBusyBody({ jsonrpc: "2.0", id: 1, error });
  assert.equal(err({ code: 3, message: "execution reverted: rate limit" }), false);
  assert.equal(err({ code: 3, message: "too many requests", data: "0x" }), false);
  assert.equal(err({ code: -32000, message: "Too many requests", data: "0x08c379a0" }), false);
  assert.equal(err({ code: -32000, message: "rate limit", data: { data: "0x08c379a0" } }), false);
  assert.equal(err({ code: -32000, message: "Execution reverted: too many requests" }), false);
  // real refusals still count
  assert.equal(err({ code: 429, message: "slow down" }), true);
  assert.equal(err({ code: -32005, message: "rate limit exceeded" }), true);
  assert.equal(err({ code: -32005, message: "Too Many Requests", data: { see: "https://example.com" } }), true);
});

/** Runs `work` with a counted fake upstream and without the pauses between retries. */
async function upstream(answer: () => Response, work: () => Promise<unknown>) {
  const [realFetch, realTimer] = [globalThis.fetch, globalThis.setTimeout];
  let calls = 0;
  globalThis.fetch = (async () => (calls++, answer())) as typeof fetch;
  globalThis.setTimeout = ((f: () => void, ms?: number) => realTimer(f, (ms ?? 0) > 5_000 ? ms : 0)) as typeof setTimeout;
  try {
    await assert.rejects(work());
  } finally {
    globalThis.fetch = realFetch;
    globalThis.setTimeout = realTimer;
  }
  return calls;
}

test("a contract that reverts with 'rate limit' costs one upstream call", async () => {
  const n = await upstream(() => Response.json({ error: { code: 3, message: "execution reverted: rate limit", data: "0x08c379a0" } }), () => rpc("eth_call", []));
  assert.equal(n, 1);
});

test("a busy upstream is asked a bounded number of times, and one budget can cover several reads", async () => {
  const busy = () => new Response("", { status: 429 });
  assert.equal(await upstream(busy, () => rpc("eth_call", [])), MAX_ATTEMPTS);
  assert.equal(await upstream(busy, () => rpcBatch([{ method: "eth_chainId", params: [] }])), MAX_ATTEMPTS);
  const shared = attempts();
  assert.equal(await upstream(busy, () => rpc("eth_call", [], undefined, shared).catch(() => rpc("eth_call", [], undefined, shared))), MAX_ATTEMPTS);
});

test("in a hurry, each busy endpoint is asked once", async () => {
  const n = await upstream(() => new Response("", { status: 429 }), () => rpc("eth_simulateV1", [], undefined, { left: 6, hurry: true }));
  assert.equal(n, 3);
});
