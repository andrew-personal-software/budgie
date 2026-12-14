import { ingestSources } from "@/core/ingest/pipeline";
import { adapters, client } from "@/server/adapters";
import { fail, guard, isId } from "@/server/api";
import { db } from "@/server/db";

// Re-ingest one source now, from its dropdown on the sources page.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id) || !isId(Number(id))) return fail(404, "Unknown source");
  const results = await ingestSources(db(), client(), new Map(adapters().map((a) => [a.name, a])), new Date(), [Number(id)]);
  return results.length ? Response.json({ results }) : fail(404, "Unknown source");
}
