import Link from "next/link";
import { PageHero, Panel } from "@/components/site/Bits";
import { Dither } from "@/components/site/Dither";
import { CHAIN } from "@/config/brand";
import { RULES } from "@/config/contracts";
import { ANSWER_TIMEOUT_MS, CONNECT_TIMEOUT_MS, DAY_BUDGET_MICRO, FREE, LOST, MARKUP_BPS, MAX_OUTPUT_TOKENS, MAX_SEALED_BYTES, MODEL, OPEN_MAX_MICRO, PAID_DAY_MICRO, PROVIDER_PAUSE_SEC, REPORT_TIMEOUT_MS, RESERVE_MICRO, RUNNING, SETTLE_AT_MICRO, SETTLE_MIN_MICRO, SETTLE_SMALL_MICRO, priceIn, priceOut } from "@/config/limits";
import { MISSING_CHARGE_USD, PAID_RESERVE_USD } from "@/lib/enclave/meter";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("docs", "The handbook: each step from the first free message to the last refund, with every number and rule.");

const STEPS: { t: string; d: React.ReactNode }[] = [
  { t: "Open the chat", d: <>Go to the <Link href="/chat">chat page</Link>. The enclave check starts by itself and takes a few seconds. You need no wallet and no account.</> },
  { t: "Write and send", d: <>Your message and the earlier turns of the talk are sealed in the browser and sent. {FREE.perVisitor} messages a day are free per visitor once the chat is open.</> },
  { t: "Check the answer if you like", d: <>“Check this answer” opens the sealed copy once more, compares it with what you see, looks for the closing mark, and shows that a changed copy does not open. An answer without that mark was cut off: do not act on it. This works until you reload the page.</> },
  { t: "Connect a wallet for more", d: <>Any browser wallet that supports {CHAIN.name} (chain id {CHAIN.id}). Signing in is a text signature. It costs nothing and moves nothing.</> },
  { t: "Add credit", d: <>On the <Link href="/credits">credit page</Link>, in ETH or USDG. ETH takes one transaction, USDG takes two: an approval for exactly that amount, then the top-up.</> },
  { t: "Sign a limit", d: <>Your wallet shows the asset, the total in millionths of a dollar, the end date, who may charge and who is paid. We can charge up to that total and nothing more. A lower limit does not cancel an earlier one; only a withdrawal, or its end date, does.</> },
  { t: "Take the rest out", d: <>Ask, wait {RULES.waitSec / 3600} hour, take. While you wait you can change your mind. After the withdrawal every older limit is void.</> },
];
const NUMBERS: [string, string][] = [
  ["Price", `$${priceIn().toFixed(2)} per million tokens in, $${priceOut().toFixed(2)} out: the provider's price plus ${MARKUP_BPS / 100}%`],
  ["Free messages", `${FREE.perVisitor} per visitor, ${FREE.perSite} for everyone together, per day (UTC). They also stop for the day when their budget of $${FREE.dayBudgetMicro / 1e6} is used or set aside.`],
  ["Daily ceiling of the site", `$${DAY_BUDGET_MICRO / 1e6} at the provider per UTC day, so two days can meet at midnight and up to $${(2 * DAY_BUDGET_MICRO) / 1e6} can fall into a few minutes. It is counted before a message is sent: $${FREE.dayBudgetMicro / 1e6} for free messages, $${(LOST.freePotMicro / 1e6).toFixed(2)} for free messages without a usage report, $${(LOST.paidPotMicro / 1e6).toFixed(2)} for paid ones without a report, $${(PAID_DAY_MICRO / 1e6).toFixed(2)} for paid messages. Each part closes on its own until midnight UTC, so free messages cannot use up the paid part. When the part for paid messages without a report is full, only wallets that had one that day are paused. It is a target: it rests on the provider's public code, prices and reports.`],
  ["Set aside per message", `$${(RESERVE_MICRO / 1e6).toFixed(2)}, the most one can cost, until the real cost is reported. A paid message needs ${PAID_RESERVE_USD} left in credit and limit. If no report comes, it stays set aside until midnight UTC.`],
  ["Messages at the same moment", `${RUNNING.free} free and ${RUNNING.paid} paid for the whole site, one per visitor or wallet`],
  ["Shared ceilings", "Everyone shares them, so others can fill them, also on purpose. Then free messages, paid messages or top-ups are closed for a while. Withdrawals are not."],
  ["Tools", "Our page never switches on web search. A message that does is charged like any other, and its sender is locked out for 24 hours."],
  ["Longest message and answer", `${MAX_SEALED_BYTES / 1024} KB in, ${MAX_OUTPUT_TOKENS.toLocaleString("en-US")} tokens out, ${ANSWER_TIMEOUT_MS / 1000} seconds`],
  ["When a charge is made", `At $${SETTLE_AT_MICRO / 1e6} of use, after 24 hours or before a limit ends from $${SETTLE_SMALL_MICRO / 1e6} on, or at once when you ask for a withdrawal. Less than $${SETTLE_MIN_MICRO / 1e6} is waived when you leave. A smaller sum left at the end of a limit stays on your page as used and not charged yet, and your next limit covers it. With $${OPEN_MAX_MICRO / 1e6} open, the next message waits for the charge.`],
  ["If something fails", `No answer and no usage report means no charge. If part of an answer came but no report, a paid message costs a fixed ${MISSING_CHARGE_USD}. We read on for up to ${REPORT_TIMEOUT_MS / 60_000} minutes so that the report usually arrives, also after you left. A free message counts as used once it was sent. If no connection opens within ${CONNECT_TIMEOUT_MS / 1000} seconds, nothing was sent and nothing counts. After ${LOST.perVisitor} free message without a report, free messages close for that network until midnight UTC; for a wallet it takes ${LOST.perWallet} paid ones. If you close the page while an answer is being written, what was written is charged. If the answer takes longer than you wait, its real cost is charged too. If our own server stops in the middle, a paid message costs nothing, or that fixed sum when part of the answer had reached you.`],
  ["If the provider refuses us", `When it turns down our key, our balance or our rate before opening a message, that message costs nothing and is not counted, and sending pauses for ${PROVIDER_PAUSE_SEC / 60} minutes. When it does so after opening a message, that message counts like one without a report, and only its sender waits.`],
  ["Credit caps", `${RULES.ethWalletCap} ETH and ${RULES.usdgWalletCap} USDG per wallet, ${RULES.ethTotalCap} ETH and ${RULES.usdgTotalCap} USDG in all`],
  ["Rounding", "Every message is rounded up to a millionth of a dollar. ETH amounts are rounded down, in your favour."],
];

