import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hashTypedData } from "viem";
import { RULES, USDG } from "@/config/contracts";
import artifact from "@/lib/contracts/artifacts.json";
import { ASSETS, CREDITS_ABI, limitForWallet, limitTypedData, parseLimit, worthMicro, type SpendLimit } from "./credits";

const source = readFileSync(new URL("../../contracts/src/OmiroCredits.sol", import.meta.url), "utf8");
const constant = (name: string) => source.match(new RegExp(`constant ${name} = ([^;]+);`))?.[1];

test("the numbers the site shows are the numbers in the contract", () => {
  assert.equal(constant("ETH_WALLET_CAP"), `${RULES.ethWalletCap} ether`);
  assert.equal(constant("USDG_WALLET_CAP"), `${RULES.usdgWalletCap}e6`);
  assert.equal(constant("ETH_TOTAL_CAP"), `${RULES.ethTotalCap} ether`);
  assert.equal(constant("USDG_TOTAL_CAP")?.replace("_", ","), `${RULES.usdgTotalCap}e6`);
  assert.equal(constant("WITHDRAW_DELAY"), `${RULES.waitSec / 3600} hours`);
  assert.equal(constant("MAX_LIMIT_LIFE"), `${RULES.maxLimitSec / 86400} days`);
  assert.equal(constant("MAX_PRICE_AGE"), `${RULES.maxPriceAgeSec / 3600} hours`);
  assert.equal(ASSETS.eth.cap, 2n * 10n ** 16n);
  assert.equal(ASSETS.usdg.cap, 30n * 10n ** 6n);
});

test("every function and error the site names exists in the compiled contract", () => {
  const sig = (x: { type: string; name?: string }) => `${x.type}:${x.name}`;
  const built = new Set((artifact.OmiroCredits.abi as { type: string; name?: string }[]).map(sig));
  for (const x of CREDITS_ABI) if (x.type === "function" || x.type === "error") assert.ok(built.has(sig(x)), sig(x));
});

const limit: SpendLimit = { user: "0x90f79bf6eb2c4f870365e785982e1f101e93b906", asset: "usdg", epoch: 2, maxUsd: 5_000_000, validUntil: 1_800_000_000, operator: `0x${"0b".repeat(20)}`, payee: `0x${"0c".repeat(20)}` };
test("the wallet signs exactly what the server checks", () => {
  const c = `0x${"c".repeat(40)}` as const;
  const shown = JSON.parse(limitForWallet(limit, c));
  assert.equal(shown.message.maxUsd, "5000000");
  assert.equal(shown.message.asset, USDG);
  assert.equal(shown.message.operator, limit.operator, "the wallet shows who may charge");
  assert.equal(shown.message.payee, limit.payee, "and who is paid");
  const type = source.match(/"SpendLimit\(([^)]*)\)"/)?.[1];
  assert.equal(shown.types.SpendLimit.map((f: { type: string; name: string }) => `${f.type} ${f.name}`).join(","), type);
  const again = hashTypedData({ domain: shown.domain, types: { SpendLimit: shown.types.SpendLimit }, primaryType: "SpendLimit", message: { ...shown.message, maxUsd: BigInt(shown.message.maxUsd), validUntil: BigInt(shown.message.validUntil) } });
  assert.equal(again, hashTypedData(limitTypedData(limit, c)));
});

test("limits from outside are read strictly", () => {
  assert.deepEqual(parseLimit({ ...limit }), limit);
  for (const bad of [null, [], { ...limit, asset: "btc" }, { ...limit, epoch: -1 }, { ...limit, maxUsd: 1.5 }, { ...limit, maxUsd: "5" }, { ...limit, user: "0x1" }, { ...limit, validUntil: 1e13 }, { ...limit, operator: undefined }, { ...limit, payee: "0x1" }]) assert.equal(parseLimit(bad), null);
});

test("worth of a balance", () => {
  assert.equal(worthMicro("eth", 10n ** 16n, 160_000_000_000n), 16_000_000);
  assert.equal(worthMicro("usdg", 1_500_000n, 0n), 1_500_000);
});
