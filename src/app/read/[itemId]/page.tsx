import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ReadingProgress } from "@/components/ReadingProgress";
import { SaveButton } from "@/components/SaveButton";
import { Thumbs } from "@/components/Thumbs";
import { Page } from "@/components/ui";
import { canEmbed } from "@/core/embed";
import { listsOf, openInReader } from "@/core/lists";
import { etFormat } from "@/core/posts";
import { readingPosition } from "@/core/progress";
import { readerItem, readerPath, sanitizeArticle } from "@/core/reader";
import { db } from "@/server/db";
import { currentViewer } from "@/server/owner";

type Props = { params: Promise<{ itemId: string }>; searchParams: Promise<{ view?: string }> };
const date = etFormat({ month: "short", day: "numeric", year: "numeric" });
const link = "text-pine underline-offset-[3px] hover:underline";

// Ids beyond int32 are unknown, not errors.
const idOf = (raw: string) => (/^\d{1,9}$/.test(raw) ? Number(raw) : null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = idOf((await params).itemId);
  const item = id === null ? null : await readerItem(db(), id);
  return item ? { title: item.title } : {};
}

/**
 * The post's own site in an iframe when it allows framing, so reading stays in budgie; `?view=reader` (or a site that blocks
 * framing) shows budgie's extracted copy. A post with neither opens where it lives, so a reader link never dead-ends.
 */
export default async function Reader({ params, searchParams }: Props) {
  const id = idOf((await params).itemId);
  const item = id === null ? null : await readerItem(db(), id);
  if (!item) notFound();
  const readable = item.readable && !!item.contentHtml;
  const framable = await canEmbed(item.url);
  if (!framable && !readable) redirect(item.url);
  const framed = framable && (!readable || (await searchParams).view !== "reader");
  const viewer = await currentViewer();
  const owner = viewer?.owner ?? false;
  // Opening a post takes it off the Queue and puts it in Continue reading.
  if (viewer) await openInReader(db(), viewer.username, item.id, new Date());
  const lists = viewer ? ((await listsOf(db(), viewer.username, [item.id])).get(item.id) ?? []) : null;
  const actions = (
    <>
      <Thumbs itemId={item.id} initial={item.thumb} disabled={!owner} />
      {lists && <SaveButton itemId={item.id} initial={lists} />}
    </>
  );

  if (framed) {
    return (
      <div className="fixed inset-0 z-20 flex flex-col bg-paper">
        <div className="flex items-center gap-x-2 border-b border-rule px-3 py-2 text-[.85rem] whitespace-nowrap sm:gap-x-4">
          <Link href="/" className="font-semibold text-ink no-underline">Budgie</Link>
          <p className="hidden min-w-0 flex-1 truncate text-muted sm:block" title={item.title}>{item.source}: {item.title}</p>
          <div className="ml-auto flex items-center gap-2 sm:ml-0">{actions}</div>
          {readable && <a href={`${readerPath(item.id)}?view=reader`} className={link}>Reader</a>}
          <a href={item.url} target="_blank" rel="noopener noreferrer" className={link} aria-label="Open the original">
            <span className="hidden sm:inline">Original </span>↗
          </a>
        </div>
        {/* No allow-top-navigation: the site can't take the tab away from budgie. */}
        <iframe src={item.url} title={item.title} referrerPolicy="no-referrer" className="w-full flex-1 border-0"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />
      </div>
    );
  }

  const position = viewer ? await readingPosition(db(), viewer.username, item.id) : 0;
  const meta = [item.source, item.author, item.publishedAt ? date.format(item.publishedAt) : null].filter(Boolean).join(", ");
  return (
    <Page title={item.title}>
      <p className="-mt-6 mb-1 text-[.88rem] text-muted">{meta}</p>
      <p className="mb-8 flex gap-4 text-[.88rem]">
        {framable && <a href={readerPath(item.id)} className={link}>Show the site</a>}
        <a href={item.url} className={link}>Read the original</a>
      </p>
      {item.hero && <img src={item.hero} alt="" referrerPolicy="no-referrer" className="mb-8 w-full max-w-[68ch] rounded-lg" />}
      <article className="reader" dangerouslySetInnerHTML={{ __html: sanitizeArticle(item.contentHtml!, item.url) }} />
      {viewer && <ReadingProgress itemId={item.id} initial={position} />}
      <div className="mt-10 flex flex-wrap items-center gap-2 border-t border-rule pt-6">{actions}</div>
    </Page>
  );
}
