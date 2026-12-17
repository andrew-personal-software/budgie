import { expect, test } from "vitest";
import { FIRST_RUN_LIMIT } from "./base";
import { wordCount } from "./extract";
import { FakeWeb, fixture, redirect, rss } from "./fakeweb";
import { parseClock, RssAdapter } from "./rss";

const entries = (n: number) =>
  Array.from({ length: n }, (_, k) => {
    const i = k + 1; // entry i is published on day i, so higher i is newer
    return { id: `e${i}`, title: `Entry ${i}`, link: `https://gen.example.com/p/${i}`, date: `Thu, ${String(i).padStart(2, "0")} Oct 2026 10:00:00 GMT`, body: "word ".repeat(250) };
  });

test("discover: the URL is a feed", async () => {
  const url = "https://blog.example.com/rss.xml";
  const cfg = await new RssAdapter().discover(url, new FakeWeb({ [url]: fixture("rss_full.xml") }).client());
  expect(cfg).toMatchObject({ config: { feed_url: url }, configKey: `rss:${url}`, adapter: "rss", title: "Example Engineering",
    previewTitles: ["Full Post 1", "Full Post 2", "Full Post 3"] });
});

test("discover: link alternate, Substack, Medium, common paths, empty feeds", async () => {
  const a = new RssAdapter();
  let web = new FakeWeb({ "https://blog.example.com/": fixture("blog_home.html"), "https://blog.example.com/feed.xml": fixture("rss_full.xml") });
  expect((await a.discover("https://blog.example.com/", web.client()))?.config.feed_url).toBe("https://blog.example.com/feed.xml");
  web = new FakeWeb({
    "https://pragmaticengineer.substack.com/feed": redirect("https://newsletter.pragmaticengineer.com/feed"),
    "https://newsletter.pragmaticengineer.com/feed": fixture("rss_full.xml"),
  });
  expect((await a.discover("https://substack.com/@pragmaticengineer", web.client()))?.config.feed_url).toBe("https://newsletter.pragmaticengineer.com/feed");
  web = new FakeWeb({ "https://medium.com/feed/pinterest-engineering": fixture("rss_full.xml") });
  expect((await a.discover("https://medium.com/pinterest-engineering", web.client()))?.config.feed_url).toBe("https://medium.com/feed/pinterest-engineering");
  web = new FakeWeb({ "https://site.com/blog/a-post": "<html><body><p>No links here.</p></body></html>", "https://site.com/feed": fixture("rss_full.xml") });
  expect((await a.discover("https://site.com/blog/a-post", web.client()))?.config.feed_url).toBe("https://site.com/feed");
  web = new FakeWeb({ "https://www.engineering.fyi/feed.xml": fixture("empty_feed.xml") });
  expect(await a.discover("https://www.engineering.fyi/feed.xml", web.client())).toBeNull();
});

test("fetch: the first run keeps the newest 5", async () => {
  const url = "https://gen.example.com/feed";
  const result = await new RssAdapter().fetch({ feed_url: url }, {}, new FakeWeb({ [url]: rss(entries(8)) }).client());
  expect(result.items.length).toBe(FIRST_RUN_LIMIT);
  expect(result.items.map((i) => i.title).sort()).toEqual([4, 5, 6, 7, 8].map((i) => `Entry ${i}`));
  expect((result.state.seen as string[]).length).toBe(8);
});

test("fetch: skips seen entries, sends the ETag, and handles 304", async () => {
  const url = "https://gen.example.com/feed";
  const web = new FakeWeb({ [url]: { status: 200, body: rss(entries(3)), headers: { ETag: '"v1"' } } });
  const a = new RssAdapter();
  const client = web.client();
  const first = await a.fetch({ feed_url: url }, {}, client);
  expect((await a.fetch({ feed_url: url }, first.state, client)).items).toEqual([]);
  expect(web.requests.at(-1)!.headers.get("if-none-match")).toBe('"v1"');
  const r304 = await a.fetch({ feed_url: url }, { etag: '"v1"', modified: null, seen: ["e1"] }, new FakeWeb({ [url]: { status: 304 } }).client());
  expect(r304).toEqual({ items: [], state: { etag: '"v1"', modified: null, seen: ["e1"] } });
});

test("fetch: full text from the feed, or the page for a short summary", async () => {
  const url = "https://blog.example.com/feed.xml";
  const web = new FakeWeb({ [url]: fixture("rss_full.xml") });
  const full = await new RssAdapter().fetch({ feed_url: url }, {}, web.client());
  expect(web.urls()).toEqual([url]);
  expect(full.items.length).toBeGreaterThan(0);
  expect(full.items.every((i) => wordCount(i.text) >= 200)).toBe(true);
  expect(full.items[0].author).toBe("Jane Doe");
  expect(full.items[0].publishedAt).toBeInstanceOf(Date);

  const feed = "https://summary.example.com/feed";
  const page = "https://summary.example.com/posts/article";
  const web2 = new FakeWeb({ [feed]: fixture("rss_summary.xml"), [page]: fixture("article.html") });
  const [item] = (await new RssAdapter().fetch({ feed_url: feed }, {}, web2.client())).items;
  expect(web2.urls()).toContain(page);
  expect(item.text).toContain("Distributed systems fail");
  expect(item.canonicalLink).toBe("https://summary.example.com/posts/how-we-scaled");
  expect(item.author).toBe("Ada Lovelace");
});

