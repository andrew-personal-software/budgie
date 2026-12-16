import { type List, LISTS, listed } from "@/core/lists";
import { fail } from "@/server/api";
import { db } from "@/server/db";
import { viewerOf } from "@/server/owner";

/** The signed-in user's Saved or Queue, last added first. */
export async function GET(req: Request, { params }: { params: Promise<{ list: string }> }): Promise<Response> {
  const { list } = await params;
  if (!LISTS.includes(list as List)) return fail(404, "Unknown list");
  const viewer = viewerOf(req.headers);
  if (!viewer) return fail(401, "Sign in first");
  return Response.json({ items: await listed(db(), viewer, list as List) });
}
