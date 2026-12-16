import { type List, LISTS, setListed } from "@/core/lists";
import { body, fail, isId, viewerGuard } from "@/server/api";
import { db } from "@/server/db";

/** Puts a post on or takes it off the signed-in user's Saved or Queue. Answers with the lists it is on after. */
export async function POST(req: Request): Promise<Response> {
  const who = viewerGuard(req);
  if (who instanceof Response) return who;
  const b = await body(req, (v) =>
    Number.isInteger(v.item_id) && LISTS.includes(v.list as List) && typeof v.on === "boolean"
      ? { id: v.item_id as number, list: v.list as List, on: v.on }
      : null);
  if (!b) return fail(422, "Invalid request body");
  const lists = isId(b.id) ? await setListed(db(), who.username, b.id, b.list, b.on, new Date()) : null;
  if (!lists) return fail(404, "Unknown item");
  return Response.json({ lists });
}
