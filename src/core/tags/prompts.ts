// The two prompts from the 2026-12-17 test: llm_tags.py (`open` mode) and alias_tags.py. Every request turns off
// Gemma 4's thinking (it uses up max_tokens), uses temperature 0, and forces valid JSON with a json_schema.

const GUIDE = `You tag tech blog posts for a recommender system. Tags group similar posts, so prefer broad,
reusable topics (e.g. "ai safety", "payments", "databases", "observability", "machine learning infra")
over details only this post has. Lowercase, 1-3 words, no company or product names unless the post is
mainly about that company's product (e.g. "tailscale" for a Tailscale release note).`;

export const POST_CHARS = 6000;

const request = (system: string, user: string, maxTokens: number, name: string, schema: object) => ({
  messages: [{ role: "system", content: system }, { role: "user", content: user }],
  temperature: 0,
  max_tokens: maxTokens,
  chat_template_kwargs: { enable_thinking: false },
  response_format: { type: "json_schema", json_schema: { name, schema } },
});

/** Stage 1: 2-5 free tags in the model's own words. */
export function freeTagsRequest(post: { title: string; site_domain: string; text: string }) {
  const schema = {
    type: "object",
    properties: { tags: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 5 } },
    required: ["tags"],
  };
  const user = `Title: ${post.title}\nSite: ${post.site_domain}\n\n${post.text.slice(0, POST_CHARS)}`;
  return request(`${GUIDE}\nGive 2-5 tags.`, user, 200, "tags", schema);
}

/** Stage 2: the list tag a free tag means, or its clear broader topic, else "none". */
export function aliasRequest(freeTag: string, list: string[]) {
  const system =
    "You map a free-form topic tag for tech blog posts onto a fixed tag list. Answer with the list tag that " +
    "means the same thing or is the clear broader topic of it (e.g. 'solar energy' -> 'energy', 'kafka' -> " +
    "'stream processing'). Answer \"none\" when no list tag is a correct broader topic; a near-miss is wrong " +
    `(e.g. 'image processing' is not 'video processing', 'ruby' is not 'rust').\nList:\n${list.join("\n")}`;
  const schema = { type: "object", properties: { tag: { enum: [...list, "none"] } }, required: ["tag"] };
  return request(system, `Tag: ${freeTag}`, 30, "m", schema);
}

export const normTag = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");
