import { dayTitle } from "./ui";

type Props = {
  /** Activities per ET day (YYYY-MM-DD). */
  counts: Record<string, number>;
  /** The ET date. */
  today: string;
};

const DAYS = 28;
const FILL = ["bg-rule/60", "bg-pine/30", "bg-pine/55", "bg-pine/80", "bg-pine"];

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** 0 for none, then 1..4 by how busy the day was next to the busiest of the 28. */
const level = (n: number, max: number) => (n === 0 ? 0 : Math.min(4, Math.ceil((n / max) * 4)));

/**
 * The top of Activity, like GitHub's contribution graph: a square per ET day for the last 28, oldest first, today last.
 * One line of 28 on wider screens, two lines of 14 on phones.
 */
export function ActivityGraph({ counts, today }: Props) {
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i - DAYS + 1));
  const max = Math.max(1, ...days.map((d) => counts[d] ?? 0));
  const total = days.reduce((s, d) => s + (counts[d] ?? 0), 0);
  return (
    <div role="img" aria-label={`${total} ${total === 1 ? "activity" : "activities"} in the last 28 days`}
      className="mb-8 grid w-max grid-cols-14 gap-[.2rem] sm:grid-cols-28">
      {days.map((day) => {
        const n = counts[day] ?? 0;
        return <span key={day} title={`${n || "No"} ${n === 1 ? "activity" : "activities"} on ${dayTitle(day, true)}`}
          className={`block size-[.95rem] rounded-[3px] ${FILL[level(n, max)]}`} />;
      })}
    </div>
  );
}
