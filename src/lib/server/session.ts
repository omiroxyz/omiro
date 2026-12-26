import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { getAddress, hashMessage, parseAbi, encodeFunctionData, recoverAddress, toHex, type Hex } from "viem";
import { BRAND, isAddress } from "@/config/brand";
import { rpc } from "@/lib/feeds/rpc";
import { trustsProxyHeaders } from "@/lib/netkey";
import type { Store } from "@/lib/server/store";
import { signInMessage } from "@/lib/signin";

/*
 * Sign-in with a wallet: the visitor signs a short text (EIP-4361) with a one-time number from this server and gets a random session
 * cookie. The store keeps only the hash of that cookie next to the address, so a copy of the store cannot be used to sign in.
 */

export const COOKIE = "om_session";
export const SESSION_SEC = 7 * 86_400;
const NONCE_SEC = 600;
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

/** A one-time number, and the time to write into the signed text, so a wrong clock on the visitor's side does no harm. */
export async function newNonce(store: Store): Promise<{ nonce: string; issuedAt: string }> {
  const nonce = randomBytes(16).toString("hex");
  await store.setEx(`nonce:${nonce}`, "1", NONCE_SEC);
  return { nonce, issuedAt: new Date().toISOString() };
}

const ERC1271 = parseAbi(["function isValidSignature(bytes32, bytes) view returns (bytes4)"]);

const ORDER = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

/**
 * The signature in the one form the credits contract takes (65 bytes, low s, v 27 or 28), when the key of `address` itself made it;
 * otherwise null. Wallets also write v as 0 or 1, the higher s, or the 64-byte form of ERC-2098: the same signature, which the contract
 * would refuse as written. Only the returned form may be kept. Nobody is asked, so nobody can answer differently later.
 */
export async function plainSignature(address: string, digest: Hex, signature: Hex): Promise<Hex | null> {
  if (!/^0x(?:[0-9a-fA-F]{128}|[0-9a-fA-F]{130})$/.test(signature)) return null;
  const r = BigInt(signature.slice(0, 66));
  let s = BigInt(`0x${signature.slice(66, 130)}`);
  let v: number;
  if (signature.length === 130) {
    v = 27 + Number(s >> 255n);
    s &= (1n << 255n) - 1n;
  } else {
    v = parseInt(signature.slice(130), 16);
    if (v < 27) v += 27;
  }
  if ((v !== 27 && v !== 28) || r === 0n || r >= ORDER || s === 0n || s >= ORDER) return null;
  if (s > ORDER / 2n) {
    s = ORDER - s;
    v = 55 - v;
  }
  const plain = `${toHex(r, { size: 32 })}${toHex(s, { size: 32 }).slice(2)}${v.toString(16)}` as Hex;
  try {
    return (await recoverAddress({ hash: digest, signature: plain })).toLowerCase() === address.toLowerCase() ? plain : null;
  } catch {
    return null;
  }
}

/** For signing in only, where money does not depend on it: a plain key first, then a contract wallet asked on chain. */
export async function signedBy(address: string, digest: Hex, signature: Hex): Promise<boolean> {
  if (await plainSignature(address, digest, signature)) return true;
  try {
    const out = await rpc<string>("eth_call", [{ to: address, data: encodeFunctionData({ abi: ERC1271, functionName: "isValidSignature", args: [digest, signature] }) }, "latest"]);
    return typeof out === "string" && out.toLowerCase().startsWith("0x1626ba7e") && out.length === 66;
  } catch {
    return false;
  }
}

export const isSignature = (v: unknown): v is Hex => typeof v === "string" && /^0x(?:[0-9a-fA-F]{2}){64,2000}$/.test(v);

/** Checks the signed text and opens a session. Returns the cookie value, or null. The one-time number is used up either way. */
export async function signIn(store: Store, input: { address?: unknown; nonce?: unknown; issuedAt?: unknown; signature?: unknown }, host: string): Promise<string | null> {
  const { address, nonce, issuedAt, signature } = input;
  if (!isAddress(address) || typeof nonce !== "string" || !/^[0-9a-f]{32}$/.test(nonce) || !isSignature(signature)) return null;
  if (typeof issuedAt !== "string" || new Date(issuedAt).toString() === "Invalid Date" || new Date(issuedAt).toISOString() !== issuedAt) return null;
  if (!ownHost(host) || Math.abs(Date.now() - Date.parse(issuedAt)) > NONCE_SEC * 1000) return null;
  if ((await store.take(`nonce:${nonce}`)) === null) return null;
  const text = signInMessage({ host, address: getAddress(address), nonce, issuedAt });
  if (!(await signedBy(address, hashMessage(text), signature))) return null;
  const token = randomBytes(32).toString("hex");
  await store.setEx(`session:${sha(token)}`, address.toLowerCase(), SESSION_SEC);
  return token;
}

const cookieOf = (headers: Headers) => (headers.get("cookie") ?? "").match(/(?:^|;\s*)om_session=([0-9a-f]{64})(?:;|$)/)?.[1] ?? null;

export async function sessionAddress(store: Store | null, headers: Headers): Promise<`0x${string}` | null> {
  const token = cookieOf(headers);
  if (!store || !token) return null;
  const a = await store.get(`session:${sha(token)}`);
  return isAddress(a) ? a : null;
}

export async function signOut(store: Store | null, headers: Headers): Promise<void> {
  const token = cookieOf(headers);
  if (store && token) await store.del(`session:${sha(token)}`);
}

const LOCAL = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
export const cookieHeader = (value: string, host: string, maxAge = SESSION_SEC) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${LOCAL.test(host) ? "" : "; Secure"}`;

/** The name this site goes by. A copy of it elsewhere has another one, whatever Host and Origin it sends. Local names count only on a machine that is not behind our proxy. */
export const ownHost = (host: string) => host === BRAND.domain || (LOCAL.test(host) && !trustsProxyHeaders());

/** Writes are accepted only from this site's own pages: the Origin header (set by the browser, not by the page) must name this host. */
export function sameOrigin(headers: Headers): boolean {
  const origin = headers.get("origin");
  const host = headers.get("host");
  if (!origin || !host || !ownHost(host)) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** A name for a visitor without a wallet that lasts one day: a hash of the network address and a random value thrown away with the day. */
export async function visitorId(store: Store, day: string, networkKey: string): Promise<string> {
  const key = `day-salt:${day}`;
  let salt = await store.get(key);
  if (!salt) {
    await store.setNx(key, randomBytes(16).toString("hex"), 2 * 86_400);
    salt = await store.get(key);
  }
  if (!salt) throw new Error("store");
  return sha(`${salt}:${networkKey}`).slice(0, 32);
}
