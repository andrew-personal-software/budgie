/** A thin bar for how far into a post the reader got, `position` 0..1, sized to sit under a Preview. */
export function ProgressBar({ position }: { position: number }) {
  const pct = Math.round(Math.min(1, Math.max(0, position)) * 100);
  return (
    <div role="progressbar" aria-label={`${pct}% read`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
      className="h-1 w-full overflow-hidden rounded-full bg-rule">
      <div className="h-full rounded-full bg-pine" style={{ width: `${pct}%` }} />
    </div>
  );
}
