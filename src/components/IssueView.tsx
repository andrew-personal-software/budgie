import { ArticleRow } from "./ArticleRow";
import type { Issue, Post, Unfinished } from "@/core/posts";
import { ContinueReading } from "./ContinueReading";
import { Thumbs } from "./Thumbs";
import { Empty, dayTitle, Page } from "./ui";

type Props = {
  issue: Issue | null; posts: Post[]; owner: boolean; unfinished?: Unfinished[];
  /** The viewer's reader position per item id, for posts they started. */
  positions?: Map<number, number>;
};

export function IssueView({ issue, posts, owner, unfinished = [], positions = new Map() }: Props) {
  if (!issue) {
    return (
      <Page title="No issue yet">
        <Empty>The first issue appears here at 7:00 a.m. Eastern, after the first build.</Empty>
      </Page>
    );
  }
  const lede = posts.length ? `${posts.length} post${posts.length === 1 ? "" : "s"} today` : "No new posts today";
  return (
    <Page title={dayTitle(issue.issue_date)} lede={lede}>
      <ContinueReading reads={unfinished} />
      {unfinished.length > 0 && posts.length > 0 && <h2 className="mb-[.3rem] text-base font-semibold text-muted">Today&apos;s posts</h2>}
      {posts.length > 0 && (
        <ol className="m-0 list-none p-0">
          {posts.map((p) => (
            <ArticleRow key={p.impressionId} size="lg" dimVisited href={p.href} title={p.title} imageUrl={p.imageUrl} label={p.source}
              position={positions.get(p.itemId)} readerHref={p.readerHref}
              meta={[p.source, p.author, p.length, p.isTeaser ? "subscribers only" : null].filter(Boolean).join(", ")}>
              <Thumbs impressionId={p.impressionId} initial={p.thumb} disabled={!owner} className="col-start-2 mt-1" />
            </ArticleRow>
          ))}
        </ol>
      )}
    </Page>
  );
}
