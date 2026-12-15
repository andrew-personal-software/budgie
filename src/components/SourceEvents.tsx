import Link from "next/link";
import type { SourceEvent } from "@/core/newsletter";
import { etFormat } from "@/core/posts";

const time = etFormat({ hour: "numeric", minute: "2-digit" });
// A seed adds many sources at once; show this many and fold the rest.
const SHOWN_EVENTS = 5;
const toggle = "cursor-pointer py-[.2rem] pl-5 text-muted hover:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-focus";

/** A day's source changes (the source diff). Past SHOWN_EVENTS, a toggle under the list shows the rest; "Show fewer" sits under them. */
export function SourceEvents({ day, events }: { day: string; events: SourceEvent[] }) {
  const row = (e: SourceEvent) => (
    <li key={`${e.type}-${e.sourceId}-${e.at.toISOString()}`} className="flex items-baseline gap-2 py-[.2rem]">
      <span aria-hidden="true" className={`w-3 shrink-0 text-center font-semibold ${e.type === "added" ? "text-pine" : "text-brick"}`}>
        {e.type === "added" ? "+" : "−"}
      </span>
      <span className="min-w-0 flex-1 wrap-break-word">
        {e.type === "added" ? "Added " : "Removed "}
        <Link href={`/source/${e.sourceId}`} className="underline-offset-[3px] hover:underline">{e.title}</Link>
      </span>
      <time dateTime={e.at.toISOString()} className="shrink-0 whitespace-nowrap text-muted">{time.format(e.at)}</time>
    </li>
  );
  const rest = events.slice(SHOWN_EVENTS);
  const id = `events-${day}`;
  return (
    <div className="mb-3 rounded-md bg-rule/40 px-3 py-2 text-[.85rem]">
      <h3 className="sr-only">Source changes</h3>
      <ul className="m-0 list-none p-0">{events.slice(0, SHOWN_EVENTS).map(row)}</ul>
      {rest.length > 0 && (
        <>
          <input type="checkbox" id={id} className="peer sr-only" />
          <ul className="m-0 hidden list-none p-0 peer-checked:block">{rest.map(row)}</ul>
          <label htmlFor={id} className={`${toggle} block peer-checked:hidden`}>
            {rest.length} more source change{rest.length === 1 ? "" : "s"} ▾
          </label>
          <label htmlFor={id} className={`${toggle} hidden peer-checked:block`}>Show fewer ▴</label>
        </>
      )}
    </div>
  );
}
