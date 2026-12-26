import Link from "next/link";
import { BRAND } from "@/config/brand";
import { ASSETS_IMG } from "@/config/assets";

/** The mark and the name. */
export function Logo({ big = false }: { big?: boolean }) {
  return (
    <span className={`logo ${big ? "logo-big" : ""}`}>
      <img src={ASSETS_IMG.mark} alt="" width={34} height={34} />
      <span>{BRAND.name}</span>
    </span>
  );
}

export type Label = "sealed" | "seen" | "chain";
export const LABELS: Record<Label, { name: string; long: string; level: number; read: string }> = {
  sealed: { name: "Sealed", long: "Sealed: closed to us", level: 3, read: "three squares out of three" },
  seen: { name: "Seen by us", long: "Seen by us: not public", level: 2, read: "two squares out of three" },
  chain: { name: "On chain", long: "On chain: public", level: 1, read: "one square out of three" },
};
/** A privacy label: a name and three squares. */
export function Tag({ kind, long = false }: { kind: Label; long?: boolean }) {
  const l = LABELS[kind];
  return (
    <span className={`tag tag-${kind}`}>
      {long ? l.long : l.name}
      <span className="tag-sq" aria-hidden="true">
        {[1, 2, 3].map((n) => <i key={n} className={n <= l.level ? "on" : ""} />)}
      </span>
      <span className="sr">, {l.read}</span>
    </span>
  );
}

export type Mark = "yes" | "part" | "no";
export function Points({ rows }: { rows: [Mark, string][] }) {
  const word = { yes: "Yes: ", part: "In part: ", no: "No: " };
  return (
    <ul className="points">
      {rows.map(([m, t]) => (
        <li key={t} className={`pt-${m}`}>
          <span aria-hidden="true">{m === "yes" ? "✓" : m === "part" ? "~" : "×"}</span>
          <span><span className="sr">{word[m]}</span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

/** Rows that move sideways without end. Copies are hidden from screen readers; it stands still with reduced motion. */
export function Marquee({ children, label, className = "" }: { children: React.ReactNode; label: string; className?: string }) {
  return (
    <div className={`marquee ${className}`} role="group" aria-label={label}>
      <div className="marquee-row">{children}</div>
      <div className="marquee-row" aria-hidden="true">{children}</div>
      <div className="marquee-row" aria-hidden="true">{children}</div>
    </div>
  );
}

export function Go({ href, children, className = "btn btn-ink" }: { href: string; children: React.ReactNode; className?: string }) {
  return <Link href={href} className={className}>{children}</Link>;
}

/** Heading of an inner page: a dark card with the dotted art behind it. */
export function PageHero({ title, soft, text, children, art }: { title: string; soft?: string; text: string; children?: React.ReactNode; art?: React.ReactNode }) {
  return (
    <section className="wrap page-hero">
      <div className="card-dark page-hero-box">
        {art}
        <div className="page-hero-copy">
          <h1 className="h-lg">{title} {soft ? <span className="soft">{soft}</span> : null}</h1>
          <p>{text}</p>
          {children ? <div className="row">{children}</div> : null}
        </div>
      </div>
    </section>
  );
}

/** A block of an inner page. */
export function Panel({ title, text, children, id, className = "" }: { title?: string; text?: string; children?: React.ReactNode; id?: string; className?: string }) {
  return (
    <section className={`panel ${className}`} id={id}>
      {title ? <h2 className="h-sm">{title}</h2> : null}
      {text ? <p className="panel-lead">{text}</p> : null}
      {children}
    </section>
  );
}
