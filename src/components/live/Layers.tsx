"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LAYERS, fetchReport, runCheck, type CheckResult, type Report } from "@/lib/enclave/check";
import { STEP_NAME, stepSays } from "@/lib/words";

/*
 * The layer diagram. It is not a film: the check runs in this browser when the section comes into view, and the bars, the lit layers
 * and the sentence under them are its results, shown one after the other so they can be read.
 */

type Mode = "genuine" | "report";
type State = { report: Report; result: CheckResult } | { error: string } | null;

/** One upright plate with a thickness to its right. */
function Plate({ x, h, w, d, cls, copies = 1, grid = false }: { x: number; h: number; w: number; d: number; cls: string; copies?: number; grid?: boolean }) {
  const c = 130;
  const face = (o: number) => `M${x + o - w},${c - h * 0.52} L${x + o},${c - h} L${x + o + w},${c - h * 0.52} L${x + o + w},${c + h * 0.52} L${x + o},${c + h} L${x + o - w},${c + h * 0.52}Z`;
  const side = (o: number) => `M${x + o},${c - h} L${x + o + d},${c - h} L${x + o + w + d},${c - h * 0.52} L${x + o + w + d},${c + h * 0.52} L${x + o + d},${c + h} L${x + o},${c + h} L${x + o + w},${c + h * 0.52} L${x + o + w},${c - h * 0.52}Z`;
  return (
    <g className={`plate ${cls}`}>
      {Array.from({ length: copies }, (_, k) => copies - 1 - k).map((k) => (
        <g key={k}>
          <path className="side" d={side(k * (d + 5))} />
          <path className="face" d={face(k * (d + 5))} />
        </g>
      ))}
      {grid ? [0.34, 0.67].map((q) => (
        <g key={q} className="grid">
          <path d={`M${x - w},${c - h * 0.52 + 1.04 * h * q} L${x},${c - h * 0.52 + 1.04 * h * q + 0.48 * h * (2 * q - 1)} L${x + w},${c - h * 0.52 + 1.04 * h * q}`} />
          <path d={`M${x - w + 2 * w * q},${c - h * (0.52 + 0.48 * (1 - Math.abs(2 * q - 1)))} V${c + h * (0.52 + 0.48 * (1 - Math.abs(2 * q - 1)))}`} />
        </g>
      )) : null}
    </g>
  );
}

const PARTS = [
  { id: "you", label: "You", x: 48, lx: 52 },
  { id: "seal", label: "The seal", x: 172, lx: 184 },
  { id: "server", label: "Our server", x: 326, lx: 332 },
  { id: "enclave", label: "Enclave", x: 456, lx: 462 },
  { id: "model", label: "Model", x: 604, lx: 612 },
] as const;
const LIT = [["server"], ["you", "seal"], ["model"], ["enclave"], ["seal", "enclave", "model"]];

