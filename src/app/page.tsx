import Link from "next/link";
import { CHAIN } from "@/config/brand";
import { RULES, creditsLive } from "@/config/contracts";
import { FREE, MARKUP_BPS, MODEL } from "@/config/limits";
import { HomeChat, LivePrice } from "@/components/live/HomeBits";
import { Layers } from "@/components/live/Layers";
import { SealTest } from "@/components/live/SealTest";
import { Go, Marquee, Points, Tag, type Label } from "@/components/site/Bits";
import { Dither } from "@/components/site/Dither";
import { Reveal } from "@/components/site/Reveal";
import { Tilt } from "@/components/site/Tilt";
import { CARDS, CHAT_CLOSED, NO_PARTNER, faq } from "@/lib/copy";
import { chatOpen } from "@/lib/server/open";

/** Rendered for each request, so the words about the chat follow what this server can do now. */
export const dynamic = "force-dynamic";

const STANDARDS = ["AMD SEV-SNP", "Sigstore", "HPKE, RFC 9180", "AES-256-GCM", "EIP-712", "Chainlink ETH / USD", CHAIN.name];
const CHIPS: [string, Label][] = [["Your words", "sealed"], ["The time you wrote", "seen"], ["Top-ups", "chain"], ["The answers", "sealed"], ["Message size", "seen"], ["Withdrawals", "chain"], ["Your IP address", "seen"], ["Charged totals", "chain"], ["Token count", "seen"]];
const PAPERS = [
  { href: "/privacy", tag: "Privacy", name: "The label", text: "Every kind of data, who can see it, and for how long", lines: ["What you write: the enclave", "The answers: the enclave and you", "Your IP address: us", "Your wallet: us, once connected", "Top-ups: everyone", "Charges: everyone", "The page itself: served by us"] },
  { href: "/evidence", tag: "Tests", name: "The evidence", text: "What was tested and how, next to what was not", lines: ["Real browser, real enclave", "Four changed reports, refused", "Sealed round trip", "A marked sentence, searched for", "Contract: unit, fuzz, invariant", "Not tested: a real answer", "Not tested: the live chain"] },
  { href: "/security", tag: "Powers", name: "The limits", text: "Who holds which power, and how money can be lost", lines: ["You: take out unused credit", "Operator: charge what you signed", "Owner: stop new top-ups", "Owner: no use of old limits", "Provider: reports the usage", "Ten ways to lose money", "What the hardware rests on"] },
  { href: "/docs", tag: "Rules", name: "The handbook", text: "Each step and number, from first message to last refund", lines: ["1. Check the enclave", "2. Seal and send", "3. Read and check the answer", "4. Add credit", "5. Sign a limit", "6. Take the rest back", "Numbers and caps"] },
];

