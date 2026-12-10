import { recordClick } from "@/core/feedback";
import { db } from "./db";

export async function redirectClick(req: Request, impressionId: number | null, owner: boolean): Promise<Response> {
  if (impressionId === null) return new Response("Not Found", { status: 404 });
  const item = await recordClick(db(), impressionId, req.headers.get("user-agent"), new Date(), owner);
  if (!item) return new Response("Not Found", { status: 404 });
  return new Response(null, { status: 302, headers: { location: item.url } });
}
