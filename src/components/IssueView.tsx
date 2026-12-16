import type { List, Listed } from "@/core/lists";
import type { PastIssue } from "@/core/newsletter";
import type { Issue, Post, Unfinished } from "@/core/posts";
import { ContinueReading } from "./ContinueReading";
import { PastDays } from "./PastDays";
import { PostList } from "./PostList";
import { Queue } from "./Queue";
import { Empty, heading, monthDay, Page, postsFrom } from "./ui";

type Props = {
  issue: Issue | null; posts: Post[]; unfinished?: Unfinished[];
  /** The viewer's reader position per item id, for posts they started. */
  positions?: Map<number, number>;
  /** The viewer's lists per item id; null when nobody is signed in (no Save or Queue). */
  lists?: Map<number, List[]> | null;
  /** The viewer's Queue, shown above the posts on the landing page. */
  queue?: Listed[];
  /** Posts the viewer is done with, by item id. */
  done?: Set<number>;
  /** The landing page: the header says "today", and past days open under the issue. */
  landing?: boolean;
  /** The first past day to offer; null when there is none. */
  firstPast?: PastIssue | null;
};

export function IssueView({ issue, posts, unfinished = [], positions = new Map(), lists = null, queue = [], done, landing = false, firstPast = null }: Props) {
  if (!issue) {
    return (
      <Page title="No issue yet">
        <Empty>The first issue appears here at 7:00 a.m. Eastern, after the first build.</Empty>
      </Page>
    );
  }
  return (
    <>
      <ContinueReading reads={unfinished.map((r) => ({ ...r, lists: lists?.get(r.itemId) ?? (lists ? [] : undefined) }))} />
      {landing && lists && <Queue initial={queue} />}
      <section aria-labelledby="posts" className="mb-10">
        <h2 id="posts" className={heading}>{postsFrom(posts.length, landing ? "today" : monthDay(issue.issue_date))}</h2>
        <PostList posts={posts} positions={positions} lists={lists ?? undefined} done={done} />
      </section>
      {landing && <PastDays first={firstPast} signedIn={lists !== null} />}
    </>
  );
}
