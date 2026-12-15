import { ArticleRow } from "@/components/ArticleRow";
import { SourceEvents } from "@/components/SourceEvents";
import { dayTitle, Empty, Page } from "@/components/ui";
import { historyDays } from "@/core/history";
import { etFormat } from "@/core/posts";
import { db } from "@/server/db";
import { currentViewer } from "@/server/owner";

export const metadata = { title: "History" };
export const dynamic = "force-dynamic";
const time = etFormat({ hour: "numeric", minute: "2-digit" });

export default async function History() {
  const viewer = await currentViewer();
  if (!viewer?.owner) {
    return (
      <Page title="History">
        <Empty>History shows the owner&apos;s reads.</Empty>
      </Page>
    );
  }
  const days = await historyDays(db(), viewer.username, new Date());
  if (!days.length) {
    return <Page title="History"><Empty>Nothing read yet. Posts you open from an issue show up here.</Empty></Page>;
  }
  return (
    <Page title="History">
      {days.map(({ day, events, reads }) => (
        <section key={day} className="mb-8">
          <h2 className="mb-[.3rem] text-base font-semibold text-muted">
            <time dateTime={day}>{dayTitle(day, true)}</time>
          </h2>
          {events.length > 0 && <SourceEvents day={day} events={events} />}
          {reads.length > 0 && (
            <ul className="m-0 list-none p-0">
              {reads.map((r, i) => (
                <ArticleRow key={i} href={r.url} title={r.title} imageUrl={r.imageUrl} label={r.source} position={r.position} readerHref={r.readerHref}
                  meta={<>
                    {[r.source, r.author, r.length].filter(Boolean).join(", ")}, read at{" "}
                    <time dateTime={r.readAt.toISOString()}>{time.format(r.readAt)}</time>
                  </>} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </Page>
  );
}
