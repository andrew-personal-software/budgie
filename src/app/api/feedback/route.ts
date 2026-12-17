import { recordThumb, THUMB_VALUES, type ThumbValue } from "@/core/feedback";
import { body, fail, guard, isId } from "@/server/api";
import { db } from "@/server/db";

export async function POST(req: Request): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  const b = await body(req, (v) =>
    Number.isInteger(v.item_id) && THUMB_VALUES.includes(v.value as ThumbValue)
      ? { id: v.item_id as number, value: v.value as ThumbValue }
      : null);
  if (!b) return fail(422, "Invalid request body");
  if (!isId(b.id)) return fail(404, "Unknown post");
  const value = await recordThumb(db(), b.id, b.value, req.headers.get("user-agent"), new Date());
  if (value === undefined) return fail(404, "Unknown post");
  return Response.json({ value });
}
