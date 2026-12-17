import { expect, test } from "vitest";
import { discoverSource } from "./base";
import { episodeFeed, FakeWeb, type Route } from "./fakeweb";
import { ListingAdapter } from "./listing";
import { APP_UA, PodcastAdapter, searchFeed } from "./podcast";

const FEED = "https://feeds.example.com/daily";
// Apple's real robots.txt says this; the API calls must still go through.
const APPLE_ROBOTS = { "https://itunes.apple.com/robots.txt": "User-agent: *\nDisallow: /search*\nDisallow: /*/lookup?\n" };

const lookup = (id: string) => `https://itunes.apple.com/lookup?id=${id}&entity=podcast`;
const search = (term: string) => `https://itunes.apple.com/search?${new URLSearchParams({ media: "podcast", entity: "podcast", limit: "10", term })}`;
const results = (...r: object[]) => JSON.stringify({ resultCount: r.length, results: r });
const show = (collectionName: string, artistName: string, feedUrl: string) => ({ collectionName, artistName, feedUrl });
const spotifyPage = (title: string, description: string) =>
  `<html><head><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"></head></html>`;
// Spotify sends its tags only to a UA that is not a browser's.
const spotifyRoute = (html: string): Route => (h) => (h.get("user-agent") === APP_UA ? html : "<html><head><title>Spotify – Web Player</title></head></html>");

const web = (routes: Record<string, Route>) => new FakeWeb({ ...APPLE_ROBOTS, ...routes });
const discover = (url: string, routes: Record<string, Route>) => new PodcastAdapter().discover(url, web(routes).client());

test("Apple Podcasts: the ID in the link looks up the feed", async () => {
  const cfg = await discover("https://podcasts.apple.com/us/podcast/the-daily/id1200361736?i=1000", {
    [lookup("1200361736")]: results(show("The Daily", "NYT", FEED)), [FEED]: episodeFeed });
  expect(cfg).toMatchObject({ adapter: "rss", config: { feed_url: FEED }, title: "The Daily", previewTitles: ["Ep 1"] });
});

test("Overcast: the link carries the Apple ID", async () => {
  const cfg = await discover("https://overcast.fm/itunes1200361736/the-daily", {
    [lookup("1200361736")]: results(show("The Daily", "NYT", FEED)), [FEED]: episodeFeed });
  expect(cfg?.config.feed_url).toBe(FEED);
});

test("Spotify: the page's show name and author find the show in Apple's directory, despite its robots.txt", async () => {
  const url = "https://open.spotify.com/show/3IM0lmZxpFAY7CwMuv9H4g?si=abc";
  const cfg = await discover(url, {
    [url]: spotifyRoute(spotifyPage("The Daily", "Podcast · The New York Times · This is what the news should sound like.")),
    [search("The Daily")]: results(
      show("The Daily Show", "Comedy Central", "https://feeds.example.com/show"),
      show("The Daily", "Some Other Daily", "https://feeds.example.com/other"),
      show("The Daily", "The New York Times", FEED),
    ),
    [FEED]: episodeFeed,
  });
  expect(cfg?.config.feed_url).toBe(FEED);
});

test("searchFeed: only an exact title matches; without an author the first one wins", async () => {
  const w = web({
    [search("Daily")]: results(show("The Daily", "NYT", FEED)),
    [search("The Daily")]: results(show("the daily.", "A", "https://a.example.com"), show("The Daily", "B", FEED)),
  });
  expect(await searchFeed("Daily", null, w.client())).toBeNull();
  expect(await searchFeed("The Daily", null, w.client())).toBe("https://a.example.com");
});

test("a podcast app link with no public feed stops discovery: the app's page is never scraped", async () => {
  const url = "https://open.spotify.com/show/exclusive1";
  const w = web({
    [url]: spotifyRoute(spotifyPage("Only On Spotify", "Podcast · Spotify Studios · An exclusive.")),
    [search("Only On Spotify")]: results(),
  });
  expect(await discoverSource(url, w.client(), [new PodcastAdapter(), new ListingAdapter()])).toBeNull();
  expect(w.urls().filter((u) => u === url)).toHaveLength(1); // the Spotify finder's fetch only
});

test("a failed lookup is no feed, not a crash", async () => {
  const url = "https://open.spotify.com/show/x";
  expect(await discover(url, { [url]: spotifyRoute(spotifyPage("X", "Podcast · Y · Z")), [search("X")]: { status: 503 } })).toBeNull();
});

test("other links are not podcast links", async () => {
  const a = new PodcastAdapter();
  for (const url of ["https://blog.example.com/feed", "https://open.spotify.com/episode/x", "https://podcasts.apple.com/us/browse", "https://overcast.fm/+abc", "not a url"]) {
    expect(a.owns(url), url).toBe(false);
    expect(await a.discover(url, new FakeWeb().client()), url).toBeNull();
  }
});
