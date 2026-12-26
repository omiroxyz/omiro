"use client";

import { useState } from "react";
import { MODEL } from "@/config/limits";
import { openLine, reopen, join, toHex, type Line } from "@/lib/enclave/open";

/*
 * A sealed message to the live enclave without an API key. The enclave opens it, refuses it because no key came along, and seals
 * that refusal. So everything the seal promises can be watched without an account: what our server got, what came back, and what
 * happens when one bit of the answer is changed on the way.
 */
type Result = { host: string; words: string; sent: string; sentBytes: number; back: string; backBytes: number; answer: string; flipped: boolean };
let line: Line | null = null;

export function SealTest() {
  const [text, setText] = useState("Should I move 4 ETH tonight?");
  const [r, setR] = useState<Result | null>(null);
  const [error, setError] = useState<{ text: string; details?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    setError(null);
    setR(null);
    try {
      line ??= await openLine("/api/seal-test");
      const words = text.trim().slice(0, 200) || "Hello";
      const x = await line.send({ model: MODEL.id, messages: [{ role: "user", content: words }], max_tokens: 1 });
      const body = await x.response.text();
      if (!x.wire.nonce) throw new Error((JSON.parse(body) as { error?: { message?: string } }).error?.message ?? "The enclave did not answer.");
      const flipped = await reopen(x, true);
      let answer = body;
      try {
        answer = (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? body;
      } catch {
        // shown as it came
      }
      const back = join(x.wire.received);
      setR({ host: line.host, words, sent: toHex(x.wire.sent, 40), sentBytes: x.wire.sent.byteLength, back: toHex(back, 40), backBytes: back.byteLength, answer: answer.slice(0, 160), flipped: flipped.opened });
    } catch (e) {
      line = null;
      const why = e instanceof Error ? e.message : "";
      setError(/attest|verif|quote|report|enclave check/i.test(why) ? { text: "The enclave could not prove itself, so nothing was sent.", details: why.slice(0, 300) } : { text: why || "The test could not run." });
    }
    setBusy(false);
  };

  return (
    <div className="seal" data-testid="seal-test">
      <form
        className="seal-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <label htmlFor="seal-words">Seal a test sentence</label>
        <input id="seal-words" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-violet" disabled={busy}>{busy ? "Checking and sealing" : "Seal and send"}</button>
      </form>
      {error ? <div className="note bad" role="alert">{error.text}{error.details ? <details><summary>Details</summary>{error.details}</details> : null}</div> : null}
      {r ? (
        <ol className="seal-out" aria-live="polite">
          <li><b>In your browser</b><span>{r.words}</span></li>
          <li><b>What our server received</b><code>{r.sent} …</code><small>{r.sentBytes} bytes. We cannot open them.</small></li>
          <li><b>What came back, sealed</b><code>{r.back} …</code><small>{r.backBytes} bytes from {r.host}.</small></li>
          <li><b>Opened in your browser</b><span data-testid="seal-answer">{r.answer}</span><small>This test carries no account key on purpose, so the enclave reads it and declines. No model ran.</small></li>
          <li className={r.flipped ? "bad" : "good"} data-testid="seal-flip"><b>Same answer, one bit changed</b><span>{r.flipped ? "It opened. That must not happen: please report it." : "Refused. It no longer opens."}</span></li>
        </ol>
      ) : (
        <p className="note">The sentence goes to a real enclave without an account key. You see each side of the seal, and what happens when somebody changes the answer.</p>
      )}
    </div>
  );
}
