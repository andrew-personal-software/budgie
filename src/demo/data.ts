import { addDays, goLiveAt, lastLiveDate } from "@/core/clock";
import type { List } from "@/core/lists";

// The demo's sample data: real posts, so their links work, from made-up subscriptions. Days count back from the live issue.

type Source = { title: string; url: string; domain: string; adapter: string; addedDaysAgo: number; removedDaysAgo?: number };
type Sample = {
  source: number; title: string; url: string; author?: string; words?: number; video?: [id: string, seconds: number];
  /** Searchable text, standing in for the post's body. */
  text: string;
  /** In the issue this many days back; absent for a post only on its source's page. */
  issue?: number;
  /** The owner opened it this many days back. */
  read?: number;
  saved?: number;
  queued?: number;
};

const SOURCES: Source[] = [
  { title: "Paul Graham", url: "https://paulgraham.com", domain: "paulgraham.com", adapter: "listing", addedDaysAgo: 90 },
  { title: "3Blue1Brown", url: "https://www.youtube.com/@3blue1brown", domain: "youtube.com", adapter: "youtube", addedDaysAgo: 80 },
  { title: "Julia Evans", url: "https://jvns.ca", domain: "jvns.ca", adapter: "rss", addedDaysAgo: 75 },
  { title: "Stratechery", url: "https://stratechery.com", domain: "stratechery.com", adapter: "rss", addedDaysAgo: 70 },
  { title: "Incomplete Ideas", url: "http://www.incompleteideas.net", domain: "incompleteideas.net", adapter: "listing", addedDaysAgo: 65 },
  { title: "Dan McKinley", url: "https://mcfunley.com", domain: "mcfunley.com", adapter: "rss", addedDaysAgo: 60 },
  { title: "Andrej Karpathy", url: "https://www.youtube.com/@AndrejKarpathy", domain: "youtube.com", adapter: "youtube", addedDaysAgo: 55 },
  { title: "Simon Willison", url: "https://simonwillison.net", domain: "simonwillison.net", adapter: "rss", addedDaysAgo: 50 },
  { title: "Dan Luu", url: "https://danluu.com", domain: "danluu.com", adapter: "rss", addedDaysAgo: 45 },
  { title: "Martin Fowler", url: "https://martinfowler.com", domain: "martinfowler.com", adapter: "rss", addedDaysAgo: 40 },
  { title: "grugbrain.dev", url: "https://grugbrain.dev", domain: "grugbrain.dev", adapter: "sitemap", addedDaysAgo: 2 },
  { title: "Strange Loop Conference", url: "https://www.youtube.com/@StrangeLoopConf", domain: "youtube.com", adapter: "youtube", addedDaysAgo: 35 },
  { title: "Joel on Software", url: "https://www.joelonsoftware.com", domain: "joelonsoftware.com", adapter: "rss", addedDaysAgo: 30 },
  { title: "programming is terrible", url: "https://programmingisterrible.com", domain: "programmingisterrible.com", adapter: "rss", addedDaysAgo: 25 },
  { title: "Kalzumeus", url: "https://www.kalzumeus.com", domain: "kalzumeus.com", adapter: "rss", addedDaysAgo: 5 },
  { title: "Peter Norvig", url: "https://norvig.com", domain: "norvig.com", adapter: "listing", addedDaysAgo: 20 },
  { title: "Coding Horror", url: "https://blog.codinghorror.com", domain: "blog.codinghorror.com", adapter: "rss", addedDaysAgo: 40, removedDaysAgo: 1 },
];

