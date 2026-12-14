"use client";

import { useState } from "react";
import type { SourceError } from "@/core/posts";
import { ErrorList } from "./ErrorList";
import { Reingest } from "./Reingest";
import { listItem } from "./ui";
import { Unsubscribe } from "./Unsubscribe";

const flag = "rounded-full bg-brick-soft px-2 py-[.1rem] text-[.72rem] font-medium text-brick";
const busyFlag = "rounded-full bg-rule px-2 py-[.1rem] text-[.72rem] font-medium text-muted";

type Props = {
  id: number;
  title: string;
  url: string;
  meta: string;
  /** What to show now: during a refetch, without the fetch errors being retried. */
  errors: SourceError[];
  owner: boolean;
  /** Some source on the page has a problem, so every row keeps a flag column and the titles line up. */
  flagColumn: boolean;
  /** It has a fetch error, so the owner can refetch it. */
  refetchable: boolean;
  /** A refetch of this source is running (its own, or "Refetch stale sources"). */
  refetching: boolean;
  onRefetch: (busy: boolean) => void;
};

/** A source row. With a problem, its flags open a panel listing the errors (and, for the owner, a refetch). */
export function SourceItem({ id, title, url, meta, errors, owner, flagColumn, refetchable, refetching, onRefetch }: Props) {
  const [open, setOpen] = useState(false);
  const main = flagColumn ? "col-start-2" : "col-start-1";
  const fetchError = errors.some((e) => e.type === "ingest");
  const parseError = errors.some((e) => e.type === "reader");
  return (
    <li className={`grid ${flagColumn ? "grid-cols-[4.2rem_minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_auto]"} items-center gap-x-4 gap-y-[.2rem] py-[.8rem] ${listItem}`}>
      {(errors.length > 0 || refetching) && (
        <button type="button" aria-expanded={open} aria-controls={`source-${id}-errors`} onClick={() => setOpen(!open)}
          className="col-start-1 row-span-2 row-start-1 flex cursor-pointer flex-col items-start gap-1 border-0 bg-transparent p-0">
          {refetching && <span className={busyFlag}>fetching…</span>}
          {fetchError && <span className={flag}>fetch {open ? "▴" : "▾"}</span>}
          {parseError && <span className={flag}>parse {open ? "▴" : "▾"}</span>}
        </button>
      )}
      <a href={url} target="_blank" rel="noopener noreferrer"
        className={`${main} row-start-1 text-[1.1rem] font-medium no-underline underline-offset-[3px] hover:underline`}>
        {title}
      </a>
      <small className={`${main} text-muted`}>{meta}</small>
      {owner && <Unsubscribe id={id} />}
      {open && (errors.length > 0 || refetching) && (
        <div id={`source-${id}-errors`} className="col-span-full mt-2 space-y-3 rounded-md bg-brick-soft/50 p-3 text-[.9rem]">
          {errors.length > 0 && <ErrorList errors={errors} />}
          {owner && refetchable && <Reingest path={`/api/sources/${id}/ingest`} label="Refetch this source" onBusy={onRefetch} />}
        </div>
      )}
    </li>
  );
}
