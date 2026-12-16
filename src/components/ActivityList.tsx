import type { Action, ActivityDay, ActivityGroup } from "@/core/activity";
import { ArticleRow } from "./ArticleRow";

// A seed adds many sources at once, and a busy day has many reads; show this many cards and fold the rest.
const SHOWN = 5;
const toggle = "block cursor-pointer py-2 text-[.85rem] text-muted hover:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-focus";

const LABEL: Record<Action, [mark: "+" | "−" | "•", text: string]> = {
  read: ["•", "Read"], saved: ["+", "Saved"], unsaved: ["−", "Unsaved"], queued: ["+", "Queued"], unqueued: ["−", "Unqueued"],
  added: ["+", "Added source"], removed: ["−", "Removed source"],
};
const MARK = { "+": "text-pine", "−": "text-brick", "•": "text-muted" };

/** What was done to the post or source that day, one under another, newest on top. */
function Actions({ actions }: { actions: Action[] }) {
  return (
    <ul aria-label="Activity" className="m-0 mt-[.35rem] flex list-none flex-col gap-[.1rem] p-0 text-[.82rem]">
      {[...actions].reverse().map((a, i) => (
        <li key={i} className="flex items-baseline gap-[.35rem]">
          <span aria-hidden="true" className={`font-semibold ${MARK[LABEL[a][0]]}`}>{LABEL[a][0]}</span>{LABEL[a][1]}
        </li>
      ))}
    </ul>
  );
}

/** A post card or a source card, with the day's actions under it. */
function Card({ g }: { g: ActivityGroup }) {
  if (g.type === "source") {
    const s = g.source;
    return <ArticleRow menu={false} href={`/source/${s.id}`} title={s.title} imageUrl={s.icon} label={s.title} meta={`Source · ${s.domain}`}
      footer={<Actions actions={g.actions} />} />;
  }
  const p = g.post;
  return <ArticleRow menu={false} href={p.originalHref} done={p.done} title={p.title} imageUrl={p.imageUrl} label={p.source} position={p.position} readerHref={p.readerHref}
    itemId={p.itemId} lists={p.lists} meta={[p.source, p.author].filter(Boolean).join(", ")} footer={<Actions actions={g.actions} />} />;
}

/** One day's cards, last touched first. Past SHOWN, a toggle under the list shows the rest; "Show fewer" sits under them. */
export function DayActivities({ day }: { day: ActivityDay }) {
  const rest = day.groups.slice(SHOWN);
  const id = `day-${day.day}`;
  return (
    <>
      <ul className="m-0 list-none p-0">{day.groups.slice(0, SHOWN).map((g) => <Card key={g.key} g={g} />)}</ul>
      {rest.length > 0 && (
        <>
          <input type="checkbox" id={id} className="peer sr-only" />
          <ul className="m-0 hidden list-none p-0 peer-checked:block">{rest.map((g) => <Card key={g.key} g={g} />)}</ul>
          <label htmlFor={id} className={`${toggle} peer-checked:hidden`}>{rest.length} more ▾</label>
          <label htmlFor={id} className={`${toggle} hidden peer-checked:block`}>Show fewer ▴</label>
        </>
      )}
    </>
  );
}
