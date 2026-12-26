import { ROUTER_REPO } from "@/config/limits";
import { isRouterHost } from "@/lib/enclave/hosts";

/*
 * The enclave check, run in the visitor's browser: a fresh random number, one report fetched for it, and the provider's open-source
 * verifier over that report. The same report can be checked again after one thing in it was changed on purpose; the verifier must
 * refuse that. The relay on our server hands over the report and has no say in the result.
 */

export const LAYERS = ["envelope", "provenance", "quote", "policy"] as const;
export type Layer = (typeof LAYERS)[number];
export type StepResult = { layer: Layer; status: "passed" | "failed" | "not_run"; message: string };
export const CHANGES = ["genuine", "report", "key", "source", "reused"] as const;
export type Change = (typeof CHANGES)[number];

export type Report = { host: string; nonce: Uint8Array; document: Uint8Array; fetchedAt: number; ms: number };
export type Facts = { repo: string; tag: string; digest: string; platform: string; measurement: string; key: string; validUntil: string };
export type CheckResult = { ok: boolean; steps: StepResult[]; facts: Facts | null; ms: number };

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
/** The verifier is about 150 KB on the wire, so it is loaded when someone starts a check. */
const lib = () => import("@tinfoilsh/verifier");

export async function fetchReport(): Promise<Report> {
  const started = performance.now();
  const nonce = crypto.getRandomValues(new Uint8Array(32));
  const res = await fetch(`/api/enclave/router-attestation?nonce=${hex(nonce)}`, { cache: "no-store" });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "The provider could not be reached.");
  const host = res.headers.get("tinfoil-router-host");
  if (!isRouterHost(host)) throw new Error("The report did not name an enclave this site accepts.");
  return { host, nonce, document: new Uint8Array(await res.arrayBuffer()), fetchedAt: Date.now(), ms: performance.now() - started };
}

/** The report with one thing changed. "genuine" gives it back untouched. */
export function altered(report: Report, change: Change): { document: Uint8Array; nonce: Uint8Array; repo: string } {
  const same = { document: report.document, nonce: report.nonce, repo: ROUTER_REPO };
  if (change === "genuine") return same;
  if (change === "reused") return { ...same, nonce: crypto.getRandomValues(new Uint8Array(32)) };
  if (change === "source") return { ...same, repo: `${ROUTER_REPO}-other` };
  const j = JSON.parse(new TextDecoder().decode(report.document));
  if (change === "report") {
    // One bit of the measurement inside the processor's signed report (offset 0x90, AMD SEV-SNP ABI).
    const raw = Uint8Array.from(atob(j.cpu_evidence.report_base64), (c) => c.charCodeAt(0));
    raw[0x90] ^= 1;
    j.cpu_evidence.report_base64 = btoa(String.fromCharCode(...raw));
  } else {
    const material = JSON.parse(atob(j.crypto_material));
    const item = material.items.find((i: { id: string }) => i.id === "hpke");
    item.data = (item.data[0] === "0" ? "1" : "0") + item.data.slice(1);
    j.crypto_material = btoa(JSON.stringify(material));
  }
  return { ...same, document: new TextEncoder().encode(JSON.stringify(j)) };
}

type Json = { steps: { layer: string; status: string; message?: string }[]; verified_facts?: Record<string, unknown> };
const text = (v: unknown) => (typeof v === "string" ? v : "");

export function readFacts(json: Json): Facts | null {
  const f = json.verified_facts;
  if (!f) return null;
  const m = f.enclave_measurement as { platform?: string; launch?: string; registers?: string[] } | undefined;
  const key = (f.crypto_material as { id: string; data: string }[] | undefined)?.find((i) => i.id === "hpke")?.data ?? "";
  return { repo: text(f.config_repo), tag: text(f.code_tag), digest: text(f.code_digest), platform: text(m?.platform), measurement: text(m?.launch), key, validUntil: text(f.freshness_expires_at) };
}

export async function runCheck(report: Report, change: Change): Promise<CheckResult> {
  const { Verifier, VerificationError } = await lib();
  const input = altered(report, change);
  const started = performance.now();
  const read = (r: { toJSON(): unknown }) => {
    const json = r.toJSON() as Json;
    const steps = LAYERS.map((layer): StepResult => {
      const s = json.steps.find((x) => x.layer === layer);
      return { layer, status: s?.status === "passed" ? "passed" : s?.status === "failed" ? "failed" : "not_run", message: s?.message ?? "" };
    });
    // Anything but four passes is a refusal, whatever else the library says.
    return { steps, ok: steps.every((s) => s.status === "passed"), facts: readFacts(json), ms: performance.now() - started };
  };
  try {
    const verifier = await Verifier.create();
    return read(await verifier.verifyV3(input.document, input.nonce, { repo: input.repo }));
  } catch (e) {
    if (e instanceof VerificationError && e.report) return { ...read(e.report as { toJSON(): unknown }), ok: false };
    throw e;
  }
}
