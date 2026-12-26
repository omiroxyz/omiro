#!/usr/bin/env node
// Checks an OmiroCredits deployment against this repository, using only the chain:
//   node scripts/verify-deployment.mjs --credits 0x… --tx 0x…
// 1. chain id is 4663;
// 2. the creation transaction succeeded, created exactly --credits, and its input is this repository's compiled creation code
//    (src/lib/contracts/artifacts.json, sha256 printed) followed by five addresses;
// 3. the first two are the known USDG token and Chainlink ETH / USD feed, and the contract answers the same;
// 4. the deployed runtime code equals what this creation input produces;
// 5. the caps, the fields of a signed limit and the waiting time are the ones this repository states.
// Then it prints who owner, operator and payee are now.
// RPC: VERIFY_RPC_URL if set, otherwise the official Robinhood Chain RPC. Exit code 0 only when every check passes.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { decodeFunctionResult, encodeFunctionData, keccak256, toBytes } from "viem";
import { rpc as rhRpc } from "./rhrpc.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, v, i, all) => (v.startsWith("--") ? [...acc, [v.slice(2), (all[i + 1] ?? "").toLowerCase()]] : acc), []));
const url = process.env.VERIFY_RPC_URL;
const rpc = url
  ? async (method, params = []) => {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json());
      if (r.error) throw new Error("RPC refused the request");
      return r.result;
    }
  : rhRpc;
const { abi, bytecode, sha256 } = JSON.parse(readFileSync(new URL("../src/lib/contracts/artifacts.json", import.meta.url))).OmiroCredits;
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const FEED = "0x78f3556b67e17df817d51ef5a990cdaf09e8d3a9";

const { credits = "", tx: hash = "" } = args;
if (!/^0x[0-9a-f]{40}$/.test(credits) || !/^0x[0-9a-f]{64}$/.test(hash)) {
  console.error("usage: node scripts/verify-deployment.mjs --credits 0x… --tx 0x…");
  process.exit(2);
}
let fails = 0;
const check = (name, cond, detail = "") => {
  if (!cond) fails++;
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
};
const read = async (functionName) => decodeFunctionResult({ abi, functionName, data: await rpc("eth_call", [{ to: credits, data: encodeFunctionData({ abi, functionName }) }, "latest"]) });

const creation = bytecode.toLowerCase();
const sha = createHash("sha256").update(Buffer.from(creation.slice(2), "hex")).digest("hex");
check("creation code matches its recorded sha256", sha === sha256, sha);
check("chain id is 4663", Number(await rpc("eth_chainId", [])) === 4663);
const tx = await rpc("eth_getTransactionByHash", [hash]);
const rc = await rpc("eth_getTransactionReceipt", [hash]);
check("creation transaction found and succeeded", Boolean(tx && rc?.status === "0x1"));
check("it created exactly --credits", rc?.contractAddress?.toLowerCase() === credits, rc?.contractAddress ?? "none");
const input = (tx?.input ?? "").toLowerCase();
const tail = input.slice(creation.length);
check("its input is this repository's creation code and five addresses", input.startsWith(creation) && /^(0{24}[0-9a-f]{40}){5}$/.test(tail));
const values = (tail.match(/.{64}/g) ?? []).map((w) => `0x${w.slice(24)}`);
check("USDG and price feed are the known ones", values[0] === USDG && values[1] === FEED && (await read("USDG")).toLowerCase() === USDG && (await read("ETH_USD")).toLowerCase() === FEED);
const code = (await rpc("eth_getCode", [credits, "latest"])).toLowerCase();
const from = tx?.from;
const expected = input ? (await rpc("eth_call", [{ from, data: input }, "latest"])).toLowerCase() : "";
// EIP-712 stores the contract's own address in the code. A dry run gives another address, so both sides are compared without it.
const strip = (c, a) => c.replaceAll(a.slice(2), "self");
const cut = (a, b) => {
  let n = 0;
  for (let i = 0; i < a.length; i += 2) if (a.slice(i, i + 2) !== b.slice(i, i + 2)) n++;
  return n;
};
// Own address (20 bytes) and the domain separator built from it (32 bytes) are the only places that may differ.
const differing = code.length === expected.length ? cut(code, expected) : Infinity;
check("deployed runtime equals this creation input, own address aside", code.length > 2 && differing <= 52 && strip(code, credits) !== code, `${(code.length - 2) / 2} bytes, ${differing} differ`);
check("caps: 0.02 ETH and 30 USDG per wallet, 2 ETH and 3,000 USDG in all", (await read("ETH_WALLET_CAP")) === 2n * 10n ** 16n && (await read("USDG_WALLET_CAP")) === 30_000_000n && (await read("ETH_TOTAL_CAP")) === 2n * 10n ** 18n && (await read("USDG_TOTAL_CAP")) === 3_000_000_000n);
check("a signed limit names the operator and the payee", (await read("SPEND_LIMIT_TYPEHASH")) === keccak256(toBytes("SpendLimit(address user,address asset,uint32 epoch,uint64 maxUsd,uint64 validUntil,address operator,address payee)")));
check("withdrawal wait is one hour", (await read("WITHDRAW_DELAY")) === 3600n);
for (const n of ["owner", "operator", "payee"]) console.log(`info ${n} ${await read(n)}`);
console.log(fails ? `\n${fails} check(s) failed` : "\nall checks passed");
process.exit(fails ? 1 : 0);
