"use client";

import { useEffect, useState } from "react";
import type { List } from "@/core/lists";
import type { Unfinished } from "@/core/posts";
import { ArticleRow } from "./ArticleRow";
import { heading } from "./ui";
import { LIST_EVENT, type ListChange } from "./useLists";

const SHOWN = 5;
type Read = Unfinished & { lists?: List[] };

/**
 * Posts opened in the reader and not finished, last read first, with a bar for how far in the reader got. A queued post shows
 * in the Queue instead, so it leaves here while queued. The newest SHOWN show; a button opens the rest.
 */
export function ContinueReading({ reads }: { reads: Read[] }) {
  const [queued, setQueued] = useState(() => new Set(reads.filter((r) => r.lists?.includes("queue")).map((r) => r.itemId)));
  const [all, setAll] = useState(false);

  useEffect(() => {
    const on = (e: Event) => {
      const c = (e as CustomEvent<ListChange>).detail;
      setQueued((s) => {
        const n = new Set(s);
        if (c.lists.includes("queue")) n.add(c.itemId);
        else n.delete(c.itemId);
        return n;
      });
    };
    window.addEventListener(LIST_EVENT, on);
    return () => window.removeEventListener(LIST_EVENT, on);
  }, []);

  const visible = reads.filter((r) => !queued.has(r.itemId));
  if (!visible.length) return null;
  const more = visible.length - SHOWN;
  return (
    <section aria-labelledby="continue-reading" className="mb-10">
      <h2 id="continue-reading" className={heading}>Continue reading</h2>
      <ul id="continue-reading-list" className="m-0 list-none p-0">
        {(all ? visible : visible.slice(0, SHOWN)).map((r) => (
          <ArticleRow key={r.itemId} href={r.originalHref} title={r.title} imageUrl={r.imageUrl} label={r.source}
            position={r.position} readerHref={r.readerHref} itemId={r.itemId} lists={r.lists}
            meta={[r.source, r.author].filter(Boolean).join(", ")} />
        ))}
      </ul>
      {more > 0 && (
        <button type="button" aria-expanded={all} aria-controls="continue-reading-list" onClick={() => setAll((a) => !a)}
          className="mt-2 cursor-pointer border-0 bg-transparent p-0 font-[inherit] text-[.88rem] text-pine underline-offset-[3px] hover:underline">
          {all ? "Show fewer" : `Show ${more} more`}
        </button>
      )}
    </section>
  );
}
