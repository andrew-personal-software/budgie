import { doneItems } from "@/core/cards";
import { listsOf } from "@/core/lists";
import { pastDay } from "@/core/newsletter";
import { readingPositions } from "@/core/progress";
import { fail } from "@/server/api";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { viewerOf } from "@/server/owner";

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** A past day under the landing page: its posts, the viewer's reader positions, lists and done posts among them, and the day before it. */
export async function GET(req: Request, { params }: { params: Promise<{ day: string }> }): Promise<Response> {
  const { day } = await params;
  const found = isDay(day) ? await pastDay(db(), new Date(), day, env.linkSecret) : null;
  if (!found) return fail(404, "Unknown day");
  const viewer = viewerOf(req.headers);
  const ids = found.posts.map((p) => p.itemId);
  const positions = viewer ? await readingPositions(db(), viewer.username, ids) : new Map<number, number>();
  const lists = viewer ? await listsOf(db(), viewer.username, ids) : new Map();
  const done = viewer ? await doneItems(db(), viewer, ids) : new Set<number>();
  return Response.json({ ...found, positions: Object.fromEntries(positions), lists: Object.fromEntries(lists), done: [...done] });
}
