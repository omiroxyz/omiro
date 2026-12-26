import { MARKUP_BPS, MAX_OUTPUT_TOKENS, MISSING_REPORT_MICRO, MODEL, RESERVE_MICRO, TOOLS } from "@/config/limits";

/*
 * Counting what a message cost. The body is sealed, so the numbers come from the provider's usage report, a header or trailer next to
 * it. All sums are whole millionths of a US dollar ("micro"), rounded up once per message.
 */

export type Usage = { prompt: number; completion: number; costMicro: number; model: string; searches: number };

/** "prompt=67,completion=42,total=109,model=x,cost_usd=0.000042" -> numbers, or null when there is no usable token count. Without a cost the list price counts. */
export function parseUsage(value: unknown): Usage | null {
  if (typeof value !== "string" || value.length > 2_000) return null;
  const map = new Map<string, string>();
  for (const part of value.split(",")) {
    const at = part.indexOf("=");
    if (at > 0) map.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  const int = (k: string) => (/^\d{1,9}$/.test(map.get(k) ?? "") ? Number(map.get(k)) : null);
  const prompt = int("prompt");
  const completion = int("completion");
  const cost = map.get("cost_usd") ?? "";
  if (prompt === null || completion === null) return null;
  const searches = int("web_search_calls") ?? 0;
  const listed = prompt * MODEL.inUsd + completion * MODEL.outUsd + (searches ? (TOOLS.searchUsd + searches * TOOLS.screenUsd) * 1e6 : 0);
  const costMicro = /^\d{1,4}(\.\d{1,18})?(e-\d{1,2})?$/i.test(cost) ? Number(cost) * 1e6 : listed;
  return { prompt, completion, costMicro, model: (map.get("model") ?? "").slice(0, 80), searches };
}

const up = (n: number) => Math.ceil(n - 1e-9);

/** Most a message of this sealed size can cost without tools: one token per byte, a full-length answer, and room for the chat frame. */
export const worstMicro = (sealedBytes: number) => up((sealedBytes + 500) * MODEL.inUsd + MAX_OUTPUT_TOKENS * MODEL.outUsd);

export const withMarkup = (micro: number) => up((micro * (10_000 + MARKUP_BPS)) / 10_000);

/** What must be left in the credit and in the signed limit before a paid message starts. Only the real cost is taken. */
export const PAID_RESERVE_MICRO = withMarkup(RESERVE_MICRO);
/** The same as a price, rounded up to a cent. */
export const PAID_RESERVE_USD = `$${(Math.ceil(PAID_RESERVE_MICRO / 10_000) / 100).toFixed(2)}`;
/** Room for what the enclave puts around a message. Generous: a sender locked out by mistake is worse than tools found by their report. */
const FRAME_TOKENS = 2_000;
/** True when a message counted more than any message our page can write. Tokens, not dollars: a dearer provider is nobody's fault. */
export const usedTools = (usage: Usage, sealedBytes: number) => usage.searches > 0 || usage.prompt > sealedBytes + FRAME_TOKENS || usage.completion > MAX_OUTPUT_TOKENS;
/** The provider charged clearly more than its list price in limits.ts, so prices and reserves there need a look. */
export const overListPrice = (usage: Usage) => usage.searches === 0 && usage.costMicro > (usage.prompt * MODEL.inUsd + usage.completion * MODEL.outUsd) * 1.05 + 1;

/** What a user pays when an answer came but no usage report: a fixed sum, never more than what is left. */
export const MISSING_CHARGE_MICRO = withMarkup(MISSING_REPORT_MICRO);
export const MISSING_CHARGE_USD = `$${(Math.ceil(MISSING_CHARGE_MICRO / 100) / 10_000).toFixed(4)}`;
export const missingCharge = (leftMicro: number) => Math.max(0, Math.min(leftMicro, MISSING_CHARGE_MICRO));

/** What the user pays: the reported cost plus our markup, at least one millionth, never more than what is left of the credit and the signed limit. */
export const chargeFor = (usage: Usage, leftMicro: number) => Math.max(0, Math.min(leftMicro, Math.max(1, withMarkup(usage.costMicro))));

export const usd = (micro: number, digits = 4) => `$${(micro / 1e6).toFixed(digits)}`;
