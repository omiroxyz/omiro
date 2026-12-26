/* Every number that decides who may send what, and what it costs. Pages read these too, so the site cannot say something else. */

/**
 * The one model OMIRO opens today: provider id, name, list price in US dollars per million tokens and context window (26 Dec 2026).
 * The window decides what one message can cost at worst, so a model with a larger one needs a far larger reserve (see RESERVE_MICRO).
 */
export const MODEL = { id: "gpt-oss-120b", name: "GPT-OSS 120B", maker: "OpenAI", inUsd: 0.15, outUsd: 0.6, contextTokens: 131_072 } as const;

/** What a paying user is charged on top of the provider's reported cost, in hundredths of a percent. Pays for charging on chain and the server. */
export const MARKUP_BPS = 2_500;
export const priceIn = () => (MODEL.inUsd * (10_000 + MARKUP_BPS)) / 10_000;
export const priceOut = () => (MODEL.outUsd * (10_000 + MARKUP_BPS)) / 10_000;

/** Longest answer, enforced inside the enclave through a header this server sets. */
export const MAX_OUTPUT_TOKENS = 2_048;
/** Largest sealed message (the text and the earlier turns together). */
export const MAX_SEALED_BYTES = 48 * 1024;
export const MAX_ANSWER_BYTES = 4 * 1024 * 1024;
/** How long a visitor waits for an answer. */
export const ANSWER_TIMEOUT_MS = 90_000;
/** How long this server goes on reading after that, or after the visitor left: the usage report comes after the last byte. */
export const REPORT_TIMEOUT_MS = 300_000;

/** How long a connection to the provider may take to open. Until then nothing was sent, so nothing is counted. */
export const CONNECT_TIMEOUT_MS = 10_000;
/** When the store does not answer, a finished booking is tried again after each of these waits. */
export const BOOKING_RETRY_MS = [1_000, 3_000, 10_000] as const;
/** The server needs this long to end by itself: the wait for the last report plus the repeated booking. Give it to the host as stop grace period. */
export const STOP_GRACE_SEC = REPORT_TIMEOUT_MS / 1000 + 20;
/** Sending pauses this long after the provider refused our key (401), our balance (402) or our rate (429). */
export const PROVIDER_PAUSE_SEC = 300;

/**
 * A sealed body can switch on the provider's built-in web search, and nobody outside the enclave can see that or forbid it. So the most
 * one message can cost is taken from the provider's public router code (v0.0.193, compared again with v0.0.194) and list prices, not from the size of the message:
 * ten rounds with tools and a final one, each reading at most a full context window and writing at most MAX_OUTPUT_TOKENS; one search
 * fee; and a fee for screening each search query. A search call takes at least eight tokens to write. No discount for cached input.
 */
export const TOOLS = { rounds: 10, searchUsd: 0.05, screenUsd: 0.0002, callTokens: 8 } as const;
/** Set aside in the day's counters before a message is sent, in millionths of a dollar, at the provider's price. */
export const RESERVE_MICRO = Math.ceil(
  (TOOLS.rounds + 1) * ((MODEL.contextTokens - MAX_OUTPUT_TOKENS) * MODEL.inUsd + MAX_OUTPUT_TOKENS * MODEL.outUsd) +
    TOOLS.searchUsd * 1e6 +
    TOOLS.rounds * Math.floor(MAX_OUTPUT_TOKENS / TOOLS.callTokens) * TOOLS.screenUsd * 1e6,
);

/**
 * What an answer without a usage report is counted at, before the markup: a message of full length at 3.5 bytes a token and an answer of
 * full length, without tools. A small fixed sum, so that making the report disappear does not make long answers free.
 */
export const MISSING_REPORT_MICRO = Math.ceil((MAX_SEALED_BYTES / 3.5) * MODEL.inUsd + MAX_OUTPUT_TOKENS * MODEL.outUsd);

/** Free tries. Amounts in millionths of a US dollar, at the provider's price. */
export const FREE = { perVisitor: 5, perSite: 200, dayBudgetMicro: 3_000_000 } as const;
/** Most this server spends at the provider in one UTC day: free messages, lost free messages and paid messages together. */
export const DAY_BUDGET_MICRO = 20_000_000;
/**
 * A message that ends without a usage report may have cost the full reserve, so it stays set aside until the day ends. For free messages
 * that happens in a pot of its own; when it is empty, free messages close and paid ones do not notice. Paid messages have such a pot too:
 * when it is empty, only wallets that lost a report that day are paused. Each sender can lose only a few: a free visitor and a network
 * block (IPv4 /24, IPv6 /48) one a day, a wallet two.
 */
export const LOST = { freePotMicro: 3 * RESERVE_MICRO, paidPotMicro: 5 * RESERVE_MICRO, perVisitor: 1, perBlock: 1, perWallet: 2 } as const;
/** What is left for paid messages. Nothing an unpaid visitor does is counted here. */
export const PAID_DAY_MICRO = DAY_BUDGET_MICRO - FREE.dayBudgetMicro - LOST.freePotMicro - LOST.paidPotMicro;

/** Messages running at the same moment, for the whole site. One free message at a time: a restart then loses at most one, and the pot for lost ones holds three. */
export const RUNNING = { free: Math.min(1, Math.floor(FREE.dayBudgetMicro / RESERVE_MICRO)), paid: 10 } as const;
/** A message that cost more than a plain one can, or used search, closes the door for its sender this long; this many in a day close free messages. */
export const BLOCK_SEC = 86_400;
export const ABUSE_CLOSES_FREE = 3;
/** Paid messages a wallet may have end in an error with a known cost, per day. They cost the wallet nothing. */
export const PAID_ERRORS = 5;
/** No new paid message while a wallet has this much used and not charged. */
export const OPEN_MAX_MICRO = 500_000;

/** Charges go on chain once this much is open, or sooner when a withdrawal was asked for. */
export const SETTLE_AT_MICRO = 250_000;
/** Enough for a charge after a day, or when the signed limit is about to end. Smaller sums wait for the next message or the next limit. */
export const SETTLE_SMALL_MICRO = 50_000;
/** Less than this is not worth a transaction and is dropped when an account closes. */
export const SETTLE_MIN_MICRO = 10_000;
export const SETTLE_MAX_WAIT_SEC = 86_400;
export const SETTLE_EVERY_MS = 300_000;
/**
 * Ceilings for the operator wallet. The last `keptForLeaving` transactions of a day are only for people who are withdrawing. What the
 * wallet holds is the most that gas can cost, so it should hold about 0.005 ETH; above maxBalanceWei /api/health warns.
 */
export const OPERATOR = { gas: 250_000n, maxFeeWei: 2_000_000_000n, txPerDay: 300, keptForLeaving: 50, minBalanceWei: 200_000_000_000_000n, maxBalanceWei: 10_000_000_000_000_000n } as const;
/** After this many refusals by the contract in a row an account waits before the next try, and cannot send paid messages. */
export const SETTLE_RETRY = { after: 3, waitSec: 3_600 } as const;
/** A signed limit must stay valid this long after a message, so the charge can still be made. */
export const LIMIT_MARGIN_SEC = 7_200;
/** Shortest life of a new limit. Each limit that ends can cause one charge, so this keeps those to about one a day per account. */
export const LIMIT_MIN_LIFE_SEC = 86_400;

/** The enclave the browser accepts: the provider's router, built from this public repository. */
export const ROUTER_REPO = "tinfoilsh/confidential-model-router";
export const PROVIDER = { name: "Tinfoil", site: "https://tinfoil.sh", docs: "https://docs.tinfoil.sh" } as const;
