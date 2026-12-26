import { test } from "node:test";
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { signInMessage } from "@/lib/signin";
import { testStore } from "../../../testing/store";
import { cookieHeader, newNonce, sameOrigin, sessionAddress, signIn, signOut, plainSignature, visitorId } from "./session";

process.env.ROBINHOOD_RPC_URL = "http://127.0.0.1:9"; // contract wallets are asked on chain; there is none here
const me = privateKeyToAccount(generatePrivateKey());
const host = "omiro.xyz";
const issuedAt = new Date().toISOString();
const sign = (nonce: string, h = host) => me.signMessage({ message: signInMessage({ host: h, address: me.address, nonce, issuedAt }) });

test("sign in, be recognised, sign out", async () => {
  const s = testStore();
  const { nonce } = await newNonce(s);
  const input = { address: me.address, nonce, issuedAt, signature: await sign(nonce) };
  const token = await signIn(s, input, host);
  assert.match(token ?? "", /^[0-9a-f]{64}$/);
  const h = new Headers({ cookie: `a=b; om_session=${token}` });
  assert.equal(await sessionAddress(s, h), me.address.toLowerCase());
  assert.ok(!s.dump().includes(token!), "the store holds only a hash of the cookie");
  assert.equal(await signIn(s, input, host), null, "the same signature does not work twice");
  await signOut(s, h);
  assert.equal(await sessionAddress(s, h), null);
});

test("a signature for another site, another wallet or another number is refused", async () => {
  const s = testStore();
  const { nonce: n1 } = await newNonce(s);
  assert.equal(await signIn(s, { address: me.address, nonce: n1, issuedAt, signature: await sign(n1, "evil.example") }, host), null);
  const { nonce: n2 } = await newNonce(s);
  assert.equal(await signIn(s, { address: `0x${"b".repeat(40)}`, nonce: n2, issuedAt, signature: await sign(n2) }, host), null);
  assert.equal(await signIn(s, { address: me.address, nonce: "0".repeat(32), issuedAt, signature: await sign("0".repeat(32)) }, host), null);
  for (const bad of [{}, { address: 5 }, { address: me.address, nonce: "x", issuedAt, signature: "0x" }]) assert.equal(await signIn(s, bad, host), null);
});

test("S5: a text signed for another site opens nothing here, whatever host the request names", async () => {
  const s = testStore();
  for (const h of ["evil.example", "omiro.xyz.evil.example", "omiro.xyz:8080", ""]) {
    const { nonce } = await newNonce(s);
    assert.equal(await signIn(s, { address: me.address, nonce, issuedAt, signature: await sign(nonce, h) }, h), null);
    assert.ok(!sameOrigin(new Headers({ origin: `https://${h || "x"}`, host: h })));
  }
  assert.ok(sameOrigin(new Headers({ origin: "http://localhost:7680", host: "localhost:7680" })));
  process.env.TRUST_PROXY_HEADERS = "1";
  assert.ok(!sameOrigin(new Headers({ origin: "http://localhost:7680", host: "localhost:7680" })), "behind the proxy a local name is a lie");
  delete process.env.TRUST_PROXY_HEADERS;
  const old = new Date(Date.now() - 11 * 60_000).toISOString();
  const { nonce } = await newNonce(s);
  const signature = await me.signMessage({ message: signInMessage({ host, address: me.address, nonce, issuedAt: old }) });
  assert.equal(await signIn(s, { address: me.address, nonce, issuedAt: old, signature }, host), null, "too old");
});

test("T3: a limit counts only with a signature of the wallet's own key", async () => {
  const digest = `0x${"5a".repeat(32)}` as const;
  assert.ok(await plainSignature(me.address, digest, await me.sign({ hash: digest })));
  assert.ok(!(await plainSignature(`0x${"b".repeat(40)}`, digest, await me.sign({ hash: digest }))));
  assert.ok(!(await plainSignature(me.address, digest, `0x${"00".repeat(65)}`)));
});

test("only this site's own pages may write", () => {
  const h = (o: Record<string, string>) => sameOrigin(new Headers(o));
  assert.ok(h({ origin: "https://omiro.xyz", host }));
  assert.ok(!h({ origin: "https://evil.example", host }));
  assert.ok(!h({ host }));
  assert.ok(!h({ origin: "null", host }));
  assert.match(cookieHeader("a", host), /HttpOnly; SameSite=Strict.*Secure/);
  assert.doesNotMatch(cookieHeader("a", "localhost:7680"), /Secure/);
});

test("a visitor's name changes every day and does not show the address", async () => {
  const s = testStore();
  const a = await visitorId(s, "2026-12-26", "n4:203.0.113.9");
  assert.equal(a, await visitorId(s, "2026-12-26", "n4:203.0.113.9"));
  assert.notEqual(a, await visitorId(s, "2026-12-27", "n4:203.0.113.9"));
  assert.notEqual(a, await visitorId(s, "2026-12-26", "n4:203.0.113.10"));
  assert.ok(!s.dump().includes("203.0.113"));
});
