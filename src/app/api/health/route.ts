import { CHAIN } from "@/config/brand";
import { creditsLive } from "@/config/contracts";
import { allowPublic, tooMany } from "@/lib/guard";
import { rpcBatch } from "@/lib/feeds/rpc";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { paidKey } from "@/lib/server/ledger";
import { chatOpen } from "@/lib/server/open";
import { chargingReady, operatorWallet } from "@/lib/server/operator";
import { keys } from "@/lib/server/keys";
import { ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/* GET /api/health: the server answers, plus the chain id and newest block it can read, which parts are configured, whether the provider refused us in the last minutes, and whether the operator wallet holds too much. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "health", 60, 600))) return tooMany();
  let p: { chainId: number | null; latestBlock: number | null } = { chainId: null, latestBlock: null };
  const hit = await cacheGet("health");
  if (hit) p = JSON.parse(hit);
  else {
    try {
      const [id, block] = await rpcBatch<string>([{ method: "eth_chainId", params: [] }, { method: "eth_blockNumber", params: [] }]);
      p = { chainId: id ? Number(id) : null, latestBlock: block ? Number(block) : null };
      await cacheSet("health", JSON.stringify(p), 15);
    } catch {
      // the chain did not answer: reported as null
    }
  }
  const store = getStore();
  const [freePause, paidPause, dearer, freeNo, paidNo] = store ? await store.mget([keys.pause("free"), keys.pause("paid"), keys.dearer, keys.refused("free"), keys.refused("paid")]).catch(() => []) : [];
  const operator = await operatorWallet().catch(() => null);
  const charging = await chargingReady().catch(() => false);
  const configured = { chatKey: Boolean(process.env.TINFOIL_API_KEY), freeChatKey: Boolean(process.env.TINFOIL_API_KEY_FREE), store: Boolean(getStore()), operator: /^0x[0-9a-fA-F]{64}$/.test(process.env.OMIRO_OPERATOR_KEY ?? ""), contract: creditsLive };
  return ok({ ok: true, chainReachable: p.chainId === CHAIN.id, ...p, configured, chatOpen: chatOpen(), chargingReady: charging, paidOpen: paidKey() && charging && !paidPause, providerPaused: { free: Boolean(freePause), paid: Boolean(paidPause) }, providerRefusedLast: { free: freeNo ? JSON.parse(freeNo) : null, paid: paidNo ? JSON.parse(paidNo) : null }, providerAboveListPrice: Boolean(dearer), operatorWallet: operator, commit: process.env.SOURCE_COMMIT || process.env.NEXT_PUBLIC_COMMIT || null }, 5);
}
