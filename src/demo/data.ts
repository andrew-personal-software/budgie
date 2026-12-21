import type { PostCard } from "@/core/cards";
import type { List } from "@/core/lists";
import { lengthLabel, type Media } from "@/core/length";
import type { PastIssue } from "@/core/newsletter";
import type { Issue, Post } from "@/core/posts";

/** The demo build (NEXT_PUBLIC_DEMO=1): sample posts, no database, no sign-in. Served at /budgie on the portfolio site. */
export const DEMO = process.env.NEXT_PUBLIC_DEMO === "1";

type Sample = { title: string; url: string; source: string; author: string | null; kind: "article" | "video"; words?: number; video?: [id: string, seconds: number] };

// Real posts, so the links work. Each day is one issue, today first.
const DAYS: Sample[][] = [
  [
    { title: "How to Do Great Work", url: "https://paulgraham.com/greatwork.html", source: "Paul Graham", author: "Paul Graham", kind: "article", words: 11800 },
    { title: "But what is a neural network?", url: "https://www.youtube.com/watch?v=aircAruvnKk", source: "3Blue1Brown", author: null, kind: "video", video: ["aircAruvnKk", 1140] },
    { title: "What happens when you press a key in your terminal?", url: "https://jvns.ca/blog/2022/07/20/pseudoterminals/", source: "Julia Evans", author: "Julia Evans", kind: "article", words: 2100 },
    { title: "Aggregation Theory", url: "https://stratechery.com/2015/aggregation-theory/", source: "Stratechery", author: "Ben Thompson", kind: "article", words: 4500 },
    { title: "The Bitter Lesson", url: "http://www.incompleteideas.net/IncIdeas/BitterLesson.html", source: "Incomplete Ideas", author: "Rich Sutton", kind: "article", words: 1100 },
    { title: "Choose Boring Technology", url: "https://mcfunley.com/choose-boring-technology", source: "Dan McKinley", author: "Dan McKinley", kind: "article", words: 1700 },
  ],
  [
    { title: "Let's build GPT: from scratch, in code, spelled out.", url: "https://www.youtube.com/watch?v=kCc8FmEb1nY", source: "Andrej Karpathy", author: null, kind: "video", video: ["kCc8FmEb1nY", 6980] },
    { title: "Prompt injection explained, with video, slides, and a transcript", url: "https://simonwillison.net/2023/May/2/prompt-injection-explained/", source: "Simon Willison", author: "Simon Willison", kind: "article", words: 3000 },
    { title: "Algorithms interviews: theory vs. practice", url: "https://danluu.com/algorithms-interviews/", source: "Dan Luu", author: "Dan Luu", kind: "article", words: 5600 },
    { title: "Is High Quality Software Worth the Cost?", url: "https://martinfowler.com/articles/is-quality-worth-cost.html", source: "Martin Fowler", author: "Martin Fowler", kind: "article", words: 3200 },
    { title: "The Grug Brained Developer", url: "https://grugbrain.dev/", source: "grugbrain.dev", author: null, kind: "article", words: 4600 },
  ],
  [
    { title: "\"Simple Made Easy\" - Rich Hickey (2011)", url: "https://www.youtube.com/watch?v=SxdOUGdseq4", source: "Strange Loop Conference", author: null, kind: "video", video: ["SxdOUGdseq4", 3660] },
    { title: "Things You Should Never Do, Part I", url: "https://www.joelonsoftware.com/2000/04/06/things-you-should-never-do-part-i/", source: "Joel on Software", author: "Joel Spolsky", kind: "article", words: 2600 },
    { title: "Write code that is easy to delete, not easy to extend", url: "https://programmingisterrible.com/post/139222674273/write-code-that-is-easy-to-delete-not-easy-to", source: "programming is terrible", author: "tef", kind: "article", words: 4200 },
    { title: "Falsehoods Programmers Believe About Names", url: "https://www.kalzumeus.com/2010/06/17/falsehoods-programmers-believe-about-names/", source: "Kalzumeus", author: "Patrick McKenzie", kind: "article", words: 1000 },
    { title: "Do Things that Don't Scale", url: "https://paulgraham.com/ds.html", source: "Paul Graham", author: "Paul Graham", kind: "article", words: 4500 },
    { title: "Teach Yourself Programming in Ten Years", url: "https://norvig.com/21-days.html", source: "Peter Norvig", author: "Peter Norvig", kind: "article", words: 2700 },
  ],
];

// Item ids: day * 100 + position. What the demo viewer starts with.
const START_LISTS: Record<number, List[]> = { 1: ["saved"], 200: ["queue"], 202: ["saved", "queue"], 103: ["saved"] };
const START_DONE = [104, 201, 203];

const isoDay = (daysAgo: number, now: Date) => new Date(now.getTime() - daysAgo * 86_400_000).toISOString().slice(0, 10);
const media = (s: Sample): Media =>
  s.video ? { video_id: s.video[0], duration_seconds: s.video[1], thumbnail_url: `https://i.ytimg.com/vi/${s.video[0]}/hqdefault.jpg` } : null;

function post(s: Sample, itemId: number): Post {
  const m = media(s);
  return {
    impressionId: itemId, itemId, href: s.url, emailHref: s.url, title: s.title, source: s.source,
    author: s.author === s.source ? null : s.author,
    length: lengthLabel({ kind: s.kind, word_count: s.words ?? 0, media: m }), thumbnailUrl: m?.thumbnail_url ?? null,
    imageUrl: m?.thumbnail_url ?? null, isTeaser: false, readerHref: null, readerEmailHref: null, tags: [],
  };
}

const posts = (day: number) => DAYS[day].map((s, i) => post(s, day * 100 + i + (day === 0 ? 1 : 0)));
const issue = (day: number, now: Date): PastIssue => ({ id: day + 1, issue_date: isoDay(day, now), status: "ok", error: null, postCount: DAYS[day].length });
const dayOf = (date: string, now: Date) => DAYS.findIndex((_, d) => isoDay(d, now) === date);

/** The landing page's data, as `IssuePage` loads it from the database. */
export function demoLanding(now = new Date()) {
  const today = posts(0);
  const lists = new Map(DAYS.flatMap((_, d) => posts(d)).map((p) => [p.itemId, START_LISTS[p.itemId] ?? []]));
  return {
    issue: issue(0, now) as Issue, posts: today, lists, done: new Set(START_DONE),
    queue: listed("queue", lists), firstPast: issue(1, now),
  };
}

/** The posts on `list`, as cards, given each item's lists. */
export function listed(list: List, lists: Map<number, List[]>): PostCard[] {
  return DAYS.flatMap((_, d) => posts(d))
    .filter((p) => lists.get(p.itemId)?.includes(list))
    .map((p) => ({
      itemId: p.itemId, url: p.href, title: p.title, source: p.source, author: p.author, originalHref: p.href,
      readerHref: null, imageUrl: p.imageUrl, lists: lists.get(p.itemId) ?? [], done: START_DONE.includes(p.itemId), tags: [],
    }));
}

/** `/api/days/<date>`'s answer for a past day, or null when the demo has no such day. */
export function demoDay(date: string, lists: Map<number, List[]>, now = new Date()) {
  const d = dayOf(date, now);
  if (d < 1) return null;
  const ps = posts(d);
  return {
    posts: ps, lists: Object.fromEntries(ps.map((p) => [p.itemId, lists.get(p.itemId) ?? []])),
    done: START_DONE.filter((id) => Math.floor(id / 100) === d), next: d + 1 < DAYS.length ? issue(d + 1, now) : null,
  };
}
