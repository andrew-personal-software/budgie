import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { AutoHideNav } from "@/components/AutoHideNav";
import { NavActions } from "@/components/Nav";
import { SaveButton } from "@/components/SaveButton";
import { Thumbs } from "@/components/Thumbs";
import { canEmbed } from "@/core/embed";
import { listsOf, markRead } from "@/core/lists";
import { readerItem } from "@/core/reader";
import { db } from "@/server/db";
import { currentViewer } from "@/server/owner";

type Props = { params: Promise<{ source: string; article: string }> };
const link = "text-pine underline-offset-[3px] hover:underline";

// Ids beyond int32 are unknown, not errors.
const idOf = (raw: string) => (/^\d{1,9}$/.test(raw) ? Number(raw) : null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = idOf((await params).article);
  const item = id === null ? null : await readerItem(db(), id);
  return item ? { title: item.title } : {};
}

/**
 * `/read/<source>/<item id>`: only the id finds the post, so any source slug works. The post's own site in an iframe under
 * budgie's nav, so reading stays in budgie; a site that blocks framing opens where it lives. Opening it counts as reading it.
 */
export default async function Reader({ params }: Props) {
  const id = idOf((await params).article);
  const item = id === null ? null : await readerItem(db(), id);
  if (!item) notFound();
  if (!(await canEmbed(item.url))) redirect(item.url);
  const viewer = await currentViewer();
  if (viewer) await markRead(db(), viewer.username, item.id, new Date());
  const lists = viewer ? ((await listsOf(db(), viewer.username, [item.id])).get(item.id) ?? []) : null;

  // The site fills the window under budgie's nav (see `.framed` in globals.css); the post's buttons sit at the nav's end.
  return (
    <div className="framed flex flex-1 flex-col">
      <AutoHideNav />
      <NavActions>
        <div className="flex items-center gap-2">
          <Thumbs itemId={item.id} initial={item.thumb} disabled={!viewer?.owner} />
          {lists && <SaveButton itemId={item.id} initial={lists} />}
        </div>
        <a href={item.url} target="_blank" rel="noopener noreferrer" className={link} aria-label="Open the original">
          <span className="hidden sm:inline">Original </span>↗
        </a>
      </NavActions>
      {/* No allow-top-navigation: the site can't take the tab away from budgie. */}
      <iframe src={item.url} title={item.title} referrerPolicy="no-referrer" className="w-full flex-1 border-0"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />
    </div>
  );
}
