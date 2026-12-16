import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ReadingProgress } from "@/components/ReadingProgress";
import { SaveButton } from "@/components/SaveButton";
import { Thumbs } from "@/components/Thumbs";
import { Page } from "@/components/ui";
import { listsOf, openInReader } from "@/core/lists";
import { etFormat } from "@/core/posts";
import { readingPosition } from "@/core/progress";
import { readerItem, sanitizeArticle } from "@/core/reader";
import { db } from "@/server/db";
import { currentViewer } from "@/server/owner";

type Props = { params: Promise<{ itemId: string }> };
const date = etFormat({ month: "short", day: "numeric", year: "numeric" });

// Ids beyond int32 are unknown, not errors.
const idOf = (raw: string) => (/^\d{1,9}$/.test(raw) ? Number(raw) : null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = idOf((await params).itemId);
  const item = id === null ? null : await readerItem(db(), id);
  return item ? { title: item.title } : {};
}

export default async function Reader({ params }: Props) {
  const id = idOf((await params).itemId);
  const item = id === null ? null : await readerItem(db(), id);
  if (!item) notFound();
  // A post budgie can't show opens where it lives, so a reader link never dead-ends.
  if (!item.readable || !item.contentHtml) redirect(item.url);
  const viewer = await currentViewer();
  const owner = viewer?.owner ?? false;
  // Opening a post takes it off the Queue and puts it in Continue reading.
  if (viewer) await openInReader(db(), viewer.username, item.id, new Date());
  const position = viewer ? await readingPosition(db(), viewer.username, item.id) : 0;
  const lists = viewer ? ((await listsOf(db(), viewer.username, [item.id])).get(item.id) ?? []) : null;
  const meta = [item.source, item.author, item.publishedAt ? date.format(item.publishedAt) : null].filter(Boolean).join(", ");
  return (
    <Page title={item.title}>
      <p className="-mt-6 mb-1 text-[.88rem] text-muted">{meta}</p>
      <p className="mb-8 text-[.88rem]">
        <a href={item.url} className="text-pine underline-offset-[3px] hover:underline">Read the original</a>
      </p>
      {item.hero && <img src={item.hero} alt="" referrerPolicy="no-referrer" className="mb-8 w-full max-w-[68ch] rounded-lg" />}
      <article className="reader" dangerouslySetInnerHTML={{ __html: sanitizeArticle(item.contentHtml, item.url) }} />
      {viewer && <ReadingProgress itemId={item.id} initial={position} />}
      {(item.impressionId !== null || lists) && (
        <div className="mt-10 flex flex-wrap items-center gap-2 border-t border-rule pt-6">
          {item.impressionId !== null && <Thumbs impressionId={item.impressionId} initial={item.thumb} disabled={!owner} />}
          {lists && <SaveButton itemId={item.id} initial={lists} />}
        </div>
      )}
    </Page>
  );
}
