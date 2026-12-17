import Link from "next/link";

const step = "rounded-md border border-rule px-3 py-[.45rem] no-underline hover:border-ink";

/** Newer / older links for a `?page=` list. Page 1 is the newest. `params` (like a search's `q`) stay in every link. */
export function Pager({ base, page, pages, newer = "Newer", older = "Older", params = {} }:
  { base: string; page: number; pages: number; newer?: string; older?: string; params?: Record<string, string> }) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const qs = new URLSearchParams({ ...params, ...(p === 1 ? {} : { page: String(p) }) }).toString();
    return qs ? `${base}?${qs}` : base;
  };
  return (
    <nav aria-label="Pages" className="mt-8 flex items-center justify-between gap-3 text-[.9rem]">
      {page > 1 ? <Link href={href(page - 1)} className={step} rel="prev">← {newer}</Link> : <span />}
      <span className="text-muted">Page {page} of {pages}</span>
      {page < pages ? <Link href={href(page + 1)} className={step} rel="next">{older} →</Link> : <span />}
    </nav>
  );
}