// Source numbers are SOURCES positions + 1.
const SAMPLES: Sample[] = [
  { source: 1, title: "How to Do Great Work", url: "https://paulgraham.com/greatwork.html", words: 11800, issue: 0, saved: 0,
    text: "Curiosity, delight and the desire to do something impressive. Choose a field, learn enough to reach the frontier, then notice the gaps." },
  { source: 2, title: "But what is a neural network?", url: "https://www.youtube.com/watch?v=aircAruvnKk", video: ["aircAruvnKk", 1140], issue: 0,
    text: "Neurons, layers, weights and biases, shown on a network that reads handwritten digits." },
  { source: 3, title: "What happens when you press a key in your terminal?", url: "https://jvns.ca/blog/2022/07/20/pseudoterminals/", words: 2100, issue: 0, read: 0,
    text: "Pseudoterminals, the line discipline, and how a keypress travels from the terminal emulator to the shell." },
  { source: 4, title: "Aggregation Theory", url: "https://stratechery.com/2015/aggregation-theory/", author: "Ben Thompson", words: 4500, issue: 0,
    text: "The internet made distribution free, so the companies that own the user relationship win, and suppliers commoditize." },
  { source: 5, title: "The Bitter Lesson", url: "http://www.incompleteideas.net/IncIdeas/BitterLesson.html", author: "Rich Sutton", words: 1100, issue: 0,
    text: "General methods that use computation, search and learning, beat methods built on human knowledge in the long run." },
  { source: 6, title: "Choose Boring Technology", url: "https://mcfunley.com/choose-boring-technology", words: 1700, issue: 0, read: 0,
    text: "Every company gets about three innovation tokens. Spend them on what matters and use well known tools for the rest." },

  { source: 7, title: "Let's build GPT: from scratch, in code, spelled out.", url: "https://www.youtube.com/watch?v=kCc8FmEb1nY", video: ["kCc8FmEb1nY", 6980], issue: 1, read: 1,
    text: "A transformer language model written step by step in Python: tokens, self-attention, training on Shakespeare." },
  { source: 8, title: "Prompt injection explained, with video, slides, and a transcript", url: "https://simonwillison.net/2023/May/2/prompt-injection-explained/", words: 3000, issue: 1, queued: 1,
    text: "Why untrusted text mixed into an LLM prompt can take over the model's instructions, and why there is no easy fix." },
  { source: 9, title: "Algorithms interviews: theory vs. practice", url: "https://danluu.com/algorithms-interviews/", words: 5600, issue: 1, saved: 1,
    text: "Interviews ask for algorithms that real codebases rarely use well, while simple performance bugs go unfixed in production." },
  { source: 10, title: "Is High Quality Software Worth the Cost?", url: "https://martinfowler.com/articles/is-quality-worth-cost.html", words: 3200, issue: 1,
    text: "Internal quality makes software cheaper to change. Cruft slows every new feature, so quality pays back in weeks." },
  { source: 11, title: "The Grug Brained Developer", url: "https://grugbrain.dev/", words: 4600, issue: 1, read: 1,
    text: "Complexity very, very bad. Grug says no, writes simple code, and is wary of abstraction and too many layers." },
  { source: 1, title: "Beating the Averages", url: "https://paulgraham.com/avg.html", words: 5300, issue: 1, read: 1,
    text: "Viaweb wrote its software in Lisp. The blub paradox: a programmer can't see why a more powerful language is better." },

  { source: 12, title: "\"Simple Made Easy\" - Rich Hickey (2011)", url: "https://www.youtube.com/watch?v=SxdOUGdseq4", video: ["SxdOUGdseq4", 3660], issue: 2, queued: 2,
    text: "Simple means not interleaved; easy means near at hand. Choose simple constructs over complecting ones." },
  { source: 13, title: "Things You Should Never Do, Part I", url: "https://www.joelonsoftware.com/2000/04/06/things-you-should-never-do-part-i/", author: "Joel Spolsky", words: 2600, issue: 2, saved: 2,
    text: "Rewriting code from scratch throws away years of bug fixes. Netscape's rewrite is the warning." },
  { source: 14, title: "Write code that is easy to delete, not easy to extend", url: "https://programmingisterrible.com/post/139222674273/write-code-that-is-easy-to-delete-not-easy-to", author: "tef", words: 4200, issue: 2,
    text: "Every line is a cost. Layer code so that the parts most likely to change are cheap to throw away." },
  { source: 15, title: "Falsehoods Programmers Believe About Names", url: "https://www.kalzumeus.com/2010/06/17/falsehoods-programmers-believe-about-names/", author: "Patrick McKenzie", words: 1000, issue: 2, read: 2,
    text: "People do not have exactly one full name, names change, and no format check will match every real name." },
  { source: 1, title: "Do Things that Don't Scale", url: "https://paulgraham.com/ds.html", words: 4500, issue: 2, read: 2,
    text: "Startups take off because the founders recruit users by hand and give them an insanely great experience." },
  { source: 16, title: "Teach Yourself Programming in Ten Years", url: "https://norvig.com/21-days.html", words: 2700, issue: 2,
    text: "Expertise takes about ten years of deliberate practice. Books that promise it in 21 days can't deliver." },

  { source: 2, title: "Gradient descent, how neural networks learn", url: "https://www.youtube.com/watch?v=IHZwWFHWa-w", video: ["IHZwWFHWa-w", 1260], issue: 3,
    text: "A cost function over thousands of weights, and walking downhill on it to train the digit network." },
  { source: 9, title: "Computer latency: 1977-2017", url: "https://danluu.com/input-lag/", words: 2400, issue: 3, read: 3,
    text: "Measured keypress to screen latency on old and new computers. An Apple 2e beats most modern machines." },
  { source: 10, title: "Microservices", url: "https://martinfowler.com/articles/microservices.html", author: "James Lewis", words: 6500, issue: 3, queued: 3,
    text: "An architecture of small services around business capabilities, each deployed on its own, with smart endpoints and dumb pipes." },
  { source: 13, title: "The Law of Leaky Abstractions", url: "https://www.joelonsoftware.com/2002/11/11/the-law-of-leaky-abstractions/", author: "Joel Spolsky", words: 1900, issue: 3, saved: 3,
    text: "All non-trivial abstractions leak, so you still need to know what TCP, SQL and string libraries do underneath." },
  { source: 15, title: "Salary Negotiation: Make More Money, Be More Valued", url: "https://www.kalzumeus.com/2012/01/23/salary-negotiation/", author: "Patrick McKenzie", words: 13000, issue: 3,
    text: "Never give the first number, negotiate after the offer, and talk about the value you bring to the company." },
  { source: 8, title: "Prompt injection attacks against GPT-3", url: "https://simonwillison.net/2022/Sep/12/prompt-injection/", words: 1200, issue: 3, read: 3,
    text: "Ignore the previous directions: user input concatenated into a prompt can override the developer's instructions." },

  { source: 7, title: "[1hr Talk] Intro to Large Language Models", url: "https://www.youtube.com/watch?v=zjkBMFhNj_g", video: ["zjkBMFhNj_g", 3590], issue: 4,
    text: "What a large language model is, how pretraining and fine tuning work, and the security problems they bring." },
  { source: 1, title: "Maker's Schedule, Manager's Schedule", url: "https://paulgraham.com/makersschedule.html", words: 1300, issue: 4, read: 4,
    text: "Managers work in one hour slots; makers need half days. One meeting can wreck a maker's afternoon." },
  { source: 16, title: "How to Write a Spelling Corrector", url: "https://norvig.com/spell-correct.html", words: 3500, issue: 4, saved: 4,
    text: "A probabilistic spelling corrector in about 20 lines of Python, using edit distance and word counts." },
  { source: 4, title: "Defining Aggregators", url: "https://stratechery.com/2017/defining-aggregators/", author: "Ben Thompson", words: 4400, issue: 4,
    text: "Aggregators have a direct relationship with users, zero marginal costs for serving them, and demand driven network effects." },
  { source: 13, title: "The Joel Test: 12 Steps to Better Code", url: "https://www.joelonsoftware.com/2000/08/09/the-joel-test-12-steps-to-better-code/", author: "Joel Spolsky", words: 3000, issue: 4, read: 4,
    text: "Source control, one step builds, daily builds, a bug database: twelve yes or no questions about a software team." },
  { source: 9, title: "How web bloat impacts users with slow connections", url: "https://danluu.com/web-bloat/", words: 4000, issue: 4,
    text: "Heavy pages that load fine on fast links take minutes on slow ones. Page weight measured across popular sites." },

  { source: 1, title: "How to Get Startup Ideas", url: "https://paulgraham.com/startupideas.html", words: 9000,
    text: "The best startup ideas come from noticing problems in your own life. Live in the future, then build what's missing." },
  { source: 10, title: "Technical Debt", url: "https://martinfowler.com/bliki/TechnicalDebt.html", words: 1500,
    text: "Cruft in a codebase is debt: the extra effort to add features is the interest, and refactoring pays down the principal." },
  { source: 1, title: "How to Make Wealth", url: "https://paulgraham.com/wealth.html", words: 9500,
    text: "Wealth is what people want. A startup compresses a working life into a few years of very hard work." },
];

