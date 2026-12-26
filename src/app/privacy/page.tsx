import { PageHero, Panel, Tag, type Label } from "@/components/site/Bits";
import { Dither } from "@/components/site/Dither";
import { PAGE_CODE, PUBLIC, SEALED, SEEN, type Row } from "@/lib/copy";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("privacy", "Every kind of data OMIRO touches, who can see it and how long it is kept: sealed, seen by us, or public on chain.");

const Table = ({ rows }: { rows: Row[] }) => (
  <table className="table">
    <thead><tr><th style={{ width: "24%" }}>Data</th><th style={{ width: "28%" }}>Who can see it</th><th>How and how long</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.what}><td>{r.what}</td><td className="lilac">{r.who}</td><td style={{ color: "var(--ink-2)" }}>{r.how}</td></tr>)}</tbody>
  </table>
);
const GROUPS: { kind: Label; text: string; rows: Row[] }[] = [
  { kind: "sealed", text: "We cannot read this, with the page as we published it.", rows: SEALED },
  { kind: "seen", text: "Not public, but not hidden from us either.", rows: SEEN },
  { kind: "chain", text: "Readable by anyone, for good. Nobody can delete it.", rows: PUBLIC },
];

export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title="Who sees what," soft="line by line" text="Private here means that we cannot read what you write. It does not mean that nobody knows you were here. The difference is on this page." art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />} />
      <div className="wrap stackup">
        {GROUPS.map((g) => <section key={g.kind} id={g.kind} className="panel"><h2><Tag kind={g.kind} long /></h2><p className="panel-lead" style={{ margin: "14px 0 12px" }}>{g.text}</p><Table rows={g.rows} /></section>)}
        <Panel title="The part you have to trust us with"><div className="prose"><p>{PAGE_CODE}</p></div></Panel>
        <Panel title="Kept, and for how long">
          <dl className="facts">
            <div><dt>Counters against abuse</dt><dd>Your IP address, or its network part, for up to ten minutes</dd></div>
            <div><dt>Free messages</dt><dd>A daily hash made with a random value. Both are gone after two days. While they exist, we could turn the hash back into your address.</dd></div>
            <div><dt>Blocked senders</dt><dd>If a message used tools that this chat does not offer: that daily hash or that wallet, for 24 hours</dd></div>
            <div><dt>Sign-in</dt><dd>A cookie on your side, and your wallet address on our server, 7 days or until you sign out</dd></div>
            <div><dt>A message on its way</dt><dd>Who pays for it, when it began and which places it holds, until it is booked. Never what is in it.</dd></div>
            <div><dt>Credit</dt><dd>Your signed limit for 31 days. The total used per wallet and period stays, so a charge can always be explained.</dd></div>
            <div><dt>This browser</dt><dd>Your talks and the wallet you chose. Delete them on the chat page, or clear the site&apos;s data in your browser.</dd></div>
            <div><dt>Not used at all</dt><dd>Analytics, advertising, trackers, outside fonts or scripts</dd></div>
          </dl>
        </Panel>
      </div>
    </main>
  );
}
