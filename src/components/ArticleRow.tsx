import type { ReactNode } from "react";
import type { List } from "@/core/lists";
import { CardMenu } from "./CardMenu";
import { CardStatus } from "./CardStatus";
import { Preview } from "./Preview";
import { listItem } from "./ui";
import { withBase } from "@/demo/flag";

type Props = {
  /** The original post, and the menu's "Read the original". Title and preview open `readerHref` instead when budgie can show it. */
  href: string; title: string; imageUrl: string | null;
  /** Names the letter tile when there is no picture. */
  label: string;
  /** The post in budgie's reader (the site in an iframe); null for a video or podcast. The card opens it when given. */
  readerHref?: string | null;
  meta: ReactNode;
  /** "lg" is the issue page: a bigger h2 title. */
  size?: "md" | "lg";
  /** The viewer is done with the post (`doneItems`): the title is greyed. */
  done?: boolean;
  /** The post and the signed-in viewer's lists for it, for Save and Queue. Leave `lists` out when nobody is signed in. */
  itemId?: number;
  lists?: List[];
  /** Under the meta line, across the card. */
  footer?: ReactNode;
  /** The ⋯ menu, top right; on unless false. */
  menu?: boolean;
  /** The post's tags, under the footer; empty unless BUDGIE_SHOW_TAGS=1 (`cardTags`). */
  tags?: string[];
};

/** The one article list row: preview, title with the ⋯ menu top right, meta with the status line bottom right. */
export function ArticleRow(props: Props) {
  const { href, title, imageUrl, label, readerHref = null, meta, size = "md", done = false, itemId, lists, footer, menu = true, tags = [] } = props;
  const open = withBase(readerHref ?? href);
  const link = (
    <a href={open} className={`no-underline underline-offset-[3px] hover:underline ${done ? "text-faint" : ""}`}>{title}</a>
  );
  return (
    <li className={`grid grid-cols-[3rem_minmax(0,1fr)_auto] gap-x-3 sm:grid-cols-[4rem_minmax(0,1fr)_auto] sm:gap-x-4 ${size === "lg" ? "gap-y-[.35rem] py-4" : "gap-y-[.15rem] py-[.7rem]"} ${listItem}`}>
      <div className="col-start-1 row-span-2 row-start-1 self-start">
        <Preview src={imageUrl} label={label} href={open} />
      </div>
      {size === "lg" ? (
        <h2 className="col-start-2 row-start-1 m-0 self-start text-[1.22rem] leading-[1.35] font-medium wrap-break-word">{link}</h2>
      ) : (
        <p className="col-start-2 row-start-1 m-0 self-start text-[1.1rem] leading-[1.35] font-medium wrap-break-word">{link}</p>
      )}
      {menu && (
        <div className="col-start-3 row-start-1 self-start">
          <CardMenu title={title} originalHref={href} itemId={itemId} initial={lists} />
        </div>
      )}
      <div className="col-span-2 col-start-2 row-start-2 flex items-end justify-between gap-3 self-end">
        <p className="m-0 min-w-0 text-[.88rem] text-muted">{meta}</p>
        <CardStatus itemId={itemId} initial={lists} />
      </div>
      {(footer || tags.length > 0) && (
        <div className="col-span-2 col-start-2 row-start-3">
          {footer}
          {tags.length > 0 && <p aria-label="Tags" className="m-0 mt-[.2rem] text-[.78rem] text-faint">{tags.join(" · ")}</p>}
        </div>
      )}
    </li>
  );
}
