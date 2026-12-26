import Link from "next/link";
import { Credits } from "@/components/live/Credits";
import { PageHero, Panel } from "@/components/site/Bits";
import { CopyLine } from "@/components/site/CopyLine";
import { Dither } from "@/components/site/Dither";
import { CHAIN, explorerAddress } from "@/config/brand";
import { CREDITS, RULES, creditsLive } from "@/config/contracts";
import { MISSING_CHARGE_USD, PAID_RESERVE_USD } from "@/lib/enclave/meter";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("credits", "Add credit in ETH or USDG, sign how much may be spent, and withdraw what is left. Small caps, a one-hour wait, nobody's approval needed.");

const RULE_ROWS: [string, string][] = [
  ["Most one wallet can hold", `${RULES.ethWalletCap} ETH and ${RULES.usdgWalletCap} USDG`],
  ["Most all wallets can hold", `${RULES.ethTotalCap} ETH and ${RULES.usdgTotalCap} USDG`],
  ["Wait before a withdrawal", `${RULES.waitSec / 3600} hour, the same for everyone`],
  ["Longest life of a signed limit", `${RULES.maxLimitSec / 86_400} days in the contract, 14 days on this page`],
  ["What a signed limit is tied to", "One operator address and one payee address. If either is replaced, the limit is void."],
  ["ETH price used for a charge", "Chainlink ETH / USD at that moment; a price older than 25 hours is refused"],
];

export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title="Your credit," soft="your way out" text={`Pay for messages with ETH or USDG on ${CHAIN.name}. What you do not use is yours, and taking it back needs nobody's approval.`} art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />} />
      <div className="wrap stackup">
        <Panel title="Account"><Credits /></Panel>
        <Panel title="Rules in the contract" text="Nobody can change these, the owner of the contract included.">
          <dl className="facts">{RULE_ROWS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}<div><dt>Contract</dt><dd>{creditsLive ? <CopyLine value={CREDITS} href={explorerAddress(CREDITS)} /> : "Not deployed yet"}</dd></div></dl>
          <div className="prose">
            <p><b>How a charge works.</b> You sign a limit once. Messages add up on our server. When about $0.25 has come together, or a day has passed and it is at least $0.05, the operator charges the sum. The contract accepts a charge only with your signature, only up to your limit, only from the operator you signed for, and only while the payee you signed for is in place.</p>
            <p><b>Where the money goes.</b> Your limit names the address that may charge and the address that is paid. Charges already collected belong to the project, which may send them to another address of its own.</p>
            <p><b>If we replace the operator or the payee.</b> Limits signed before stop working at once, unless the old pair is named again, and you are asked to sign a new one. A new limit counts from the start of your period, so it also covers messages that were used and not charged yet. Your wallet shows the total.</p>
            <p><b>Before a message starts,</b> {PAID_RESERVE_USD} must be left in your credit and in your limit, because that is the most one message could cost. You pay the real cost only. So a top-up below about $1 cannot be used for messages; you can withdraw it.</p>
            <p><b>If the usage report does not arrive,</b> a message costs at most {MISSING_CHARGE_USD}: a fixed sum when part of an answer came, nothing when none came. Your credit page then shows “Report missing” with the time and the sum. After two such messages in a day, paid messages stop for your wallet until midnight UTC, sooner when many wallets have them.</p>
            <p><b>What we have to be trusted with.</b> The operator key is ours. With it we could charge every limit already signed for it in full. We say we charge only what was used, or the fixed sum above. The count comes from the enclave provider&apos;s usage report, which we cannot prove to you. <Link href="/security">Who can do what</Link></p>
          </div>
        </Panel>
      </div>
    </main>
  );
}
