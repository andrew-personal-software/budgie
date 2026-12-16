import type { Viewer } from "./auth";
import { type PostCard, postCards } from "./cards";
import type { Db } from "./db";
import { listEvents } from "./lists";
import { sourceEvents } from "./newsletter";
import { readActivity } from "./posts";

export type Action = "read" | "saved" | "unsaved" | "queued" | "unqueued" | "added" | "removed";
export type SourceCard = { id: number; title: string; domain: string; icon: string | null };
/** One post's or one source's activity on a day, oldest action first. */
export type ActivityGroup = { key: string; at: Date; actions: Action[] } & (
  | { type: "post"; post: PostCard }
  | { type: "source"; source: SourceCard }
);
export type ActivityDay = {
  day: string;
  /** How many things were done: every read and every source, Saved or Queue change. */
  count: number;
  /** Last touched first. */
  groups: ActivityGroup[];
};

type Done = { key: string; at: Date; action: Action; itemId?: number; source?: SourceCard };

/**
 * The owner's activity, newest ET day first: every day with a read, a source added or removed, or a Saved or Queue change. Each
 * day's actions are grouped under their post or source.
 */
export async function activityDays(db: Db, v: Viewer, now: Date): Promise<ActivityDay[]> {
  const username = v.username;
  const done = new Map<string, Done[]>();
  const add = (day: string, d: Done) => done.set(day, [...(done.get(day) ?? []), d]);
  for (const { day, reads } of await readActivity(db)) {
    for (const r of reads) add(day, { key: `post:${r.itemId}`, at: r.readAt, action: "read", itemId: r.itemId });
  }
  for (const [day, events] of await listEvents(db, username, now)) {
    for (const e of events) {
      const action = `${e.type === "added" ? "" : "un"}${e.list === "saved" ? "saved" : "queued"}` as Action;
      add(day, { key: `post:${e.itemId}`, at: e.at, action, itemId: e.itemId });
    }
  }
  for (const [day, events] of await sourceEvents(db, now)) {
    for (const e of events) {
      add(day, { key: `source:${e.sourceId}`, at: e.at, action: e.type,
        source: { id: e.sourceId, title: e.title, domain: e.domain, icon: e.icon } });
    }
  }
  const ids = [...new Set([...done.values()].flat().flatMap((d) => (d.itemId ? [d.itemId] : [])))];
  const cards = await postCards(db, v, ids);
  return [...done.keys()].sort().reverse().map((day) => {
    const groups = new Map<string, ActivityGroup>();
    for (const d of done.get(day)!.sort((a, b) => a.at.getTime() - b.at.getTime())) {
      const g = groups.get(d.key);
      if (g) {
        g.actions.push(d.action);
        g.at = d.at;
      } else if (d.source) {
        groups.set(d.key, { key: d.key, at: d.at, actions: [d.action], type: "source", source: d.source });
      } else {
        const post = cards.get(d.itemId!);
        if (post) groups.set(d.key, { key: d.key, at: d.at, actions: [d.action], type: "post", post });
      }
    }
    return { day, count: done.get(day)!.length, groups: [...groups.values()].sort((a, b) => b.at.getTime() - a.at.getTime()) };
  });
}