test("fetch: Substack paid previews are teasers", async () => {
  const url = "https://gen.example.com/feed";
  const [paid, free] = entries(2);
  paid.body = `<![CDATA[<p>${"word ".repeat(250)}</p><p><a href="${paid.link}"> Read more </a></p>]]>`;
  free.body = `<![CDATA[<p>${"word ".repeat(250)}</p><p><a href="https://elsewhere.com/">Read more</a></p>]]>`;
  const web = new FakeWeb({ [url]: rss([paid, free]) });
  const result = await new RssAdapter().fetch({ feed_url: url }, {}, web.client());
  expect(web.urls()).toEqual([url]);
  expect(Object.fromEntries(result.items.map((i) => [i.title, i.isTeaser]))).toEqual({ "Entry 1": true, "Entry 2": false });
});

test("fetch: html from a full-text feed or the extracted page; a summary is never the reader copy", async () => {
  const url = "https://gen.example.com/feed";
  const [long, short] = entries(2);
  long.body = `<![CDATA[<p>${"word ".repeat(250)}</p>]]>`;
  short.body = `<![CDATA[<p>${"summary ".repeat(150)}</p>]]>`; // past the reader minimum, under the full-text one
  const [, , junk] = entries(3);
  junk.body = short.body;
  const web = new FakeWeb({ [url]: rss([long, short, junk]), [junk.link]: "<html><body><nav>Home</nav></body></html>" });
  const got = Object.fromEntries((await new RssAdapter().fetch({ feed_url: url }, {}, web.client())).items.map((i) => [i.title, i.html]));
  expect(got["Entry 1"]).toBe(`<p>${"word ".repeat(250)}</p>`);
  expect(got["Entry 2"]).toBeNull(); // the page 404s
  expect(got["Entry 3"]).toBeNull(); // the page has no article

  const feed = "https://summary.example.com/feed";
  const web2 = new FakeWeb({ [feed]: fixture("rss_summary.xml"), "https://summary.example.com/posts/article": fixture("article.html") });
  const [item] = (await new RssAdapter().fetch({ feed_url: feed }, {}, web2.client())).items;
  expect(item.html).toContain("Distributed systems fail");
  expect(item.html).toContain("<p>");
});

test("fetch: a full-text entry with dropped blocks takes the page's article, else keeps the feed's", async () => {
  const url = "https://gen.example.com/feed";
  const [holed, holedGone] = entries(2);
  holed.body = holedGone.body = `<![CDATA[<p>${"word ".repeat(250)}</p><!-- unsupported block: image --><p>after</p>]]>`;
  const page = `<html><body><article><h1>Entry 1</h1>${`<p>${"page words here ".repeat(40)}</p>`.repeat(4)}<figure><img src="/diagram.png"></figure></article></body></html>`;
  const web = new FakeWeb({ [url]: rss([holed, holedGone]), [holed.link]: page, [holedGone.link]: { status: 404 } });
  const got = Object.fromEntries((await new RssAdapter().fetch({ feed_url: url }, {}, web.client())).items.map((i) => [i.title, i]));
  expect(got["Entry 1"].html).toContain('src="/diagram.png"');
  expect(got["Entry 1"].text).toContain("word word"); // the feed's text still counts
  expect(got["Entry 2"].html).toContain("unsupported block");
  expect(got["Entry 2"].htmlReason).toBeUndefined();
});

test("fetch: why a summary entry has no reader HTML", async () => {
  const url = "https://gen.example.com/feed";
  const [gone, junk] = entries(2);
  gone.body = junk.body = "<![CDATA[<p>a short summary</p>]]>";
  const web = new FakeWeb({ [url]: rss([gone, junk]), [gone.link]: { status: 404 }, [junk.link]: "<html><body><nav>Home</nav></body></html>" });
  const got = Object.fromEntries((await new RssAdapter().fetch({ feed_url: url }, {}, web.client())).items.map((i) => [i.title, i.htmlReason]));
  expect(got).toEqual({ "Entry 1": "HTTP 404", "Entry 2": "no article found" });
});

