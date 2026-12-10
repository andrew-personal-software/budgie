import { unsubscribe } from "@/core/posts";
import { fail, guard, isId } from "@/server/api";
import { db } from "@/server/db";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const denied = guard(req);
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id) || !isId(Number(id)) || !(await unsubscribe(db(), Number(id), new Date()))) return fail(404, "Unknown source");
  return Response.json({ ok: true });
}
