"use client";

import Form from "next/form";
import type { ReactNode, Ref } from "react";

/** A magnifying glass, in the text color. */
export function SearchIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden className={className}>
      <circle cx="7" cy="7" r="4.75" />
      <path d="m10.5 10.5 3.75 3.75" />
    </svg>
  );
}

// No native clear "x": the cancel button is hidden in WebKit/Blink (Firefox has none).
const box = "peer w-full appearance-none rounded-md border border-rule bg-white py-[.3rem] pr-7 pl-7 text-[.85rem] text-ink placeholder:text-muted "
  + "[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none";
const icon = "pointer-events-none absolute top-1/2 left-[.55rem] -translate-y-1/2 text-muted";

type Props = {
  q: string; className?: string; autoFocus?: boolean; inputRef?: Ref<HTMLInputElement>; shortcut?: boolean; children?: ReactNode;
  /** Also runs on Escape, after the box loses focus. */
  onEscape?: () => void;
};

/**
 * The search form: icon on the left, then the box. Uncontrolled and keyed by `q`, so a form reset after submit,
 * or a new URL, puts the URL's query back. Escape leaves the box. `children` sit inside, after the box (the "/" hint).
 */
export function SearchBox({ q, className = "", autoFocus, inputRef, shortcut, children, onEscape }: Props) {
  return (
    <Form action="/search" role="search" className={`relative ${className}`}>
      <input key={q} ref={inputRef} name="q" type="search" defaultValue={q} autoFocus={autoFocus} aria-label="Search posts"
        aria-keyshortcuts={shortcut ? "/" : undefined} placeholder="Search" className={box}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.currentTarget.blur();
          onEscape?.();
        }} />
      <SearchIcon className={icon} />
      {children}
    </Form>
  );
}

/** The box's look with nothing behind it, to hold its place while it loads. */
export function SearchBoxPlaceholder({ className = "" }: { className?: string }) {
  return (
    <div className={`relative ${className}`}>
      <input aria-label="Search posts" placeholder="Search" disabled className={box} />
      <SearchIcon className={icon} />
    </div>
  );
}