test("fetch: the feed's own logo is the source icon, kept across a 304", async () => {
  const url = "https://gen.example.com/feed";
  const withImage = (image: string) => rss(entries(1)).replace("<channel>", `<channel>${image}`);
  const a = new RssAdapter();
  const got = await a.fetch({ feed_url: url }, {}, new FakeWeb({ [url]: withImage("<image><url>/logo.png</url><width>144</width></image>") }).client());
  expect(got.icon).toBe("https://gen.example.com/logo.png");
  const r304 = await a.fetch({ feed_url: url }, got.state, new FakeWeb({ [url]: { status: 304 } }).client());
  expect(r304.icon).toBe("https://gen.example.com/logo.png");
  // A declared small logo (WordPress's 32px site icon) is no better than a favicon.
  const small = await a.fetch({ feed_url: url }, {}, new FakeWeb({ [url]: withImage("<image><url>https://gen.example.com/i-32x32.png</url><width>32</width></image>") }).client());
  expect(small.icon).toBeUndefined();
  const none = await a.fetch({ feed_url: url }, {}, new FakeWeb({ [url]: rss(entries(1)) }).client());
  expect(none.icon).toBeUndefined();
});

test("fetch: an Atom feed's logo, then icon", async () => {
  const url = "https://gen.example.com/atom";
  const atom = (head: string) => `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>G</title>${head}
    <entry><id>a1</id><title>A</title><link href="https://gen.example.com/a1"/><content>${"word ".repeat(250)}</content></entry></feed>`;
  const a = new RssAdapter();
  expect((await a.fetch({ feed_url: url }, {}, new FakeWeb({ [url]: atom("<icon>/i.png</icon><logo>/l.png</logo>") }).client())).icon).toBe("https://gen.example.com/l.png");
  expect((await a.fetch({ feed_url: url }, {}, new FakeWeb({ [url]: atom("<icon>/i.png</icon>") }).client())).icon).toBe("https://gen.example.com/i.png");
});

test("fetch: Medium's shared feed logo is not a source icon", async () => {
  const url = "https://gen.example.com/feed";
  const feed = rss(entries(1)).replace("<channel>", "<channel><image><url>https://cdn-images-1.medium.com/proxy/1*TGH72Nnw24QL3iV9IOm4VA.png</url></image>");
  expect((await new RssAdapter().fetch({ feed_url: url }, {}, new FakeWeb({ [url]: feed }).client())).icon).toBeUndefined();
});

test("parseClock", () => {
  expect(parseClock("1:02:03")).toBe(3723);
  expect(parseClock("62:03")).toBe(3723);
  expect(parseClock("3723")).toBe(3723);
  expect(parseClock(" 45:00.6 ")).toBe(2701);
  expect(parseClock("")).toBeNull();
  expect(parseClock("0")).toBeNull();
  expect(parseClock("an hour")).toBeNull();
});

const podcastFeed = `<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel>
<title>Gen Cast</title><link>https://cast.example.com/</link><itunes:image href="https://cast.example.com/show.jpg"/>
<item><title>Episode 2</title><link>https://cast.example.com/2</link><guid>ep2</guid><pubDate>Thu, 02 Oct 2026 10:00:00 GMT</pubDate>
  <description><![CDATA[<p>Show notes for two.</p>]]></description><itunes:duration>1:02:03</itunes:duration>
  <itunes:image href="/art/2.jpg"/><enclosure url="https://cdn.example.com/2.mp3" length="1" type="audio/mpeg"/></item>
<item><title>Episode 1</title><guid>ep1</guid><pubDate>Wed, 01 Oct 2026 10:00:00 GMT</pubDate>
  <itunes:summary>Notes for one.</itunes:summary><enclosure url="https://cdn.example.com/1.m4a?x=1" length="1"/></item>
<item><title>Video Episode</title><link>https://cast.example.com/v</link><guid>v</guid><pubDate>Wed, 01 Oct 2026 09:00:00 GMT</pubDate>
  <description>short</description><enclosure url="https://cdn.example.com/v.mp4" type="video/mp4"/></item>
</channel></rss>`;

test("fetch: podcast episodes keep their audio and open on their own page", async () => {
  const url = "https://cast.example.com/feed";
  const web = new FakeWeb({ [url]: podcastFeed });
  const { items, icon } = await new RssAdapter().fetch({ feed_url: url }, {}, web.client());
  expect(icon).toBe("https://cast.example.com/show.jpg");
  const [two, one, video] = items;
  expect(two).toMatchObject({ url: "https://cast.example.com/2", kind: "podcast", html: null, text: "Show notes for two.",
    media: { audio_url: "https://cdn.example.com/2.mp3", duration_seconds: 3723 }, image: "https://cast.example.com/art/2.jpg" });
  // No episode page and no enclosure type: the audio file is the link.
  expect(one).toMatchObject({ url: "https://cdn.example.com/1.m4a?x=1", kind: "podcast", text: "Notes for one.",
    media: { audio_url: "https://cdn.example.com/1.m4a?x=1", duration_seconds: null }, image: null });
  // A video enclosure is not a podcast episode: the entry stays a post.
  expect(video.kind).toBeUndefined();
  // Episodes never fetch their page.
  expect(web.urls()).not.toContain("https://cast.example.com/2");
});
