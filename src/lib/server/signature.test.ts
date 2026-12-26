import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { oddSignatures } from "../../../testing/signatures";
import { contractAccepts } from "./ledger";
import { plainSignature } from "./session";

/* N1: what the server stores is what the contract accepts. The contract's half reads the same file: contracts/test/Signatures.t.sol. */
const FILE = new URL("../../../contracts/test/signatures.json", import.meta.url);

test("N1: odd signatures are stored in the contract's own form or not at all", async () => {
  const list = await oddSignatures();
  const stored = await Promise.all(list.map((c) => plainSignature(c.user, c.digest, c.raw)));
  const ordinary = new Map(list.filter((c) => c.name.endsWith("ordinary")).map((c) => [c.maxUsd, c.raw]));
  for (const [i, c] of list.entries()) assert.ok(stored[i] === null || stored[i] === ordinary.get(c.maxUsd), `${c.name} is stored as ${stored[i]}`);
  const good = list.filter((_, i) => stored[i]).map((c) => c.name.slice(5));
  assert.deepEqual([...new Set(good)], ["ordinary", "v as 0 or 1", "high s with the matching v", "high s with the matching v as 0 or 1", "64-byte form"]);
  assert.equal(good.length, 10);
  const json = `${JSON.stringify({ user: list[0].user, names: list.map((c) => c.name), maxUsd: list.map((c) => c.maxUsd), raw: list.map((c) => c.raw), stored: stored.map((s) => s ?? "0x") }, null, 1)}\n`;
  if (process.env.WRITE_SIGNATURES) writeFileSync(FILE, json);
  assert.equal(readFileSync(FILE, "utf8"), json, "the contract's test reads the same list");
});

test("N1: the contract has the last word before a limit is stored", async () => {
  const pair = { operator: `0x${"0b".repeat(20)}`, payee: `0x${"0c".repeat(20)}` } as const;
  const saved = { limit: { user: `0x${"1".repeat(40)}`, asset: "usdg", epoch: 0, maxUsd: 5_000_000, validUntil: 1, ...pair }, signature: "0x11" } as const;
  let seen: unknown[] = [];
  const call = (f: () => Promise<string>) => async (...a: unknown[]) => ((seen = a), f());
  assert.equal(await contractAccepts(saved, 7, call(async () => "0x")), true);
  assert.equal((seen[1] as [{ from: string }])[0].from, pair.operator, "asked as the operator, at the newest block");
  assert.equal((seen[1] as unknown[])[1], "latest");
  assert.equal(await contractAccepts(saved, 7, call(() => Promise.reject(Object.assign(new Error("x"), { revert: true })))), false);
  await assert.rejects(contractAccepts(saved, 7, call(() => Promise.reject(new Error("no node")))), "no answer is not a yes");
  await assert.rejects(contractAccepts(saved, 7, call(async () => null as never)));
});
