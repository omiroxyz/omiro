import "server-only";
import { DISCOVERY_HOST, isRouterHost } from "@/lib/enclave/hosts";
import { cacheGet, cacheSet } from "@/lib/server/cache";
import { readAll, send } from "@/lib/server/enclave";

/* The routers the provider lists at the moment, kept for ten minutes. Our API key goes to these names and to no other. */

/** Listed on 26 Dec 2026; used only while the list cannot be read. */
export const KNOWN_ROUTERS = ["router-0.tinfoil.sh", "inference.tinfoil.sh"];

/** Reads the published list strictly: names of the known form, at most 32. Null when nothing usable is in it. */
export function parseRouters(text: string): string[] | null {
  try {
    const list: unknown = JSON.parse(text);
    if (!Array.isArray(list)) return null;
    const names = [...new Set(list.filter(isRouterHost))].slice(0, 32);
    return names.length ? names : null;
  } catch {
    return null;
  }
}

let last: string[] | null = null;
export async function listedRouters(): Promise<string[]> {
  const hit = parseRouters((await cacheGet("routers:1")) ?? "");
  if (hit) return hit;
  try {
    const up = await send({ host: DISCOVERY_HOST, path: "/routers", method: "GET", headers: { accept: "application/json" }, timeoutMs: 8_000 });
    const body = await readAll(up, 16_384);
    const names = up.status === 200 && body ? parseRouters(Buffer.from(body).toString("utf8")) : null;
    if (names) {
      last = names;
      await cacheSet("routers:1", JSON.stringify(names), 600);
      return names;
    }
  } catch {
    // the last list, or the known one
  }
  return last ?? KNOWN_ROUTERS;
}
