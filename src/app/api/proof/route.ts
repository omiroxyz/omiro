import { BRAND, CHAIN } from "@/config/brand";
import { CREDITS, DEPLOYED, ETH_USD_FEED, RULES, USDG, creditsLive } from "@/config/contracts";
import { DAY_BUDGET_MICRO, FREE, LOST, MARKUP_BPS, MODEL, PAID_DAY_MICRO, PROVIDER, RESERVE_MICRO, ROUTER_REPO, RUNNING } from "@/config/limits";
import artifact from "@/lib/contracts/artifacts.json";
import { LOSS, NOT_TESTED, PAGE_CODE, POWERS, STATUS_LINE, TESTED } from "@/lib/copy";
import { allowPublic, tooMany } from "@/lib/guard";
import { chatOpen } from "@/lib/server/open";
import { MISSING_CHARGE_MICRO } from "@/lib/enclave/meter";
import { ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/* GET /api/proof: what the site claims, with the address, number or source behind it. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "proof", 30, 400))) return tooMany();
  return ok({
    project: BRAND.name,
    status: STATUS_LINE,
    chatOpen: chatOpen(),
    chain: { name: CHAIN.name, id: CHAIN.id },
    credits: { address: creditsLive ? CREDITS : null, transaction: DEPLOYED.tx || null, creationCodeSha256: artifact.OmiroCredits.sha256, usdg: USDG, ethUsdFeed: ETH_USD_FEED, rules: RULES },
    enclave: { acceptedCode: ROUTER_REPO, model: MODEL.id, runBy: `${PROVIDER.name}, an independent company; not a partnership`, checkedBy: "the visitor's browser", check: `${BRAND.url}/verify` },
    price: { listInUsdPerMillion: MODEL.inUsd, listOutUsdPerMillion: MODEL.outUsd, markupBps: MARKUP_BPS, free: FREE, dailyBudgetMicroUsd: DAY_BUDGET_MICRO, dailyPaidMicroUsd: PAID_DAY_MICRO, dailyLostFreeMicroUsd: LOST.freePotMicro, dailyLostPaidMicroUsd: LOST.paidPotMicro, chargeWithoutReportMicroUsd: MISSING_CHARGE_MICRO, reservePerMessageMicroUsd: RESERVE_MICRO, runningAtOnce: RUNNING },
    limitOfTheClaim: PAGE_CODE,
    powers: POWERS,
    waysToLoseMoney: LOSS,
    tested: TESTED,
    notTested: NOT_TESTED,
  }, 60);
}