export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title="From first message" soft="to last refund" text="The steps in order, then every number the site and the contract use." art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />} />
      <div className="wrap stackup">
        <Panel title="Seven steps"><ol className="steps">{STEPS.map((s, i) => <li key={s.t}><span className="step-n">0{i + 1}</span><div><b>{s.t}</b><p>{s.d}</p></div></li>)}</ol></Panel>
        <Panel title="Numbers"><dl className="facts">{NUMBERS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></Panel>
        <Panel title="Withdraw without this site">
          <div className="prose">
            <p>If this site is ever gone, open the contract on the block explorer, connect your wallet there and call two functions, one hour apart:</p>
            <ul><li><code>requestWithdrawal(asset)</code></li><li><code>withdraw(asset, to)</code> with your own address as <code>to</code></li></ul>
            <p>For ETH, <code>asset</code> is the zero address. For USDG it is the USDG token address.</p>
          </div>
        </Panel>
        <Panel title={`Asking ${MODEL.name} well`}><div className="prose"><p>It cannot look anything up: no prices, balances or news. Give it the numbers, ask for the arithmetic, ask what could go wrong, and check the parts that matter. It can sound sure and still be wrong.</p></div></Panel>
        <Panel title="For developers"><div className="prose"><p>Open to read: <code>/api/health</code>, <code>/api/proof</code>, <code>/api/models</code>, <code>/llms.txt</code>. A chat API for programs is on the <Link href="/roadmap">roadmap</Link> and does not exist yet.</p></div></Panel>
      </div>
    </main>
  );
}
