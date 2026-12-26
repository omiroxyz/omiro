"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { MARKUP_BPS, MODEL } from "@/config/limits";
import { MISSING_CHARGE_USD } from "@/lib/enclave/meter";
import { storageKey } from "@/config/storage";
import { useAccount } from "@/components/live/useAccount";
import { useLocalStore } from "@/components/wallet/useLocalStore";
import { useWalletModal } from "@/components/wallet/WalletButton";
import { useWallet } from "@/components/wallet/WalletProvider";
import { Tag } from "@/components/site/Bits";
import { ArrowUp, LockIcon, PlusIcon } from "@/components/site/Icons";
import { putTalk, requestBody, sseReader, streamText, titleOf, tooLong, type Talk, type Turn } from "@/lib/chat-text";
import { openLine, reopen, type Exchange, type Line } from "@/lib/enclave/open";
import { STEP_NAME, money } from "@/lib/words";
import type { Layer } from "@/lib/enclave/check";

type Pay = "free" | "eth" | "usdg";
type Seal = { state: "none" | "checking" | "ok" | "failed"; host?: string; tag?: string; key?: string; validUntil?: string; steps?: { layer: string; status: string }[]; why?: string };
type Proof = { bytes: number; same: boolean; whole: boolean; refused: boolean } | "busy";
/** An answer of this visit: its sealed copy, and the text as it was opened, without our own notes. */
type Kept = { x: Exchange; got: string };
const uid = () => crypto.randomUUID();

/** Bold and code marks of an answer; everything else stays plain text, so an answer can never put markup into the page. */
function Words({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((p, i) =>
        p.startsWith("**") && p.endsWith("**") && p.length > 4 ? <b key={i}>{p.slice(2, -2)}</b> : p.startsWith("`") && p.endsWith("`") && p.length > 2 ? <code key={i}>{p.slice(1, -1)}</code> : p,
      )}
    </>
  );
}

