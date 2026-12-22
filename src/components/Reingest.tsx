"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { quietButton } from "./ui";
import { withBase } from "@/demo/flag";

type Result = { id: number; title: string; result: number | string };

/**
 * POSTs a refetch, then reloads the page data. `onBusy` is true from the click until the reloaded page is on screen, so the
 * caller can hide the errors being retried. A run can take a while: sources are fetched politely.
 */
export function Reingest({ path, label, onBusy }: { path: string; label: string; onBusy?: (busy: boolean) => void }) {
  const router = useRouter();
  const [fetching, setFetching] = useState(false);
  const [reloading, startReload] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  const busy = fetching || reloading;
  // Report only changes, and a final "not busy" if the button disappears mid-run (the reload can remove it).
  const onBusyRef = useRef(onBusy);
  const reported = useRef(false);
  useEffect(() => { onBusyRef.current = onBusy; });
  useEffect(() => {
    if (busy !== reported.current) {
      reported.current = busy;
      onBusyRef.current?.(busy);
    }
  }, [busy]);
  useEffect(() => () => { if (reported.current) onBusyRef.current?.(false); }, []);

  async function go() {
    setFetching(true);
    setNote(null);
    try {
      const resp = await fetch(withBase(path), { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!resp.ok) return setNote("Refetch failed");
      const { results } = (await resp.json()) as { results: Result[] };
      const failed = results.filter((r) => typeof r.result === "string").length;
      setNote(failed ? `${failed} of ${results.length} still failing` : `Done: ${results.reduce((n, r) => n + (r.result as number), 0)} new posts`);
      startReload(() => router.refresh());
    } catch {
      setNote("Refetch failed");
    } finally {
      setFetching(false);
    }
  }
  return (
    <span className="inline-flex items-center gap-3">
      <button type="button" className={quietButton} disabled={busy} onClick={go}>{busy ? "Refetching…" : label}</button>
      {note && !busy && <small className="text-muted">{note}</small>}
    </span>
  );
}
