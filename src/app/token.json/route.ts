import { BRAND, CHAIN, TOKEN } from "@/config/brand";
import { ASSETS_IMG } from "@/config/assets";

export const dynamic = "force-static";

/** Token metadata. Trading sites read it once and early, and each looks for the links under other names, so both forms are given. */
export function GET() {
  const links = { website: BRAND.url, ...(BRAND.hasX ? { twitter: BRAND.x, x: BRAND.x } : {}), ...(BRAND.hasGithub ? { github: BRAND.github } : {}) };
  return Response.json(
    { name: BRAND.name, symbol: BRAND.ticker, ...(TOKEN.isLive ? { address: BRAND.ca, chainId: CHAIN.id } : {}), decimals: 18, description: `The ${BRAND.name} token on Robinhood Chain. ${BRAND.name} is a private AI chat inside a secure enclave and works without the token.`, image: `${BRAND.url}${ASSETS_IMG.token}`, external_url: BRAND.url, external_link: BRAND.url, ...links, extensions: links },
    { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300" } },
  );
}
