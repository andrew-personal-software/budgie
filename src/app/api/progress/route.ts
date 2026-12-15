import { saveReadingPosition } from "@/core/progress";
import { body, fail, isId, viewerGuard } from "@/server/api";
import { db } from "@/server/db";

/** Saves where the signed-in user is in a reader page. */
export async function POST(req: Request): Promise<Response> {
  const who = viewerGuard(req);
  if (who instanceof Response) return who;
  const b = await body(req, (v) =>
    Number.isInteger(v.item_id) && typeof v.position === "number" && Number.isFinite(v.position)
      ? { id: v.item_id as number, position: v.position }
      : null);
  if (!b) return fail(422, "Invalid request body");
  if (!isId(b.id) || !(await saveReadingPosition(db(), who.username, b.id, b.position, new Date()))) return fail(404, "Unknown item");
  return new Response(null, { status: 204 });
}
