"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { quietButton } from "./ui";

type Result = { id: number; title: string; result: number | string };

/** POSTs a re-ingest, then reloads the page data. A run can take a while: sources are fetched politely, one at a time. */
export function Reingest({ path, label }: { path: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setNote(null);
    try {
      const resp = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!resp.ok) return setNote("Re-ingest failed");
      const { results } = (await resp.json()) as { results: Result[] };
      const failed = results.filter((r) => typeof r.result === "string").length;
      setNote(failed ? `${failed} of ${results.length} still failing` : `Done: ${results.reduce((n, r) => n + (r.result as number), 0)} new posts`);
      router.refresh();
    } catch {
      setNote("Re-ingest failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex items-center gap-3">
      <button type="button" className={quietButton} disabled={busy} onClick={go}>{busy ? "Re-ingesting…" : label}</button>
      {note && <small className="text-muted">{note}</small>}
    </span>
  );
}
