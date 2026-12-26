/*
 * Read endpoints: the configured RPC (ROBINHOOD_RPC_URL / NEXT_PUBLIC_ROBINHOOD_RPC_URL) first, then the public ones. A local
 * anvil URL is used alone, never mixed with mainnet answers. eth_getLogs goes only to endpoints known to answer it: some
 * public ones return an empty list or an error instead of the logs.
 */
const PUBLIC = ["https://rpc.mainnet.chain.robinhood.com", "https://robinhood-rpc.publicnode.com", "https://robinhood.drpc.org"];

export const isLocalUrl = (url: string) => /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(url);

export function endpointsFor(method: string): string[] {
  const own = process.env.ROBINHOOD_RPC_URL || process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL;
  if (own && isLocalUrl(own)) return [own];
  const pub = method === "eth_getLogs" ? PUBLIC.slice(0, 1) : PUBLIC;
  return [own, ...pub].filter((u, i, all): u is string => Boolean(u) && all.indexOf(u) === i);
}
