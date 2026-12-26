import { BRAND, CHAIN, TOKEN } from "@/config/brand";
import { RULES, creditsLive } from "@/config/contracts";
import { FREE, MARKUP_BPS, MODEL, PROVIDER, RESERVE_MICRO } from "@/config/limits";
import { MISSING_CHARGE_USD, PAID_RESERVE_USD } from "@/lib/enclave/meter";
import type { Mark } from "@/components/site/Bits";

/* Statements that appear in more than one place: pages, /api/proof and llms.txt read them from here. */

const TOKEN_LINE = TOKEN.isLive ? `The ${BRAND.symbol} token is live, and nothing here needs it.` : `${BRAND.symbol} has not launched.`;
export const STATUS_LINE = creditsLive
  ? `The enclave check and the sealed relay work. The credits contract is on ${CHAIN.name}. ${TOKEN_LINE}`
  : `The enclave check and the sealed relay work. The credits contract is written and tested but not deployed. ${TOKEN_LINE}`;

export const CHAT_CLOSED = "The enclave check works now. The chat opens when our provider account is set up.";
export const NO_PARTNER = `The enclaves are run by ${PROVIDER.name}, an independent company. There is no partnership.`;

export type Row = { what: string; who: string; how: string };
/** The privacy label, in three groups. */
export const SEALED: Row[] = [
  { what: "What you write", who: "The enclave your browser checks, and the machine with the model behind it", how: `Sealed in your browser to a key that the checked enclave holds. Our server and the network carry ciphertext. Both machines are run by ${PROVIDER.name}, an independent company; its hardware is meant to keep even them out.` },
  { what: "The answers", who: "The enclave and you", how: "Sealed by the enclave, opened in your browser. A piece that was changed on the way does not open. One that was cut short lacks the closing mark, and the page then says that it is not complete." },
  { what: "Your past talks", who: "Anyone who can use this browser", how: "Kept in this browser's storage, not encrypted there, and not sent anywhere except as part of your next sealed message. You can delete one or all of them." },
];
export const SEEN: Row[] = [
  { what: "Your IP address", who: "Us, our network provider, and nobody at the enclave", how: "Used to count requests for up to ten minutes. For free messages we keep a daily hash instead of the address; while it exists, up to two days, we could turn it back. Our network provider sees it as with any website." },
  { what: "When you write, and how much", who: `Us and ${PROVIDER.name}`, how: "Time and size of each sealed message, and the number of tokens it used. Size can hint at what kind of question it was." },
  { what: "Your wallet, once you connect it", who: "Us, and the chain service we ask for balances", how: "Connecting sends your address through our server to read your balance. Signing in keeps it for 7 days, next to your running total. A sign-in links your messages' times and sizes to that wallet. The enclave is not told." },
  { what: "What each message cost", who: `Us and ${PROVIDER.name}`, how: "We keep the running total per wallet without an end date. The newest part of it is a list of single amounts without times, which becomes one number after about a hundred messages. The last cost is kept for a day. Messages charged without a usage report are listed with time and amount for seven days." },
];
export const PUBLIC: Row[] = [
  { what: "Top-ups and withdrawals", who: "Everyone", how: `Wallet, amount and time, on ${CHAIN.name}, for good.` },
  { what: "Charges", who: "Everyone", how: "Wallet, total in dollars and time. Several messages are usually charged together. When there was only one, the charge is the cost of that one." },
  { what: "That you use OMIRO", who: "Everyone, if you pay", how: "Topping up ties your wallet to this service in public. Free messages do not." },
];
export const PAGE_CODE = "The page itself comes from our server, through our network provider. If either were taken over, a changed page could read your words before sealing them. The check protects you from a false enclave, not from a false page.";

