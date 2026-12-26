import { DISCOVERY_HOST, discoveryPath, isNonce, isRouterHost } from "@/lib/enclave/hosts";
import { allowPublic, tooMany } from "@/lib/guard";
import { listedRouters } from "@/lib/server/routers";
import { readAll, send } from "@/lib/server/enclave";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
const MAX = 2 * 1024 * 1024;

/*
 * Relay for the provider's attestation report, so the visitor's browser talks to nobody but this site. The report is signed by the
 * processor and bound to a random number the browser made up, so this relay can withhold it but not forge it.
 *   GET /api/enclave/router-attestation?nonce=…[&exclude=…]
 *   GET /api/enclave/.well-known/tinfoil-attestation?nonce=…&enclave=<router host>
 */
export async function GET(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (!(await allowPublic(getStore(), request, "attest", 30, 600))) return tooMany();
  const path = (await ctx.params).path.join("/");
  const q = new URL(request.url).searchParams;
  let host: string;
  let target: string | null;
  if (path === "router-attestation") {
    host = DISCOVERY_HOST;
    target = discoveryPath(q.get("nonce"), q.get("exclude"));
  } else if (path === ".well-known/tinfoil-attestation") {
    host = q.get("enclave") ?? "";
    target = isRouterHost(host) && (await listedRouters()).includes(host) && isNonce(q.get("nonce")) ? `/.well-known/tinfoil-attestation?nonce=${q.get("nonce")}` : null;
  } else return new Response(null, { status: 404 });
  if (!target) return Response.json({ error: "Not an address this relay asks." }, { status: 400 });
  try {
    const up = await send({ host, path: target, method: "GET", headers: { accept: "*/*" }, timeoutMs: 20_000 });
    const body = await readAll(up, MAX);
    const router = up.header("tinfoil-router-host");
    if (up.status !== 200 || !body || (router !== null && !isRouterHost(router))) return Response.json({ error: "The provider did not send a report." }, { status: 502 });
    return new Response(new Uint8Array(body), {
      headers: { "content-type": "application/octet-stream", "cache-control": "no-store", ...(router ? { "tinfoil-router-host": router } : {}) },
    });
  } catch {
    return Response.json({ error: "The provider could not be reached." }, { status: 502 });
  }
}
