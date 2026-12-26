import { missingList } from "@/lib/server/booking";
import { NextResponse } from "next/server";
import { creditsLive } from "@/config/contracts";
import { FREE } from "@/config/limits";
import { allow, clientIp, tooMany } from "@/lib/guard";
import { aggregateKey } from "@/lib/netkey";
import { dayOf, keys } from "@/lib/server/chat";
import { freeLeft, readLedger } from "@/lib/server/ledger";
import { chatOpen, payOpen } from "@/lib/server/open";
import { sessionAddress, visitorId } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";
const say = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "cache-control": "no-store" } });

/* GET /api/credits: free messages left today and, signed in, what the wallet has, used and signed for. */
export async function GET(request: Request) {
  const store = getStore();
  const base = { chatOpen: chatOpen(), payOpen: await payOpen(), signInOpen: Boolean(store), creditsLive, freePerDay: FREE.perVisitor };
  if (!store) return say({ ...base, freeLeft: 0, address: null, ledgers: null, last: null, missing: [] });
  const ip = clientIp(request);
  if (!(await allow(store, "credits", [ip], 60, 60, { aggregate: true }))) return tooMany();
  try {
    const [free, address] = await Promise.all([Promise.all([ip, aggregateKey(ip) ?? ip].map((k) => visitorId(store, dayOf(Date.now()), k))).then(([v, block]) => freeLeft(store, [v], block)), sessionAddress(store, request.headers)]);
    if (!address) return say({ ...base, freeLeft: free, address: null, ledgers: null, last: null, missing: [] });
    const [eth, usdg, last, missing] = await Promise.all([readLedger(store, address, "eth"), readLedger(store, address, "usdg"), store.get(keys.last(address)), missingList(store, address, Date.now())]);
    return say({ ...base, freeLeft: free, address, ledgers: eth && usdg ? { eth, usdg } : null, last: last ? JSON.parse(last) : null, missing });
  } catch {
    return say({ error: "Your credit could not be read. Try again in a moment." }, 503);
  }
}
