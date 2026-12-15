import { FINISHED } from "@/core/progress";

/**
 * A thin bar for how far into a post the reader got, `position` 0..1, sized to sit under a Preview.
 * Rounds to the nearest 10%, but stops at 90% until the post is finished, so 95% never shows as 100%.
 */
export function ProgressBar({ position }: { position: number }) {
  const pct = position >= FINISHED ? 100 : Math.min(90, Math.round(Math.max(0, position) * 10) * 10);
  return (
    <div role="progressbar" aria-label={`${pct}% read`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
      className="h-1 w-full overflow-hidden rounded-full bg-rule">
      <div className="h-full rounded-full bg-pine" style={{ width: `${pct}%` }} />
    </div>
  );
}
