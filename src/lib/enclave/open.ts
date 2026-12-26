import type { SessionRecoveryToken } from "tinfoil";

/*
 * The sealed connection from this browser to the enclave. The library checks the enclave first and gives us its key only after
 * every check passed; a message is sealed to that key here, before it touches the network. If the check fails nothing is sent.
 */

export type Wire = {
  /** What left this browser: the exact bytes our server received. */
  sent: Uint8Array;
  /** What came back, still sealed. Grows while an answer is streaming. */
  received: Uint8Array[];
  nonce: string;
};
export type Exchange = { response: Response; wire: Wire; token: () => Promise<SessionRecoveryToken> };
export type Line = {
  host: string;
  /** Sends one message; `headers` are readable by our server, `body` is not. */
  send: (body: unknown, headers?: Record<string, string>, signal?: AbortSignal) => Promise<Exchange>;
  /** Checks again when the last check has run out. */
  check: () => Promise<{ steps: { layer: string; status: string }[]; validUntil: string; tag: string; key: string }>;
};

/** `path` is the route of this site that passes the sealed bytes on. */
export async function openLine(path: "/api/chat" | "/api/seal-test"): Promise<Line> {
  const { RouterHTTPClient, attestationRelay, routerAttestationRelay, sessionRecoveryToken } = await import("tinfoil");
  const base = window.location.origin;
  let wire: Wire = { sent: new Uint8Array(), received: [], nonce: "" };
  const client = await RouterHTTPClient.create({
    transport: {
      kind: "ehbp",
      proxyURL: `${base}${path}`,
      fetch: async (input, init) => {
        const request = new Request(input, init);
        const mine: Wire = { sent: new Uint8Array(await request.arrayBuffer()), received: [], nonce: "" };
        wire = mine;
        const res = await fetch(new Request(request.url, { method: request.method, headers: request.headers, body: mine.sent as BodyInit, credentials: "same-origin", cache: "no-store", signal: request.signal }));
        mine.nonce = res.headers.get("ehbp-response-nonce") ?? "";
        if (!res.body) return res;
        const copy = new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, out) {
            mine.received.push(chunk.slice());
            out.enqueue(chunk);
          },
        });
        return new Response(res.body.pipeThrough(copy), { status: res.status, statusText: res.statusText, headers: res.headers });
      },
    },
    fetchAttestation: attestationRelay(`${base}/api/enclave`),
    fetchRouterAttestation: routerAttestationRelay(`${base}/api/enclave`),
  });
  return {
    host: client.enclave,
    check: async () => {
      const json = (await client.ensureVerified()).toJSON();
      const f = json.verified_facts as { freshness_expires_at?: string; code_tag?: string; crypto_material?: { id: string; data: string }[] } | undefined;
      return { steps: json.steps.map((s) => ({ layer: s.layer, status: s.status })), validUntil: f?.freshness_expires_at ?? "", tag: f?.code_tag ?? "", key: f?.crypto_material?.find((i) => i.id === "hpke")?.data ?? "" };
    },
    send: async (body, headers = {}, signal) => {
      const response = await client.fetch(new URL("v1/chat/completions", client.baseURL), { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal });
      const mine = wire;
      return { response, wire: mine, token: () => sessionRecoveryToken(response) };
    },
  };
}

/** Opens the sealed answer again from its raw bytes, optionally with one bit changed. True only when it opens whole. */
export async function reopen(exchange: Exchange, flip: boolean): Promise<{ opened: boolean; text: string }> {
  const { decryptResponseWithToken } = await import("tinfoil");
  const raw = join(exchange.wire.received);
  if (flip) raw[raw.length - 5] ^= 1;
  try {
    const sealed = new Response(raw as BodyInit, { status: 200, headers: { "ehbp-response-nonce": exchange.wire.nonce } });
    return { opened: true, text: await (await decryptResponseWithToken(sealed, await exchange.token())).text() };
  } catch {
    return { opened: false, text: "" };
  }
}

export function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}
export const toHex = (b: Uint8Array, max = 48) => Array.from(b.slice(0, max), (x) => x.toString(16).padStart(2, "0")).join(" ");
