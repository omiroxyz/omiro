import Link from "next/link";
import { PageHero, Panel } from "@/components/site/Bits";
import { Dither } from "@/components/site/Dither";
import { MARKUP_BPS, MODEL, PROVIDER } from "@/config/limits";
import { MISSING_CHARGE_USD } from "@/lib/enclave/meter";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("terms", "The terms of use in short sentences: what OMIRO is, what is not allowed, and who carries which risk.");

export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title="Terms," soft="kept short" text="By using the chat or the credit contract you agree to this page." art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />} />
      <div className="wrap stackup">
        <Panel title="What you get"><div className="prose"><p>Access to an AI model through this site, as it is and as long as it runs. We can change the model, the price or the limits, and we can stop. If we stop, you can still withdraw unused credit from the contract.</p><p>{`A paid message costs what the provider reports plus our ${MARKUP_BPS / 100}%. If an answer came without a usage report, it costs a fixed ${MISSING_CHARGE_USD}. Without an answer and without a report it costs nothing.`}</p><p>You must be an adult where you live and allowed to use such a service there.</p></div></Panel>
        <Panel title="Not advice"><div className="prose"><p>Answers are produced by a machine. They can be wrong, out of date or made up. They are not financial, legal or tax advice. Never let an answer be the only reason for moving money.</p></div></Panel>
        <Panel title="What is not allowed"><div className="prose"><p>We cannot read messages, so we cannot police them. These rules still apply, and so do those of {PROVIDER.name}, whose enclaves answer you:</p><ul><li>Nothing illegal, and no help for harming people: weapons, violence, abuse of children, self-harm.</li><li>No fraud, no break-ins into systems, no malware, no getting around sanctions.</li><li>No pretending to be someone else, and no decisions about people&apos;s rights, credit or health by machine alone.</li><li>No attacks on this service, no dodging its limits, no reselling of access.</li></ul><p>We may refuse a wallet or network that breaks them. Unused credit stays withdrawable even then.</p></div></Panel>
        <Panel title="Risk"><div className="prose"><p>The contract and this site have had no outside review. You use both at your own risk, as far as the law allows. <Link href="/security">How money can be lost</Link> and <Link href="/privacy">who sees what</Link> are part of these terms.</p><p>{`OMIRO is not affiliated with Robinhood Markets, Inc., ${PROVIDER.name}, ${MODEL.maker}, AMD or NVIDIA. Their names belong to them.`}</p></div></Panel>
      </div>
    </main>
  );
}
