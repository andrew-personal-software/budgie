import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Pager } from "@/components/Pager";
import { Preview } from "@/components/Preview";
import { Empty, listItem } from "@/components/ui";
import { pageParam, sourceArticles } from "@/core/newsletter";
import { etFormat } from "@/core/posts";
import { db } from "@/server/db";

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
            <li key={a.id} className={`grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-x-3 py-[.7rem] sm:grid-cols-[4rem_minmax(0,1fr)] sm:gap-x-4 ${listItem}`}>
              <Preview src={a.imageUrl} label={a.title} href={a.url} className="row-span-2" />
              <a href={a.url}
                className="col-start-2 text-[1.05rem] leading-[1.35] font-medium wrap-break-word no-underline underline-offset-[3px] hover:underline">{a.title}</a>
              <p className="col-start-2 mt-[.15rem] mb-0 text-[.85rem] text-muted">
                <time dateTime={a.date.toISOString()}>{date.format(a.date)}</time>
                {", "}{[a.author, a.length, a.isTeaser ? "subscribers only" : null].filter(Boolean).join(", ")}
                {a.readerHref && (
                  <>
                    {" · "}
                    <a href={a.readerHref} className="text-pine underline-offset-[3px] hover:underline">Read on budgie</a>
                  </>
                )}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No articles stored yet. They come in on the next fetch.</Empty>
      )}
      <Pager base={`/source/${s.id}`} page={page} pages={articles.pages} />
    </>
  );
}
