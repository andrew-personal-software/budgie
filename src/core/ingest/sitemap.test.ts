import { expect, test } from "vitest";
import { FakeWeb, fixture, type Route } from "./fakeweb";
import { MAX_DISCOVER_FETCHES, MAX_FETCH_PER_RUN, parseSitemap, SitemapAdapter } from "./sitemap";

const SITE = "https://www.anthropic.com";
const POSTS = Array.from({ length: 8 }, (_, i) => `${SITE}/engineering/post-${i + 1}`);
const CONFIG = { site: SITE, sitemaps: [`${SITE}/sitemap_posts.xml`], prefix: "/engineering/" };
const page = (title: string) =>
  `<html><head><title>${title}</title></head><body><article><h1>${title}</h1><p>${"Engineers build reliable systems with care and patience. ".repeat(60)}</p></article></body></html>`;
const posts = () => new TextDecoder().decode(fixture("sitemap_posts.xml"));
const index = (children: string[]) => `<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${children.map((c) => `<sitemap><loc>${c}</loc></sitemap>`).join("")}</sitemapindex>`;
const urlset = (urls: string[]) => `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${u}</loc></url>`).join("")}</urlset>`;
const siteRoutes = (extra: Record<string, Route> = {}): Record<string, Route> => ({
  [`${SITE}/robots.txt`]: `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap_index.xml\n`,
  [`${SITE}/sitemap_index.xml`]: fixture("sitemap_index.xml"),
  [`${SITE}/sitemap_posts.xml`]: fixture("sitemap_posts.xml"),
  ...Object.fromEntries(POSTS.map((u) => [u, page(`Post ${u.at(-1)}`)])),
  ...extra,
});

test("parse an index, a urlset and gzip", () => {
  expect(parseSitemap(fixture("sitemap_index.xml"))).toEqual([[`${SITE}/sitemap_posts.xml`, `${SITE}/sitemap_pages.xml`], []]);
  const [children, pages] = parseSitemap(fixture("sitemap_posts.xml"));
  expect(children).toEqual([]);
  expect(pages.length).toBe(11);
  expect(pages[0]).toEqual([`${SITE}/engineering/post-3`, new Date("2026-10-03T08:00:00Z")]);
  expect(parseSitemap(fixture("sitemap_posts.xml.gz"))).toEqual(parseSitemap(fixture("sitemap_posts.xml")));
});

test("discover uses the path as the prefix and keeps only matching leaf sitemaps", async () => {
  const web = new FakeWeb(siteRoutes({ [`${SITE}/sitemap_pages.xml`]: urlset([`${SITE}/careers/a`]) }));
  const cfg = await new SitemapAdapter().discover(`${SITE}/engineering`, web.client());
  expect(cfg).toMatchObject({ adapter: "sitemap", configKey: `sitemap:${SITE}/engineering/`, title: "anthropic.com/engineering", siteDomain: "anthropic.com",
    config: { site: SITE, prefix: "/engineering/", sitemaps: [`${SITE}/sitemap_posts.xml`] } });
  const result = await new SitemapAdapter().fetch(cfg!.config, {}, web.client());
  expect([...(result.state.seen as string[])].sort()).toEqual([...POSTS].sort());
  expect(await new SitemapAdapter().discover(`${SITE}/`, web.client())).toBeNull();
  expect(await new SitemapAdapter().discover(`${SITE}/research`, web.client())).toBeNull();
});

test("discover falls back to /sitemap.xml", async () => {
  const web = new FakeWeb({ [`${SITE}/robots.txt`]: "User-agent: *\nAllow: /\n", [`${SITE}/sitemap.xml`]: fixture("sitemap_posts.xml") });
  expect((await new SitemapAdapter().discover(`${SITE}/engineering/`, web.client()))?.config.sitemaps).toEqual([`${SITE}/sitemap.xml`]);
});

test("discover is bounded and tries relevant children first", async () => {
  const junk = Array.from({ length: 500 }, (_, i) => `${SITE}/sitemap-city-${i}.xml`);
  const blog = `${SITE}/sitemap-blog-engineering.xml`;
  const routes: Record<string, Route> = {
    [`${SITE}/robots.txt`]: `Sitemap: ${SITE}/sitemap.xml\n`,
    [`${SITE}/sitemap.xml`]: index([...junk, blog]),
    [blog]: urlset([0, 1, 2].map((i) => `${SITE}/blog/engineering/post-${i}`)),
    ...Object.fromEntries(junk.map((j, i) => [j, urlset([`${SITE}/city/${i}`])])),
  };
  const web = new FakeWeb(routes);
  expect((await new SitemapAdapter().discover(`${SITE}/blog/engineering`, web.client()))?.config.sitemaps).toEqual([blog]);
  expect(web.urls().filter((u) => u.includes("sitemap")).length).toBeLessThanOrEqual(MAX_DISCOVER_FETCHES);
});

test("fetch: the first run takes the newest 5 by lastmod, falling back to lastmod for the date", async () => {
  const web = new FakeWeb(siteRoutes());
  const result = await new SitemapAdapter().fetch(CONFIG, {}, web.client());
  expect(result.items.map((i) => i.title).sort()).toEqual([4, 5, 6, 7, 8].map((i) => `Post ${i}`));
  expect(web.urls().filter((u) => POSTS.includes(u)).length).toBe(5);
  expect(result.items.find((i) => i.title === "Post 8")!.publishedAt).toEqual(new Date("2026-10-08T08:00:00Z"));
});

test("fetch: only new URLs, only stored sitemaps, failed pages retried", async () => {
  const fresh = `${SITE}/engineering/post-9`;
  let web = new FakeWeb(siteRoutes({ [`${SITE}/sitemap_posts.xml`]: posts().replace("</urlset>", `<url><loc>${fresh}</loc></url></urlset>`), [fresh]: page("Post 9") }));
  const result = await new SitemapAdapter().fetch(CONFIG, { seen: POSTS }, web.client());
  expect(result.items.map((i) => i.title)).toEqual(["Post 9"]);
  expect(result.state.seen).toContain(fresh);
  expect(web.urls().filter((u) => u.includes("sitemap"))).toEqual([`${SITE}/sitemap_posts.xml`]);
  web = new FakeWeb(siteRoutes({ [POSTS[7]]: { status: 500 } }));
  const failed = await new SitemapAdapter().fetch(CONFIG, {}, web.client());
  expect(failed.items.map((i) => i.title)).not.toContain("Post 8");
  expect(failed.state.seen).not.toContain(POSTS[7]);
});

test("fetch: caps new URLs per run and marks stale ones seen unfetched", async () => {
  const fresh = Array.from({ length: MAX_FETCH_PER_RUN + 10 }, (_, i) => `${SITE}/engineering/new-${i}`);
  let web = new FakeWeb(siteRoutes({ [`${SITE}/sitemap_posts.xml`]: urlset([...POSTS, ...fresh]), ...Object.fromEntries(fresh.map((u) => [u, page(u.slice(-6))])) }));
  const capped = await new SitemapAdapter().fetch(CONFIG, { seen: POSTS }, web.client());
  expect(capped.items.length).toBe(MAX_FETCH_PER_RUN);
  expect(fresh.filter((u) => !(capped.state.seen as string[]).includes(u)).length).toBe(10);
  const old = `${SITE}/engineering/ancient`;
  web = new FakeWeb(siteRoutes({ [`${SITE}/sitemap_posts.xml`]: posts().replace("</urlset>", `<url><loc>${old}</loc><lastmod>2020-01-01</lastmod></url></urlset>`), [old]: page("Ancient") }));
  const stale = await new SitemapAdapter().fetch(CONFIG, { seen: POSTS }, web.client());
  expect(stale.items).toEqual([]);
  expect(stale.state.seen).toContain(old);
  expect(web.urls()).not.toContain(old);
});
