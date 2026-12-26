import Link from "next/link";
import { ModelList } from "@/components/live/ModelList";
import { Go, PageHero, Panel, Points, Tag } from "@/components/site/Bits";
import { Dither } from "@/components/site/Dither";
import { CARDS } from "@/lib/copy";
import { MARKUP_BPS, MAX_OUTPUT_TOKENS, MAX_SEALED_BYTES, MODEL, PROVIDER } from "@/config/limits";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("models", `One model is open: ${MODEL.name}, inside an enclave. The provider's other models and list prices, read live.`);

export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title="One model open," soft="on purpose" text={`We start with ${MODEL.name}: open weights, a low price, and a small enough window that the most one message can cost stays below a dollar.`} art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />}><Go href="/chat" className="btn btn-violet">Open chat</Go></PageHero>
      <div className="wrap models">
        <div className="stackup" style={{ marginTop: 0 }}>
          <Panel title="What runs in the enclave" text={`Prices in dollars for a million tokens. The open model is shown with our ${MARKUP_BPS / 100}% on top, the others at the list price of ${PROVIDER.name}.`}><ModelList /></Panel>
          <Panel title="Limits of the open model">
            <dl className="facts">
              <div><dt>Longest answer</dt><dd>{MAX_OUTPUT_TOKENS.toLocaleString("en-US")} tokens, set by us and enforced inside the enclave</dd></div>
              <div><dt>Longest message</dt><dd>{MAX_SEALED_BYTES / 1024} KB, earlier turns of the talk included. When a talk grows longer, its oldest turns are left out.</dd></div>
              <div><dt>Web, prices, balances</dt><dd>It sees none of them. It only knows what you write.</dd></div>
              <div><dt>Not allowed</dt><dd>See the <Link href="/terms" style={{ textDecoration: "underline" }}>terms of use</Link></dd></div>
            </dl>
          </Panel>
        </div>
        <aside className="side-labels" aria-label="Privacy labels">{CARDS.map((c) => <div key={c.kind} className={`label-card d-${c.kind}`} style={{ position: "relative" }}><Tag kind={c.kind} long /><p>{c.text}</p><Points rows={c.rows.slice(0, 3)} /></div>)}</aside>
      </div>
    </main>
  );
}
