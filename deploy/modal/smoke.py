"""Checks for the deployed inference app (TASK-14 "done when").

  python3 -I deploy/modal/smoke.py direct POSTS.json   # GPU class through the Modal SDK (no proxy auth needed)
  python3 -I deploy/modal/smoke.py http POSTS.json [N] # the public routes; needs INFERENCE_URL, INFERENCE_KEY, INFERENCE_SECRET

POSTS.json: [{"id", "title", "site", "text"}]. `http` wakes a cold app, times the cold start, then tags N posts
(default 200, posts repeat) with 4 requests at a time.
"""

import json
import os
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

GUIDE = (
    "You tag tech blog posts for a recommender system. Tags group similar posts, so prefer broad, reusable topics "
    "over details only this post has. Lowercase, 1-3 words. Give 2-5 tags."
)


def body(post: dict) -> dict:
    return {
        "messages": [
            {"role": "system", "content": GUIDE},
            {"role": "user", "content": f"Title: {post['title']}\nSite: {post['site']}\n\n{post['text'][:6000]}"},
        ],
        "temperature": 0,
        "max_tokens": 200,
        "chat_template_kwargs": {"enable_thinking": False},
        "response_format": {"type": "json_schema", "json_schema": {"name": "tags", "schema": {
            "type": "object",
            "properties": {"tags": {"type": "array", "items": {"type": "string"}, "minItems": 2, "maxItems": 5,
                                    "uniqueItems": True}},
            "required": ["tags"],
        }}},
    }


def tags_of(out: dict) -> list[str]:
    tags = json.loads(out["choices"][0]["message"]["content"])["tags"]
    assert 2 <= len(tags) <= 5, tags
    return tags


def direct(posts: list[dict]) -> None:
    import modal

    llm = modal.Cls.from_name("inference", "Llama")()
    t0 = time.time()
    print("warm:", llm.warm.remote(), f"{time.time() - t0:.1f} s")
    for p in posts[:3]:
        t0 = time.time()
        code, out = llm.chat.remote(body(p))
        print(code, f"{time.time() - t0:.1f} s", p["title"][:50], "->", tags_of(out) if code == 200 else out)


def http(posts: list[dict], n: int) -> None:
    url = os.environ["INFERENCE_URL"].rstrip("/")
    auth = {"Modal-Key": os.environ["INFERENCE_KEY"], "Modal-Secret": os.environ["INFERENCE_SECRET"]}

    def call(method: str, path: str, data: dict | None = None, headers: dict | None = None) -> tuple[int, dict]:
        h = {"Content-Type": "application/json", **(auth if headers is None else headers)}
        req = urllib.request.Request(url + path, json.dumps(data).encode() if data else None, h, method=method)
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw)
            except ValueError:
                return e.code, {"raw": raw.decode(errors="replace")[:200]}

    for method, path in [("POST", "/wake"), ("GET", "/health"), ("POST", "/v1/chat/completions")]:
        for name, h in [("no token", {}), ("wrong token", {"Modal-Key": "wk-x", "Modal-Secret": "ws-x"})]:
            code, _ = call(method, path, {} if method == "POST" else None, h)
            print(f"{name:11} {method} {path}: {code}")
            assert code == 401

    print("health before wake:", call("GET", "/health"))
    t0 = time.time()
    for _ in range(5):
        print(f"wake: {call('POST', '/wake')} in {time.time() - t0:.1f} s")
    while True:
        code, out = call("GET", "/health")
        if code == 200:
            break
        assert time.time() - t0 < 240, "not ready after 4 min"
        time.sleep(5)
    cold = time.time() - t0
    print(f"ready after {cold:.0f} s")

    items = [posts[i % len(posts)] for i in range(n)]
    t1 = time.time()

    def one(p: dict) -> list[str]:
        code, out = call("POST", "/v1/chat/completions", body(p))
        assert code == 200, (code, out)
        return tags_of(out)

    with ThreadPoolExecutor(4) as ex:
        results = list(ex.map(one, items))
    took = time.time() - t1
    print(f"{n} posts in {took:.0f} s ({took / n:.2f} s per post); cold start {cold:.0f} s")
    for p, t in list(zip(items, results))[:5]:
        print(" ", p["title"][:50], "->", t)


if __name__ == "__main__":
    mode, path = sys.argv[1], sys.argv[2]
    data = json.load(open(path))
    direct(data) if mode == "direct" else http(data, int(sys.argv[3]) if len(sys.argv) > 3 else 200)
