import { expect, test } from "vitest";
import { FakeWeb, type Route } from "./fakeweb";
import { FetchError } from "./http";
import { ListingAdapter, MAX_FETCH_PER_RUN, postLinks } from "./listing";

const ANTH = "https://www.anthropic.com";
const UBER = "https://www.uber.com";
const UBER_LIST = `${UBER}/us/en/blog/engineering/`;
const title = (s: string) => s.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const page = (t: string) => `<html><head><title>${t}</title></head><body><article><h1>${t}</h1><p>${"Engineers build reliable systems with care and patience. ".repeat(60)}</p></article></body></html>`;
const card = (href: string, t: string, day: number) => `<article><time>Oct ${day}, 2026</time><div><h3><a href="${href}">${t}</a></h3></div></article>`;

// Shaped like anthropic.com/engineering: posts under /research/ in <article> cards; a carousel and a team list outside.
const anthropicListing = (slugs: string[]) => `<html><body>
  <header><nav><a href="/">Home</a><a href="/news">News</a><a href="/engineering">Engineering</a></nav></header>
  <main><div class="carousel"><a href="/research/${slugs[0]}">Read more</a><a href="/engineering">Engineering</a></div>
  <div class="cards">${slugs.map((s, i) => card(`/research/${s}`, title(s), 20 - i)).join("")}</div>
  <div class="teams"><a href="/research/team/alignment"><h3>Alignment</h3></a><a href="/research/team/economics"><h3>Economics</h3></a></div></main>
  <footer><a href="/careers">Careers</a></footer></body></html>`;

// Shaped like uber.com/us/en/blog/engineering/: no <article>; menus in role=navigation / role=tree; each post linked twice.
const uberListing = (slugs: string[]) => `<html><body><main>
  <div role="navigation"><a href="${UBER}/us/en/blog/">Uber Blog</a><ul>${["ride", "eat", "earn"].map((c) => `<li><a href="${UBER}/us/en/blog/${c}/">${c}Learn more</a></li>`).join("")}</ul></div>
  <nav><ul>${["backend", "data"].map((t) => `<li><a href="${UBER_LIST}${t}/">${t}</a></li>`).join("")}</ul></nav>
  <a href="/us/es/blog/engineering/?id=1">Español</a><a href="/us/en/blog/engineering/?id=1">English</a>
  <div class="grid">${slugs.map((s, i) => `<div><div>Backend</div><a href="${UBER}/us/en/blog/${s}/">${title(s)}</a><div>September ${20 - i}, 2026</div><a href="${UBER}/us/en/blog/${s}/"><img src="x.png"></a></div>`).join("")}</div>
  <a href="${UBER_LIST}page/2/">Next</a>
  <ul role="tree"><li role="treeitem"><a href="${UBER}/us/en/blog/freight/">Freight</a></li></ul>
  <a href="https://twitter.com/uber">Twitter</a></main></body></html>`;

const ANTH_SLUGS = Array.from({ length: 8 }, (_, i) => `post-${i + 1}`);
const UBER_SLUGS = Array.from({ length: 8 }, (_, i) => `uber-post-${i + 1}`);
const anthRoutes = (slugs = ANTH_SLUGS, extra: Record<string, Route> = {}) =>
  ({ [`${ANTH}/engineering`]: anthropicListing(slugs), ...Object.fromEntries(slugs.map((s) => [`${ANTH}/research/${s}`, page(`Anth ${s}`)])), ...extra });
const uberRoutes = (slugs = UBER_SLUGS, extra: Record<string, Route> = {}) =>
  ({ [UBER_LIST]: uberListing(slugs), ...Object.fromEntries(slugs.map((s) => [`${UBER}/us/en/blog/${s}/`, page(`Uber ${s}`)])), ...extra });

test("post links: Anthropic keeps only article cards", () => {
  const links = postLinks(anthropicListing(ANTH_SLUGS), `${ANTH}/engineering`);
  expect(links.map((l) => l.url)).toEqual(ANTH_SLUGS.map((s) => `${ANTH}/research/${s}`));
  expect(links[0]).toEqual({ url: `${ANTH}/research/post-1`, text: "Post 1", publishedAt: new Date("2026-10-20T00:00:00Z") });
});

test("post links: Uber drops menus, parents, pagination and other hosts", () => {
  const links = postLinks(uberListing(UBER_SLUGS), UBER_LIST);
  expect(links.map((l) => l.url)).toEqual(UBER_SLUGS.map((s) => `${UBER}/us/en/blog/${s}/`));
  expect(links[0].text).toBe("Uber Post 1");
  expect(links[1].publishedAt).toEqual(new Date("2026-09-19T00:00:00Z"));
});

test("post links: headers inside articles, dates only from the own card, include rules", () => {
  expect(postLinks('<main><article><header><h2><a href="/blog/a">A</a></h2></header></article></main>', "https://x.example.com/blog"))
    .toEqual([{ url: "https://x.example.com/blog/a", text: "A", publishedAt: null }]);
  const links = postLinks('<main><div><a href="/blog/a">A</a><span>2026-10-02</span></div><div><a href="/blog/b">B</a></div></main>', "https://x.example.com/blog");
  expect(links.map((l) => l.publishedAt)).toEqual([new Date("2026-10-02T00:00:00Z"), null]);
  const html = '<main><a href="/research/a">A</a><a href="/news/b">B</a><a href="/research/team/c">C</a></main>';
  expect(postLinks(html, "https://x.example.com/engineering", "^/research/(?!team/)").map((l) => l.url)).toEqual(["https://x.example.com/research/a"]);
});

