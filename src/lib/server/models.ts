import "server-only";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { readAll, send } from "@/lib/server/enclave";

/* The provider's public model list, read live and kept for ten minutes. Only chat models are shown; the list needs no key. */
export type ModelRow = { id: string; name: string; context: number | null; inUsd: number; outUsd: number; images: boolean; weights: string | null };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[^\x20-\x7E]/g, "").slice(0, max) : "");
const price = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 10_000 ? v : null);

export function parseModels(json: unknown): ModelRow[] {
  const list = (json as { data?: unknown })?.data;
  if (!Array.isArray(list)) return [];
  return list.slice(0, 100).flatMap((m: Record<string, unknown>) => {
    const p = (m?.pricing ?? {}) as Record<string, unknown>;
    const [inUsd, outUsd] = [price(p.inputTokenPricePer1M), price(p.outputTokenPricePer1M)];
    if (!Array.isArray(m?.endpoints) || !m.endpoints.includes("/v1/chat/completions") || inUsd === null || !outUsd) return [];
    const weights = text(m.hugging_face_id, 80);
    return [{ id: text(m.id, 60), name: text(m.name, 60), context: typeof m.context_window === "number" ? m.context_window : null, inUsd, outUsd, images: m.multimodal === true, weights: /^[\w.-]+\/[\w.-]+$/.test(weights) ? weights : null }];
  });
}

export async function readModels(): Promise<{ rows: ModelRow[]; at: number } | null> {
  const hit = await cacheGet("models:1");
  if (hit) return JSON.parse(hit);
  try {
    const up = await send({ host: "inference.tinfoil.sh", path: "/v1/models", method: "GET", headers: { accept: "application/json" }, timeoutMs: 8_000 });
    const body = await readAll(up, 512 * 1024);
    if (up.status !== 200 || !body) return null;
    const rows = parseModels(JSON.parse(Buffer.from(body).toString("utf8")));
    if (!rows.length) return null;
    const value = { rows, at: Date.now() };
    await cacheSet("models:1", JSON.stringify(value), 600);
    return value;
  } catch {
    return null;
  }
}
