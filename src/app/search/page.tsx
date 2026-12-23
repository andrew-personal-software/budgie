import { notFound } from "next/navigation";
import { ArticleRow } from "@/components/ArticleRow";
import { Pager } from "@/components/Pager";
import { Snippet } from "@/components/Snippet";
import { Empty, Page } from "@/components/ui";
import { postCards } from "@/core/cards";
import { pageParam } from "@/core/newsletter";
import { parseQuery, search, searchSources } from "@/core/search";
import { db } from "@/server/db";
import { currentViewer } from "@/server/owner";

export const metadata = { title: "Search" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ q?: string | string[]; page?: string | string[] }> };

/** Full-text search over every post, and the sources whose name or site matches (first, in the same list, on page 1), with source:, author:, site:, kind:, after: and before: qualifiers. The query box is the nav's search bar. */
export default async function Search({ searchParams }: Props) {
  const sp = await searchParams;
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q) ?? "";
  const page = pageParam(sp.page);
  const parsed = parseQuery(q);
  const result = await search(db(), parsed, page, new Date());
  if (result && result.total > 0 && page > result.pages) notFound();
  // Counted on every page so the total holds steady; shown only on the first.
  const sourceHits = result ? await searchSources(db(), parsed) : [];
  const sources = page === 1 ? sourceHits : [];
  const total = (result?.total ?? 0) + sourceHits.length;
  const viewer = await currentViewer();
  const cards = result ? await postCards(db(), viewer, result.rows.map((h) => h.itemId)) : new Map();
  return (
    <Page title="Search">
      {parsed.ignored.map((line) => <p key={line} className="mb-3 text-[.88rem] text-brick">{line}</p>)}
      {result === null ? (
        <Empty>Filters: source, author, site, kind, after, before</Empty>
      ) : (
        <>
          <p className="mb-3 text-[.88rem] text-muted">{total} result{total === 1 ? "" : "s"}</p>
          {total === 0 ? <Empty>No posts or sources match.</Empty> : (
            <ul className="m-0 list-none p-0">
              {sources.map((s) => (
                <ArticleRow key={`source-${s.id}`} href={`/source/${s.id}`} title={s.title} imageUrl={s.icon} label={s.title} menu={false}
                  meta={["Source", s.domain, s.adapter === "rss" ? "feed" : s.adapter].join(", ")} />
              ))}
              {result.rows.flatMap((hit) => {
                const c = cards.get(hit.itemId);
                return c ? [
                  <ArticleRow key={c.itemId} href={c.originalHref} done={c.done} title={c.title} imageUrl={c.imageUrl} label={c.source}
                    readerHref={c.readerHref} itemId={c.itemId} tags={c.tags} lists={viewer ? c.lists : undefined} menu={viewer !== null}
                    meta={[c.source, c.author].filter(Boolean).join(", ")} footer={hit.snippet ? <Snippet text={hit.snippet} /> : undefined} />,
                ] : [];
              })}
            </ul>
          )}
          <Pager base="/search" params={{ q }} page={page} pages={result.pages} newer="Previous" older="Next" />
        </>
      )}
    </Page>
  );
}
