import { allowPublic, tooMany } from "@/lib/guard";
import { readModels } from "@/lib/server/models";
import { ok } from "@/lib/server/respond";
import { getStore } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/* GET /api/models: the provider's chat models and list prices, read live. */
export async function GET(request: Request) {
  if (!(await allowPublic(getStore(), request, "models", 30, 400))) return tooMany();
  const m = await readModels();
  return m ? ok(m, 60) : Response.json({ error: "The provider's list could not be read." }, { status: 502, headers: { "cache-control": "no-store" } });
}
