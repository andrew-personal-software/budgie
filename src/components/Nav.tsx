"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { logout } from "@/app/login/actions";
import { NavSearch, NavSearchFallback } from "./NavSearch";

const link = "text-muted no-underline hover:text-ink aria-[current=page]:text-ink";
const inSources = (path: string) => /^\/sources?(\/|$)/.test(path);
const SLOT = "nav-actions";
export const NAV_ID = "nav";

/**
 * Budgie, Activity, Saved and Sources, then search on the right: the bar on desktop, an icon that opens it over the row on
 * phones. Then Admin (the sign-in page), or Sign out when signed in. Sources is lit on the source pages too. A bar that
 * stays at the top while the page scrolls. `NavActions` puts a page's own buttons at its end.
 */
export function Nav({ signedIn }: { signedIn: boolean }) {
  const path = usePathname();
  return (
    <header id={NAV_ID} className="sticky top-0 z-30 border-b border-rule bg-paper">
      <nav className="nav-inner relative mx-auto flex max-w-[38rem] flex-wrap items-center gap-x-3 gap-y-2 px-[1.1rem] py-3 text-[.82rem] sm:gap-x-[1.3rem] sm:text-[.9rem] lg:py-4">
        <Link href="/" className={`${link} font-semibold`} aria-current={path === "/" ? "page" : undefined}>Budgie</Link>
        <Link href="/activity" className={link} aria-current={path === "/activity" ? "page" : undefined}>Activity</Link>
        <Link href="/saved" className={link} aria-current={path === "/saved" ? "page" : undefined}>Saved</Link>
        <Link href="/sources" className={link} aria-current={inSources(path) ? "page" : undefined}>Sources</Link>
        <Suspense fallback={<NavSearchFallback />}><NavSearch /></Suspense>
        {signedIn ? (
          <form action={logout}><button className={`${link} cursor-pointer`}>Sign out</button></form>
        ) : (
          <Link href="/login" className={link} aria-current={path === "/login" ? "page" : undefined}>Admin</Link>
        )}
        <div id={SLOT} className="flex items-center gap-x-2 whitespace-nowrap empty:hidden sm:gap-x-4" />
      </nav>
    </header>
  );
}

/** Shows `children` at the end of the nav, for as long as the page that renders it is open. */
export function NavActions({ children }: { children: React.ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById(SLOT)), []);
  return slot ? createPortal(children, slot) : null;
}
