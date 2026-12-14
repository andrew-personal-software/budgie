"use client";

import { useState } from "react";
import type { SourceError } from "@/core/posts";
import { ErrorList } from "./ErrorList";
import { Reingest } from "./Reingest";
import { listItem } from "./ui";
import { Unsubscribe } from "./Unsubscribe";

const flag = "rounded-full bg-brick-soft px-2 py-[.1rem] text-[.72rem] font-medium text-brick";

type Props = {
  id: number;
  title: string;
  url: string;
  meta: string;
  errors: SourceError[];
  owner: boolean;
  /** Some source on the page has a problem, so every row keeps a flag column and the titles line up. */
  flagColumn: boolean;
};

/** A source row. With a problem, its flags open a panel listing the errors (and, for the owner, a re-ingest). */
export function SourceItem({ id, title, url, meta, errors, owner, flagColumn }: Props) {
  const [open, setOpen] = useState(false);
  const main = flagColumn ? "col-start-2" : "col-start-1";
  const ingest = errors.some((e) => e.type === "ingest");
  const reader = errors.some((e) => e.type === "reader");
  return (
    <li className={`grid ${flagColumn ? "grid-cols-[4.2rem_minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_auto]"} items-center gap-x-4 gap-y-[.2rem] py-[.8rem] ${listItem}`}>
      {errors.length > 0 && (
        <button type="button" aria-expanded={open} aria-controls={`source-${id}-errors`} onClick={() => setOpen(!open)}
          className="col-start-1 row-span-2 row-start-1 flex cursor-pointer flex-col items-start gap-1 border-0 bg-transparent p-0">
          {ingest && <span className={flag}>ingest {open ? "▴" : "▾"}</span>}
          {reader && <span className={flag}>reader {open ? "▴" : "▾"}</span>}
        </button>
      )}
      <a href={url} target="_blank" rel="noopener noreferrer"
        className={`${main} row-start-1 text-[1.1rem] font-medium no-underline underline-offset-[3px] hover:underline`}>
        {title}
      </a>
      <small className={`${main} text-muted`}>{meta}</small>
      {owner && <Unsubscribe id={id} />}
      {open && (
        <div id={`source-${id}-errors`} className="col-span-full mt-2 space-y-3 rounded-md bg-brick-soft/50 p-3 text-[.9rem]">
          <ErrorList errors={errors} />
          {owner && ingest && <Reingest path={`/api/sources/${id}/ingest`} label="Re-ingest this source" />}
        </div>
      )}
    </li>
  );
}
