"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PAGES, PRODUCT_MENU, RESOURCE_MENU, labelOf } from "@/config/nav";
import { NavWallet } from "@/components/wallet/WalletButton";
import { Dither } from "@/components/site/Dither";
import { CloseIcon, MenuIcon } from "@/components/site/Icons";
import { Logo, Tag } from "@/components/site/Bits";

type Open = "product" | "resources" | null;
const Chevron = () => <svg viewBox="0 0 10 6" width="9" height="6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>;

/** White bar on the home page, black on the others. Both menus open on hover, click and keyboard. */
export function Header() {
  const path = usePathname();
  const [open, setOpen] = useState<Open>(null);
  const [sheet, setSheet] = useState(false);
  const [group, setGroup] = useState<Open>(null);
  const root = useRef<HTMLElement>(null);
  const timer = useRef(0);
  const [seenPath, setSeenPath] = useState(path);
  if (seenPath !== path) {
    setSeenPath(path);
    setOpen(null);
    setSheet(false);
  }

  useEffect(() => {
    if (!open && !sheet) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The focus goes back to the button that opened the menu; otherwise it would fall to the top of the page.
      const from = sheet ? "[data-testid=burger]" : `[data-testid=nav-${open}]`;
      root.current?.querySelector<HTMLElement>(from)?.focus();
      setOpen(null);
      setSheet(false);
    };
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(null);
    };
    window.addEventListener("keydown", key);
    document.addEventListener("pointerdown", away);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", away);
    };
  }, [open, sheet]);
  useEffect(() => {
    document.documentElement.classList.toggle("no-scroll", sheet);
    return () => document.documentElement.classList.remove("no-scroll");
  }, [sheet]);

  const hover = (m: Open) => ({
    onPointerEnter: (e: React.PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      window.clearTimeout(timer.current);
      setOpen(m);
    },
    onPointerLeave: (e: React.PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setOpen(null), 160);
    },
  });
  const top = (m: "product" | "resources", label: string) => (
    <button type="button" className={`nav-link ${open === m ? "is-open" : ""}`} aria-expanded={open === m} aria-controls={`menu-${m}`} onClick={() => setOpen(open === m ? null : m)} data-testid={`nav-${m}`}>
      {label} <Chevron />
    </button>
  );
  const row = (e: { href: string; text: string }) => (
    <Link key={e.href} href={e.href} className="menu-row">
      <b>{labelOf(e.href)}</b>
      <span>{e.text}</span>
    </Link>
  );

  return (
    <header ref={root} className="head">
      <div className="wrap head-in">
        <Link href="/" className="head-logo" aria-label="OMIRO home page"><Logo /></Link>
        <nav className="head-nav" aria-label="Main">
          <div className="nav-slot" {...hover("product")}>
            {top("product", "Product")}
            <div id="menu-product" className={`mega mega-wide ${open === "product" ? "show" : ""}`} inert={open !== "product"}>
              <Link href="/chat" className="mega-dark">
                {open === "product" ? <Dither tone="dark" cell={4} edge={0.7} floor={0.62} /> : null}
                <span className="eyebrow">Ask</span>
                <b>{PAGES.chat}</b>
                <span className="mega-text">Your words are sealed here and opened behind a check that your browser runs.</span>
                <span className="eyebrow">The three labels</span>
                <Tag kind="sealed" /><Tag kind="seen" /><Tag kind="chain" />
              </Link>
              <div className="mega-light">
                <span className="eyebrow">Check and pay</span>
                {PRODUCT_MENU.map(row)}
              </div>
            </div>
          </div>
          <Link href="/models" className="nav-link">{PAGES.models}</Link>
          <div className="nav-slot" {...hover("resources")}>
            {top("resources", "Resources")}
            <div id="menu-resources" className={`mega mega-list ${open === "resources" ? "show" : ""}`} inert={open !== "resources"}>
              {RESOURCE_MENU.map(row)}
              <Link href="/roadmap" className="mega-more">{PAGES.roadmap} ›</Link>
            </div>
          </div>
        </nav>
        <div className="head-act">
          <NavWallet />
          <Link href="/chat" className="btn btn-violet">Open chat</Link>
        </div>
        <button type="button" className="burger" aria-expanded={sheet} aria-controls="sheet" aria-label={sheet ? "Close menu" : "Open menu"} onClick={() => setSheet(!sheet)} data-testid="burger">
          {sheet ? <CloseIcon size={22} /> : <MenuIcon size={22} />}
        </button>
      </div>
      <div id="sheet" className={`sheet ${sheet ? "show" : ""}`} inert={!sheet}>
        {(["product", "resources"] as const).map((m, i) => (
          <div key={m} style={{ order: i * 2 }} className="sheet-box">
            <button type="button" aria-expanded={group === m} onClick={() => setGroup(group === m ? null : m)}>{m === "product" ? "Product" : "Resources"} <Chevron /></button>
            {group === m ? (
              <div>
                {m === "product" ? <Link href="/chat">{PAGES.chat}</Link> : null}
                {(m === "product" ? PRODUCT_MENU : RESOURCE_MENU).map((e) => <Link key={e.href} href={e.href}>{labelOf(e.href)}</Link>)}
                {m === "resources" ? <><Link href="/roadmap">{PAGES.roadmap}</Link><Link href="/token">{PAGES.token}</Link></> : null}
              </div>
            ) : null}
          </div>
        ))}
        <Link href="/models" className="sheet-box sheet-link" style={{ order: 1 }}>{PAGES.models}</Link>
        <div className="sheet-act" style={{ order: 5 }}>
          <NavWallet />
          <Link href="/chat" className="btn btn-violet">Open chat</Link>
        </div>
      </div>
    </header>
  );
}
