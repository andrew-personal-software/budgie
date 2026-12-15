"use client";

import { useEffect, useRef, useState } from "react";

const box = "block size-12 sm:size-16 shrink-0 overflow-hidden rounded-md";

/** A square picture filling the box (48px on phones, 64px wider), or the label's first letter when there is no picture or it fails to load. Decorative. */
export function Preview({ src, label, href, className = "" }: { src: string | null; label: string; href?: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // An image that failed before hydration never fires onError.
  useEffect(() => {
    if (img.current?.complete && !img.current.naturalWidth) setFailed(true);
  }, []);
  const inner = src && !failed ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={img} src={src} alt="" width={64} height={64} loading="lazy" referrerPolicy="no-referrer"
      onError={() => setFailed(true)} className="block size-full object-cover" />
  ) : (
    <span className="flex size-full items-center justify-center bg-rule text-[1.25rem] sm:text-[1.5rem] font-medium text-muted">
      {label.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "•"}
    </span>
  );
  return href ? (
    <a href={href} tabIndex={-1} aria-hidden="true" className={`${box} ${className}`}>{inner}</a>
  ) : (
    <span aria-hidden="true" className={`${box} ${className}`}>{inner}</span>
  );
}