test("discover", async () => {
  const a = new ListingAdapter();
  expect(await a.discover(`${ANTH}/engineering`, new FakeWeb(anthRoutes()).client())).toEqual({
    adapter: "listing", config: { listing_url: `${ANTH}/engineering` }, configKey: `listing:${ANTH}/engineering`,
    title: "anthropic.com/engineering", siteDomain: "anthropic.com", previewTitles: ["Post 1", "Post 2", "Post 3"],
  });
  const redirected = new FakeWeb(uberRoutes(UBER_SLUGS, { [UBER_LIST.slice(0, -1)]: { status: 301, headers: { location: UBER_LIST } } }));
  expect((await a.discover(UBER_LIST.slice(0, -1), redirected.client()))?.config).toEqual({ listing_url: UBER_LIST });
  expect(await a.discover(`${ANTH}/engineering`, new FakeWeb(anthRoutes(["only-one", "two"])).client())).toBeNull();
  expect(await a.discover(`${ANTH}/engineering`, new FakeWeb().client())).toBeNull();
  expect(await a.discover(`${ANTH}/`, new FakeWeb().client())).toBeNull();
  const home = new FakeWeb({ [`${ANTH}/`]: anthropicListing(ANTH_SLUGS) }).client();
  expect((await a.discover(`${ANTH}/`, home, { include: "^/research/post-" }))?.previewTitles).toEqual(["Post 1", "Post 2", "Post 3"]);
  await expect(a.discover(`${ANTH}/engineering`, new FakeWeb(anthRoutes()).client(), { include: "(" })).rejects.toThrow(SyntaxError);
  const cfg = await a.discover(`${ANTH}/engineering`, new FakeWeb(anthRoutes()).client(), { include: "^/research/post-[1-4]$" });
  expect(cfg?.config).toEqual({ listing_url: `${ANTH}/engineering`, include: "^/research/post-[1-4]$" });
  const result = await a.fetch(cfg!.config, {}, new FakeWeb(anthRoutes()).client());
  expect([...(result.state.seen as string[])].sort()).toEqual([1, 2, 3, 4].map((i) => `${ANTH}/research/post-${i}`));
});

test("fetch: the first 5 in page order, with the card's date", async () => {
  const web = new FakeWeb(uberRoutes());
  const result = await new ListingAdapter().fetch({ listing_url: UBER_LIST }, {}, web.client());
  expect(result.items.map((i) => i.title)).toEqual([1, 2, 3, 4, 5].map((i) => `Uber uber-post-${i}`));
  expect([...(result.state.seen as string[])].sort()).toEqual(UBER_SLUGS.map((s) => `${UBER}/us/en/blog/${s}/`).sort());
  expect(web.urls().filter((u) => u !== UBER_LIST).length).toBe(5);
  expect(result.items[0].publishedAt).toEqual(new Date("2026-09-20T00:00:00Z"));
});

test("fetch: new links only, failed pages retried, link text as a fallback title, caps per run", async () => {
  const a = new ListingAdapter();
  const seen = ANTH_SLUGS.map((s) => `${ANTH}/research/${s}`);
  const fresh = await a.fetch({ listing_url: `${ANTH}/engineering` }, { seen }, new FakeWeb(anthRoutes(["fresh", ...ANTH_SLUGS])).client());
  expect(fresh.items.map((i) => i.title)).toEqual(["Anth fresh"]);
  const bad = `${UBER}/us/en/blog/uber-post-1/`;
  const failed = await a.fetch({ listing_url: UBER_LIST }, {}, new FakeWeb(uberRoutes(UBER_SLUGS, { [bad]: { status: 500 } })).client());
  expect(failed.items.map((i) => i.title)).not.toContain("Uber uber-post-1");
  expect(failed.state.seen).not.toContain(bad);
  const untitled = await a.fetch({ listing_url: `${ANTH}/engineering` }, {},
    new FakeWeb(anthRoutes(ANTH_SLUGS, { [`${ANTH}/research/post-1`]: "<html><body><p>no title here</p></body></html>" })).client());
  expect(untitled.items[0].title).toBe("Post 1");
  await expect(a.fetch({ listing_url: UBER_LIST }, { seen: [] }, new FakeWeb({ [UBER_LIST]: { status: 503 } }).client())).rejects.toThrow(FetchError);
  const slugs = Array.from({ length: MAX_FETCH_PER_RUN + 5 }, (_, i) => `n-${i}`);
  const capped = await a.fetch({ listing_url: UBER_LIST }, { seen: ["x"] }, new FakeWeb(uberRoutes(slugs)).client());
  expect(capped.items.length).toBe(MAX_FETCH_PER_RUN);
  expect(slugs.filter((s) => !(capped.state.seen as string[]).includes(`${UBER}/us/en/blog/${s}/`)).length).toBe(5);
});
