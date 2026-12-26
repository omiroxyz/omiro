import { PageHero, Panel } from "@/components/site/Bits";
import { CopyLine } from "@/components/site/CopyLine";
import { Dither } from "@/components/site/Dither";
import { BRAND, CHAIN, LAUNCHPAD, TOKEN, explorerAddress } from "@/config/brand";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("token", `${BRAND.symbol}, the ${BRAND.name} token on ${CHAIN.name}: status, address, and token features that are still a concept.`);

const CONCEPT: [string, string][] = [["Cheaper messages", "Pay for credit with the token and get a discount."], ["More free messages", "A larger daily number for holders."], ["Larger models", "Early access when more models open."]];
export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title={BRAND.symbol} soft={TOKEN.isLive ? "is live" : "has not launched"} text={`The ${BRAND.name} token on ${CHAIN.name}. The check, the chat and your credit do not need it.`} art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />} />
      <div className="wrap stackup">
        <Panel title="Contract address">
          {TOKEN.isLive ? <><CopyLine value={BRAND.ca} href={explorerAddress(BRAND.ca)} /><p className="note" style={{ marginTop: 14 }}>Launched on {LAUNCHPAD.name}. Other tokens there carry the same name. This is the only address that is ours, so compare every character. <a href={LAUNCHPAD.tokenUrl(BRAND.ca)} target="_blank" rel="noreferrer">View on {LAUNCHPAD.name}</a></p></> : <div className="notice-box" data-testid="token-off"><b>There is no address yet.</b><p>It will appear on this page first. A token with this name that you find before that is not ours.</p></div>}
        </Panel>
        <Panel title="Token features (Concept)" text="Ideas, not promises. None of this is built, and any of it may change or be dropped."><div className="three">{CONCEPT.map(([t, d]) => <div key={t}><h3 className="h-xs">{t}</h3><p>{d}</p><span className="state">Concept</span></div>)}</div></Panel>
        <Panel title="What it will never be"><div className="prose"><p>A condition for getting your credit back. The credit contract does not know the token and cannot be changed to know it.</p><p>The token gives no share in anything and no claim against anyone. Its price can fall to zero.</p></div></Panel>
      </div>
    </main>
  );
}
