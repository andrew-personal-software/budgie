export function Page({ title, lede, children }: { title: string; lede?: string; children?: React.ReactNode }) {
  return (
    <>
      <h1 className="mb-[.3rem] text-[2.4rem] leading-[1.1] font-semibold tracking-[-.01em] wrap-break-word">{title}</h1>
      {lede ? <p className="mb-8 text-muted">{lede}</p> : <div className="mb-8" />}
      {children}
    </>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-[1.15rem] leading-[1.6] text-muted">{children}</p>;
}

/** "3 posts from today", "1 post from Tuesday, December 8". */
export const postsFrom = (n: number, when: string) => `${n} post${n === 1 ? "" : "s"} from ${when}`;

/** A section header on a list page, like "3 posts from today". */
export const heading = "mb-[.3rem] text-base font-semibold text-muted";
export const listItem = "border-t border-rule last:border-b";
export const button = "rounded-md border border-ink bg-ink px-4 py-[.6rem] text-white disabled:opacity-50";
export const quietButton = "rounded-md border border-rule bg-transparent px-4 py-[.6rem] text-ink";
export const input = "min-w-0 rounded-md border border-rule bg-white px-[.7rem] py-[.6rem]";

/** "Tuesday, December 1" for a YYYY-MM-DD date. */
export function dayTitle(day: string, year = false): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC", weekday: "long", month: "long", day: "numeric", ...(year ? { year: "numeric" } : {}),
  }).format(new Date(`${day}T12:00:00Z`));
}

/** "December 1" for a YYYY-MM-DD date. */
export function monthDay(day: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric" }).format(new Date(`${day}T12:00:00Z`));
}
