"use client";

import { useState } from "react";
import { LAYERS, fetchReport, runCheck, type Change, type CheckResult, type Report } from "@/lib/enclave/check";
import { STEP_ASKS, STEP_NAME, platformName, stepSays } from "@/lib/words";
import { CopyLine } from "@/components/site/CopyLine";

const CASES: { id: Change; name: string; what: string }[] = [
  { id: "genuine", name: "Real report", what: "The report exactly as the enclave sent it." },
  { id: "report", name: "One bit of the processor's report", what: "Someone claims other code is running." },
  { id: "key", name: "Another sealing key", what: "Someone in the middle swaps in a key of their own." },
  { id: "reused", name: "An old report", what: "Someone replays a report made for another browser." },
  { id: "source", name: "Another code repository", what: "The enclave is genuine but runs somebody else's code." },
];

/** /verify: every step of the check with its result, and four changed reports that must be refused. */
export function CheckPanel() {
  const [report, setReport] = useState<Report | null>(null);
  const [results, setResults] = useState<Partial<Record<Change, CheckResult>>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const good = results.genuine;

  const run = async () => {
    setBusy(true);
    setError("");
    setResults({});
    try {
      const fresh = await fetchReport();
      setReport(fresh);
      for (const c of CASES) {
        const r = await runCheck(fresh, c.id);
        setResults((all) => ({ ...all, [c.id]: r }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "The check could not run.");
    }
    setBusy(false);
  };

  return (
    <div data-testid="check-panel">
      <div className="row">
        <button type="button" className="btn btn-violet" onClick={run} disabled={busy} data-testid="check-run">{busy ? "Checking" : good ? "Check again" : "Run the check"}</button>
        {report ? <span className="note">{report.host}, report of {(report.document.byteLength / 1024).toFixed(0)} KB, fetched {new Date(report.fetchedAt).toLocaleTimeString("en-GB")}</span> : <span className="note">Loads about 150 KB of open-source verifier code, then asks a real enclave.</span>}
      </div>
      {error ? <p className="note bad" role="alert">{error} Without a result the chat sends nothing.</p> : null}
      <ol className="steps">
        {LAYERS.map((l, i) => {
          const s = good?.steps.find((x) => x.layer === l);
          return (
            <li key={l} className={s ? s.status : ""} data-testid={`step-${l}`} data-status={s?.status ?? "idle"}>
              <span className="step-n">0{i + 1}</span>
              <div><b>{STEP_NAME[l]}</b><p>{STEP_ASKS[l]}</p>{good && report ? <p className="step-r">{stepSays(l, good, report)}</p> : null}</div>
              <span className="step-s">{s ? (s.status === "passed" ? "Passed" : s.status === "failed" ? "Refused" : "Not run") : "Waiting"}</span>
            </li>
          );
        })}
      </ol>
      {good?.facts ? (
        <dl className="facts">
          <div><dt>Code release</dt><dd>{good.facts.repo} {good.facts.tag}</dd></div>
          <div><dt>Code digest</dt><dd><CopyLine value={good.facts.digest} /></dd></div>
          <div><dt>Processor</dt><dd>{platformName(good.facts.platform)}</dd></div>
          <div><dt>Measurement of the running enclave</dt><dd><CopyLine value={good.facts.measurement} /></dd></div>
          <div><dt>Sealing key</dt><dd><CopyLine value={good.facts.key} /></dd></div>
          <div><dt>Result holds until</dt><dd>{good.facts.validUntil.replace("T", " ").replace("Z", " UTC")}</dd></div>
        </dl>
      ) : null}
      <h3 className="h-xs">The same report, changed on purpose</h3>
      <ul className="cases">
        {CASES.slice(1).map((c) => {
          const r = results[c.id];
          const at = r?.steps.find((s) => s.status === "failed");
          return (
            <li key={c.id} data-testid={`case-${c.id}`} data-ok={r ? String(r.ok) : ""}>
              <b>{c.name}</b>
              <p>{c.what}</p>
              <p className={r ? (r.ok ? "bad" : "good") : "idle"}>{r ? (r.ok ? "Accepted. That must not happen: please report it." : `Refused at “${at ? STEP_NAME[at.layer] : "the check"}”`) : "Not run yet"}</p>
              {at ? <small>{at.message}</small> : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
