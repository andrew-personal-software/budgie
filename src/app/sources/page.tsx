import { AddSource } from "@/components/AddSource";
import { Empty, listItem, Page } from "@/components/ui";
import { Unsubscribe } from "@/components/Unsubscribe";
import { activeSources } from "@/core/posts";
import { readerCoverage } from "@/core/reader";
import { db } from "@/server/db";
import { currentOwner } from "@/server/owner";

export const metadata = { title: "Sources" };
const checked = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export default async function Sources() {
  const owner = await currentOwner();
  const [sources, coverage] = await Promise.all([activeSources(db()), readerCoverage(db())]);
  return (
    <Page title="Sources">
      {owner && <AddSource />}
      {sources.length ? (
        <ul className="m-0 list-none p-0">
          {sources.map((s) => (
            <li key={s.id} className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-[.2rem] py-[.8rem] ${listItem}`}>
              <strong className="text-[1.1rem] font-medium">{s.title}</strong>
              <small className="col-start-1 text-muted">
                {s.site_domain}, {s.adapter === "rss" ? "feed" : s.adapter},{" "}
                {s.last_fetched_at ? `checked ${checked.format(s.last_fetched_at)} UTC` : "not checked yet"}
                {coverage.has(s.id) && (
                  <span className={coverage.get(s.id)!.readable === 0 ? "text-brick" : undefined}>
                    , reader {coverage.get(s.id)!.readable}/{coverage.get(s.id)!.checked}
                  </span>
                )}
              </small>
              {owner && s.last_error && <small className="col-start-1 wrap-anywhere text-brick">{s.last_error}</small>}
              {owner && <Unsubscribe id={s.id} />}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>No sources yet.{owner && " Paste a blog URL above to add one."}</Empty>
      )}
    </Page>
  );
}
