<!-- Local run on 2026-12-10: 71 recent post URLs from the feeds in sources.yaml (67 loaded). Each page is fetched once; trafilatura (Python) and Readability + metadata (TypeScript) extract the same HTML. Run on the box against real items with: node dist/jobs.js parity --limit 200 -->

Notes on the misses:

- builders.ramp.com: the page needs JavaScript; both extractors get almost no text (9 vs 0 words). Ramp's feed carries the full text, so ingest does not use the page.
- blog.fsck.com: Python reads the tag list ("Ai · Games") as the author. TypeScript finds no author. TypeScript is right here.
- chinatalk.media: TypeScript takes the publication ("ChinaTalk") from JSON-LD; Python finds the writer.

# Extraction parity (67 pages)

| field | agree | rate |
|---|---|---|
| title | 67/67 | 100% |
| author | 62/67 | 93% |
| date | 67/67 | 100% |
| words | 63/67 | 94% |

## Worst 9

| url | differs | Python | TypeScript |
|---|---|---|---|
| https://builders.ramp.com/post/browser-automation-as-a-code-optimization-problem | words | Browser Automation as a Code Optimization Problem / Arun Patro; Jalen Xing; Junho Choi / 2026-12-07 / 9w | Browser Automation as a Code Optimization Problem / Arun Patro; Jalen Xing; Junho Choi / 2026-12-07 / 0w |
| https://builders.ramp.com/post/building-llm-judges-to-judge-llms | words | Building LLM Judges to Judge LLMs / Sachet Bangia; Shaiyon Hariri / 2026-11-17 / 9w | Building LLM Judges to Judge LLMs / Sachet Bangia; Shaiyon Hariri / 2026-11-17 / 0w |
| https://builders.ramp.com/post/credit-analysis-using-semantics | words | Agentic Credit Analysis / Blake Williams; Rohan Goel; Jake Pappo; Avery Geller; Mueed Rehman / 2026-10-22 / 9w | Agentic Credit Analysis / Blake Williams; Rohan Goel; Jake Pappo; Avery Geller; Mueed Rehman / 2026-10-22 / 0w |
| https://builders.ramp.com/post/building-laminar | words | Building Laminar: Ramp's Managed Agents Platform / Sam Kronick / 2026-10-20 / 9w | Building Laminar: Ramp's Managed Agents Platform / Sam Kronick / 2026-10-20 / 0w |
| https://blog.fsck.com/2026/12/09/model-capabilities/ | author | So which model should I use for what? / Ai · Agents · Llms · Models · Providers / 2026-12-09 / 814w | So which model should I use for what? / — / 2026-12-09 / 806w |
| https://blog.fsck.com/2026/12/04/edition/ | author | Edition - A new feed reader / Rss · Atom · Feeds / 2026-12-04 / 379w | Edition - A new feed reader / — / 2026-12-04 / 373w |
| https://blog.fsck.com/2026/11/17/toolsmith/ | author | The Toolsmith / Ai · Agents · Code · Plugins · Toolsmith / 2026-11-17 / 629w | The Toolsmith / — / 2026-11-17 / 627w |
| https://blog.fsck.com/2026/10/11/picks-and-shovels/ | author | Picks and Shovels / Ai · Games / 2026-10-11 / 282w | Picks and Shovels / — / 2026-10-11 / 279w |
| https://www.chinatalk.media/p/the-rare-earths-industry-has-a-grifter | author | The Rare Earths Industry Has a Grifter Problem / Jordan Schneider / 2026-12-09 / 3019w | The Rare Earths Industry Has a Grifter Problem / ChinaTalk / 2026-12-09 / 3089w |
