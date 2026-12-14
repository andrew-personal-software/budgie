import type { SourceError } from "@/core/posts";

const label = { ingest: "Ingest", reader: "Reader" } as const;

/** Every error the same way: time, type, message (and its link), then any facts under it. Phones stack the first row. */
export function ErrorList({ errors }: { errors: SourceError[] }) {
  return (
    <ul className="m-0 list-none space-y-3 p-0">
      {errors.map((e, i) => (
        <li key={i} className="gap-x-3 sm:grid sm:grid-cols-[7.5rem_3.5rem_minmax(0,1fr)] sm:items-baseline">
          {/* Phones: the time on its own line, then type and message together on the next. */}
          <span className="block text-[.82rem] whitespace-nowrap text-muted">{e.at ?? "—"}</span>
          <span className="mr-2 font-medium text-brick sm:mr-0">{label[e.type]}</span>
          <span className="wrap-anywhere">
            {e.message}
            {e.link && (
              <>
                {" "}
                <a href={e.link.url} title={e.link.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-[3px]">{e.link.text}</a>
              </>
            )}
          </span>
          {e.details.length > 0 && (
            <dl className="m-0 mt-1 flex flex-wrap gap-x-4 text-[.82rem] sm:col-start-3">
              {e.details.map(([k, v]) => (
                <div key={k} className="flex gap-1">
                  <dt className="text-muted">{k}:</dt>
                  <dd className="m-0">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </li>
      ))}
    </ul>
  );
}
