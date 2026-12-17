import type { Db, Sql } from "../db";
import { type Inference, pool } from "./client";
import { aliasRequest, freeTagsRequest, normTag } from "./prompts";

// The `tag` job (BUDGIE-22). Stage 1: free tags per post (item_tags_open). Stage 2: each never-seen free tag is mapped
// onto the list once (tag_aliases). item_tags is rebuilt from both, so a list change needs no stage 1 calls.

export const MIN_WORDS = 150; // v1: articles only, as long as the posts in the test
export const PER_RUN_CAP = 100;
const IN_FLIGHT = 4;
const GIVE_UP_AFTER = 5; // calls failing in a row: the service is down, stop for this run

type Alias = { tag: string | null; origin: "manual" | "llm" };
type Post = { id: number; title: string; site_domain: string; text: string };

/** In order: manual alias (drop list, synonyms) -> exact list tag -> llm alias. Unknown or none: no tag. */
export function mapTags(free: string[], list: Set<string>, aliases: Map<string, Alias>): string[] {
  const out: string[] = [];
  for (const f of free) {
    const a = aliases.get(f);
    const t = a?.origin === "manual" ? a.tag : list.has(f) ? f : (a?.tag ?? null);
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** Articles of 150+ words with no free tags yet, newest first. `limit` null: all of them. */
export const untagged = (db: Db, limit: number | null) => db<Post[]>`
  SELECT i.id, i.title, i.site_domain, i.text FROM items i
  WHERE i.kind = 'article' AND NOT i.is_teaser AND i.word_count >= ${MIN_WORDS}
    AND NOT EXISTS (SELECT 1 FROM item_tags_open o WHERE o.item_id = i.id)
  ORDER BY coalesce(i.published_at, i.first_seen_at) DESC, i.id DESC
  LIMIT ${limit}`;

/** Free tags that are neither a list tag nor in tag_aliases: stage 2 has not asked about them yet. */
export const unaliased = async (db: Db) =>
  (await db<{ tag: string }[]>`
    SELECT DISTINCT f AS tag FROM item_tags_open o, unnest(o.tags) f
    WHERE NOT EXISTS (SELECT 1 FROM tag_aliases a WHERE a.free_tag = f) AND NOT EXISTS (SELECT 1 FROM tags t WHERE t.tag = f)
    ORDER BY 1`).map((r) => r.tag);

/** Recomputes item_tags for `ids` (null: every tagged post). Run it inside a transaction. */
export async function rebuildItemTags(db: Db, ids: number[] | null): Promise<void> {
  const list = new Set((await db<{ tag: string }[]>`SELECT tag FROM tags`).map((r) => r.tag));
  const aliases = new Map(
    (await db<(Alias & { free_tag: string })[]>`SELECT free_tag, tag, origin FROM tag_aliases`).map((r) => [r.free_tag, r] as const),
  );
  const rows = ids
    ? await db<{ item_id: number; tags: string[] }[]>`SELECT item_id, tags FROM item_tags_open WHERE item_id = ANY(${ids}::int[])`
    : await db<{ item_id: number; tags: string[] }[]>`SELECT item_id, tags FROM item_tags_open`;
  if (ids) await db`DELETE FROM item_tags WHERE item_id = ANY(${ids}::int[])`;
  else await db`DELETE FROM item_tags`;
  const pairs = rows.flatMap((r) => mapTags(r.tags, list, aliases).map((tag) => ({ item_id: r.item_id, tag })));
  if (pairs.length) await db`INSERT INTO item_tags ${db(pairs, "item_id", "tag")}`;
}

/**
 * Tags untagged posts. Nothing to do: returns 0 with no calls, so no GPU starts. Else wakes the service, waits up to
 * 4 min for ready, then runs both stages. Returns 1 (hawk alerts) when the service never gets ready, stops answering,
 * or no call of a stage worked; the next run picks up whatever is left.
 */
export async function tagJob(
  db: Sql,
  inf: Inference,
  o: { now: Date; model: string; all?: boolean; log?: (line: string) => void },
): Promise<number> {
  const log = o.log ?? console.log;
  const posts = await untagged(db, o.all ? null : PER_RUN_CAP);
  if (!posts.length && !(await unaliased(db)).length) {
    log("nothing to tag");
    return 0;
  }
  try {
    await inf.wake();
  } catch (e) {
    log(`wake failed: ${e instanceof Error ? e.message : e}`);
    return 1;
  }
  if (!(await inf.waitReady())) {
    log("inference service not ready after 4 minutes");
    return 1;
  }

  let streak = 0;
  let down = false;
  const attempt = async <T>(body: object): Promise<T | Error> => {
    if (down) return new Error("skipped: the service stopped answering");
    try {
      const r = await inf.json<T>({ model: o.model, ...body });
      streak = 0;
      return r;
    } catch (e) {
      if (++streak >= GIVE_UP_AFTER) down = true;
      return e instanceof Error ? e : new Error(String(e));
    }
  };

  const tagged: number[] = [];
  let failed = 0;
  await pool(posts, IN_FLIGHT, async (p) => {
    const r = await attempt<{ tags: string[] }>(freeTagsRequest(p));
    if (r instanceof Error) {
      failed++;
      log(`FAILED  post ${p.id} (${p.title}): ${r.message}`);
      return;
    }
    const tags = [...new Set(r.tags.map(normTag).filter(Boolean))];
    await db`INSERT INTO item_tags_open (item_id, model, tags, created_at) VALUES (${p.id}, ${o.model}, ${tags}::text[], ${o.now})
      ON CONFLICT (item_id) DO UPDATE SET model = excluded.model, tags = excluded.tags, created_at = excluded.created_at`;
    tagged.push(p.id);
  });

  const list = (await db<{ tag: string }[]>`SELECT tag FROM tags ORDER BY tag`).map((r) => r.tag);
  const asked: string[] = [];
  let aliasFailed = 0;
  await pool(await unaliased(db), IN_FLIGHT, async (f) => {
    const r = await attempt<{ tag: string }>(aliasRequest(f, list));
    if (r instanceof Error) {
      aliasFailed++;
      log(`FAILED  alias "${f}": ${r.message}`);
      return;
    }
    const tag = list.includes(r.tag) ? r.tag : null;
    await db`INSERT INTO tag_aliases (free_tag, tag, origin, model, created_at) VALUES (${f}, ${tag}, 'llm', ${o.model}, ${o.now})
      ON CONFLICT (free_tag) DO NOTHING`;
    asked.push(f);
  });

  await db.begin(async (t) => {
    const touched = new Set(tagged);
    if (asked.length) {
      for (const r of await t<{ item_id: number }[]>`SELECT item_id FROM item_tags_open WHERE tags && ${asked}::text[]`) touched.add(r.item_id);
    }
    await rebuildItemTags(t, [...touched]);
  });
  const more = !o.all && posts.length === PER_RUN_CAP ? " (more remain)" : "";
  log(`tagged ${tagged.length} posts, ${failed} failed${more}; aliased ${asked.length} free tags, ${aliasFailed} failed`);
  return down || (failed > 0 && !tagged.length) || (aliasFailed > 0 && !asked.length) ? 1 : 0;
}

/** Free tags the llm mapped to none, by how many posts use them: candidates for new list tags. */
export const tagsReport = (db: Db, limit = 30) => db<{ free_tag: string; posts: number }[]>`
  SELECT a.free_tag, count(*)::int AS posts FROM tag_aliases a JOIN item_tags_open o ON a.free_tag = ANY(o.tags)
  WHERE a.tag IS NULL AND a.origin = 'llm'
  GROUP BY a.free_tag ORDER BY posts DESC, a.free_tag LIMIT ${limit}`;

/**
 * Adds a list tag. Deletes the llm aliases that said none, so the next `tag` run asks about them again (stage 2 only),
 * and rebuilds item_tags now (exact matches count at once). No stage 1 calls.
 */
export async function addTag(db: Sql, raw: string, now: Date): Promise<{ tag: string; reopened: number }> {
  const tag = normTag(raw);
  if (!tag) throw new Error("tag is empty");
  return (await db.begin(async (t) => {
    await t`INSERT INTO tags (tag, created_at) VALUES (${tag}, ${now}) ON CONFLICT (tag) DO NOTHING`;
    const reopened = await t`DELETE FROM tag_aliases WHERE origin = 'llm' AND tag IS NULL RETURNING free_tag`;
    await rebuildItemTags(t, null);
    return { tag, reopened: reopened.length };
  })) as { tag: string; reopened: number };
}
