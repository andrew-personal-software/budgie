import type { Issue, Post, Unfinished } from "@/core/posts";
import { ContinueReading } from "./ContinueReading";
import { Preview } from "./Preview";
import { ProgressBar } from "./ProgressBar";
import { Thumbs } from "./Thumbs";
import { Empty, dayTitle, listItem, Page } from "./ui";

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
          {posts.map((p) => {
            const position = positions.get(p.itemId);
            return (
              <li key={p.impressionId} className={`grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-x-3 sm:grid-cols-[4rem_minmax(0,1fr)] sm:gap-x-4 gap-y-[.35rem] py-4 ${listItem}`}>
                <div className="col-start-1 row-span-2 row-start-1 flex flex-col gap-[.35rem]">
                  <Preview src={p.imageUrl} label={p.source} href={p.href} />
                  {position !== undefined && <ProgressBar position={position} />}
                </div>
                <h2 className="col-start-2 m-0 text-[1.22rem] leading-[1.35] font-medium wrap-break-word">
                  <a href={p.href} className="no-underline underline-offset-[3px] visited:text-muted hover:underline">
                    {p.title}
                  </a>
                </h2>
                <p className="col-start-2 m-0 text-[.88rem] text-muted">
                  {[p.source, p.author, p.length, p.isTeaser ? "subscribers only" : null].filter(Boolean).join(", ")}
                  {p.readerHref && (
                    <>
                      {" · "}
                      <a href={p.readerHref} className="text-pine underline-offset-[3px] hover:underline">Read on budgie</a>
                    </>
                  )}
                </p>
                <Thumbs impressionId={p.impressionId} initial={p.thumb} disabled={!owner} className="col-start-2 mt-1" />
              </li>
            );
          })}
        </ol>
      )}
    </Page>
  );
}
