import Link from "next/link";
import { notFound } from "next/navigation";
import { Pager } from "@/components/Pager";
import { Preview } from "@/components/Preview";
import { dayTitle, Empty, listItem, Page } from "@/components/ui";
import { newsletterDays, pageParam, type SourceEvent } from "@/core/newsletter";
import { etFormat } from "@/core/posts";
import { db } from "@/server/db";
import { env } from "@/server/env";

export const metadata = { title: "Newsletter" };
export const dynamic = "force-dynamic";
const time = etFormat({ hour: "numeric", minute: "2-digit" });
// A seed adds many sources at once; show this many and fold the rest.
const SHOWN_EVENTS = 5;

type Props = { searchParams: Promise<{ page?: string | string[] }> };

export default async function Newsletter({ searchParams }: Props) {
  const page = pageParam((await searchParams).page);
  const { rows, pages, total } = await newsletterDays(db(), new Date(), env.linkSecret, page);
  if (total > 0 && page > pages) notFound();
  return (
    <Page title="Newsletter">
      {rows.length ? rows.map(({ day, issue, posts, events }) => (
        <section key={day} className="mb-10">
          <h2 className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-base font-semibold">
            {issue ? (
              <Link href={`/issue/${day}`} className="no-underline underline-offset-[3px] hover:underline">
                <time dateTime={day}>{dayTitle(day, true)}</time>
              </Link>
            ) : (
              <time dateTime={day} className="text-muted">{dayTitle(day, true)}</time>
            )}
            <span className="text-[.82rem] font-normal text-muted">
              {issue ? `${posts.length} post${posts.length === 1 ? "" : "s"}` : "no issue"}
            </span>
          </h2>
          {events.length > 0 && <Events day={day} events={events} />}
          {posts.length > 0 && (
            <ol className="m-0 list-none p-0">
              {posts.map((p) => (
                <li key={p.impressionId} className={`grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-x-3 py-[.7rem] sm:grid-cols-[4rem_minmax(0,1fr)] sm:gap-x-4 ${listItem}`}>
                  <Preview src={p.imageUrl} label={p.source} href={p.href} className="row-span-2" />
                  <a href={p.href} className="col-start-2 text-[1.05rem] leading-[1.35] font-medium wrap-break-word no-underline underline-offset-[3px] visited:text-muted hover:underline">{p.title}</a>
                  <p className="col-start-2 mt-[.15rem] mb-0 text-[.85rem] text-muted">
                    {[p.source, p.author, p.length, p.isTeaser ? "subscribers only" : null].filter(Boolean).join(", ")}
                    {p.readerHref && (
                      <>
                        {" · "}
                        <a href={p.readerHref} className="text-pine underline-offset-[3px] hover:underline">Read on budgie</a>
                      </>
                    )}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      )) : (
        <Empty>No issues yet.</Empty>
      )}
      <Pager base="/newsletter" page={page} pages={pages} />
    </Page>
  );
}

const toggle = "cursor-pointer py-[.2rem] pl-5 text-muted hover:text-ink peer-focus-visible:outline-2 peer-focus-visible:outline-focus";

/** The day's source changes. Past SHOWN_EVENTS, a toggle under the list shows the rest; "Show fewer" sits under them. */
function Events({ day, events }: { day: string; events: SourceEvent[] }) {
  const row = (e: SourceEvent) => (
    <li key={`${e.type}-${e.sourceId}`} className="flex items-baseline gap-2 py-[.2rem]">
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
