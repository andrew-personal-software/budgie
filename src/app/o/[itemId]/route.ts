import { recordOpen } from "@/core/feedback";
import { leaveQueue } from "@/core/lists";
import { isId } from "@/server/api";
import { db } from "@/server/db";
import { viewerOf } from "@/server/owner";

/** A card's original link: logs the read (owner only), takes the post off the viewer's Queue, then opens the original. */
export async function GET(req: Request, { params }: { params: Promise<{ itemId: string }> }): Promise<Response> {
  const raw = (await params).itemId;
  const id = /^\d{1,10}$/.test(raw) ? Number(raw) : NaN;
  const viewer = viewerOf(req.headers);
  const url = isId(id) ? await recordOpen(db(), id, req.headers.get("user-agent"), new Date(), viewer?.owner ?? false) : null;
  if (!url) return new Response("Not Found", { status: 404 });
  if (viewer) await leaveQueue(db(), viewer.username, id);
  return new Response(null, { status: 302, headers: { location: url } });
}
