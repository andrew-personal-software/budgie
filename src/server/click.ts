import { recordClick } from "@/core/feedback";
import { leaveQueue } from "@/core/lists";
import { legacyReaderPath } from "@/core/reader";
import { db } from "./db";
import { viewerOf } from "./owner";
import { withBase } from "@/demo/flag";

/** Logs the click (owner rules in `recordClick`), takes the post off the viewer's Queue, then sends the browser to the original or the reader. */
export async function redirectClick(req: Request, impressionId: number | null, owner: boolean, to: "original" | "reader" = "original"): Promise<Response> {
  if (impressionId === null) return new Response("Not Found", { status: 404 });
  const item = await recordClick(db(), impressionId, req.headers.get("user-agent"), new Date(), owner);
  if (!item) return new Response("Not Found", { status: 404 });
  const viewer = viewerOf(req.headers);
  if (viewer) await leaveQueue(db(), viewer.username, item.itemId);
  return new Response(null, { status: 302, headers: { location: to === "reader" ? withBase(legacyReaderPath(item.itemId)) : item.url } });
}