/** The chat. `full` shows the list of kept talks and the enclave panel; without it, it is the small box of the home page. */
export function ChatBox({ full = false, examples }: { full?: boolean; examples: string[] }) {
  const { address } = useWallet();
  const { open: openWallet } = useWalletModal();
  const account = useAccount();
  const { status, signedIn, refresh } = account;
  const [talks, setTalks] = useLocalStore<Talk[]>(storageKey("talks"), []);
  const [talkId, setTalkId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [live, setLive] = useState<{ turns: Turn[]; partial: string } | null>(null);
  const [pay, setPay] = useState<Pay>("free");
  const [seal, setSeal] = useState<Seal>({ state: "none" });
  const [notice, setNotice] = useState<{ text: string; link?: { href: string; label: string }; details?: string } | null>(null);
  const [proofs, setProofs] = useState<Record<string, Proof>>({});
  const line = useRef<Line | null>(null);
  const abort = useRef<AbortController | null>(null);
  const answers = useRef(new Map<string, Kept>());
  const end = useRef<HTMLDivElement>(null);
  const talk = talks.find((t) => t.id === talkId) ?? null;
  const turns = live?.turns ?? talk?.turns ?? [];

  /** Checks the enclave, or confirms that the last check still holds. Throws when it does not: then nothing is sent. */
  const secure = useCallback(async (): Promise<Line> => {
    setSeal((s) => (s.state === "ok" ? s : { state: "checking" }));
    try {
      line.current ??= await openLine("/api/chat");
      const c = await line.current.check();
      if (c.steps.length < 4 || c.steps.some((s) => s.status !== "passed")) throw new Error("a step of the check did not pass");
      setSeal({ state: "ok", host: line.current.host, ...c });
      return line.current;
    } catch (e) {
      line.current = null;
      const why = e instanceof Error ? e.message : "unknown reason";
      setSeal({ state: "failed", why });
      throw Object.assign(new Error("The enclave could not prove itself, so nothing was sent."), { details: why.slice(0, 300) });
    }
  }, []);

  useEffect(() => {
    if (!full) return;
    const t = setTimeout(() => void secure().catch(() => undefined), 0);
    return () => clearTimeout(t);
  }, [full, secure]);
  useEffect(() => {
    if (full && turns.length) end.current?.scrollIntoView({ block: "nearest" });
  }, [full, turns.length, live?.partial]);

  const send = async (text: string) => {
    const words = text.trim();
    if (!words || live) return;
    setNotice(null);
    if (tooLong(words)) return setNotice({ text: "This message is too long. Shorten it a little." });
    const id = talkId ?? uid();
    const asked: Turn[] = [...(talk?.turns ?? []), { role: "user", text: words }];
    setTalkId(id);
    setDraft("");
    setLive({ turns: asked, partial: "" });
    const giveBack = (n: NonNullable<typeof notice>) => {
      setNotice(n);
      setDraft(words);
      setLive(null);
    };
    let got = "";
    let sealed: Exchange | null = null;
    const keep = (note = "") => {
      if (sealed) answers.current.set(`${id}:${asked.length}`, { x: sealed, got });
      setTalks((all) => putTalk(all, { id, title: titleOf(asked[0].text), at: Date.now(), turns: [...asked, { role: "assistant", text: note ? `${got}\n\n[${note}]` : got }] }));
      setLive(null);
    };
    try {
      const l = await secure();
      abort.current = new AbortController();
      const x = await l.send(requestBody(asked), { "x-omiro-pay": pay }, abort.current.signal);
      if (!x.response.ok) {
        const e = ((await x.response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null)?.error;
        const links: Record<string, { href: string; label: string }> = { free_used: { href: "/credits", label: "Add credit" }, no_limit: { href: "/credits", label: "Set a limit" }, limit_used: { href: "/credits", label: "Raise the limit" }, pair_changed: { href: "/credits", label: "Sign a new limit" }, limit_ended: { href: "/credits", label: "Renew the limit" }, no_credit: { href: "/credits", label: "Add credit" }, leaving: { href: "/credits", label: "Open credit" } };
        giveBack({ text: e?.message ?? "The message was not accepted. Nothing was charged.", link: links[e?.code ?? ""] });
        void refresh();
        return;
      }
      sealed = x;
      const { read, ending } = sseReader();
      const reader = x.response.body!.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        got += read(value);
        setLive({ turns: asked, partial: got });
      }
      if (!got) throw new Error(ending.full ? "The model used up the length of an answer before it wrote one. Ask in smaller steps." : "The model sent an empty answer.");
      // Each piece was sealed, but only the closing line shows that none is missing.
      if (!ending.whole) throw new Error("cut");
      keep(ending.full ? "This answer reached the longest length and stops here. It is not finished." : "");
    } catch (e) {
      const stopped = abort.current?.signal.aborted;
      if (got) {
        keep(stopped ? "Stopped by you. The answer is not complete." : "The answer broke off here. It is not complete.");
        if (!stopped) setNotice({ text: "This answer was cut off: its end did not arrive or did not open. A missing part can change the meaning, so do not act on it. Ask again." });
      } else {
        const why = e instanceof Error ? e.message : "";
        giveBack({ text: stopped ? "Stopped." : /decrypt/i.test(why) ? "The answer did not open: it was changed or damaged on the way. It is not shown." : why && why !== "cut" ? why : "The message could not be sent.", details: (e as { details?: string } | null)?.details });
      }
    }
    abort.current = null;
    setTimeout(() => void refresh(), 600);
  };

  const prove = async (key: string, text: string) => {
    const kept = answers.current.get(key);
    if (!kept) return;
    const { x, got } = kept;
    setProofs((p) => ({ ...p, [key]: "busy" }));
    const [whole, broken] = [await reopen(x, false), await reopen(x, true)];
    let copy = { text: "", whole: false };
    try {
      if (whole.opened) copy = streamText(whole.text);
    } catch {
      // the stream holds an error of the model: not a whole answer
    }
    setProofs((p) => ({ ...p, [key]: { bytes: x.wire.received.reduce((n, c) => n + c.byteLength, 0), same: whole.opened && copy.text === got && text.startsWith(got), whole: copy.whole, refused: !broken.opened } }));
  };

  const closed = status && !status.chatOpen;
  const payable = (a: "eth" | "usdg") => signedIn && status?.ledgers && status.ledgers[a].limit && status.ledgers[a].worthMicro > 0;
  const sealWord = { none: "Checked before the first message", checking: "Checking the enclave", ok: "Enclave checked", failed: "Check failed" }[seal.state];

  return (
    <div className={`chat ${full ? "chat-full" : "chat-small"}`} data-testid="chat">
      <div className="chat-main">
        <div className="chat-bar">
          <span className={`chat-seal s-${seal.state}`} data-testid="chat-seal" data-state={seal.state}><LockIcon size={13} /> {sealWord}</span>
          <span className="chat-model">{MODEL.name}</span>
        </div>
        {full || turns.length ? (
          <div className="chat-log" role="log" aria-live="off" tabIndex={0} aria-label="Messages">
            {turns.length === 0 ? <div className="chat-empty"><h2 className="h-sm">What are you weighing up?</h2><p>Your words are sealed in this browser. Our server passes on bytes it cannot open. Talks are stored only here, until you delete them.</p></div> : null}
            {turns.map((t, i) => {
              const key = `${talkId}:${i}`;
              const p = proofs[key];
              return (
                <article key={i} className={`msg msg-${t.role}`} data-testid={`msg-${t.role}`}>
                  <span className="msg-who">{t.role === "user" ? "You" : "OMIRO"}</span>
                  <div className="msg-text"><Words text={t.text} /></div>
                  {/* The sealed copy lives in memory only, so older answers have no button. */}
                  {t.role === "assistant" && answers.current.has(key) ? (
                    <div className="msg-proof">
                      {p && p !== "busy" ? <span className={p.same && p.whole && p.refused ? "good" : "bad"} data-testid="proof">{!p.whole ? "Failed: the closing mark is missing, so this answer is not complete." : p.same ? `The ${p.bytes} sealed bytes open to exactly this answer, up to its closing mark.` : "The sealed copy does not match this answer."} {p.refused ? "With one bit changed they do not open." : "A changed copy opened: please report it."}</span> : <button type="button" className="link" disabled={p === "busy"} onClick={() => prove(key, t.text)} data-testid="prove">Check this answer</button>}
                    </div>
                  ) : null}
                </article>
              );
            })}
            {live ? <article className="msg msg-assistant is-live"><span className="msg-who">OMIRO</span><div className="msg-text">{live.partial ? <Words text={live.partial} /> : <span className="dots"><i /><i /><i /><span className="sr">{seal.state === "ok" ? "Waiting for the answer" : "Checking the enclave"}</span></span>}</div></article> : null}
            <div ref={end} />
          </div>
        ) : null}
        {turns.length === 0 ? (
          <div className="chips" aria-label="Example questions">
            {examples.map((e) => <button key={e} type="button" className="chip" onClick={() => setDraft(e)}>{e}</button>)}
          </div>
        ) : null}
        {closed ? <p className="note warn" data-testid="chat-closed">The chat is not open yet, so sending is off. The enclave check and the seal test already work: <Link href="/verify">try them</Link>.</p> : null}
        {notice ? <div className="note bad" role="alert" data-testid="chat-notice">{notice.text} {notice.link ? <Link href={notice.link.href}>{notice.link.label}</Link> : null}{notice.details ? <details><summary>Details</summary>{notice.details}</details> : null}</div> : null}
        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault();
            void send(draft);
          }}
        >
          <label className="sr" htmlFor={full ? "ask-full" : "ask-home"}>Your message</label>
          <textarea
            id={full ? "ask-full" : "ask-home"}
            rows={full ? 3 : 2}
            value={draft}
            placeholder="Write it here. It is sealed before it leaves."
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (!closed) void send(draft);
              }
            }}
          />
          <div className="ask-row">
            <label className="ask-pay">
              <span className="sr">Pay with</span>
              <select value={pay} onChange={(e) => setPay(e.target.value as Pay)} data-testid="pay">
                <option value="free">{status?.chatOpen ? `Free (${status.freeLeft} of ${status.freePerDay} left today)` : "Free messages"}</option>
                <option value="eth" disabled={!payable("eth")}>Your ETH credit</option>
                <option value="usdg" disabled={!payable("usdg")}>Your USDG credit</option>
              </select>
            </label>
            {live ? <button type="button" className="btn btn-dark" onClick={() => abort.current?.abort()}>Stop</button> : <button className="btn btn-violet" disabled={!draft.trim() || !status || Boolean(closed)} data-testid="send">Send <ArrowUp size={14} /></button>}
          </div>
        </form>
        {pay !== "free" ? <p className="fine" data-testid="missing-note">You pay what the provider reports, plus {MARKUP_BPS / 100}%. If the usage report does not arrive, a message costs at most {MISSING_CHARGE_USD}.</p> : null}
        <p className="fine">Not financial advice. Answers can be wrong: check what matters before you act on it.</p>
      </div>

      {full ? (
        <aside className="chat-side">
          <div className="side-box">
            <h2 className="h-xs">This enclave</h2>
            {seal.state === "ok" ? (
              <>
                <ul className="mini">{seal.steps?.map((s) => <li key={s.layer}>✓ {STEP_NAME[s.layer as Layer] ?? s.layer}</li>)}</ul>
                <p className="fine">{seal.host}, code {seal.tag}. Holds until {seal.validUntil?.slice(0, 16).replace("T", " ")} UTC.</p>
              </>
            ) : <p className="fine">{seal.state === "failed" ? "Refused: the enclave could not prove itself. Nothing can be sent." : "The check is running."}</p>}
            {seal.state === "failed" ? <details className="fine"><summary>Details</summary>{seal.why?.slice(0, 300)}</details> : null}
            {seal.state === "failed" ? <button type="button" className="btn btn-dark" onClick={() => void secure().catch(() => undefined)}>Try again</button> : <Link className="link" href="/verify">See every step</Link>}
          </div>
          <div className="side-box">
            <h2 className="h-xs">Your credit</h2>
            {!address ? <><p className="fine">{status?.chatOpen ? "Free messages need no wallet. For more, connect one and add credit." : "Once the chat is open, free messages will need no wallet. For more, you will connect one and add credit."}</p><button type="button" className="btn btn-dark" onClick={openWallet}>Connect a wallet</button></>
              : !signedIn ? <><p className="fine">Sign in to use credit. It is a signature, not a transaction.</p><button type="button" className="btn btn-dark" disabled={!status?.signInOpen} onClick={() => account.signIn().catch((e: Error) => setNotice({ text: e.message }))} data-testid="chat-signin">{status?.signInOpen === false ? "Sign-in not configured yet" : "Sign in"}</button></>
                : status?.ledgers ? <dl className="mini-dl">{(["eth", "usdg"] as const).map((a) => <div key={a}><dt>{a.toUpperCase()}</dt><dd>{money(Math.max(0, status.ledgers![a].worthMicro - status.ledgers![a].openMicro))}</dd></div>)}{status.last ? <div><dt>{status.last.missing ? "Last message, report missing" : "Last message"}</dt><dd>{money(status.last.micro)}</dd></div> : null}</dl>
                  : <p className="fine">Your credit could not be read. Reload the page in a moment.</p>}
            <Link className="link" href="/credits">Open credit</Link>
          </div>
          <div className="side-box">
            <div className="between"><h2 className="h-xs">Talks in this browser</h2><button type="button" className="iconbtn" aria-label="New talk" onClick={() => { setTalkId(null); setNotice(null); }}><PlusIcon size={15} /></button></div>
            {talks.length ? (
              <>
                <ul className="talks">
                  {talks.map((t) => (
                    <li key={t.id} className={t.id === talkId ? "on" : ""}>
                      <button type="button" disabled={Boolean(live)} onClick={() => { setTalkId(t.id); setNotice(null); }}>{t.title}</button>
                      <button type="button" className="iconbtn" aria-label={`Delete “${t.title}”`} onClick={() => { setTalks((all) => all.filter((x) => x.id !== t.id)); if (t.id === talkId) setTalkId(null); }}>×</button>
                    </li>
                  ))}
                </ul>
                <button type="button" className="link bad" onClick={() => { setTalks(null); setTalkId(null); answers.current.clear(); }} data-testid="delete-all">Delete all talks</button>
              </>
            ) : <p className="fine">None yet. The list is stored in this browser only. When you continue a talk, its earlier messages are sent again, sealed.</p>}
          </div>
          <div className="side-tags"><Tag kind="sealed" /><Tag kind="seen" /><Tag kind="chain" /><Link className="link" href="/privacy">What each label means</Link></div>
        </aside>
      ) : null}
    </div>
  );
}
