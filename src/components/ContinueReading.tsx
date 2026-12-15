import { ArticleRow } from "./ArticleRow";
import type { Unfinished } from "@/core/posts";

/** Posts started in the reader and not finished, each with a bar under its preview for how far in the reader got. */
export function ContinueReading({ reads }: { reads: Unfinished[] }) {
  if (!reads.length) return null;
  return (
    <section aria-labelledby="continue-reading" className="mb-10">
      <h2 id="continue-reading" className="mb-[.3rem] text-base font-semibold text-muted">Continue reading</h2>
      <ul className="m-0 list-none p-0">
        {reads.map((r) => (
          <ArticleRow key={r.readerHref} href={r.readerHref} title={r.title} imageUrl={r.imageUrl} label={r.source} position={r.position}
            meta={[r.source, r.author, r.length].filter(Boolean).join(", ")} />
        ))}
      </ul>
    </section>
  );
}
