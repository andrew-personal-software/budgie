"use client";

import { useCallback, useState } from "react";
import type { SourceError } from "@/core/posts";
import { Reingest } from "./Reingest";
import { SourceItem } from "./SourceItem";

export type SourceRowView = { id: number; title: string; url: string; icon: string | null; meta: string; errors: SourceError[] };

/**
 * The sources list and its "Refetch stale sources" bar. While a refetch runs, the fetch errors it is retrying are hidden;
 * the reloaded page then shows what is still wrong.
 */
export function SourceList({ rows, owner }: { rows: SourceRowView[]; owner: boolean }) {
  // "all" while the bar's refetch runs; a source id while that source's own refetch runs.
  const [refetching, setRefetching] = useState<"all" | number | null>(null);
  const onAll = useCallback((busy: boolean) => setRefetching(busy ? "all" : null), []);
  const stale = rows.filter((r) => r.errors.some((e) => e.type === "ingest")).length;
  // Decided from the real errors, so the titles don't jump when errors hide.
  const flagColumn = rows.some((r) => r.errors.length > 0);
  return (
    <>
      {owner && (stale > 0 || refetching === "all") && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 text-[.95rem] text-brick">
            {refetching === "all" ? "Refetching stale sources…" : `${stale === 1 ? "1 source needs" : `${stale} sources need`} a refetch.`}
          </p>
          <Reingest path="/api/sources/ingest" label="Refetch stale sources" onBusy={onAll} />
        </div>
      )}
      <ul className="m-0 list-none p-0">
        {rows.map((r) => {
          const hidden = refetching === "all" || refetching === r.id;
          const stale = r.errors.some((e) => e.type === "ingest");
          return (
            <SourceItem key={r.id} id={r.id} title={r.title} url={r.url} icon={r.icon} meta={r.meta} owner={owner} flagColumn={flagColumn}
              errors={hidden && stale ? r.errors.filter((e) => e.type !== "ingest") : r.errors}
              refetchable={stale} refetching={hidden && stale}
              onRefetch={(busy) => setRefetching(busy ? r.id : null)} />
          );
        })}
      </ul>
    </>
  );
}
