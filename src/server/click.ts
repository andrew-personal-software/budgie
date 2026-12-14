import { recordClick } from "@/core/feedback";
import { readerPath } from "@/core/reader";
import { db } from "./db";

/** Logs the click (owner rules in `recordClick`), then sends the browser to the original post or to budgie's reader. */
export async function redirectClick(req: Request, impressionId: number | null, owner: boolean, to: "original" | "reader" = "original"): Promise<Response> {
  if (impressionId === null) return new Response("Not Found", { status: 404 });
  const item = await recordClick(db(), impressionId, req.headers.get("user-agent"), new Date(), owner);
  if (!item) return new Response("Not Found", { status: 404 });
  return new Response(null, { status: 302, headers: { location: to === "reader" ? readerPath(item.itemId) : item.url } });
}
