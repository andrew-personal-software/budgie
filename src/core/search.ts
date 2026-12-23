import { etTime } from "./clock";
import type { Db } from "./db";
import type { Paged } from "./newsletter";

export type QualifierKey = "source" | "author" | "site" | "kind" | "after" | "before";
export type Filter = { key: QualifierKey; value: string; negate: boolean };
/** A search box query: free text for `websearch_to_tsquery`, `key:value` qualifiers, and a line for each qualifier that was ignored. */
export type ParsedQuery = { text: string; filters: Filter[]; ignored: string[] };

export const KINDS = ["article", "video", "podcast"] as const;

// A qualifier token: start or whitespace, optional "-", a known key, ":" with no space, then a quoted or bare value.
const QUALIFIER = /(^|\s)(-?)(source|author|site|kind|after|before):("[^"]+"|[^\s"]+)(?=\s|$)/gi;

// From 1900: earlier days have no standard ET offset (local mean time), which etTime can't build.
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "1900-01-01" && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
  && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

/** Splits the search box into free text and qualifiers, Gmail / GitHub style. Unknown keys and `key: value` stay as text. */
export function parseQuery(input: string): ParsedQuery {
  const filters: Filter[] = [];
  const ignored: string[] = [];
  const text = input.replace(QUALIFIER, (_m, lead: string, minus: string, rawKey: string, rawValue: string) => {
    const key = rawKey.toLowerCase() as QualifierKey;
    let value = rawValue.startsWith('"') ? rawValue.slice(1, -1) : rawValue;
    const token = `${minus}${key}:${rawValue}`;
    if (key === "kind") {
      value = value.toLowerCase();
      if (!(KINDS as readonly string[]).includes(value)) {
        ignored.push(`Ignored ${token} (use article, video or podcast)`);
        return lead;
      }
    }
    if ((key === "after" || key === "before") && !isDay(value)) {
      ignored.push(`Ignored ${token} (use YYYY-MM-DD from 1900 on)`);
      return lead;
    }
    filters.push({ key, value, negate: minus === "-" });
    return lead;
  });
  return { text: text.trim().replace(/\s+/g, " "), filters, ignored };
}

export const PER_PAGE = 20;
// The score: weighted text signals times a recency multiplier that halves the gap to R_FLOOR every HALF_LIFE_DAYS.
export const W_TITLE = 1.0;
export const W_META = 0.4;
export const W_BODY = 0.2;
export const R_FLOOR = 0.7;
export const HALF_LIFE_DAYS = 365;
const BODY_CHARS = 100000;
const HEADLINE = "StartSel=\u0002, StopSel=\u0003, MaxFragments=1, MaxWords=30, MinWords=15";

/** One result: the post, its score, and a body snippet with matches between \u0002 and \u0003. */
export type SearchHit = { itemId: number; score: number; snippet: string };

