"use client";

import type { List } from "@/core/lists";
import { useLists } from "./useLists";

const icon = "block size-4";

/** Green check in a circle: the post opens in budgie's reader. */
const Readable = () => (
  <svg viewBox="0 0 16 16" className={icon} aria-hidden="true">
    <circle cx="8" cy="8" r="8" className="fill-pine" />
    <path d="M4.6 8.3 6.9 10.6 11.4 5.9" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Bookmark = () => (
  <svg viewBox="0 0 16 16" className={icon} aria-hidden="true">
    <path d="M4.2 1.5h7.6c.4 0 .7.3.7.7v12.1c0 .4-.4.6-.7.4L8 11.9l-3.8 2.8c-.3.2-.7 0-.7-.4V2.2c0-.4.3-.7.7-.7z" className="fill-ink" />
  </svg>
);
/** Hourglass in a circle. */
const Hourglass = () => (
  <svg viewBox="0 0 16 16" className={icon} aria-hidden="true">
    <circle cx="8" cy="8" r="7.1" fill="none" strokeWidth="1.4" className="stroke-ink" />
    <path d="M4.3 4.4h7.4L8 8zM4.3 11.6h7.4L8 8z" className="fill-ink" />
  </svg>
);

const STATUS = [
  { key: "readable", label: "Read on budgie", Icon: Readable },
  { key: "saved", label: "Saved", Icon: Bookmark },
  { key: "queue", label: "Queued", Icon: Hourglass },
] as const;

/** The card's status line, bottom right: read on budgie, saved, queued. Empty when none apply. */
export function CardStatus({ itemId, initial, readable }: { itemId?: number; initial?: List[]; readable: boolean }) {
  const { lists = [] } = useLists(itemId, initial);
  const shown = STATUS.filter((s) => (s.key === "readable" ? readable : lists.includes(s.key)));
  if (!shown.length) return null;
  return (
    <ul aria-label="Status" className="m-0 flex shrink-0 list-none items-center gap-[.35rem] p-0">
      {shown.map(({ key, label, Icon }) => (
        <li key={key} title={label} aria-label={label}><Icon /></li>
      ))}
    </ul>
  );
}
