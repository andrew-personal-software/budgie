import type { Db } from "./db";
import { type SourceEvent, sourceEvents } from "./newsletter";
import { type Read, readActivity } from "./posts";
import { readingPositions } from "./progress";

export type ActivityRead = Read & {
  /** How far into the post `username` got in the reader, 0..1; undefined when they never started it there. */
  position?: number;
};
export type ActivityDay = { day: string; events: SourceEvent[]; reads: ActivityRead[] };

/** The owner's activity, newest ET day first: every day with a read or a source added or removed. */
export async function activityDays(db: Db, username: string, now: Date): Promise<ActivityDay[]> {
  const reads = await readActivity(db);
  const events = await sourceEvents(db, now);
  const positions = await readingPositions(db, username, [...new Set(reads.flatMap((d) => d.reads.map((r) => r.itemId)))]);
  const byDay = new Map(reads.map((d) => [d.day, d.reads]));
  const days = [...new Set([...byDay.keys(), ...events.keys()])].sort().reverse();
  return days.map((day) => ({
    day,
    events: events.get(day) ?? [],
    reads: (byDay.get(day) ?? []).map((r) => ({ ...r, position: positions.get(r.itemId) })),
  }));
}
