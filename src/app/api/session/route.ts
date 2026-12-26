import { NextResponse } from "next/server";
import { allow, badBody, clientIp, readJson, tooMany } from "@/lib/guard";
import { cookieHeader, newNonce, sameOrigin, sessionAddress, signIn, signOut } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
const say = (value: unknown, status = 200, headers: Record<string, string> = {}) => NextResponse.json(value, { status, headers: { "cache-control": "no-store", ...headers } });
const CLOSED = "Sign-in is not configured on this site yet.";

/* GET: who is signed in, and a one-time number to sign with ?nonce=1. POST: sign in. DELETE: sign out. */
export async function GET(request: Request) {
  const store = getStore();
  if (!store) return say({ address: null, open: false });
  if (!(await allow(store, "session", [clientIp(request)], 60, 60, { aggregate: true }))) return tooMany();
  try {
    if (new URL(request.url).searchParams.get("nonce")) return say(await newNonce(store));
    return say({ address: await sessionAddress(store, request.headers), open: true });
  } catch {
    return say({ error: "The sign-in store did not answer." }, 503);
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request.headers)) return say({ error: "Sign in from this site's own page." }, 403);
  const store = getStore();
  if (!store) return say({ error: CLOSED }, 503);
  if (!(await allow(store, "signin", [clientIp(request)], 10, 60, { aggregate: true }))) return tooMany();
  const body = await readJson<Record<string, unknown>>(request, 8_192);
  if (!body) return badBody();
  const host = request.headers.get("host") ?? "";
  try {
    const token = await signIn(store, body, host);
    if (!token) return say({ error: "The signature does not fit this sign-in. Try again." }, 401);
    return say({ address: String(body.address).toLowerCase() }, 200, { "set-cookie": cookieHeader(token, host) });
  } catch {
    return say({ error: "The sign-in store did not answer." }, 503);
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request.headers)) return say({ error: "Sign out from this site's own page." }, 403);
  await signOut(getStore(), request.headers).catch(() => undefined);
  return say({ ok: true }, 200, { "set-cookie": cookieHeader("", request.headers.get("host") ?? "", 0) });
}
