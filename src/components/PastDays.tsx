"use client";

import { useState } from "react";
import type { PastIssue } from "@/core/newsletter";
import type { Post } from "@/core/posts";
import { PostList } from "./PostList";
import { heading, monthDay, postsFrom } from "./ui";

type Day = { issue: PastIssue; posts: Post[]; positions: Map<number, number> };

/** Past days under the landing page. A button opens the next one, one day at a time. */
export function PastDays({ first }: { first: PastIssue | null }) {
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
      const data: { posts: Post[]; positions: Record<string, number>; next: PastIssue | null } = await resp.json();
      const positions = new Map(Object.entries(data.positions).map(([id, p]) => [Number(id), p]));
      setDays((d) => [...d, { issue, posts: data.posts, positions }]);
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
          <PostList posts={d.posts} positions={d.positions} />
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
