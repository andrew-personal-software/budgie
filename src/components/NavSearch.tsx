"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { SearchBox, SearchBoxPlaceholder, SearchIcon } from "./SearchBox";
import { isSearchShortcut } from "./searchShortcut";

const iconButton = "-my-2 -mr-2 ml-auto p-2 text-muted hover:text-ink sm:hidden";
// Desktop: the bar on the right of the nav. Phones: hidden until opened, then over the whole nav row.
const bar = (open: boolean) =>
  `${open ? "absolute inset-0 flex" : "hidden"} items-center gap-3 bg-paper sm:static sm:ml-auto sm:flex sm:basis-[10.5rem] sm:bg-transparent`;

/**
 * The nav's search bar, GitHub style: "/" focuses it from anywhere but a text field. On phones it is an icon that opens
 * the bar over the nav row, with Cancel to close it. On /search it holds the current query (open on phones too), and takes
 * focus when the query is empty. The nav must be `relative`.
 */
export function NavSearch() {
  const params = useSearchParams();
  const path = usePathname();
  const onSearch = path === "/search";
  const q = onSearch ? (params.get("q") ?? "") : "";
  const ref = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(onSearch);
  useEffect(() => setOpen(path === "/search"), [path]);
  useEffect(() => {
    if (onSearch && !q) ref.current?.focus(); // a no-op while the bar is hidden
  }, [onSearch, q]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isSearchShortcut(e) || !ref.current?.offsetParent) return;
      e.preventDefault();
      ref.current.focus();
      ref.current.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // Shown and focused inside the tap itself: iOS opens the keyboard only for a focus made during the gesture.
  const openBar = () => {
    flushSync(() => setOpen(true));
    ref.current?.focus();
  };
  return (
    <>
      <button type="button" onClick={openBar} aria-label="Search" aria-expanded={open} className={iconButton}>
        <SearchIcon className="block" />
      </button>
      <div className={bar(open)}>
        <SearchBox q={q} inputRef={ref} shortcut className="min-w-0 flex-1" onEscape={() => setOpen(false)}>
          <kbd aria-hidden className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded border border-rule px-[.35rem] font-[inherit] text-[.72rem] leading-[1.3] text-muted sm:peer-placeholder-shown:block sm:peer-focus:hidden">/</kbd>
        </SearchBox>
        <button type="button" onClick={() => setOpen(false)} className="text-muted hover:text-ink sm:hidden">Cancel</button>
      </div>
    </>
  );
}

/** Holds the icon's and bar's places while the query loads, so the nav doesn't shift. */
export function NavSearchFallback() {
  return (
    <>
      <span aria-hidden className={iconButton}><SearchIcon className="block" /></span>
      <SearchBoxPlaceholder className="hidden sm:ml-auto sm:block sm:basis-[10.5rem]" />
    </>
  );
}
