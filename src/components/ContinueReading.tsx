import type { Unfinished } from "@/core/posts";
import { Preview } from "./Preview";
import { ProgressBar } from "./ProgressBar";
import { listItem } from "./ui";

/** Posts started in the reader and not finished, each with a bar under its preview for how far in the reader got. */
export function ContinueReading({ reads }: { reads: Unfinished[] }) {
  if (!reads.length) return null;
  return (
    <section aria-labelledby="continue-reading" className="mb-10">
      <h2 id="continue-reading" className="mb-[.3rem] text-base font-semibold text-muted">Continue reading</h2>
      <ul className="m-0 list-none p-0">
        {reads.map((r) => (
          <li key={r.readerHref} className={`grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-x-3 py-[.7rem] sm:grid-cols-[4rem_minmax(0,1fr)] sm:gap-x-4 ${listItem}`}>
            <div className="row-span-2 flex flex-col gap-[.35rem]">
              <Preview src={r.imageUrl} label={r.source} href={r.readerHref} />
              <ProgressBar position={r.position} />
            </div>
            <a href={r.readerHref} className="col-start-2 wrap-break-word text-[1.1rem] leading-[1.35] font-medium no-underline underline-offset-[3px] hover:underline">{r.title}</a>
            <p className="col-start-2 mt-[.15rem] mb-0 text-[.88rem] text-muted">
              {[r.source, r.author, r.length].filter(Boolean).join(", ")}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
