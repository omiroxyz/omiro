import Link from "next/link";
import { Go, PageHero, Panel, Points } from "@/components/site/Bits";
import { Dither } from "@/components/site/Dither";
import { MODEL, PROVIDER } from "@/config/limits";
import { PAGE_CODE } from "@/lib/copy";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("enclave", "What happens between your keyboard and the model: the check, the seal, our relay, the enclave, and what each party can see.");

const PATH: [string, string][] = [
  ["Your browser asks for proof", "It makes up a random number and requests a report from an enclave. The report comes signed by the processor and names the exact code that is running."],
  ["It checks the proof", "Four steps: the report is fresh, the code was built in public, the processor is genuine, and code and key belong together. One failure ends it, and nothing is sent."],
  ["It seals your message", "With HPKE, an open standard, to the key from the checked report. From here on only that enclave can open it."],
  ["Our server passes it on", "It checks your free messages or credit, adds the account key for the provider, and forwards the sealed bytes to an enclave address from the provider's current list. It has no key to open them."],
  ["The model answers", `The router enclave opens the message and hands it to ${MODEL.name}, on a machine that the router has verified itself. The answer is sealed there.`],
  ["Your browser opens the answer", "Each piece as it arrives. If a single bit was changed on the way, that piece does not open. If the end is missing, the page says that the answer is not complete."],
];

export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title="From your keyboard" soft="to the model" text={`The model runs at ${PROVIDER.name}, in memory that the machine's own operator is not meant to be able to read. Here is the whole way there and back.`} art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />}>
        <Go href="/verify" className="btn btn-violet">Run the check</Go><Go href="/chat" className="btn btn-dark">Open chat</Go>
      </PageHero>
      <div className="wrap stackup">
        <section className="panel split">
          <div>
            <h2 className="h-sm">Six stops, one round trip</h2>
            <div className="acc" style={{ marginTop: 20 }}>
              {PATH.map(([t, d], i) => <details key={t} name="path" open={i === 0}><summary><i>0{i + 1}</i>{t}</summary><p>{d}</p></details>)}
            </div>
          </div>
          <div className="split-art"><Dither tone="dark" cell={6} edge={0.42} floor={0.32} /></div>
        </section>
        <div className="trio" style={{ marginTop: 0 }}>
          <Panel title="Held up by"><Points rows={[["yes", "Open code for router and verifier"], ["yes", "A public log of what was built"], ["yes", "Signatures by the processor"], ["yes", "Encryption end to end to the enclave"]]} /></Panel>
          <Panel title="Rests on trust in"><Points rows={[["part", "AMD and NVIDIA as chip makers"], ["part", "The router's check of the model machine"], ["part", "The provider's usage numbers"], ["part", "This page being the published one"]]} /></Panel>
          <Panel title="Not claimed"><Points rows={[["no", "That answers are right"], ["no", "That nobody knows you use it"], ["no", "That hardware cannot be broken"], ["no", "That our server sees nothing at all"]]} /></Panel>
        </div>
        <Panel title="The weak spot nobody likes to mention"><div className="prose"><p>{PAGE_CODE}</p><p>Every site that encrypts in the browser has this problem. What we do about it: the page loads no outside scripts, its normal requests can reach only our address, and it carries no trackers. The code is meant to be public before launch so that anyone can compare. An app you install, which would settle it better, is not planned yet.</p><p><Link href="/privacy">The full privacy label</Link></p></div></Panel>
      </div>
    </main>
  );
}
