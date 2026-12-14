import { ingestSources } from "@/core/ingest/pipeline";
import { staleSourceIds } from "@/core/posts";
import { adapters, client } from "@/server/adapters";
import { guard } from "@/server/api";
import { db } from "@/server/db";

// The sources page's "Re-ingest stale sources": every source with an ingest problem, one after another.
export async function POST(req: Request): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  const now = new Date();
  const ids = await staleSourceIds(db(), now);
  const results = await ingestSources(db(), client(), new Map(adapters().map((a) => [a.name, a])), now, ids);
  return Response.json({ results });
}
