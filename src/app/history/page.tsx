import Link from "next/link";
import { dayTitle, Empty, listItem, Page } from "@/components/ui";
import { etFormat, readHistory } from "@/core/posts";
import { db } from "@/server/db";
import { currentOwner } from "@/server/owner";

export const metadata = { title: "History" };
const time = etFormat({ hour: "numeric", minute: "2-digit" });

export default async function History() {
  if (!(await currentOwner())) {
    return (
      <Page title="History">
        <Empty><Link href="/login">Log in</Link> to see what you&apos;ve read.</Empty>
      </Page>
    );
  }
  const days = await readHistory(db());
  if (!days.length) {
    return <Page title="History"><Empty>Nothing read yet. Posts you open from an issue show up here.</Empty></Page>;
  }
  return (
    <Page title="History">
      {days.map(({ day, reads }) => (
        <section key={day} className="mb-8">
          <h2 className="mb-[.3rem] text-base font-semibold text-muted">
            <time dateTime={day}>{dayTitle(day, true)}</time>
          </h2>
          <ul className="m-0 list-none p-0">
            {reads.map((r, i) => (
              <li key={i} className={`py-[.7rem] ${listItem}`}>
                <a href={r.url} className="text-[1.1rem] leading-[1.35] font-medium no-underline underline-offset-[3px] hover:underline">{r.title}</a>
                <p className="mt-[.15rem] text-[.88rem] text-muted">
                  {[r.source, r.author, r.length].filter(Boolean).join(", ")}, read at{" "}
                  <time dateTime={r.readAt.toISOString()}>{time.format(r.readAt)}</time>
                  {r.readerHref && (
                    <>
                      {" · "}
                      <a href={r.readerHref} className="text-pine underline-offset-[3px] hover:underline">Read on budgie</a>
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}
