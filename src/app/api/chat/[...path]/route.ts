import { after } from "next/server";
import { MAX_SEALED_BYTES } from "@/config/limits";
import { isAsset } from "@/lib/credits";
import { allow, clientIp } from "@/lib/guard";
import { aggregateKey } from "@/lib/netkey";
import { dayOf, isRefusal, runChat, type Payer } from "@/lib/server/chat";
import { chatDeps } from "@/lib/server/ledger";
import { readBytes, refuse } from "@/lib/server/sealed-body";
import { sameOrigin, sessionAddress, visitorId } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/* POST /api/chat/v1/chat/completions: one sealed message. `x-omiro-pay` says who pays: free, eth or usdg. */
export async function POST(request: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if ((await ctx.params).path.join("/") !== "v1/chat/completions") return refuse(404, "not_found", "There is nothing here.");
  if (!sameOrigin(request.headers)) return refuse(403, "origin", "Messages are only taken from this site's own pages.");
  const store = getStore();
  const ip = clientIp(request);
  if (!(await allow(store, "chat", [ip], 20, 60, { aggregate: true }))) return refuse(429, "slow_down", "Too many messages. Wait a minute.");
  const body = await readBytes(request, MAX_SEALED_BYTES).catch(() => undefined);
  if (body === undefined) return refuse(400, "cut_off", "The message did not arrive in full.");
  if (body === null) return refuse(413, "too_long", "The conversation is too long for one message. Start a new one.");

  let payer: Payer;
  try {
    const pay = request.headers.get("x-omiro-pay");
    if (isAsset(pay)) {
      const address = await sessionAddress(store, request.headers);
      if (!address) return refuse(401, "sign_in", "Sign in with your wallet to use your credit.");
      payer = { kind: "paid", address, asset: pay };
    } else payer = store ? { kind: "free", visitor: [await visitorId(store, dayOf(Date.now()), ip)], block: await visitorId(store, dayOf(Date.now()), aggregateKey(ip) ?? ip), before: await visitorId(store, dayOf(Date.now() - 86_400_000), ip) } : { kind: "free", visitor: ["none"] };
  } catch {
    return refuse(503, "unavailable", "The site could not check your credit or your free messages, so nothing was sent.");
  }
  const work = runChat({ headers: request.headers, body, payer }, chatDeps());
  // A server that is told to stop waits for this: the booking goes on after a 504, and after the visitor closed the page.
  after(work.then((r) => r.done));
  const out = await work;
  if (isRefusal(out)) return refuse(out.status, out.code, out.error);
  return new Response(out.body, { status: out.status, headers: out.headers });
}
