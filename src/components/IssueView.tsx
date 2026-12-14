import type { Issue, Post } from "@/core/posts";
import { Thumbs } from "./Thumbs";
import { Empty, dayTitle, listItem, Page } from "./ui";

export function IssueView({ issue, posts, owner }: { issue: Issue | null; posts: Post[]; owner: boolean }) {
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
      {posts.length > 0 && (
        <ol className="m-0 list-none p-0">
          {posts.map((p) => (
            <li key={p.impressionId} className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-[.35rem] py-4 ${listItem}`}>
              <h2 className="m-0 text-[1.22rem] leading-[1.35] font-medium wrap-break-word">
                <a href={p.href} className="no-underline underline-offset-[3px] visited:text-muted hover:underline">
                  {p.title}
                </a>
              </h2>
              {p.thumbnailUrl && (
                <a href={p.href} tabIndex={-1} aria-hidden="true" className="col-start-1 block max-w-[20rem]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.thumbnailUrl} alt="" width={320} height={180} loading="lazy" referrerPolicy="no-referrer"
                    className="block aspect-video h-auto w-full rounded-md bg-rule object-cover" />
                </a>
              )}
              <p className="col-start-1 m-0 text-[.88rem] text-muted">
                {[p.source, p.author, p.length, p.isTeaser ? "subscribers only" : null].filter(Boolean).join(", ")}
                {p.readerHref && (
                  <>
                    {" · "}
                    <a href={p.readerHref} className="text-pine underline-offset-[3px] hover:underline">Read on budgie</a>
                  </>
                )}
              </p>
              <Thumbs impressionId={p.impressionId} initial={p.thumb} disabled={!owner} />
            </li>
          ))}
        </ol>
      )}
    </Page>
  );
}
