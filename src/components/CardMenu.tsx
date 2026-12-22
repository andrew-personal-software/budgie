"use client";

import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { List } from "@/core/lists";
import { useLists } from "./useLists";
import { withBase } from "@/demo/flag";

type Props = {
  title: string; originalHref: string;
  /** For Save and Queue; both are left out when `initial` is undefined (nobody signed in). */
  itemId?: number; initial?: List[];
};

const item = "block w-full cursor-pointer border-0 bg-transparent px-3 py-[.55rem] text-left font-[inherit] text-[.88rem] text-ink no-underline "
  + "hover:bg-rule/40 focus-visible:bg-rule/40 focus-visible:outline-none disabled:cursor-default disabled:opacity-50";

/** The card's ⋯ button, top right, with a menu of what can be done with the post. Escape, a click outside or a pick closes it. */
export function CardMenu({ title, originalHref, itemId, initial }: Props) {
  const [open, setOpen] = useState(false);
  const { lists, busy, toggle } = useLists(itemId, initial);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const items = () => [...(root.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];

  useEffect(() => {
    if (!open) return;
    items()[0]?.focus();
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      setOpen(false);
      button.current?.focus();
    } else if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const all = items();
      const at = all.indexOf(document.activeElement as HTMLElement);
      all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
    }
  }

  const pick = (list: List) => async () => {
    await toggle(list);
    setOpen(false);
    button.current?.focus();
  };
  const on = (list: List) => lists?.includes(list) ?? false;

  return (
    <div ref={root} className="relative" onKeyDown={onKey}
      onBlur={(e) => !root.current?.contains(e.relatedTarget as Node) && setOpen(false)}>
      <button ref={button} type="button" aria-label={`Actions for ${title}`} aria-haspopup="menu" aria-expanded={open} aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="-mt-1 -mr-2 grid size-9 place-items-center rounded-full border-0 bg-transparent text-muted hover:bg-rule/50 hover:text-ink aria-expanded:bg-rule/50 aria-expanded:text-ink">
        <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
          <circle cx="3" cy="8" r="1.5" fill="currentColor" /><circle cx="8" cy="8" r="1.5" fill="currentColor" /><circle cx="13" cy="8" r="1.5" fill="currentColor" />
        </svg>
      </button>
      {open && (
        <div id={id} role="menu" aria-label={`Actions for ${title}`}
          className="absolute top-full right-0 z-20 mt-1 w-max min-w-[11rem] overflow-hidden rounded-md border border-rule bg-paper py-1 shadow-lg">
          <a role="menuitem" href={withBase(originalHref)} className={item}>Read the original</a>
          {lists && (
            <>
              <div role="separator" className="my-1 border-t border-rule" />
              <button role="menuitem" type="button" className={item} disabled={busy} onClick={pick("saved")}>
                {on("saved") ? "Remove from Saved" : "Save"}
              </button>
              <button role="menuitem" type="button" className={item} disabled={busy} onClick={pick("queue")}>
                {on("queue") ? "Remove from Queue" : "Add to Queue"}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
