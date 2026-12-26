import type { CheckResult, Layer, Report } from "@/lib/enclave/check";

/* Plain words for the steps of the enclave check. Used by the home page, /verify and the chat, so they always say the same. */
export const STEP_NAME: Record<Layer, string> = { envelope: "Fresh report", provenance: "Published code", quote: "Genuine processor", policy: "Code and key match" };
export const STEP_ASKS: Record<Layer, string> = {
  envelope: "Does the report answer the random number this browser just made up, and do its parts fit together?",
  provenance: "Was the code inside built in the open from the public repository we name, and is it still a current release?",
  quote: "Did a real processor of the named maker sign the report?",
  policy: "Is the code that is running the published code, and does the sealing key belong to it?",
};
const PLATFORM: Record<string, string> = { "sev-snp": "AMD SEV-SNP", tdx: "Intel TDX" };
export const platformName = (p: string) => PLATFORM[p] ?? p;

export function stepSays(layer: Layer, r: CheckResult, report: Report): string {
  const step = r.steps.find((s) => s.layer === layer);
  if (step?.status === "failed") return `Refused. The verifier says: “${step.message}”`;
  if (step?.status !== "passed") return "Not reached, because an earlier step was refused.";
  const f = r.facts;
  if (layer === "envelope") return `${report.host} answered this browser's own random number.`;
  if (layer === "provenance") return f ? `Release ${f.tag} of ${f.repo}, found in a public log.` : "The code comes from the public repository.";
  if (layer === "quote") return f ? `Signed by an ${platformName(f.platform)} processor.` : "Signed by a genuine processor.";
  return "The running code is the published code, and the sealing key belongs to it.";
}

/** Dollars from millionths, with enough digits to be readable for tiny amounts. */
export const money = (micro: number) => {
  const d = micro / 1e6;
  return `$${d.toFixed(d === 0 || d >= 1 ? 2 : d >= 0.01 ? 4 : 6)}`;
};
export const until = (sec: number) => new Date(sec * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
