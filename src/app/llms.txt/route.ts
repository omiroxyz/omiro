import { BRAND, CHAIN, TOKEN } from "@/config/brand";
import { CREDITS, creditsLive } from "@/config/contracts";
import { MODEL, PROVIDER, priceIn, priceOut } from "@/config/limits";
import { PAGES } from "@/config/nav";
import { chatOpen } from "@/lib/server/open";
import { CHAT_CLOSED, LOSS, NOT_TESTED, PAGE_CODE, POWERS, STATUS_LINE } from "@/lib/copy";

export const dynamic = "force-dynamic";

/** Plain-text summary for language models and people. */
export function GET() {
  const text = `# ${BRAND.name}

> ${BRAND.description}

Status: ${STATUS_LINE}
Network: ${CHAIN.name}, chain id ${CHAIN.id}. Credits contract: ${creditsLive ? CREDITS : "not deployed yet"}.
Model: ${MODEL.name}, $${priceIn().toFixed(2)} per million tokens in, $${priceOut().toFixed(2)} out.
Enclaves: run by ${PROVIDER.name}, an independent company. Not a partnership.
Chat: ${chatOpen() ? "open." : CHAT_CLOSED}
Token: ${TOKEN.isLive ? `${BRAND.symbol}, ${BRAND.ca}` : `${BRAND.symbol} has not launched.`} Nothing on the site needs it.
Limit of the privacy claim: ${PAGE_CODE}

## Who can do what
${POWERS.map((p) => `- ${p.who}. Can: ${p.can} Cannot: ${p.cannot}`).join("\n")}

## How money can be lost
${LOSS.map((l) => `- ${l}`).join("\n")}

## Not tested
${NOT_TESTED.map((l) => `- ${l}`).join("\n")}

## Pages
${Object.entries(PAGES).map(([k, name]) => `- [${name}](${BRAND.url}/${k})`).join("\n")}
- [Proof as JSON](${BRAND.url}/api/proof)
- [Health](${BRAND.url}/api/health)
`;
  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