export const DEMO_USER = "demo";
const H = 3600_000;

/** The sample data as rows for each table, dated so that `now` sees a live issue and fresh sources. Item ids are SAMPLES positions + 1. */
export function demoRows(now: Date) {
  const live = lastLiveDate(now);
  const dayAt = (daysAgo: number, hours: number) => new Date(Math.min(goLiveAt(addDays(live, -daysAgo)).getTime() + hours * H, now.getTime() - 60_000));
  const sources = SOURCES.map((s, i) => ({
    id: i + 1, adapter: s.adapter, input_url: s.url, config_key: s.url, title: s.title, site_domain: s.domain,
    status: s.removedDaysAgo === undefined ? "active" : "unsubscribed",
    created_at: dayAt(s.addedDaysAgo, 2), unsubscribed_at: s.removedDaysAgo === undefined ? null : dayAt(s.removedDaysAgo, 5),
    last_fetched_at: now, last_success_at: now, icon_url: null,
  }));
  const seen = (s: Sample, i: number) => (s.issue === undefined ? dayAt(10 + i, -12) : dayAt(s.issue, -14 - i % 6));
  const items = SAMPLES.map((s, i) => ({
    id: i + 1, source_id: s.source, canonical_url: s.url, url: s.url, title: s.title, author: s.author ?? null, site_domain: new URL(s.url).hostname.replace(/^www\./, ""),
    published_at: seen(s, i), first_seen_at: seen(s, i), text: s.text, word_count: s.words ?? 0, kind: s.video ? "video" : "article",
    media: s.video ? { video_id: s.video[0], duration_seconds: s.video[1], thumbnail_url: `https://i.ytimg.com/vi/${s.video[0]}/hqdefault.jpg` } : null,
  }));
  const days = [...new Set(SAMPLES.flatMap((s) => (s.issue === undefined ? [] : [s.issue])))].sort();
  const issues = days.map((d) => ({ id: d + 1, issue_date: addDays(live, -d), built_at: dayAt(d, -1), status: "ok", ranker_version: "demo" }));
  const impressions = SAMPLES.flatMap((s, i) => (s.issue === undefined ? [] : [{ id: i + 1, issue_id: s.issue + 1, item_id: i + 1, source_id: s.source }]))
    .map((m, slot, all) => ({ ...m, slot: all.slice(0, slot).filter((x) => x.issue_id === m.issue_id).length, score: 1 - slot / 100 }));
  const clicks = SAMPLES.flatMap((s, i) => (s.read === undefined ? [] : [{ type: "click", item_id: i + 1, created_at: dayAt(s.read, 2 + i % 9) }]));
  const lists = SAMPLES.flatMap((s, i) => ([["saved", s.saved], ["queue", s.queued]] as const)
    .flatMap(([list, d]) => (d === undefined ? [] : [{ username: DEMO_USER, list: list as List, item_id: i + 1, added_at: dayAt(d, 3 + i % 7) }])));
  const sourceEvents = sources.flatMap((s) => [
    { source_id: s.id, type: "added", at: s.created_at },
    ...(s.unsubscribed_at ? [{ source_id: s.id, type: "removed", at: s.unsubscribed_at }] : []),
  ]);
  return { sources, items, issues, impressions, clicks, lists, sourceEvents };
}
