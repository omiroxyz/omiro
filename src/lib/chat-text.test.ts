import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_SEALED_BYTES } from "@/config/limits";
import { KEEP_TALKS, putTalk, requestBody, sseReader, streamText, tooLong, type Talk, type Turn } from "./chat-text";

const line = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`;

test("a stream cut anywhere gives the same text", () => {
  const raw = `${line("Hel")}: comment\n${line("lo ")}${line("wörld 4 ETH")}data: [DONE]\n\n`;
  for (let n = 1; n < raw.length; n += 3) {
    const r = sseReader();
    assert.equal(r.read(raw.slice(0, n)) + r.read(raw.slice(n)), "Hello wörld 4 ETH");
    assert.ok(r.ending.whole);
  }
  assert.deepEqual(streamText(raw), { text: "Hello wörld 4 ETH", whole: true, full: false });
  assert.throws(() => sseReader().read('data: {"error":{"message":"x"}}\n'));
  assert.equal(sseReader().read("data: not json\n"), "");
});

test("S4: an answer without its closing line is not whole, and neither is one that ran out of length", () => {
  const raw = `${line("You can send it")}${line(" ONLY IF the address matches.")}data: [DONE]\n\n`;
  for (let n = 1; n < raw.indexOf("[DONE]"); n += 5) assert.equal(streamText(raw.slice(0, n)).whole, false);
  assert.equal(streamText(line("a [DONE] data: [DONE]")).whole, false, "the words of the model do not count as the mark");
  const long = 'data: {"choices":[{"delta":{"content":"x"},"finish_reason":"length"}]}\n\ndata: [DONE]\n';
  assert.deepEqual(streamText(long), { text: "x", whole: true, full: true });
});

test("a long talk loses its oldest turns, never the question, and always fits", () => {
  const turns: Turn[] = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `${i} ${"x".repeat(3_000)}` }));
  turns.push({ role: "user", text: "the question" });
  const b = requestBody(turns);
  assert.ok(new TextEncoder().encode(JSON.stringify(b)).byteLength < MAX_SEALED_BYTES);
  assert.equal(b.messages.at(-1)?.content, "the question");
  assert.equal(b.messages[1].role, "user");
  assert.ok(tooLong("y".repeat(MAX_SEALED_BYTES)) && !tooLong("short"));
});

test("talks are kept newest first and within the limit", () => {
  let list: Talk[] = Array.from({ length: KEEP_TALKS }, (_, i) => ({ id: String(i), title: "", at: 0, turns: [] }));
  list = putTalk(list, { id: "3", title: "again", at: 1, turns: [] });
  assert.equal(list.length, KEEP_TALKS);
  assert.equal(list[0].title, "again");
  assert.equal(putTalk(list, { id: "new", title: "", at: 2, turns: [] }).length, KEEP_TALKS);
});
