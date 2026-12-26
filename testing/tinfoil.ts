/*
 * Stands in for the "tinfoil" package in the end-to-end build only (.next-e2e). Same sealed messages, but to the key of the test
 * enclave and WITHOUT a hardware check. The real check is tested apart, on the production build, against the provider's enclave.
 */
import { Identity, decryptResponseWithToken, extractSessionRecoveryToken, type RequestContext } from "ehbp";

export { decryptResponseWithToken };
export type { SessionRecoveryToken } from "ehbp";
const contexts = new WeakMap<Response, RequestContext>();
export const sessionRecoveryToken = (r: Response) => extractSessionRecoveryToken(contexts.get(r)!);
export const attestationRelay = (url: string) => url;
export const routerAttestationRelay = (url: string) => url;

export const RouterHTTPClient = {
  async create(o: { transport: { proxyURL: string; fetch: typeof fetch }; fetchAttestation: string }) {
    const enclave = "router-0.tinfoil.sh";
    const { hpke } = await (await fetch(`${o.fetchAttestation}/.well-known/tinfoil-attestation?nonce=${"0".repeat(64)}&enclave=${enclave}`)).json();
    const identity = await Identity.fromPublicKeyHex(hpke);
    const baseURL = `${o.transport.proxyURL}/`;
    return {
      enclave,
      baseURL,
      ensureVerified: async () => ({ toJSON: () => ({ steps: ["envelope", "provenance", "quote", "policy"].map((layer) => ({ layer, status: "passed" })), verified_facts: { code_tag: "TEST-ENCLAVE", freshness_expires_at: new Date(Date.now() + 86_400_000).toISOString(), crypto_material: [{ id: "hpke", data: hpke }] } }) }),
      fetch: async (url: URL, init: RequestInit) => {
        const { request, context } = await identity.encryptRequestWithContext(new Request(url, init));
        request.headers.set("x-tinfoil-enclave-url", `https://${enclave}`);
        const res = await o.transport.fetch(request);
        if (!res.headers.get("ehbp-response-nonce") || !context) return res;
        const opened = await identity.decryptResponseWithContext(res, context);
        contexts.set(opened, context);
        return opened;
      },
    };
  },
};
