import Link from "next/link";
import { PageHero, Panel } from "@/components/site/Bits";
import { Dither } from "@/components/site/Dither";
import { LOSS, PAGE_CODE, POWERS } from "@/lib/copy";
import { pageMeta } from "@/lib/page";

export const metadata = pageMeta("security", "Who holds which power over credit, how money can be lost, what the enclave rests on, and how to report a problem.");

export default function Page() {
  return (
    <main id="content" className="dark">
      <PageHero title="What can" soft="go wrong" text="Every party with a power is listed here, with what that power allows and where it ends." art={<Dither tone="dark" cell={5} edge={0.7} floor={0.35} />} />
      <div className="wrap stackup">
        <Panel title="Who can do what"><table className="table"><thead><tr><th style={{ width: "22%" }}>Who</th><th style={{ width: "39%" }}>Can</th><th>Cannot</th></tr></thead><tbody>{POWERS.map((p) => <tr key={p.who}><td>{p.who}</td><td style={{ color: "var(--ink-2)" }}>{p.can}</td><td style={{ color: "var(--ink-2)" }}>{p.cannot}</td></tr>)}</tbody></table></Panel>
        <Panel title="How money can be lost"><div className="prose"><ul>{LOSS.map((l) => <li key={l}>{l}</li>)}</ul></div></Panel>
        <Panel title="How a message could be read by others">
          <div className="prose"><ul>
            <li>{PAGE_CODE}</li>
            <li>The enclave is only as good as its chips. Attacks on this kind of hardware have been published, most of them with physical access to the machine.</li>
            <li>The code in the enclave is public, but public code can still have mistakes.</li>
            <li>Anyone who can use your browser can read the talks kept in it. A browser extension with access to the page can too.</li>
            <li>The size and time of your messages are visible to us and could hint at their subject.</li>
          </ul></div>
        </Panel>
        <Panel title="Where the site is strict">
          <div className="prose"><ul>
            <li>No message leaves the browser unless all four steps of the check have passed. There is no way around it in the page.</li>
            <li>Sealed bytes go only to the router addresses the provider lists at that moment, whatever a request asks for. Cookies and address headers are removed first.</li>
            <li>If the store with the counters is out of reach, sending is off. It never falls back to unlimited. The most a message could cost is counted before it is sent.</li>
            <li>The server&apos;s wallet can call one function of one contract, tries every charge before sending it, and has a ceiling for gas and for transactions per day. If it cannot charge, paid messages are off.</li>
          </ul></div>
        </Panel>
        <Panel title="Never do this"><div className="prose"><p>Do not write a recovery phrase or private key into any chat, this one included. No answer needs it. Nobody from OMIRO will ask for it or write to you first.</p><p>No outside review of the contract or the site has taken place. <Link href="/evidence">What we tested ourselves</Link></p></div></Panel>
      </div>
    </main>
  );
}
