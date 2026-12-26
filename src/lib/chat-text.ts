import { MAX_OUTPUT_TOKENS, MAX_SEALED_BYTES, MODEL } from "@/config/limits";

/* Pure helpers of the chat page: what is sealed into a request, reading the streamed answer, and what stays in this browser. */

export type Turn = { role: "user" | "assistant"; text: string };
export type Talk = { id: string; title: string; at: number; turns: Turn[] };
export const KEEP_TALKS = 40;

export const SYSTEM =
  "You are OMIRO, a careful assistant for people who handle money and crypto assets. Be brief and plain. You cannot see prices, wallets, balances or the web; say so when a question needs them and work with numbers the user gives. You do not give financial advice: lay out the arithmetic, the risks and the open questions, and leave the decision to the user. Say when you are not sure.";

const size = (turns: Turn[]) => new TextEncoder().encode(JSON.stringify(turns)).byteLength;

/** The request body before sealing. Oldest turns are dropped until it fits; the newest question always stays. */
export function requestBody(turns: Turn[]) {
  let keep = turns;
  while (keep.length > 1 && size(keep) > MAX_SEALED_BYTES - 4_000) keep = keep.slice(1);
  if (keep.length > 1 && keep[0].role === "assistant") keep = keep.slice(1);
  return {
    model: MODEL.id,
    stream: true,
    max_tokens: MAX_OUTPUT_TOKENS,
    reasoning_effort: "low",
    messages: [{ role: "system", content: SYSTEM }, ...keep.map((t) => ({ role: t.role, content: t.text }))],
  };
}
export const tooLong = (text: string) => size([{ role: "user", text }]) > MAX_SEALED_BYTES - 4_000;

/** How a stream ended. `whole` only when the closing line of the model arrived: it is inside the seal, so nobody on the way can add it. */
export type Ending = { whole: boolean; full: boolean };

/**
 * Reads "data: {...}" lines as they arrive. `read` returns the new text of each complete line and keeps a half line for the next chunk.
 * The seal proves each piece, not that all pieces came. Only the closing line shows that, so look at `ending` after the last chunk.
 */
export function sseReader() {
  let rest = "";
  const ending: Ending = { whole: false, full: false };
  const read = (chunk: string): string => {
    rest += chunk;
    let out = "";
    for (let at = rest.indexOf("\n"); at >= 0; at = rest.indexOf("\n")) {
      const line = rest.slice(0, at).trim();
      rest = rest.slice(at + 1);
      if (!line.startsWith("data:")) continue;
      if (line.slice(5).trim() === "[DONE]") {
        ending.whole = true;
        continue;
      }
      try {
        const j = JSON.parse(line.slice(5)) as { choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[]; error?: { message?: string } };
        if (j.error) throw new Error("The model stopped with an error.");
        out += j.choices?.[0]?.delta?.content ?? "";
        if (j.choices?.[0]?.finish_reason === "length") ending.full = true;
      } catch (e) {
        if (e instanceof SyntaxError) continue;
        throw e;
      }
    }
    return out;
  };
  return { read, ending };
}

/** Text and ending of a finished stream, for comparing an answer with its sealed copy. */
export function streamText(raw: string): Ending & { text: string } {
  const r = sseReader();
  return { text: r.read(`${raw}\n`), ...r.ending };
}

/** Adds or replaces a talk, newest first, within the limit. */
export function putTalk(list: Talk[], talk: Talk): Talk[] {
  return [talk, ...list.filter((t) => t.id !== talk.id)].slice(0, KEEP_TALKS);
}
export const titleOf = (text: string) => (text.trim().replace(/\s+/g, " ").slice(0, 48) || "New chat") + (text.trim().length > 48 ? "…" : "");
