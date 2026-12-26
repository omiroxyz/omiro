/*
 * A stand-in for the enclave, for tests only. It speaks the same sealed protocol (EHBP over HPKE) with a key of its own, so the
 * site's real server code can be run from end to end without an API key. It proves nothing about hardware, and no production build
 * contains it: next.config.ts swaps it in only for a build folder named .next-e2e.
 */
import http from "node:http";
import { randomBytes } from "node:crypto";
import { Identity, HPKE_REQUEST_INFO, EXPORT_LABEL, EXPORT_LENGTH, deriveResponseKeys, encryptChunk, hexToBytes } from "ehbp";
import { AEAD_AES_256_GCM, CipherSuite, KDF_HKDF_SHA256 } from "hpke";
import { KEM_DHKEM_X25519_HKDF_SHA256 } from "@panva/hpke-noble";

const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};

export type Seen = { headers: Record<string, string | string[] | undefined>; body: Buffer };
export type Reply = { status?: number; parts: string[]; usage?: string | null; usageAs?: "trailer" | "header"; delayMs?: number; /** Before the first byte. */ thinkMs?: number };

export class TestEnclave {
  readonly seen: Seen[] = [];
  readonly opened: string[] = [];
  /** Answers every body the way the real sealing layer answers one it cannot open. */
  refuseAll = false;
  /** How long such a refusal takes. */
  refuseMs = 0;
  reply: (text: string) => Reply = () => ({ parts: ["ok"], usage: "prompt=10,completion=5,total=15,model=test,cost_usd=0.000013" });
  private constructor(readonly identity: Identity, readonly publicHex: string) {}
  static async create() {
    const identity = await Identity.generate();
    return new TestEnclave(identity, await identity.getPublicKeyHex());
  }

  /** Opens a sealed body and returns the text and a function that seals answer chunks. */
  async open(encapsulatedHex: string, body: Uint8Array) {
    const suite = new CipherSuite(KEM_DHKEM_X25519_HKDF_SHA256, KDF_HKDF_SHA256, AEAD_AES_256_GCM);
    const enc = hexToBytes(encapsulatedHex);
    const ctx = await suite.SetupRecipient(this.identity.getPrivateKey(), enc, { info: new TextEncoder().encode(HPKE_REQUEST_INFO) });
    const out: Uint8Array[] = [];
    const b = Buffer.from(body);
    for (let at = 0; at < b.length; ) {
      const n = b.readUInt32BE(at);
      if (n) out.push(await ctx.Open(b.subarray(at + 4, at + 4 + n)));
      at += 4 + n;
    }
    const secret = await ctx.Export(new TextEncoder().encode(EXPORT_LABEL), EXPORT_LENGTH);
    const nonce = randomBytes(32);
    const km = await deriveResponseKeys(secret, enc, nonce);
    let seq = 0;
    const seal = async (text: string) => {
      const c = await encryptChunk(km, seq++, new TextEncoder().encode(text));
      return Buffer.concat([u32(c.byteLength), Buffer.from(c)]);
    };
    return { text: Buffer.concat(out).toString("utf8"), nonce: nonce.toString("hex"), seal };
  }

  listen(port = 0): Promise<{ port: number; close: () => Promise<void> }> {
    const server = http.createServer(async (q, r) => {
      if (q.method === "GET") return void r.end(JSON.stringify({ hpke: this.publicHex }));
      const parts: Buffer[] = [];
      for await (const c of q) parts.push(c as Buffer);
      const body = Buffer.concat(parts);
      this.seen.push({ headers: q.headers, body });
      const inside = this.refuseAll ? null : await this.open(String(q.headers["ehbp-encapsulated-key"]), body).catch(() => null);
      if (!inside && this.refuseMs) await new Promise((x) => setTimeout(x, this.refuseMs));
      if (!inside) return void r.writeHead(422, { "content-type": "application/problem+json" }).end('{"type":"urn:ietf:params:ehbp:error:key-config","title":"failed to read decrypted request body"}\n');
      const { text, nonce, seal } = inside;
      this.opened.push(text);
      const reply = this.reply(text);
      if (reply.thinkMs) await new Promise((x) => setTimeout(x, reply.thinkMs));
      const trailer = reply.usage && reply.usageAs !== "header";
      r.writeHead(reply.status ?? 200, {
        "content-type": "text/event-stream",
        "ehbp-response-nonce": nonce,
        ...(trailer ? { trailer: "X-Tinfoil-Usage-Metrics" } : {}),
        ...(reply.usage && !trailer ? { "x-tinfoil-usage-metrics": reply.usage } : {}),
      });
      for (const p of reply.parts) {
        r.write(await seal(p));
        if (reply.delayMs) await new Promise((x) => setTimeout(x, reply.delayMs));
      }
      if (trailer) r.addTrailers({ "X-Tinfoil-Usage-Metrics": reply.usage as string });
      r.end();
    });
    return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ port: (server.address() as { port: number }).port, close: () => new Promise((x) => (server.close(() => x()), server.closeAllConnections())) })));
  }
}

/** The site's `send` over plain HTTP to the test enclave, whatever host was asked for. Same reading of bodies and trailers. */
export const sendTo = (port: number) => (o: { host: string; path: string; method: "GET" | "POST"; headers: Record<string, string>; body?: Uint8Array; timeoutMs: number }) =>
  new Promise<{ status: number; header: (n: string) => string | null; chunks: AsyncIterable<Uint8Array>; trailer: (n: string) => string | null; destroy: () => void }>((resolve, reject) => {
    const one = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
    const req = http.request({ host: "127.0.0.1", port, path: o.path, method: o.method, headers: { ...o.headers, host: o.host, ...(o.body ? { "content-length": String(o.body.byteLength) } : {}) } }, (res) =>
      resolve({ status: res.statusCode ?? 0, header: (n) => one(res.headers[n.toLowerCase()]), chunks: res, trailer: (n) => one(res.trailers[n.toLowerCase()]), destroy: () => void res.destroy() }),
    );
    const timer = setTimeout(() => req.destroy(new Error("upstream timeout")), o.timeoutMs);
    req.on("close", () => clearTimeout(timer));
    req.on("error", reject);
    req.end(o.body);
  });

/** Seals a request the way the browser does. */
export async function sealFor(publicHex: string, text: string) {
  const id = await Identity.fromPublicKeyHex(publicHex);
  const { request, context } = await id.encryptRequestWithContext(new Request("http://localhost/v1/chat/completions", { method: "POST", body: text }));
  const body = new Uint8Array(await request.arrayBuffer());
  return { key: request.headers.get("ehbp-encapsulated-key") as string, body, open: (r: Response) => id.decryptResponseWithContext(r, context!) };
}
