import { BRAND, CHAIN } from "@/config/brand";

/** The sign-in text (EIP-4361). It moves nothing and costs nothing; `host` is where the visitor really is, so a copy of the site cannot reuse it here. */
export function signInMessage(p: { host: string; address: string; nonce: string; issuedAt: string }) {
  const scheme = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(p.host) ? "http" : "https";
  return [
    `${p.host} wants you to sign in with your Ethereum account:`,
    p.address,
    "",
    `Sign in to ${BRAND.name}. This costs nothing and moves nothing.`,
    "",
    `URI: ${scheme}://${p.host}`,
    "Version: 1",
    `Chain ID: ${CHAIN.id}`,
    `Nonce: ${p.nonce}`,
    `Issued At: ${p.issuedAt}`,
  ].join("\n");
}
