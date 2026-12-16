"use client";

import type { List } from "@/core/lists";
import { useLists } from "./useLists";

/** "Save" / "Saved" with a bookmark, the size of the thumbs, for the bottom of an article. */
export function SaveButton({ itemId, initial }: { itemId: number; initial: List[] }) {
  const { lists = [], busy, toggle } = useLists(itemId, initial);
  const saved = lists.includes("saved");
  return (
    <button type="button" aria-pressed={saved} disabled={busy} onClick={() => toggle("saved")}
      className="flex h-[2.6rem] items-center gap-2 rounded-full border border-rule bg-transparent px-4 text-[.9rem] text-ink disabled:opacity-60 aria-pressed:border-ink aria-pressed:font-semibold">
      <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
        <path d="M4.2 1.5h7.6c.4 0 .7.3.7.7v12.1c0 .4-.4.6-.7.4L8 11.9l-3.8 2.8c-.3.2-.7 0-.7-.4V2.2c0-.4.3-.7.7-.7z"
          className={saved ? "fill-ink" : "fill-none stroke-ink"} strokeWidth="1.3" />
      </svg>
      {saved ? "Saved" : "Save"}
    </button>
  );
}
