"use client";

import { useEffect, useRef, useState } from "react";

const box = "flex size-12 sm:size-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-rule";
// Below this, an image is a small icon: shown at its own size, centered, not stretched blurry.
const SMALL = 64;

/** A square picture (48px on phones, 64px wider), or the label's first letter when there is no picture or it fails to load. Decorative. */
export function Preview({ src, label, href, className = "" }: { src: string | null; label: string; href?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const [small, setSmall] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  const loaded = (el: HTMLImageElement) => {
    if (!el.naturalWidth) setFailed(true);
    else setSmall(el.naturalWidth < SMALL);
  };
  // An image that loaded or failed before hydration never fires onLoad or onError.
  useEffect(() => {
    if (img.current?.complete) loaded(img.current);
  }, []);
  const inner = src && !failed ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={img} src={src} alt="" width={64} height={64} loading="lazy" referrerPolicy="no-referrer"
      onLoad={(e) => loaded(e.currentTarget)} onError={() => setFailed(true)}
      className={small ? "block size-6 sm:size-8 object-contain" : "block size-full object-cover"} />
  ) : (
    <span className="flex size-full items-center justify-center text-[1.25rem] sm:text-[1.5rem] font-medium text-muted">
      {label.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "•"}
    </span>
  );
  return href ? (
    <a href={href} tabIndex={-1} aria-hidden="true" className={`${box} ${className}`}>{inner}</a>
  ) : (
    <span aria-hidden="true" className={`${box} ${className}`}>{inner}</span>
  );
}
