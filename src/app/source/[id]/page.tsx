import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleRow } from "@/components/ArticleRow";
import { Pager } from "@/components/Pager";
import { Preview } from "@/components/Preview";
import { Empty } from "@/components/ui";
import { pageParam, sourceArticles } from "@/core/newsletter";
import { etFormat } from "@/core/posts";
import { doneItems, originalPath } from "@/core/cards";
import { listsOf } from "@/core/lists";
import { readingPositions } from "@/core/progress";
import { db } from "@/server/db";
import { currentViewer } from "@/server/owner";

export const dynamic = "force-dynamic";
const date = etFormat({ year: "numeric", month: "short", day: "numeric" });

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string | string[] }> };

const sourceId = (id: string) => (/^\d{1,9}$/.test(id) ? Number(id) : null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = sourceId((await params).id);
  const [s] = id ? await db()`SELECT title FROM sources WHERE id = ${id}` : [];
  return s ? { title: s.title } : {};
}

export default async function Source({ params, searchParams }: Props) {
  const id = sourceId((await params).id);
  const page = pageParam((await searchParams).page);
  const found = id ? await sourceArticles(db(), id, page) : null;
  if (!found || (found.articles.total > 0 && page > found.articles.pages)) notFound();
  const { source: s, articles } = found;
  const viewer = await currentViewer();
  const ids = articles.rows.map((a) => a.id);
  const positions = viewer ? await readingPositions(db(), viewer.username, ids) : new Map<number, number>();
  const lists = viewer ? await listsOf(db(), viewer.username, ids) : null;
  const done = viewer ? await doneItems(db(), viewer, ids) : new Set<number>();
  const kind = s.adapter === "rss" ? "feed" : s.adapter;
  return (
    <>
      <p className="mb-3 text-[.85rem]">
        <Link href="/sources" className="text-muted no-underline hover:text-ink">← Sources</Link>
      </p>
      <header className="mb-8 grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-3 sm:grid-cols-[4rem_minmax(0,1fr)] sm:gap-x-4">
        <Preview src={s.icon} label={s.title} className="row-span-2" />
        <h1 className="m-0 text-[1.9rem] leading-[1.15] font-semibold tracking-[-.01em] wrap-break-word sm:text-[2.4rem]">{s.title}</h1>
        <a href={s.url} target="_blank" rel="noopener noreferrer"
          className="col-start-2 mt-1 text-[.9rem] break-all text-pine underline-offset-[3px] hover:underline">{s.url}</a>
      </header>
      <p className="mb-6 text-[.88rem] text-muted">
        {[s.domain, kind, `added ${date.format(s.addedAt)}`, s.removedAt && `removed ${date.format(s.removedAt)}`].filter(Boolean).join(", ")}
        {" · "}{articles.total} article{articles.total === 1 ? "" : "s"} stored
        {s.status !== "active" && <span className="ml-2 rounded-full bg-brick-soft px-2 py-[.1rem] text-[.72rem] font-medium text-brick">removed</span>}
      </p>
      {articles.rows.length ? (
        <ul className="m-0 list-none p-0">
          {articles.rows.map((a) => (
            <ArticleRow key={a.id} href={originalPath(a.id)} done={done.has(a.id)} title={a.title} imageUrl={a.imageUrl} label={a.title} position={positions.get(a.id)} readerHref={a.readerHref}
              itemId={a.id} lists={lists ? (lists.get(a.id) ?? []) : undefined}
              meta={<>
                <time dateTime={a.date.toISOString()}>{date.format(a.date)}</time>
                {", "}{[a.author, a.isTeaser ? "subscribers only" : null].filter(Boolean).join(", ")}
              </>} />
          ))}
        </ul>
      ) : (
        <Empty>
          {s.status === "active" ? "No articles stored yet. They come in on the next fetch." : "No articles were stored before this source was removed."}
        </Empty>
      )}
      <Pager base={`/source/${s.id}`} page={page} pages={articles.pages} />
    </>
  );
}
