import Link from "next/link";
import { CheckPanel } from "@/components/live/CheckPanel";
import { SealTest } from "@/components/live/SealTest";
import { PageHero, Panel } from "@/components/site/Bits";
import { Dither } from "@/components/site/Dither";
import { BRAND } from "@/config/brand";
import { PROVIDER, ROUTER_REPO } from "@/config/limits";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("verify", "Run the enclave check in your own browser: four steps against a real enclave, then four changed reports that must be refused.");

export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title="Do not trust us," soft="check it" text="Your browser asks an enclave for proof and checks it here. Our server only passes the bytes along and has no say in the result." art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />} />
      <div className="wrap stackup">
        <Panel title="Four steps, then four tricks" text="First the real report. Then the same report with one thing changed each time. A check that accepts everything would be worthless, so watch it refuse."><CheckPanel /></Panel>
        <Panel title="Send something through" text="One sentence, sealed to the enclave that was just checked, and its sealed reply."><SealTest /></Panel>
        <Panel title="What this proves, and what it does not">
          <div className="prose">
            <p><b>It proves</b> that a genuine processor of the named maker runs the published code of the router enclave at this moment, and that the key your messages are sealed to belongs to it.</p>
            <p><b>It does not show you</b> the check of the machine that holds the model. The router does that one. Its code is public and part of what you check here, so you can read how it decides: <code>{ROUTER_REPO}</code>.</p>
            <p><b>It cannot prove</b> that the hardware has no flaw, that the published code has none, or that an answer is right. And it cannot check this page: you got the checking code from us. {BRAND.hasGithub ? <>To check from outside, run <code>npm run check-enclave</code> in <a href={BRAND.github}>our source code</a> or use the provider&apos;s own tools</> : <>To check from outside, use the provider&apos;s own tools</>} at {PROVIDER.docs.replace("https://", "")}.{BRAND.hasGithub ? "" : " Our own command-line check will be public with the source code."}</p>
            <p><Link href="/security">All limits and risks</Link></p>
          </div>
        </Panel>
      </div>
    </main>
  );
}