export default function Home() {
  const open = chatOpen();
  return (
    <main id="content" className="light">
      <section className="wrap hero">
        <div className="card-violet hero-box">
          <Dither tone="violet" cell={6} edge={0.6} floor={0.52} />
          <Link href="/models" className="pill">{MODEL.name}, inside a secure enclave <span aria-hidden="true">›</span></Link>
          <p className="eyebrow">Private AI for people who move money</p>
          <h1 className="h-xl"><span>Think out loud.</span><span className="soft">Privately.</span></h1>
          <p className="hero-lead">Your browser checks a secure enclave, seals your message to it, and only then sends it. Our server cannot read the words. It does see when you write and how much.</p>
          <div className="row center-row" style={{ marginTop: 0 }}>
            <Go href="/chat" className="btn btn-white btn-big">Open chat <span aria-hidden="true">→</span></Go>
            <Go href="#check" className="btn btn-glass btn-big">Watch it check</Go>
          </div>
          <p className="hero-note" data-testid="hero-note">{open ? null : <>{CHAT_CLOSED}<br /></>}{NO_PARTNER}</p>
        </div>
        <div className="strip">
          <p className="eyebrow">Technology this site uses</p>
          <Marquee label="Standards and services in use">{STANDARDS.map((s) => <span key={s} className="strip-item">{s}</span>)}</Marquee>
        </div>
      </section>

      <Layers />

      <section className="wrap block">
        <Reveal className="block-head">
          <h2 className="h-2">Who sees what, <span className="vio">in three labels</span></h2>
          <p className="lead">Private does not mean invisible. So every piece of data on this site carries a label that says who can look at it, including us.</p>
        </Reveal>
        <Marquee label="Examples of labelled data">{CHIPS.map(([t, k]) => <span key={t} className="fact-chip">{t} <Tag kind={k} /></span>)}</Marquee>
        <div className="trio">
          {CARDS.map((c) => (
            <Tilt key={c.kind} className={`label-card d-${c.kind}`}>
              <div className="between"><Tag kind={c.kind} long /><Link href={`/privacy#${c.kind}`} className="btn btn-dark" aria-label={`Details: ${c.end[0]}`}>Details ›</Link></div>
              <p>{c.text}</p>
              <Points rows={c.rows} />
              <div className="card-end"><b>{c.end[0]}</b><span>{c.end[1]}</span></div>
            </Tilt>
          ))}
        </div>
        <div className="row center-row"><Go href="/chat" className="btn btn-violet">Open chat</Go><Go href="/privacy" className="btn btn-line">Read the full label</Go></div>
      </section>

      <section className="wrap" id="seal">
        <div className="card-dark dots-bg proof">
          <Dither tone="dark" cell={4} edge={0.55} floor={0.42} />
          <div className="proof-head">
            <h2 className="h-md">Change one bit, <span className="lilac">it stays shut</span></h2>
            <div className="row"><Go href="/enclave" className="btn btn-violet">How it works</Go><Go href="/verify" className="btn btn-dark">Try to fool it</Go></div>
          </div>
          <div className="trio">
            <Tilt className="mini-card"><h3 className="h-xs">No proof, no message</h3><p>If any of the four checks fails, the chat stops there. There is no button to send anyway.</p></Tilt>
            <Tilt className="mini-card"><h3 className="h-xs">Sealed on this side</h3><p>The key exchange happens in your browser. We pass on bytes we cannot open. We still see their size and the time.</p></Tilt>
            <Tilt className="mini-card"><h3 className="h-xs">Answers too</h3><p>Each answer comes back sealed. A changed piece does not open, and an answer that was cut off is marked as such.</p></Tilt>
          </div>
          <SealTest />
        </div>
      </section>

      <section className="wrap block">
        <Reveal className="block-head">
          <h2 className="h-2">Pay for what you use, <span className="vio">take back</span> the rest</h2>
          <p className="lead">{open ? `${FREE.perVisitor} messages a day are free and need no wallet. For more, put` : `The plan: ${FREE.perVisitor} messages a day free, without a wallet. For more, put`} a few dollars of ETH or USDG into a contract, sign how much may be spent, and take back what is left after a one-hour wait.</p>
        </Reveal>
        <div className="duo">
          <Tilt className="duo-card duo-light" id="credit-card">
            <small>On {CHAIN.name}{creditsLive ? "" : ", not deployed yet"}</small>
            <h3 style={{ marginTop: 12 }}>The rules hold your credit, we do not</h3>
            <p>Charges need <b>your signature</b>, and stop at the sum you signed. Withdrawals need nobody&apos;s approval. Small caps keep a mistake small.</p>
            <div className="duo-num">{RULES.ethWalletCap} ETH or {RULES.usdgWalletCap} USDG</div>
            <span>is the most one wallet can hold there</span>
            <Link href="/credits">Look at credit ›</Link>
          </Tilt>
          <Tilt className="duo-card duo-dark">
            <h3>One model, one price</h3>
            <p><b>{MODEL.name}</b> at the provider&apos;s list price plus {MARKUP_BPS / 100}%. That share pays for the charges on chain and for this server. No plan.</p>
            <Marquee label="What a price is made of">{["Your question", "Earlier turns of the talk", "The answer", "Rounded once, up", "You pay the reported cost"].map((t) => <span key={t} className="fact-chip">{t}</span>)}</Marquee>
            <LivePrice />
            <Link href="/models">Compare the models ›</Link>
          </Tilt>
        </div>
      </section>

      <section className="wrap">
        <div className="card-violet papers">
          <div className="papers-head">
            <div><h2 className="h-2">Read it <span className="soft">before you trust it</span></h2><p>We would rather lose you to an honest limit than keep you with a vague promise. Four short documents say what holds and what does not.</p></div>
            <Go href="/docs" className="btn btn-white">Open the handbook ›</Go>
          </div>
          <div className="stacks">
            {PAPERS.map((p) => (
              <Link key={p.href} href={p.href} className="stack">
                <span className="sheets" aria-hidden="true"><i /><i /><i /><span className="page"><b>{p.name}</b>{p.lines.map((l) => <span key={l}>{l}</span>)}</span></span>
                <span className="eyebrow">{p.tag}</span>
                <h3>{p.name}</h3>
                <p>{p.text}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="wrap">
        <div className="card-dark dots-bg closing">
          <Dither tone="dim" cell={4} edge={0.5} floor={0.3} />
          <p className="eyebrow">Your turn</p>
          <h2 className="h-md">Ask before you move</h2>
          <p>An approval, a swap, a strange message. Put it into words here first.</p>
          <HomeChat />
        </div>
      </section>

      <section className="wrap block">
        <div className="block-head"><h2 className="h-2">Plain <span className="vio">answers</span></h2></div>
        <div className="faq">{faq(open).map((f) => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
      </section>
    </main>
  );
}
