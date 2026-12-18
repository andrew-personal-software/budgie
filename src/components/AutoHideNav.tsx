"use client";

import { useEffect, useRef, useState } from "react";
import { NAV_ID } from "./Nav";

// The nav slides away this long after the post opens or a hover brings it back, and this long after the pointer leaves it.
const HIDE_AFTER_SHOW = 2000;
const HIDE_AFTER_LEAVE = 400;
const DESKTOP = "(hover: hover) and (pointer: fine)";

/** pinned: as the post opens. hidden: slid away. peek: back for a hover, gone when the pointer leaves. open: back for good, until a click off it. */
type State = "pinned" | "hidden" | "peek" | "open";
type Controls = { reveal: (to: "peek" | "open") => void; hideIn: (ms: number) => void; hide: () => void };

/**
 * The framed reader's nav on touch screens (desktops keep it in place): it shows when the post opens, then slides away so the site gets the whole window. Budgie can't
 * see scrolling inside another site's frame, so the nav comes back from the top edge instead: a hover strip `peek`s it, and
 * the tab (or focus, as from the "/" shortcut) `open`s it until a click on the site. Either way it lies over the site above a
 * clear cover, because a pointer that goes straight into the frame leaves budgie no mouseleave and a click in the frame
 * never reaches budgie. The look is `html[data-nav]` in globals.css.
 */
export function AutoHideNav() {
  const [state, setState] = useState<State>("pinned");
  const controls = useRef<Controls>({ reveal: () => {}, hideIn: () => {}, hide: () => {} });

  useEffect(() => {
    const root = document.documentElement;
    const header = document.getElementById(NAV_ID);
    // Desktops (a mouse) keep the nav: only touch screens need the room.
    if (!header || matchMedia(DESKTOP).matches) return;
    const now = () => root.dataset.nav as State;
    const set = (s: State) => {
      root.dataset.nav = s;
      setState(s);
    };
    const size = new ResizeObserver(() => root.style.setProperty("--nav-h", `${header.offsetHeight}px`));
    size.observe(header);

    let timer = 0;
    const inUse = () => header.matches(":hover") || header.contains(document.activeElement);
    const hideIn = (ms: number) => {
      clearTimeout(timer);
      timer = window.setTimeout(() => now() !== "open" && !inUse() && set("hidden"), ms);
    };
    const hide = () => {
      clearTimeout(timer);
      set("hidden");
    };
    // A peek can appear under a still pointer, which gets no mouseenter: a timer checks back.
    const reveal = (to: "peek" | "open") => {
      clearTimeout(timer);
      if (to === "open") set("open");
      else if (now() === "hidden") set("peek");
      if (now() !== "open") hideIn(HIDE_AFTER_SHOW);
    };
    const keep = () => now() !== "open" && clearTimeout(timer);
    const left = () => now() !== "open" && hideIn(HIDE_AFTER_LEAVE);
    const focused = () => now() !== "pinned" && reveal("open");

    controls.current = { reveal, hideIn, hide };
    set("pinned");
    hideIn(HIDE_AFTER_SHOW);
    header.addEventListener("mouseenter", keep);
    header.addEventListener("mouseleave", left);
    header.addEventListener("focusin", focused);
    header.addEventListener("focusout", left);
    return () => {
      clearTimeout(timer);
      size.disconnect();
      header.removeEventListener("mouseenter", keep);
      header.removeEventListener("mouseleave", left);
      header.removeEventListener("focusin", focused);
      header.removeEventListener("focusout", left);
      delete root.dataset.nav;
      root.style.removeProperty("--nav-h");
    };
  }, []);

  const { reveal, hideIn, hide } = controls.current;
  if (state === "peek" || state === "open") {
    return <div aria-hidden onMouseEnter={state === "peek" ? () => hideIn(HIDE_AFTER_LEAVE) : undefined} onPointerDown={hide}
      className="fixed inset-x-0 top-(--nav-h) bottom-0 z-20" />;
  }
  if (state !== "hidden") return null;
  return (
    <>
      <div aria-hidden onMouseEnter={() => reveal("peek")} className="fixed inset-x-0 top-0 z-30 h-2" />
      <button type="button" onClick={() => reveal("open")} aria-label="Show the menu"
        className="fixed top-0 left-1/2 z-30 flex h-4 w-10 -translate-x-1/2 items-center justify-center rounded-b-md border border-t-0 border-rule bg-paper text-muted shadow-sm hover:text-ink">
        <svg aria-hidden viewBox="0 0 12 8" className="h-2 w-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M1.5 2 6 6.5 10.5 2" />
        </svg>
      </button>
    </>
  );
}
