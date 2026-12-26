import { test } from "node:test";
import assert from "node:assert/strict";
import { ETH_USD_FEED, USDG } from "@/config/contracts";
import { checkBatch, runRelay, type Call, type RelayDeps, type Rules } from "./relay";
import { parseModels } from "./server/models";

const C = `0x${"c".repeat(40)}`;
const R: Rules = { credits: C };
const call = (tx: Record<string, unknown>, method = "eth_call", ...rest: unknown[]): Call => ({ id: 1, method, params: [tx, "latest", ...rest] });
const bad = (c: Call | Call[], r = R) => "error" in checkBatch(Array.isArray(c) ? c : [c], r);

test("only the shapes this site sends are served", () => {
  assert.ok(!bad(call({ to: C, data: "0x12345678" })));
  assert.ok(!bad(call({ to: USDG, data: `0x70a08231${"0".repeat(64)}` })));
  assert.ok(!bad(call({ to: ETH_USD_FEED, data: "0xfeaf968c" })));
  assert.ok(bad(call({ to: ETH_USD_FEED, data: "0x12345678" })));
  assert.ok(bad(call({ to: USDG, data: "0xa9059cbb" })), "no USDG transfer");
  assert.ok(bad(call({ to: `0x${"b".repeat(40)}`, data: "0x" })));
  assert.ok(bad({ method: "eth_sendRawTransaction", params: ["0x"] }));
  assert.ok(bad({ method: "eth_getLogs", params: [{}] }));
  assert.ok(bad({ method: "toString" }));
  assert.ok(bad(call({ to: C, data: "0x", gas: "0xffffff" })));
  assert.ok(bad(call({ to: C, data: "0x" }, "eth_call", { [C]: {} })));
  assert.ok(bad(call({ to: C, data: `0x${"00".repeat(2000)}` })));
  assert.ok(bad({ method: "eth_getBlockByNumber", params: ["latest", true] }));
  assert.ok(bad([]) && bad(Array.from({ length: 13 }, () => ({ method: "eth_chainId" }))) && bad(null as unknown as Call));
  assert.ok(bad(call({ to: C, data: "0x" }), { credits: "" }), "no contract, nothing to read");
});

test("nothing without a target is estimated, a contract creation included", () => {
  assert.ok(bad({ method: "eth_estimateGas", params: [{ from: C, data: "0x6001aa" }, "latest"] }));
});

test("over budget or malformed never reaches the chain", async () => {
  let asked = 0;
  const d: RelayDeps = { charge: async () => "wait", one: async () => (asked++, { result: "0x1" }), many: async () => (asked++, []) };
  assert.equal((await runRelay(call({ to: C, data: "0x" }), d, R)).status, 429);
  assert.equal((await runRelay({ method: "x" }, d, R)).status, 400);
  assert.equal(asked, 0);
  assert.equal((await runRelay(call({ to: C, data: "0x" }), { ...d, charge: async () => null }, R)).status, 200);
});

test("the provider's list is cleaned before it is shown", () => {
  const m = (o: object) => ({ id: "a", name: "A", endpoints: ["/v1/chat/completions"], pricing: { inputTokenPricePer1M: 1, outputTokenPricePer1M: 2 }, ...o });
  const rows = parseModels({ data: [m({}), m({ endpoints: ["/v1/embeddings"] }), m({ pricing: {} }), m({ name: "B\u202e<b>", hugging_face_id: "javascript:alert(1)" })] });
  assert.equal(rows.length, 2);
  assert.equal(rows[1].name, "B<b>");
  assert.equal(rows[1].weights, null);
  assert.deepEqual(parseModels(null), []);
});
