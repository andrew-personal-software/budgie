"use client";

import { useEffect } from "react";

// At or past this, the post counts as finished: it opens at the top next time.
const FINISHED = 0.98;
const SAVE_AFTER_MS = 1000;

/**
 * Saves how far down `article.reader` the reader is, and on open scrolls back there. Lazy images above that point
 * can grow the article after the jump, so it jumps again as they load, until the reader scrolls on their own.
 */
export function ReadingProgress({ itemId, initial }: { itemId: number; initial: number }) {
  useEffect(() => {
    const article = document.querySelector<HTMLElement>("article.reader");
    if (!article) return;
    const bounds = () => {
      const r = article.getBoundingClientRect();
      return { top: r.top + window.scrollY, height: r.height };
    };
    const position = () => {
      const { top, height } = bounds();
      if (window.scrollY + window.innerHeight >= top + height) return 1;
      return height > 0 ? Math.min(1, Math.max(0, (window.scrollY - top) / height)) : 0;
    };

    let saved = initial;
    // Nothing to save until the page scrolled: a tab closed before the jump back would otherwise save 0 over the real place.
    let scrolled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(timer);
      if (!scrolled) return;
      const p = position();
      if (Math.abs(p - saved) < 0.005) return;
      saved = p;
      fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item_id: itemId, position: p }),
        keepalive: true,
      }).catch(() => {});
    };
    const onScroll = () => {
      // A hidden tab has no viewport, so a scroll there says nothing about where the reader is.
      if (document.visibilityState !== "visible" || !window.innerHeight) return;
      scrolled = true;
      clearTimeout(timer);
      timer = setTimeout(save, SAVE_AFTER_MS);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") save();
    };

    let restoring = initial > 0 && initial < FINISHED;
    const jump = () => {
      if (!restoring) return;
      const { top, height } = bounds();
      window.scrollTo({ top: top + initial * height, behavior: "instant" });
    };
    const stopRestoring = () => {
      restoring = false;
    };
    const userEvents = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    const frame = requestAnimationFrame(jump);
    article.addEventListener("load", jump, true);

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    for (const e of userEvents) window.addEventListener(e, stopRestoring, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      save();
      article.removeEventListener("load", jump, true);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
      for (const e of userEvents) window.removeEventListener(e, stopRestoring);
    };
  }, [itemId, initial]);
  return null;
}
