/*
 * Which hosts our server may talk to for the browser. The host arrives in a header the browser writes, and our API key goes to it, so
 * only the form of a router's name passes here (other people's enclaves can live under the same domain), and the server then asks
 * for the exact name in the provider's current list: src/lib/server/routers.ts.
 */
const HOST = /^(?:inference|router-(?:0|[1-9]\d{0,2}))\.tinfoil\.sh$/;

export const isRouterHost = (host: unknown): host is string => typeof host === "string" && HOST.test(host);

/** The host of an enclave address sent by the browser, or null unless it is exactly https://<router> with an optional closing slash. */
export function routerFromUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 80) return null;
  const m = value.match(/^https:\/\/([a-z0-9.-]+)\/?$/);
  return m && isRouterHost(m[1]) ? m[1] : null;
}

export const DISCOVERY_HOST = "atc.tinfoil.sh";
export const isNonce = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

/** Path and host of the discovery call, rebuilt from checked parts; null when a part is not what the SDK sends. */
export function discoveryPath(nonce: string | null, exclude: string | null): string | null {
  if (!isNonce(nonce)) return null;
  if (exclude === null) return `/router-attestation?nonce=${nonce}`;
  const hosts = exclude.split(",");
  if (hosts.length > 8 || !hosts.every(isRouterHost)) return null;
  return `/router-attestation?nonce=${nonce}&exclude=${hosts.join(",")}`;
}
