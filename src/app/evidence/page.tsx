import Link from "next/link";
import { PageHero, Panel } from "@/components/site/Bits";
import { CopyLine } from "@/components/site/CopyLine";
import { Dither } from "@/components/site/Dither";
import { explorerAddress, explorerTx } from "@/config/brand";
import { CREDITS, DEPLOYED, ETH_USD_FEED, EVIDENCE_TXS, USDG, creditsLive } from "@/config/contracts";
import artifact from "@/lib/contracts/artifacts.json";
import { NOT_TESTED, STATUS_LINE, TESTED } from "@/lib/copy";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("evidence", "What was tested and how, what was not tested, and the addresses and code hash to compare.");

export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title="Shown," soft="not promised" text={STATUS_LINE} art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />} />
      <div className="wrap stackup">
        <Panel title="Tested by us" text="State of 26 December 2026. We ran these ourselves; nobody outside has repeated them."><dl className="facts">{TESTED.map((t) => <div key={t.what}><dt>{t.what}</dt><dd>{t.how}</dd></div>)}</dl></Panel>
        <Panel title="Not tested"><div className="prose"><ul>{NOT_TESTED.map((t) => <li key={t}>{t}</li>)}</ul></div></Panel>
        <Panel title="Run it yourself"><div className="prose"><p>The <Link href="/verify">enclave check</Link> runs against the provider&apos;s real enclaves each time you press the button, and shows the refusals too. It needs no wallet and no account.</p></div></Panel>
        <Panel title="Addresses and code">
          <dl className="facts">
            <div><dt>OmiroCredits</dt><dd data-testid="contract">{creditsLive ? <CopyLine value={CREDITS} href={explorerAddress(CREDITS)} /> : "Not deployed yet"}</dd></div>
            {DEPLOYED.tx ? <div><dt>Creation transaction</dt><dd><CopyLine value={DEPLOYED.tx} href={explorerTx(DEPLOYED.tx)} /></dd></div> : null}
            <div><dt>Creation code, sha256</dt><dd><CopyLine value={artifact.OmiroCredits.sha256} /></dd></div>
            <div><dt>USDG token</dt><dd><CopyLine value={USDG} href={explorerAddress(USDG)} /></dd></div>
            <div><dt>ETH / USD price feed</dt><dd><CopyLine value={ETH_USD_FEED} href={explorerAddress(ETH_USD_FEED)} /></dd></div>
          </dl>
        </Panel>
        <Panel title="Transactions on the real chain">{EVIDENCE_TXS.length ? <dl className="facts">{EVIDENCE_TXS.map((t) => <div key={t.hash}><dt>{t.what}</dt><dd><CopyLine value={t.hash} href={explorerTx(t.hash)} /></dd></div>)}</dl> : <p className="note">None yet. When there are some, they are listed here one by one.</p>}</Panel>
      </div>
    </main>
  );
}
