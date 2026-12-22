/** The demo build (NEXT_PUBLIC_DEMO=1): the real app on sample data (src/demo/db.ts), no sign-in. Served at /budgie on the portfolio site. */
export const DEMO = process.env.NEXT_PUBLIC_DEMO === "1";

/** Next's basePath. `<Link>`, `redirect()` and `<Form>` add it themselves; raw hrefs, `fetch()` and Location headers use `withBase`. */
export const BASE_PATH = DEMO ? "/budgie" : "";

/** An app path ("/api/lists") with the basePath in front. Other URLs come back as they are. */
export const withBase = (url: string) => (url.startsWith("/") && !url.startsWith("//") ? BASE_PATH + url : url);

/** The demo visitor's id, set by src/proxy.ts on their first request. Their changes live in other cookies (src/demo/visitor.ts). */
export const VISITOR_COOKIE = "budgie_demo_id";
