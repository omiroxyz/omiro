// Single place to change project identity. Everything on the site reads from here.
// To publish the token contract address, replace CA below. Anything that is not 0x + 40 hex reads as "not launched yet".

/** Contract address of $OMIRO on Robinhood Chain. */
const CA: string = "0x59fd5b3ecac39068920bc1210d79cbea336cfade";
/** True once the domain serves this site. While false, pages carry noindex. */
export const DOMAIN_LIVE: boolean = true;
/** X account without the @. Empty hides every X link. */
const X_HANDLE: string = "omiroxyz";
/** Public source repository. Empty hides every link to it. */
const GITHUB: string = "https://github.com/omiroxyz/omiro";

export const isAddress = (v: unknown): v is `0x${string}` => typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v);

export const BRAND = {
  name: "OMIRO",
  slug: "omiro",
  ticker: "OMIRO",
  symbol: "$OMIRO",
  domain: "omiro.xyz",
  url: "https://omiro.xyz",
  tagline: "Private AI for people who move money.",
  slogan: "Think out loud. Privately.",
  description:
    "AI chat inside a secure enclave. Your browser checks the enclave and seals each message to it before sending. Our server passes on ciphertext. Sign in and pay with a wallet on Robinhood Chain.",
  x: X_HANDLE ? `https://x.com/${X_HANDLE}` : "",
  xHandle: X_HANDLE ? `@${X_HANDLE}` : "",
  hasX: X_HANDLE.length > 0,
  github: GITHUB,
  hasGithub: /^https:\/\/github\.com\/[^/]+\/[^/]+/.test(GITHUB),
  ca: CA,
} as const;

const PUBLIC_RPC = "https://rpc.mainnet.chain.robinhood.com";

export const CHAIN = {
  id: 4663,
  hex: "0x1237",
  name: "Robinhood Chain",
  nativeSymbol: "ETH",
  decimals: 18,
  publicRpc: PUBLIC_RPC,
  rpc: process.env.NEXT_PUBLIC_ROBINHOOD_RPC_URL || PUBLIC_RPC,
  explorer: "https://robinhoodchain.blockscout.com",
} as const;

/** wallet_addEthereumChain parameters, used when the wallet does not know the chain yet (error 4902). */
export function addChainParams() {
  return {
    chainId: CHAIN.hex,
    chainName: CHAIN.name,
    rpcUrls: [CHAIN.publicRpc],
    blockExplorerUrls: [CHAIN.explorer],
    nativeCurrency: { name: "Ether", symbol: CHAIN.nativeSymbol, decimals: CHAIN.decimals },
  };
}

export const TOKEN = { isLive: isAddress(CA) };

export const explorerAddress = (a: string) => `${CHAIN.explorer}/address/${a}`;
export const explorerTx = (h: string) => `${CHAIN.explorer}/tx/${h}`;
/** Launch venue, shown only once CA is an address. */
export const LAUNCHPAD = { name: "Pons", tokenUrl: (a: string) => `https://ponsfamily.com/launchpad/${a.toLowerCase()}` } as const;
export function shortAddress(address: string, head = 6, tail = 4) {
  return address.length <= head + tail + 2 ? address : `${address.slice(0, head)}…${address.slice(-tail)}`;
}
