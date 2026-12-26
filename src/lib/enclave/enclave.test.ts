import { test } from "node:test";
import assert from "node:assert/strict";
import { FREE, MARKUP_BPS, MAX_OUTPUT_TOKENS, MODEL, PAID_DAY_MICRO, RESERVE_MICRO, RUNNING } from "@/config/limits";
import { parseRouters } from "@/lib/server/routers";
import { discoveryPath, isRouterHost, routerFromUrl } from "./hosts";
import { chargeFor, parseUsage, usedTools, worstMicro } from "./meter";

test("only the provider's routers are ever contacted", () => {
  for (const h of ["inference.tinfoil.sh", "router-0.tinfoil.sh", "router-12.tinfoil.sh"]) assert.equal(routerFromUrl(`https://${h}`), h);
  for (const u of [
    "http://inference.tinfoil.sh", "https://inference.tinfoil.sh:8443", "https://inference.tinfoil.sh/x", "https://inference.tinfoil.sh@evil.example", "https://evil.example/inference.tinfoil.sh",
    "https://inference.tinfoil.sh.evil.example", "https://evil-inference.tinfoil.sh", "https://someone.containers.tinfoil.sh", "https://atc.tinfoil.sh", "https://router-.tinfoil.sh", "https://router-01.tinfoil.sh",
    "https://ROUTER-0.tinfoil.sh", "https://router-0.tinfoil.sh?x", "https://router-0.tinfoil.sh#", "https://127.0.0.1", "https://169.254.169.254", "https://localhost", "", null, 5, `https://${"a".repeat(200)}`, "https://router-0.tinfoil.sh\n",
  ]) assert.equal(routerFromUrl(u), null, String(u));
  assert.ok(!isRouterHost("tinfoil.sh"));
});

test("the discovery call is rebuilt from checked parts", () => {
  const n = "a".repeat(64);
  assert.equal(discoveryPath(n, null), `/router-attestation?nonce=${n}`);
  assert.equal(discoveryPath(n, "router-0.tinfoil.sh,router-1.tinfoil.sh"), `/router-attestation?nonce=${n}&exclude=router-0.tinfoil.sh,router-1.tinfoil.sh`);
  for (const [a, b] of [["zz", null], [`${n}0`, null], [n, "evil.example"], [n, "router-0.tinfoil.sh&x=1"], [n, ""], [null, null]] as const) assert.equal(discoveryPath(a, b), null);
});

test("usage reports are read strictly", () => {
  const u = parseUsage("prompt=67,completion=42,total=109,model=gpt-oss-120b,cost_usd=0.000101,web_search_calls=2");
  assert.deepEqual([u?.prompt, u?.completion, Math.round(u?.costMicro ?? 0), u?.searches], [67, 42, 101, 2]);
  assert.equal(parseUsage("prompt=1,completion=1,cost_usd=1.2e-5")?.searches, 0);
  for (const bad of [null, "", "completion=1,cost_usd=1", "prompt=-1,completion=1,cost_usd=1", "x".repeat(3000)]) assert.equal(parseUsage(bad), null, String(bad));
  const list = 1_000 * MODEL.inUsd + 500 * MODEL.outUsd;
  for (const c of ["", ",cost_usd=-1", ",cost_usd=NaN", ",cost_usd=Infinity"]) assert.equal(parseUsage(`prompt=1000,completion=500${c}`)?.costMicro, list, "no usable price: the list price counts");
  assert.equal(Math.round(parseUsage("prompt=0,completion=0,web_search_calls=2")!.costMicro), 50_400);
});

test("the reserve covers eleven full rounds, the search fee and every screening fee", () => {
  const round = (MODEL.contextTokens - MAX_OUTPUT_TOKENS) * MODEL.inUsd + MAX_OUTPUT_TOKENS * MODEL.outUsd;
  assert.equal(RESERVE_MICRO, Math.ceil(11 * round + 50_000 + 10 * 256 * 200));
  assert.ok(RESERVE_MICRO <= FREE.dayBudgetMicro && RUNNING.free >= 1, "otherwise no free message could ever start");
  assert.ok(RUNNING.free * RESERVE_MICRO <= FREE.dayBudgetMicro && RUNNING.paid * RESERVE_MICRO <= PAID_DAY_MICRO);
  assert.ok(usedTools({ prompt: 1, completion: 1, costMicro: 1, model: "", searches: 1 }, 1_000));
  assert.ok(!usedTools({ prompt: 1_000, completion: 2_048, costMicro: 1_000 * MODEL.inUsd + 2_048 * MODEL.outUsd, model: "", searches: 0 }, 1_000));
});

test("the list of routers is read strictly", () => {
  assert.deepEqual(parseRouters('["router-0.tinfoil.sh","inference.tinfoil.sh","evil.example",5]'), ["router-0.tinfoil.sh", "inference.tinfoil.sh"]);
  for (const bad of ["", "{}", "[]", '["evil.example"]', "null"]) assert.equal(parseRouters(bad), null);
});

test("a charge is the reported cost plus the markup, rounded up once, never above what is left", () => {
  const u = parseUsage("prompt=1000,completion=500,cost_usd=0.001325")!;
  assert.equal(chargeFor(u, 1e9), Math.ceil(1325 * (1 + MARKUP_BPS / 10_000)));
  assert.equal(chargeFor(u, 7), 7);
  assert.equal(chargeFor(u, -5), 0);
  assert.equal(chargeFor(parseUsage("prompt=1,completion=0,cost_usd=0")!, 10), 1);
  assert.ok(worstMicro(1_000) >= 1_000 * MODEL.inUsd + MAX_OUTPUT_TOKENS * MODEL.outUsd);
});
