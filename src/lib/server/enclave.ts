import "server-only";
import https from "node:https";
import type { IncomingMessage } from "node:http";
import { CONNECT_TIMEOUT_MS } from "@/config/limits";

/*
 * The only place that opens a connection to the provider. Callers pass a host that already went through src/lib/enclave/hosts.ts.
 * node:https instead of fetch: it never follows a redirect (the API key would travel along) and it can read HTTP trailers, where the
 * usage report of a streamed answer arrives. Nothing here logs a header or a body.
 */

export type Upstream = {
  status: number;
  header: (name: string) => string | null;
  chunks: AsyncIterable<Uint8Array>;
  /** Only complete after the last chunk was read. */
  trailer: (name: string) => string | null;
  destroy: () => void;
};
/** Rejects with `unsent: true` only when the connection never opened. */
export type Send = (opts: { host: string; path: string; method: "GET" | "POST"; headers: Record<string, string>; body?: Uint8Array; timeoutMs: number }) => Promise<Upstream>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** `connectMs`: how long the encrypted connection may take to open. */
export const sender = (port: number, connectMs: number): Send => ({ host, path, method, headers, body, timeoutMs }) =>
  new Promise((resolve, reject) => {
    const req = https.request({ host, port, path, method, headers: { ...headers, ...(body ? { "content-length": String(body.byteLength) } : {}) } }, (res: IncomingMessage) => {
      resolve({
        status: res.statusCode ?? 0,
        header: (n) => first(res.headers[n.toLowerCase()]),
        chunks: res,
        trailer: (n) => first(res.trailers[n.toLowerCase()]),
        destroy: () => res.destroy(),
      });
    });
    // Until the encrypted connection stands, not one byte of the message can have left.
    let open = false;
    const dial = setTimeout(() => req.destroy(new Error("no connection")), connectMs);
    const opened = () => {
      open = true;
      clearTimeout(dial);
    };
    req.on("socket", (s) => {
      if (s.connecting) s.once("secureConnect", opened);
      else opened();
    });
    const timer = setTimeout(() => req.destroy(new Error("upstream timeout")), timeoutMs);
    req.on("close", () => {
      clearTimeout(timer);
      clearTimeout(dial);
    });
    req.on("error", (e) => reject(Object.assign(e, { unsent: !open })));
    req.end(body);
  });
export const send: Send = sender(443, CONNECT_TIMEOUT_MS);

/** Reads a small public document (an attestation report). Null when it is larger than `max`. */
export async function readAll(up: Upstream, max: number): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const c of up.chunks) {
    size += c.byteLength;
    if (size > max) {
      up.destroy();
      return null;
    }
    parts.push(c);
  }
  return Buffer.concat(parts);
}
