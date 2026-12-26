import { isAddress } from "@/config/brand";

/*
 * Contracts on Robinhood Chain (4663). OmiroCredits was deployed on 26 Dec 2026. With an empty `credits` pages say "not deployed yet"
 * and every paid action stays disabled. After the deployment fill credits, block and tx here (one place).
 */
export const DEPLOYED = {
  credits: "0x71bc3a77da0dce690e78b1117ff6ab618bac63a8" as string,
  block: 146903976,
  tx: "0xc96ecd0947bd4c3138027ba5e524f48b2848dc94aa428a4a239d1d63d09dab3d" as string,
};

export const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" as const;
/** Chainlink ETH / USD, 8 decimals, 24-hour heartbeat. */
export const ETH_USD_FEED = "0x78F3556b67E17Df817D51Ef5a990cDaF09E8d3A9" as const;
/** How the contract names ETH. */
export const ETH = "0x0000000000000000000000000000000000000000" as const;

/** Contract constants, repeated for pages that render without a chain read. src/lib/credits.test.ts compares them with the source. */
export const RULES = {
  ethWalletCap: "0.02",
  usdgWalletCap: "30",
  ethTotalCap: "2",
  usdgTotalCap: "3,000",
  waitSec: 3_600,
  maxLimitSec: 2_592_000,
  maxPriceAgeSec: 90_000,
} as const;

/** Team transactions shown on /evidence once they exist. Gas is read from each receipt, never typed. */
export const EVIDENCE_TXS: { hash: string; what: string }[] = [];

/** Local end-to-end runs (RPC on 127.0.0.1) may point the site at their own deployment. Ignored with any other RPC. */
const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL ?? "");
const local = LOCAL ? (process.env.NEXT_PUBLIC_OMIRO_LOCAL_CREDITS ?? "") : "";

export const CREDITS = (isAddress(local) ? local : DEPLOYED.credits) as `0x${string}` | "";
export const creditsLive = isAddress(CREDITS);
