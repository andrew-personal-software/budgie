import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ReadingProgress } from "@/components/ReadingProgress";
import { Thumbs } from "@/components/Thumbs";
import { Page } from "@/components/ui";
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
  const position = viewer ? await readingPosition(db(), viewer.username, item.id) : 0;
  const meta = [item.source, item.author, item.publishedAt ? date.format(item.publishedAt) : null, item.length].filter(Boolean).join(", ");
  return (
    <Page title={item.title}>
      <p className="-mt-6 mb-8 text-[.88rem] text-muted">
        {meta} ·{" "}
        <a href={item.url} className="underline-offset-[3px]">Read the original</a>
      </p>
      <article className="reader" dangerouslySetInnerHTML={{ __html: sanitizeArticle(item.contentHtml, item.url) }} />
      {viewer && <ReadingProgress itemId={item.id} initial={position} />}
      {item.impressionId !== null && <Thumbs impressionId={item.impressionId} initial={item.thumb} disabled={!owner} className="mt-8" />}
    </Page>
  );
}
