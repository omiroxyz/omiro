#!/usr/bin/env node
// Checks the enclave OMIRO sends messages to, from outside the website: node scripts/check-enclave.mjs
// Asks the provider directly for a fresh report, verifies it with the open-source verifier, and then expects four changed reports to be
// refused. No key, no account. Exit code 0 only when the real report passes and every changed one is refused.
import { randomBytes } from "node:crypto";
import { Verifier, VerificationError } from "@tinfoilsh/verifier";

const REPO = "tinfoilsh/confidential-model-router";
const LAYERS = ["envelope", "provenance", "quote", "policy"];
const nonce = randomBytes(32);
const res = await fetch(`https://atc.tinfoil.sh/router-attestation?nonce=${nonce.toString("hex")}`);
const host = res.headers.get("tinfoil-router-host");
if (!res.ok || !host) {
  console.error(`no report (HTTP ${res.status})`);
  process.exit(1);
}
const doc = new Uint8Array(await res.arrayBuffer());
console.log(`report of ${host}, ${doc.byteLength} bytes`);
const verifier = await Verifier.create();
const run = async (document, n, repo) => {
  try {
    const r = await verifier.verifyV3(document, n, { repo });
    return { ok: LAYERS.every((l) => r.steps.some((s) => s.layer === l && s.status === "passed")), facts: r.toJSON().verified_facts };
  } catch (e) {
    if (!(e instanceof VerificationError)) throw e;
    return { ok: false, layer: e.layer, why: e.message };
  }
};
const edit = (f) => {
  const j = JSON.parse(new TextDecoder().decode(doc));
  f(j);
  return new TextEncoder().encode(JSON.stringify(j));
};
const flippedReport = edit((j) => {
  const raw = Buffer.from(j.cpu_evidence.report_base64, "base64");
  raw[0x90] ^= 1;
  j.cpu_evidence.report_base64 = raw.toString("base64");
});
const otherKey = edit((j) => {
  const m = JSON.parse(Buffer.from(j.crypto_material, "base64").toString());
  const k = m.items.find((i) => i.id === "hpke");
  k.data = (k.data[0] === "0" ? "1" : "0") + k.data.slice(1);
  j.crypto_material = Buffer.from(JSON.stringify(m)).toString("base64");
});
let bad = 0;
const say = (name, pass, text) => {
  if (!pass) bad++;
  console.log(`${pass ? "PASS" : "FAIL"} ${name}  (${text})`);
};
const real = await run(doc, nonce, REPO);
say("the real report is accepted", real.ok, real.ok ? `${real.facts.code_tag}, ${real.facts.enclave_measurement?.platform}, key ${real.facts.crypto_material.find((i) => i.id === "hpke").data.slice(0, 16)}…` : real.why);
for (const [name, d, n, repo] of [["one changed bit", flippedReport, nonce, REPO], ["another sealing key", otherKey, nonce, REPO], ["an old report", doc, randomBytes(32), REPO], ["another repository", doc, nonce, `${REPO}-other`]]) {
  const r = await run(d, n, repo);
  say(`${name} is refused`, !r.ok, r.ok ? "accepted" : r.layer);
}
process.exit(bad ? 1 : 0);
