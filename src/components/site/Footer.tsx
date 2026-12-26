import Link from "next/link";
import { BRAND, CHAIN, TOKEN, explorerAddress } from "@/config/brand";
import { PROVIDER } from "@/config/limits";
import { FOOTER, PAGES } from "@/config/nav";
import { GithubIcon, XIcon } from "@/components/site/Icons";
import { Logo } from "@/components/site/Bits";
import { CopyLine } from "@/components/site/CopyLine";

export function Footer() {
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <div className="foot-brand">
          <Logo />
          <p>Private AI chat for people who move money. Your browser checks the enclave, seals the message, and only then sends it. Built on {CHAIN.name}.</p>
          <p className="eyebrow">{BRAND.symbol} contract address</p>
          {TOKEN.isLive ? <CopyLine value={BRAND.ca} href={explorerAddress(BRAND.ca)} /> : <div className="ca-off" data-testid="ca">Not launched yet. Any address you see elsewhere is not ours.</div>}
        </div>
        {FOOTER.map((c) => (
          <nav key={c.title} aria-label={c.title} className="foot-col">
            <p className="eyebrow">{c.title}</p>
            {c.links.map((k) => <Link key={k} href={`/${k}`}>{PAGES[k]}</Link>)}
          </nav>
        ))}
        {BRAND.hasX || BRAND.hasGithub ? (
          <div className="foot-col">
            <p className="eyebrow">Find us</p>
            <div className="foot-social">
              {BRAND.hasX ? <a href={BRAND.x} target="_blank" rel="noreferrer" aria-label={`${BRAND.name} on X`}><XIcon size={17} /></a> : null}
              {BRAND.hasGithub ? <a href={BRAND.github} target="_blank" rel="noreferrer" aria-label={`${BRAND.name} source code`}><GithubIcon size={18} /></a> : null}
            </div>
          </div>
        ) : null}
      </div>
      <div className="wrap foot-end">
        <span className="foot-legal"><Link href="/terms">{PAGES.terms}</Link><Link href="/privacy">{PAGES.privacy}</Link></span>
        <span>© 2026 {BRAND.name}. The enclaves are run by {PROVIDER.name}, an independent company. {BRAND.name} is not affiliated with {PROVIDER.name} or Robinhood Markets, Inc. Answers can be wrong and are not financial advice.</span>
      </div>
      <div className="wrap foot-word" aria-hidden="true">{BRAND.name}</div>
    </footer>
  );
}
