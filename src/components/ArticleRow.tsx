import type { ReactNode } from "react";
import { Preview } from "./Preview";
import { ProgressBar } from "./ProgressBar";
import { listItem } from "./ui";

type Props = {
  href: string; title: string; imageUrl: string | null;
  /** Names the letter tile when there is no picture. */
  label: string;
  /** How far into the post the viewer got in the reader, 0..1; no bar when undefined (never started). */
  position?: number;
  /** "Read on budgie", after the meta line. */
  readerHref?: string | null;
  meta: ReactNode;
  /** "lg" is the issue page: a bigger h2 title. */
  size?: "md" | "lg";
  /** Greys the title once its link was opened. */
  dimVisited?: boolean;
  /** Rows under the meta line, like thumbs. */
  children?: ReactNode;
};

/** The one article list row: preview with the reading progress bar under it, title, meta and "Read on budgie". */
export function ArticleRow({ href, title, imageUrl, label, position, readerHref, meta, size = "md", dimVisited = false, children }: Props) {
  const link = (
    <a href={href} className={`no-underline underline-offset-[3px] hover:underline ${dimVisited ? "visited:text-muted" : ""}`}>{title}</a>
  );
  return (
    <li className={`grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-x-3 sm:grid-cols-[4rem_minmax(0,1fr)] sm:gap-x-4 ${size === "lg" ? "gap-y-[.35rem] py-4" : "py-[.7rem]"} ${listItem}`}>
      <div className="col-start-1 row-span-2 row-start-1 flex flex-col gap-[.35rem]">
        <Preview src={imageUrl} label={label} href={href} />
        {position !== undefined && <ProgressBar position={position} />}
      </div>
      {size === "lg" ? (
        <h2 className="col-start-2 m-0 text-[1.22rem] leading-[1.35] font-medium wrap-break-word">{link}</h2>
      ) : (
        <p className="col-start-2 m-0 text-[1.1rem] leading-[1.35] font-medium wrap-break-word">{link}</p>
      )}
      <p className={`col-start-2 mb-0 text-[.88rem] text-muted ${size === "lg" ? "mt-0" : "mt-[.15rem]"}`}>
        {meta}
        {readerHref && (
          <>
            {" · "}
            <a href={readerHref} className="text-pine underline-offset-[3px] hover:underline">Read on budgie</a>
          </>
        )}
      </p>
      {children}
    </li>
  );
}
