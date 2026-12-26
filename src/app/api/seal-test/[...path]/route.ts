import { routerFromUrl } from "@/lib/enclave/hosts";
import { allowPublic } from "@/lib/guard";
import { listedRouters } from "@/lib/server/routers";
import { readAll, send } from "@/lib/server/enclave";
import { readBytes, refuse } from "@/lib/server/sealed-body";
import { sameOrigin } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/*
 * The seal test of the home page and /verify: a sealed message to the enclave WITHOUT an API key. The enclave opens it, refuses it
 * for the missing key, and seals that refusal. So the browser can watch sealing and opening work without costing anyone anything.
 */
export async function POST(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if ((await ctx.params).path.join("/") !== "v1/chat/completions" || !sameOrigin(request.headers)) return refuse(404, "not_found", "There is nothing here.");
  if (!(await allowPublic(getStore(), request, "seal", 10, 120))) return refuse(429, "slow_down", "Too many tests from your network. Wait a minute.");
  const host = routerFromUrl(request.headers.get("x-tinfoil-enclave-url"));
  const key = request.headers.get("ehbp-encapsulated-key") ?? "";
  const body = await readBytes(request, 2_048).catch(() => null);
  if (!host || !(await listedRouters()).includes(host) || !/^(?:[0-9a-f]{64}|[0-9a-f]{2240})$/.test(key) || !body?.byteLength) return refuse(400, "bad_request", "This is not a sealed test message.");
  try {
    const up = await send({ host, path: "/v1/chat/completions", method: "POST", headers: { "content-type": "application/json", "ehbp-encapsulated-key": key }, body, timeoutMs: 20_000 });
    const answer = await readAll(up, 16_384);
    const nonce = up.header("ehbp-response-nonce");
    if (!answer || !nonce) return refuse(502, "no_seal", "The enclave did not send a sealed answer.");
    // The sealed refusal is what this test is for, so it is a success here. The enclave's own status travels beside it.
    return new Response(new Uint8Array(answer), { status: 200, headers: { "x-omiro-enclave-status": String(up.status), "content-type": "application/json", "ehbp-response-nonce": nonce, "cache-control": "no-store" } });
  } catch {
    return refuse(502, "unreachable", "The enclave could not be reached.");
  }
}
