export const ET = "America/New_York";
const GO_LIVE_HOUR = 7;

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: ET, year: "numeric", month: "2-digit", day: "2-digit" });
const offsetFmt = new Intl.DateTimeFormat("en-US", { timeZone: ET, timeZoneName: "longOffset" });

/** The issue date for an instant: its calendar date (YYYY-MM-DD) in US Eastern time. */
export function issueDateFor(now: Date): string {
  return dayFmt.format(now);
}

/** ET's UTC offset on that day after 02:00 (when DST switches), like "-05:00". */
function etOffset(day: string): string {
  const name = offsetFmt.formatToParts(new Date(`${day}T12:00:00Z`)).find((p) => p.type === "timeZoneName")!.value;
  return name === "GMT" ? "+00:00" : name.slice(3);
}

/** The local time (ET) on `day` as an instant. */
export function etTime(day: string, hour: number, minute = 0): Date {
  const hh = String(hour).padStart(2, "0");
  const mm = String(minute).padStart(2, "0");
  return new Date(`${day}T${hh}:${mm}:00${etOffset(day)}`);
}

export const goLiveAt = (day: string) => etTime(day, GO_LIVE_HOUR);

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The newest issue date that has gone live (07:00 ET). */
export function lastLiveDate(now: Date): string {
  const today = issueDateFor(now);
  return now >= goLiveAt(today) ? today : addDays(today, -1);
}

// The daily job in .github/workflows/jobs.yml runs at 09:30 UTC: 04:30 EST, 05:30 EDT. Keep the two in step. The grace
// allows for GitHub starting it late.
const INGEST_HOURS = [4];
const INGEST_GRACE_MS = 3 * 60 * 60 * 1000;

/** The newest scheduled ingest that has had 3 hours to finish. A source last checked before it missed a run. */
export function lastIngestDue(now: Date): Date {
  const today = issueDateFor(now);
  const runs = [addDays(today, -1), today].flatMap((day) => INGEST_HOURS.map((h) => etTime(day, h)));
  return runs.filter((t) => t.getTime() + INGEST_GRACE_MS <= now.getTime()).at(-1)!;
}
