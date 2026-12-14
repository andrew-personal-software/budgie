import { AddSource } from "@/components/AddSource";
import { Reingest } from "@/components/Reingest";
import { SourceItem } from "@/components/SourceItem";
import { Empty, Page } from "@/components/ui";
import { lastIngestDue } from "@/core/clock";
import { activeSources, sourceErrors } from "@/core/posts";
import { readerCoverage } from "@/core/reader";
import { db } from "@/server/db";
import { currentOwner } from "@/server/owner";

export const metadata = { title: "Sources" };

export default async function Sources() {
  const owner = await currentOwner();
  const [sources, coverage] = await Promise.all([activeSources(db()), readerCoverage(db())]);
  const due = lastIngestDue(new Date());
  const rows = sources.map((s) => {
    const errors = sourceErrors(s, due, coverage.get(s.id));
    // Fetch errors are for the owner; anyone else sees only that it failed.
    if (!owner && s.last_error) for (const e of errors) if (e.type === "ingest") e.message = "the last fetch failed";
    return { s, errors };
  });
  const flagColumn = rows.some((r) => r.errors.length > 0);
  const stale = rows.filter((r) => r.errors.some((e) => e.type === "ingest")).length;
  return (
    <Page title="Sources">
      {owner && <AddSource />}
      {owner && stale > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 text-[.95rem] text-brick">{stale === 1 ? "1 source needs" : `${stale} sources need`} a re-ingest.</p>
          <Reingest path="/api/sources/ingest" label="Re-ingest stale sources" />
        </div>
      )}
      {rows.length ? (
        <ul className="m-0 list-none p-0">
          {rows.map(({ s, errors }) => (
            <SourceItem key={s.id} id={s.id} title={s.title} url={s.input_url} meta={`${s.site_domain}, ${s.adapter === "rss" ? "feed" : s.adapter}`}
              errors={errors} owner={owner} flagColumn={flagColumn} />
          ))}
        </ul>
      ) : (
        <Empty>No sources yet.{owner && " Paste a blog URL above to add one."}</Empty>
      )}
    </Page>
  );
}
