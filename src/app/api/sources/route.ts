import { subscribe } from "@/core/ingest/sources";
import { adapters, client } from "@/server/adapters";
import { body, fail, guard, NO_FEED, urlBody } from "@/server/api";
import { db } from "@/server/db";

export async function POST(req: Request): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  const b = await body(req, urlBody);
  if (!b) return fail(422, "Invalid request body");
  const source = await subscribe(db(), b.url, client(), adapters(), new Date());
  if (!source) return Response.json({ message: NO_FEED }, { status: 422 });
  return Response.json({ id: source.id, title: source.title, message: `Subscribed to ${source.title}` }, { status: 201 });
}
