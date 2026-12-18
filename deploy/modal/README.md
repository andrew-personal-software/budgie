# Inference service on Modal

The LLM service behind budgie's `tag` job (TASK-14, BUDGIE-22). It runs Gemma 4 12B (`google/gemma-4-12B-it-qat-q4_0-gguf`, pinned revision and sha256) on llama.cpp `llama-server` build 12359 (pinned image digest) on one L4 GPU. It scales to zero after 60 s idle. Modal app: `inference` in workspace `minghanminghan`.

URL: `https://minghanminghan--inference-api.us-east.modal.run`

| Route | What it does |
|---|---|
| `POST /wake` | `202` at once. Starts the GPU container if it is cold. |
| `GET /health` | `200 {"status":"ready"}`, or `503` with `loading`, `asleep` or `failed`. Never starts a container. |
| `POST /v1/chat/completions` | OpenAI-compatible. Supports `response_format: json_schema` and `chat_template_kwargs`. No streaming. |

This folder is not part of budgie's build or CI. A push to `main` does not deploy it: deploy it by hand.

## Auth

Every route uses Modal proxy auth. Send the `Modal-Key: wk-...` and `Modal-Secret: ws-...` headers. Modal refuses other calls with `401` at its edge, so they never start a container. Make tokens in the Modal dashboard: Settings > Proxy Auth Tokens. Budgie reads them as `INFERENCE_KEY` and `INFERENCE_SECRET`.

## How it works

- `api` (CPU, FastAPI) holds the routes. `Llama` (GPU class) has no web route, so all traffic goes through `api`.
- `Llama` has `max_containers=1` and takes 4 requests at a time (`-np 4`). This caps spend at one L4.
- The GPU container writes a heartbeat to the Dict `inference-state` every 5 s. `/health` reads it.
- If `llama-server` fails to start, the container reports `failed` instead of crashing. A crash makes Modal restart the GPU in a loop.

## Deploy

From the repo root, with the Modal CLI logged in:

```bash
modal run deploy/modal/inference.py::download
```

```bash
modal deploy deploy/modal/inference.py
```

`download` puts the GGUF in the Volume `inference-models` once and checks its sha256. Run it again only after a model change.

## Check

`POSTS.json` is `[{"id", "title", "site", "text"}]`. Put the URL, key and secret in `deploy/modal/.env` (git ignores it) as `INFERENCE_URL`, `INFERENCE_KEY` and `INFERENCE_SECRET`.

```bash
python3 -I deploy/modal/smoke.py direct POSTS.json
```

```bash
set -a; . deploy/modal/.env; set +a; python3 -I deploy/modal/smoke.py http POSTS.json 200
```

Results on 2026-12-18: cold start 16 s, 1.6 s per post with 4 in flight, about $1.50 a month at budgie's load.
