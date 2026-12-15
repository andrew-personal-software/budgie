import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleRow } from "@/components/ArticleRow";
import { Pager } from "@/components/Pager";
import { SourceEvents } from "@/components/SourceEvents";
import { dayTitle, Empty, Page } from "@/components/ui";
import { newsletterDays, pageParam } from "@/core/newsletter";
import { readingPositions } from "@/core/progress";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { currentViewer } from "@/server/owner";

export const metadata = { title: "Newsletter" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ page?: string | string[] }> };

export default async function Newsletter({ searchParams }: Props) {
  const page = pageParam((await searchParams).page);
  const { rows, pages, total } = await newsletterDays(db(), new Date(), env.linkSecret, page);
  if (total > 0 && page > pages) notFound();
  const viewer = await currentViewer();
  const positions = viewer
    ? await readingPositions(db(), viewer.username, rows.flatMap((r) => r.posts.map((p) => p.itemId)))
    : new Map<number, number>();
  return (
    <Page title="Newsletter">
      {rows.length ? rows.map(({ day, issue, posts, events }) => (
        <section key={day} className="mb-10">
          <h2 className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-base font-semibold">
            {issue ? (
              <Link href={`/issue/${day}`} className="no-underline underline-offset-[3px] hover:underline">
                <time dateTime={day}>{dayTitle(day, true)}</time>
              </Link>
            ) : (
              <time dateTime={day} className="text-muted">{dayTitle(day, true)}</time>
            )}
            <span className="text-[.82rem] font-normal text-muted">
              {issue ? `${posts.length} post${posts.length === 1 ? "" : "s"}` : "no issue"}
            </span>
          </h2>
          {events.length > 0 && <SourceEvents day={day} events={events} />}
          {posts.length > 0 && (
            <ol className="m-0 list-none p-0">
              {posts.map((p) => (
                <ArticleRow key={p.impressionId} dimVisited href={p.href} title={p.title} imageUrl={p.imageUrl} label={p.source}
                  position={positions.get(p.itemId)} readerHref={p.readerHref}
                  meta={[p.source, p.author, p.length, p.isTeaser ? "subscribers only" : null].filter(Boolean).join(", ")} />
              ))}
            </ol>
          )}
        </section>
      )) : (
        <Empty>No issues yet.</Empty>
      )}
      <Pager base="/newsletter" page={page} pages={pages} />
    </Page>
  );
}