export function Layers() {
  const root = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>("genuine");
  const [state, setState] = useState<State>(null);
  const [step, setStep] = useState(-1);
  const [busy, setBusy] = useState(false);
  const report = useRef<Report | null>(null);

  const run = useCallback(async (next: Mode, again = false) => {
    setBusy(true);
    setMode(next);
    setState(null);
    setStep(-1);
    try {
      if (again || !report.current) report.current = await fetchReport();
      setState({ report: report.current, result: await runCheck(report.current, next) });
      setStep(0);
    } catch (e) {
      setState({ error: e instanceof Error ? e.message : "The check could not run." });
    }
    setBusy(false);
  }, []);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      void run("genuine");
    }, { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, [run]);

  const result = state && "result" in state ? state.result : null;
  const failedAt = result ? LAYERS.findIndex((l) => result.steps.find((s) => s.layer === l)?.status === "failed") : -1;
  const lastStep = failedAt >= 0 ? failedAt + 1 : LAYERS.length;
  useEffect(() => {
    if (step < 0 || step >= lastStep) return;
    const t = setTimeout(() => setStep(step + 1), 1500);
    return () => clearTimeout(t);
  }, [step, lastStep]);

  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // On phones the diagram is wider than the screen: follow the layer that is being talked about.
    const el = strip.current;
    const x = PARTS.find((p) => p.id === LIT[Math.max(0, step)][0])?.x ?? 0;
    if (el && step >= 0 && el.scrollWidth > el.clientWidth + 4) el.scrollTo({ left: (x / 706) * el.scrollWidth - el.clientWidth / 2, behavior: "smooth" });
  }, [step]);

  const lit = step >= 0 ? LIT[step] : [];
  const stopped = result !== null && !result.ok && step >= lastStep;
  const passed = result !== null && result.ok && step >= lastStep;
  const say = !state
    ? busy ? <><b>Asking the enclave</b> for a report made for this browser.</> : <>The check starts when this comes into view.</>
    : "error" in state ? <><b>No result.</b> {state.error} Nothing would be sent.</>
      : step === 0 ? <><b>Report received</b> from {state.report.host} in {Math.round(state.report.ms)} ms. Our server only passed it on.</>
        : <><b>{STEP_NAME[LAYERS[step - 1]]}.</b> {stepSays(LAYERS[step - 1], state.result, state.report)}</>;

  return (
    <section className="wrap" id="check">
      <div className="card-dark layers" ref={root}>
        <div className="layers-art" data-testid="layers" data-state={passed ? "ok" : stopped ? "refused" : busy ? "busy" : "idle"}>
          <div className="layers-scroll" ref={strip}>
          <svg viewBox="0 0 706 312" role="img" aria-label="Five layers from left to right: you, the seal, our server, the enclave, the model">
            <line x1="66" x2="600" y1="130" y2="130" className={`beam ${passed ? "go" : ""} ${stopped ? "cut" : ""}`} />
            <Plate x={48} h={42} w={24} d={9} cls={`p-you ${lit.includes("you") ? "lit" : ""}`} />
            <Plate x={164} h={112} w={64} d={8} copies={4} cls={`p-seal ${lit.includes("seal") ? "lit" : ""} ${stopped ? "shut" : ""}`} />
            <Plate x={326} h={112} w={60} d={26} cls={`p-server ${lit.includes("server") ? "lit" : ""}`} />
            <Plate x={456} h={112} w={60} d={30} cls={`p-enclave ${lit.includes("enclave") ? "lit" : ""}`} />
            <Plate x={600} h={98} w={56} d={22} grid cls={`p-model ${lit.includes("model") ? "lit" : ""}`} />
            {PARTS.map((p) => (
              <g key={p.id} className={`pin pin-${p.id} ${(lit as string[]).includes(p.id) ? "lit" : ""}`}>
                <line x1={p.lx} x2={p.lx} y1={p.id === "you" ? 172 : 242} y2="272" />
                <rect x={p.lx - 46} y="272" width="92" height="28" rx="6" />
                <text x={p.lx} y="290.5" textAnchor="middle">{p.label}</text>
              </g>
            ))}
          </svg>
          </div>
          <div className="bars" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((k) => <i key={k} className={`${step >= k ? "full" : ""} ${failedAt >= 0 && k === failedAt + 1 && step >= k ? "bad" : ""}`} />)}
          </div>
          <p className="say" aria-live="polite" data-testid="layers-say">{say}</p>
        </div>
        <div className="layers-copy">
          <h2 className="h-md">Checked first, then sealed</h2>
          <p>Your own browser is doing this right now. It asks a real enclave for proof of what it runs, and checks that proof before a single word could leave.</p>
          <div className="switch" role="group" aria-label="Which report to check">
            <button type="button" aria-pressed={mode === "genuine"} disabled={busy} onClick={() => run("genuine")} className="sw-ok">Real report</button>
            <button type="button" aria-pressed={mode === "report"} disabled={busy} onClick={() => run("report")} className="sw-bad" data-testid="layers-alter">One bit changed</button>
          </div>
          <div className="row">
            <button type="button" className="btn btn-violet" disabled={busy} onClick={() => run(mode, true)}>Run it again</button>
            <Link href="/verify" className="btn btn-dark">All the details</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
