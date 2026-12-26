/** One name per page. Menus, page titles, the footer and links all use these. */
export const PAGES = {
  chat: "Private chat",
  enclave: "How it works",
  models: "Models",
  verify: "Enclave check",
  credits: "Credit",
  privacy: "Privacy label",
  docs: "Handbook",
  evidence: "Evidence",
  security: "Limits and risks",
  roadmap: "Roadmap",
  token: "Token",
  terms: "Terms of use",
} as const;
export type PageKey = keyof typeof PAGES;

type Entry = { href: `/${PageKey}`; text: string };
/** Header, first menu: the dark panel is the chat, the light one lists these. */
export const PRODUCT_MENU: Entry[] = [
  { href: "/verify", text: "Run every check in this browser and see a changed report refused." },
  { href: "/credits", text: "Top up in ETH or USDG, set a limit, take the rest back out." },
  { href: "/privacy", text: "What is sealed, what we can see, and what is on chain." },
];
/** Header, second menu. */
export const RESOURCE_MENU: Entry[] = [
  { href: "/enclave", text: "What happens between your keyboard and the model." },
  { href: "/docs", text: "Every step, number and rule in one place." },
  { href: "/evidence", text: "What was tested, how, and what was not." },
  { href: "/security", text: "Who holds which power, and how money can be lost." },
];
export const labelOf = (href: string) => PAGES[href.slice(1) as PageKey];

export const FOOTER: { title: string; sub?: string; links: PageKey[] }[] = [
  { title: "Use it", links: ["chat", "verify", "credits", "models"] },
  { title: "Know it", links: ["enclave", "privacy", "security", "evidence"] },
  { title: "Follow it", links: ["docs", "roadmap", "token"] },
];