export const CARDS: { kind: "sealed" | "seen" | "chain"; text: string; rows: [Mark, string][]; end: [string, string] }[] = [
  { kind: "sealed", text: "Opened in your browser, in the enclave it has checked, and on the model's machine, which that enclave checks.", rows: [["yes", "Sealed before it leaves you"], ["yes", "Ciphertext to our server"], ["yes", "Shut if changed, marked if cut"], ["part", "Readable by the model, on a second machine"], ["part", "Rests on AMD and NVIDIA chips"]], end: ["Your words and the answers", "Past talks stay in this browser"] },
  { kind: "seen", text: "What a relay cannot help seeing. We keep a running total per wallet, and little else.", rows: [["no", "Your wallet, once connected"], ["no", "Your IP address and the time"], ["no", "Size and token count"], ["yes", "No message text to log"], ["yes", "No trackers, no analytics"]], end: ["The outside of the envelope", "Never what is in it"] },
  { kind: "chain", text: "Paying leaves a public trace. Free messages leave none.", rows: [["no", "Top-ups and withdrawals"], ["no", "Charged totals per wallet"], ["no", "Cannot be erased later"], ["yes", "Usually not single messages"], ["yes", "Unused credit stays yours"]], end: ["Money, not messages", CHAIN.name] },
];

export const POWERS: { who: string; can: string; cannot: string }[] = [
  { who: "You", can: "Top up, sign a spending limit, take out all unused credit after one hour. No one has to agree.", cannot: "Undo a charge that was made within a limit you signed." },
  { who: "Operator (our server's wallet)", can: "Charge what was used, up to the total you signed and what is in your account. This key is ours, on our server. Charged money belongs to the project, which may send it on to another address of its own.", cannot: "Charge without your signature, above your limit, after a withdrawal, or while the contract names another operator or payee than the ones you signed for. It cannot stop a withdrawal." },
  { who: "Owner of the contract", can: "Name another operator or payee, switch the operator off, stop new top-ups. After a new name, every limit signed for the old pair is void, unless the old pair is named again, and you are asked to sign a new one.", cannot: "Use a limit you signed for someone else, stop a withdrawal, change the caps or the waiting time, or replace the code." },
  { who: PROVIDER.name, can: "Run the enclaves, report the usage we charge by, refuse service, change prices.", cannot: "Read messages, as long as the hardware holds and the published code is what it appears to be." },
];

export const LOSS: string[] = [
  "We hold the operator key. With it, every limit already signed for that operator can be charged in full, by us or by someone who steals the key, although a thief of that key alone could not send the money to himself: it is paid out to the project's address. Sign limits you can live with.",
  "Usage numbers come from the provider's report. Nothing proves them to you. Your protection is the limit you signed.",
  `If an answer came but its usage report did not, we charge a fixed ${MISSING_CHARGE_USD}, which can be more than the message cost. Your credit page lists each one.`,
  "A lower limit does not cancel an earlier one. Only a withdrawal, or the end date of the earlier one, does.",
  "A fault in the contract could lock or lose credit. That is why a wallet can hold only a small amount here.",
  "ETH credit changes in dollar value with the price of ETH. A charge uses the Chainlink price of that moment.",
  "USDG can be frozen or paused by its issuer. OMIRO counts 1 USDG as 1 dollar and cannot help if that stops being true.",
  "Tokens or ETH sent to the contract address by hand, without the top-up function, cannot be credited. Plain ETH transfers are refused; other tokens would be stuck.",
  "The caps are shared. Others can fill them, even on purpose, and then new top-ups, free messages or paid messages are closed for a while. Withdrawals are not.",
  "Whoever holds your wallet key can take out your credit.",
];

export const TESTED: { what: string; how: string }[] = [
  { what: "The enclave check in a real browser", how: "Chrome, against the provider's live enclaves, through this site's relay. The page contacted no other host. Untouched reports passed all four steps." },
  { what: "Reports changed on purpose", how: "One changed bit in the processor's report, a swapped sealing key, an old report, another code repository: each was refused, at the step that should refuse it." },
  { what: "A sealed round trip with the live enclave", how: "A sealed message without an account key was opened by the enclave, which answered with a sealed refusal. The browser opened that; with one bit changed it did not open." },
  { what: "What our server can see", how: "A test seals a marked sentence, sends it through the real server code to a test enclave, and searches the forwarded bytes, the store and the log for it. It is found only inside the enclave." },
  { what: "The credits contract", how: "44 unit and fuzz tests, two tests of 8,192 random calls each, and 2 tests on a copy of Robinhood Chain with the real USDG and the real price feed." },
  { what: "One full paid cycle in a browser", how: "On a copy of Robinhood Chain with a test wallet and a stand-in enclave: top up in ETH, sign a limit, chat, get charged by the server, sign again after the payee was replaced, wait, take out the rest. A USDG top-up and its full withdrawal too." },
];
export const NOT_TESTED: string[] = [
  "A real answer from the model. The site has no provider account yet; until it has one the chat stays off.",
  "The provider's usage report on a real answer. The format is taken from their documentation.",
  creditsLive ? "A top-up, a charge or a withdrawal on the real chain. The contract is there, but none of these has run on it yet." : "The contract on the real chain. It is not deployed.",
  "A message paid with USDG in a browser. Charging USDG was tested in the contract's own tests.",
  "Real wallet extensions. The browser tests use a stand-in wallet.",
  "Attacks on the hardware of the enclave. Researchers have broken such chips with physical access before.",
  "An outside review of the contract and the site. None has taken place.",
];

