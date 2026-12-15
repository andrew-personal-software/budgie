"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const link = "text-muted no-underline hover:text-ink aria-[current=page]:text-ink";
const NEWSLETTER = [
  ["/newsletter", "Archive"],
  ["/sources", "Sources"],
] as const;
const inNewsletter = (path: string) => /^\/(newsletter|issue|sources?)(\/|$)/.test(path);

/**
 * Budgie, History, Saved (not built yet) and Newsletter. Newsletter is not a page: its menu
 * (Archive, Sources) opens on hover with a mouse, or on click or tap.
 */
export function Nav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <nav className="mb-8 flex flex-wrap items-baseline gap-x-3 gap-y-2 text-[.82rem] sm:gap-x-[1.3rem] sm:text-[.9rem] lg:mb-12">
      <Link href="/" className={`${link} font-semibold`} aria-current={path === "/" ? "page" : undefined}>Budgie</Link>
      <Link href="/history" className={link} aria-current={path === "/history" ? "page" : undefined}>History</Link>
      <span aria-disabled="true" title="Coming soon" className="cursor-default text-muted/60">
        Saved <span className="rounded-full bg-rule px-[.35rem] py-[.05rem] align-[.1em] text-[.62rem] text-muted">soon</span>
      </span>
      <div ref={menu} className="group relative" onMouseLeave={() => setOpen(false)}>
        <button type="button" aria-expanded={open} aria-controls="newsletter-menu" onClick={() => setOpen(!open)}
          className={`-my-2 border-0 bg-transparent p-0 py-2 font-[inherit] ${inNewsletter(path) ? "text-ink" : "text-muted hover:text-ink"}`}>
          Newsletter <span aria-hidden="true" className="text-[.75rem]">▾</span>
        </button>
        <ul id="newsletter-menu"
          className={`${open ? "block" : "hidden"} group-hover:block absolute right-0 top-full z-10 m-0 min-w-[10rem] list-none rounded-md border border-rule bg-paper p-1 pt-1 shadow-[0_6px_20px_rgb(28_39_51/.12)] before:absolute before:inset-x-0 before:-top-2 before:h-2 before:content-['']`}>
          {NEWSLETTER.map(([href, label]) => (
            <li key={href}>
              <Link href={href} className={`${link} block rounded px-3 py-2 hover:bg-rule/60`}
                aria-current={path === href ? "page" : undefined}>{label}</Link>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
