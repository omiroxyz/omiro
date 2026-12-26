import { PageHero, Panel } from "@/components/site/Bits";
import { Dither } from "@/components/site/Dither";
import { creditsLive } from "@/config/contracts";
import { MODEL } from "@/config/limits";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("roadmap", "What is built, what is waiting, and what is only an idea so far.");

const STAGES: { title: string; items: [string, string, string][] }[] = [
  { title: "Now", items: [
    ["Enclave check and seal test", "Working", "In your browser, against real enclaves."],
    [`Chat with ${MODEL.name}`, "Built, waiting", "Opens when the provider account is set up."],
    ["Credit in ETH and USDG", creditsLive ? "Contract on chain" : "Built, waiting", creditsLive ? "Top-ups open together with paid messages. Withdrawing works at any time." : "Opens when the contract is deployed."],
  ] },
  { title: "Next", items: [
    ["Files", "Not started", "Ask about a document without it leaving the seal."],
    ["Token and wallet questions", "Not started", "Read public chain data and explain it. Explanation, not financial advice."],
    ["More models", "Not started", "Each with its own price, shown before you use it."],
    ["Outside review", "Not started", "Of the contract and the sealed path, before the caps go up."],
  ] },
  { title: "Later", items: [["Access for programs", "Idea", "The same sealed path for developers and agents."], ["$OMIRO features", "Idea", "See the token page."]] },
];

export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title="Built, waiting," soft="or only an idea" text="Three words for three states. There are no dates here, because we would be guessing." art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />} />
      <div className="wrap stackup">{STAGES.map((s) => <Panel key={s.title} title={s.title}><ol className="steps">{s.items.map(([t, st, d], i) => <li key={t}><span className="step-n">0{i + 1}</span><div><b>{t}</b><p>{d}</p></div><span className="step-s">{st}</span></li>)}</ol></Panel>)}</div>
    </main>
  );
}
