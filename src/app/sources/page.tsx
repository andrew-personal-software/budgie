import { AddSource } from "@/components/AddSource";
import { SourceList } from "@/components/SourceList";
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
    if (!owner && s.last_error) for (const e of errors) if (e.type === "ingest") e.message = "last fetch failed";
    return { s, errors };
  });
  return (
    <Page title="Sources">
      {owner && <AddSource />}
      {rows.length ? (
        <SourceList owner={owner} rows={rows.map(({ s, errors }) => ({
          id: s.id, title: s.title, url: s.input_url, icon: s.icon_url, meta: `${s.site_domain}, ${s.adapter === "rss" ? "feed" : s.adapter}`, errors,
        }))} />
      ) : (
        <Empty>No sources yet.{owner && " Paste a blog URL above to add one."}</Empty>
      )}
    </Page>
  );
}
