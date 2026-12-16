"use client";

import { useState } from "react";
import type { List } from "@/core/lists";
import type { PastIssue } from "@/core/newsletter";
import type { Post } from "@/core/posts";
import { PostList } from "./PostList";
import { heading, monthDay, postsFrom } from "./ui";

type Day = { issue: PastIssue; posts: Post[]; positions: Map<number, number>; lists: Map<number, List[]>; done: Set<number> };

/** Past days under the landing page. A button opens the next one, one day at a time. */
export function PastDays({ first, signedIn }: { first: PastIssue | null; signedIn: boolean }) {
  const [days, setDays] = useState<Day[]>([]);
  const [next, setNext] = useState(first);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function open(issue: PastIssue) {
    setBusy(true);
    setFailed(false);
    try {
      const resp = await fetch(`/api/days/${issue.issue_date}`);
      if (!resp.ok) throw new Error(`${resp.status}`);
      const data: { posts: Post[]; positions: Record<string, number>; lists: Record<string, List[]>; done: number[]; next: PastIssue | null } = await resp.json();
      const byId = <T,>(o: Record<string, T>) => new Map(Object.entries(o).map(([id, v]) => [Number(id), v]));
      setDays((d) => [...d, { issue, posts: data.posts, positions: byId(data.positions), lists: byId(data.lists), done: new Set(data.done) }]);
      setNext(data.next);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {days.map((d) => (
        <section key={d.issue.id} aria-labelledby={`day-${d.issue.issue_date}`} className="mb-10">
          <h2 id={`day-${d.issue.issue_date}`} className={heading}>{postsFrom(d.issue.postCount, monthDay(d.issue.issue_date))}</h2>
          <PostList posts={d.posts} positions={d.positions} lists={signedIn ? d.lists : undefined} done={d.done} />
        </section>
      ))}
      {next && (
        <h2 className={heading}>
          <button type="button" onClick={() => open(next)} disabled={busy}
            className="cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] text-inherit hover:text-ink disabled:cursor-default">
            Show {postsFrom(next.postCount, monthDay(next.issue_date))}
          </button>
        </h2>
      )}
      {failed && <p role="alert" className="text-[.88rem] text-brick">Could not load the posts. Try again.</p>}
    </>
  );
}
