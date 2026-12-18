import { notFound, permanentRedirect } from "next/navigation";
import { readerItem, readerPath } from "@/core/reader";
import { db } from "@/server/db";

/** `/read/<item id>`, the old reader address (and where click links land): sends it to `/read/<source>/<item id>`. */
export default async function LegacyReader({ params }: { params: Promise<{ source: string }> }) {
  const raw = (await params).source;
  const item = /^\d{1,9}$/.test(raw) ? await readerItem(db(), Number(raw)) : null;
  if (!item) notFound();
  permanentRedirect(readerPath(item.id, item.source));
}