const pct = MARKUP_BPS / 100;
/** `open`: whether this server can answer chat messages now. While it cannot, nothing here may read as if it could. */
export const faq = (open: boolean): { q: string; a: string }[] => [
  { q: "What is OMIRO?", a: `A chat with an AI model that runs inside a secure enclave: a sealed-off part of a server whose code can be checked from outside. ${open ? `You use free messages without a wallet, or pay with one on ${CHAIN.name}${creditsLive ? "" : " once the credits contract is deployed"}.` : `The chat is built but not open yet. When it is, you can use free messages without a wallet, or pay with one on ${CHAIN.name}.`}` },
  { q: "Can you read my messages?", a: "No, not with the page as published. They are sealed in your browser for the enclave, and our server only holds the sealed bytes. We do see that you wrote, when, how much, and from which address. And since the page comes from us, you trust that we serve the page we published." },
  { q: "Who can read them, then?", a: `The model, because it has to answer. The enclaves are run by ${PROVIDER.name}, an independent company; there is no partnership. Its processor is built to keep the operator out, and the code inside is public. That protection rests on AMD and NVIDIA hardware, which has had flaws in the past.` },
  { q: "What does the check prove?", a: "That a genuine processor is running exactly the published code, right now, and that the sealing key belongs to it. Your browser checks the first enclave, the router. The router, whose code is part of that check, verifies the machine with the model." },
  { q: "Is an answer signed?", a: "No. It is sealed with a key only your browser and the checked enclave can derive. That shows that each piece came from the enclave unchanged, and a closing mark inside the seal shows that no piece is missing. It does not say the answer is right." },
  { q: "How much is a message?", a: `The provider's list price plus ${pct}%. For ${MODEL.name} that is $${((MODEL.inUsd * (100 + pct)) / 100).toFixed(2)} per million tokens in and $${((MODEL.outUsd * (100 + pct)) / 100).toFixed(2)} out, so most messages cost far less than a cent. ${open ? `${FREE.perVisitor} messages a day are free` : `Once the chat is open, ${FREE.perVisitor} messages a day are free`}, one at a time for the whole site, until the daily budget of $${(FREE.dayBudgetMicro / 1e6).toFixed(0)} for free messages is used or set aside.` },
  { q: `Why must ${PAID_RESERVE_USD} be left to send a message?`, a: `Because your message is sealed, we cannot tell beforehand whether it asks for costly extras. The most one message could cost by the provider's public code and prices is about $${(RESERVE_MICRO / 1e6).toFixed(2)}, plus our ${pct}%. That much has to be covered by your credit and your limit before it starts. You pay the real cost only, or a fixed ${MISSING_CHARGE_USD} when an answer came without a usage report. You can withdraw the rest.` },
  { q: "How do I get unused credit back?", a: `Ask for it on the credit page, wait ${RULES.waitSec / 3600} hour, take it. The contract pays out whatever is left. We cannot stop or delay it, and it works from a block explorer too. The hour lets us charge messages you already used.` },
  { q: "Do I need the $OMIRO token?", a: `No. ${TOKEN.isLive ? "The check, the chat and your credit do not need it." : "It has not launched."} A discount and larger daily limits for holders are ideas and not built. Withdrawing your credit will never depend on it.` },
];
