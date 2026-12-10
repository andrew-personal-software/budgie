import { preview } from "@/core/ingest/sources";
import { adapters, client } from "@/server/adapters";
import { body, fail, guard, NO_FEED, urlBody } from "@/server/api";

export async function POST(req: Request): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  const b = await body(req, urlBody);
  if (!b) return fail(422, "Invalid request body");
  const cfg = await preview(b.url, client(), adapters());
  if (!cfg) return Response.json({ found: false, message: NO_FEED });
  return Response.json({ found: true, adapter: cfg.adapter, title: cfg.title, site_domain: cfg.siteDomain, preview_titles: cfg.previewTitles });
}