const like = (v: string) => `%${v.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

function filterSql(db: Db, f: Filter) {
  const v = f.value;
  switch (f.key) {
    case "source": return db`EXISTS (SELECT 1 FROM item_sources x JOIN sources s ON s.id = x.source_id
      WHERE x.item_id = i.id AND (s.title ILIKE ${like(v)} OR s.site_domain ILIKE ${like(v)}))`;
    case "author": return db`coalesce(i.author, '') ILIKE ${like(v)}`;
    case "site": return db`i.site_domain ILIKE ${like(v)}`;
    case "kind": return db`i.kind = ${v}`;
    case "after": return db`coalesce(i.published_at, i.first_seen_at) >= ${etTime(v, 0)}`;
    case "before": return db`coalesce(i.published_at, i.first_seen_at) < ${etTime(v, 0)}`;
  }
}

/** Same key: positives OR'd, each negative excluded. Different keys AND. */
function filtersSql(db: Db, filters: Filter[], one: (f: Filter) => ReturnType<typeof filterSql> = (f) => filterSql(db, f)) {
  const and = (parts: ReturnType<typeof filterSql>[]) => parts.reduce((a, b) => db`${a} AND ${b}`, db`true`);
  const parts: ReturnType<typeof filterSql>[] = [];
  for (const key of new Set(filters.map((f) => f.key))) {
    const mine = filters.filter((f) => f.key === key);
    const pos = mine.filter((f) => !f.negate).map(one);
    if (pos.length) parts.push(db`(${pos.reduce((a, b) => db`${a} OR ${b}`)})`);
    for (const f of mine.filter((f) => f.negate)) parts.push(db`NOT (${one(f)})`);
  }
  return and(parts);
}

/**
 * Every post matching the query, best score first, then newest. Each post's document is its `search` column plus its
 * source names (weight B), so words can match across both. Null when there is nothing to search (no qualifiers, and no
 * free text left after stopwords).
 */
export async function search(db: Db, q: ParsedQuery, page: number, now: Date): Promise<Paged<SearchHit> | null> {
  const [{ words }] = q.text ? await db`SELECT numnode(websearch_to_tsquery('english', ${q.text})) > 0 AS words` : [{ words: false }];
  if (!words && !q.filters.length) return null;
  const tsq = db`websearch_to_tsquery('english', ${q.text})`;
  // OFFSET 0 keeps the planner from inlining this, so each post's combined vector is built once, not once per rank.
  const matched = db`
    SELECT i.id, coalesce(i.published_at, i.first_seen_at) AS date, i.search || coalesce(src.tsv, ''::tsvector) AS d
    FROM items i
    LEFT JOIN LATERAL (SELECT setweight(to_tsvector('english', string_agg(s.title, ' ')), 'B') AS tsv
      FROM item_sources x JOIN sources s ON s.id = x.source_id WHERE x.item_id = i.id) src ON true
    WHERE ${filtersSql(db, q.filters)} OFFSET 0`;
  const textMatch = words ? db`m.d @@ ${tsq}` : db`true`;
  const score = words
    ? db`(${W_TITLE}::float8 * ts_rank('{0,0,0,1}', m.d, ${tsq}) + ${W_META}::float8 * ts_rank('{0,0,1,0}', m.d, ${tsq})
        + ${W_BODY}::float8 * ts_rank_cd('{0,1,0,0}', m.d, ${tsq}, 1))
      * (${R_FLOOR}::float8 + (1 - ${R_FLOOR}::float8)
        * power(0.5, greatest(0, extract(epoch FROM ${now}::timestamptz - m.date) / 86400) / ${HALF_LIFE_DAYS}::float8))`
    : db`0::float8`;
  const snippet = words
    ? db`ts_headline('english', left(it.text, ${BODY_CHARS}), ${tsq}, ${HEADLINE})`
    : db`left(it.text, 200)`;
  // One pass: the count rides along as a window, and snippets are made only for the page's rows.
  const rows = await db<{ id: number; score: number; snippet: string; total: number }[]>`
    SELECT p.id, p.score, p.total, ${snippet} AS snippet FROM (
      SELECT m.id, m.date, ${score} AS score, count(*) OVER ()::int AS total FROM (${matched}) m WHERE ${textMatch}
      ORDER BY score DESC, m.date DESC, m.id DESC LIMIT ${PER_PAGE} OFFSET ${(page - 1) * PER_PAGE}
    ) p JOIN items it ON it.id = p.id ORDER BY p.score DESC, p.date DESC, p.id DESC`;
  // Past the last page the window has no rows to ride on, so count on its own.
  const n = rows.length ? rows[0].total : page > 1
    ? (await db<{ n: number }[]>`SELECT count(*)::int AS n FROM (${matched}) m WHERE ${textMatch}`)[0].n : 0;
  return {
    page, pages: Math.max(1, Math.ceil(n / PER_PAGE)), total: n,
    rows: rows.map((r) => ({ itemId: r.id, score: Number(r.score), snippet: r.snippet })),
  };
}

/** A source whose name or site matches the query, shown in the results next to its posts. */
export type SourceHit = { id: number; title: string; url: string; domain: string; adapter: string; icon: string | null };

// Qualifiers that say something about a source; any other (author, kind, dates) is about posts, so no source matches.
const SOURCE_KEYS: QualifierKey[] = ["source", "site"];

/**
 * Active sources whose name or site (also split on dots) matches the free text and that pass any `source:` and `site:`
 * qualifiers, best match first. Empty when there is no free text or a qualifier only posts have.
 */
export async function searchSources(db: Db, q: ParsedQuery): Promise<SourceHit[]> {
  if (!q.text || q.filters.some((f) => !SOURCE_KEYS.includes(f.key))) return [];
  const tsq = db`websearch_to_tsquery('english', ${q.text})`;
  const [{ words }] = await db`SELECT numnode(${tsq}) > 0 AS words`;
  if (!words) return [];
  const doc = db`to_tsvector('english', s.title || ' ' || s.site_domain || ' ' || replace(s.site_domain, '.', ' '))`;
  const filter = (f: Filter) => f.key === "source"
    ? db`(s.title ILIKE ${like(f.value)} OR s.site_domain ILIKE ${like(f.value)})`
    : db`s.site_domain ILIKE ${like(f.value)}`;
  const rows = await db<{ id: number; title: string; input_url: string; site_domain: string; adapter: string; icon_url: string | null }[]>`
    SELECT s.id, s.title, s.input_url, s.site_domain, s.adapter, s.icon_url FROM sources s
    WHERE s.status = 'active' AND ${doc} @@ ${tsq} AND ${filtersSql(db, q.filters, filter)}
    ORDER BY ts_rank(${doc}, ${tsq}) DESC, s.title, s.id`;
  return rows.map((r) => ({ id: r.id, title: r.title, url: r.input_url, domain: r.site_domain, adapter: r.adapter, icon: r.icon_url }));
}
