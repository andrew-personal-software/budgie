"""LLM inference on Modal: Gemma 4 12B (llama.cpp, one L4 GPU), scales to zero.

Routes, all behind Modal proxy auth (headers Modal-Key and Modal-Secret). Modal
refuses a request without a valid token at its edge, before any container starts.

- POST /wake: 202 at once; starts the GPU container if it is cold.
- GET /health: 200 {"status": "ready"} or 503 {"status": "loading" | "asleep"}.
  It reads a heartbeat from a Dict, so it never starts a GPU container.
- POST /v1/chat/completions: OpenAI-compatible; forwarded to llama-server.

The `api` function (CPU) holds the routes. The `Llama` class (GPU) has no web
route, so the only way in is through `api`. max_containers=1 on `Llama` caps the
spend at one L4, however many wake or chat calls arrive.
"""

import hashlib
import json
import os
import subprocess
import threading
import time
import urllib.error
import urllib.request

import modal

MODEL_REPO = "google/gemma-4-12B-it-qat-q4_0-gguf"
MODEL_REV = "29d097773436b69ff9feafd636ab4cf873786537"
MODEL_FILE = "gemma-4-12b-it-qat-q4_0.gguf"
MODEL_SHA256 = "93567e57a8fe10b23569b9d9ec38cd005deedf71e29477c421a4b83f418a538b"
# llama.cpp build 12359 (b1b770d), the same build that ran the tagging test on the Mac.
SERVER_IMAGE = (
    "ghcr.io/ggml-org/llama.cpp:server-cuda-v1.0.0-b12359-b1b770d"
    "@sha256:a8cf841eef4e9d6ea28bb4d88eea1004032a2bf0d1302bff7b8d2100e801ed16"
)
SLOTS = 4  # requests at once; context is split evenly across slots
CTX = 32768
IDLE_S = 60  # scale to zero after this long with no calls
HEARTBEAT_S = 5
STALE_S = 20  # a heartbeat older than this means no GPU container
WAKE_GRACE_S = 180  # after a wake, report "loading" while the container boots

app = modal.App("inference")
models = modal.Volume.from_name("inference-models", create_if_missing=True)
state = modal.Dict.from_name("inference-state", create_if_missing=True)

gpu_image = modal.Image.from_registry(SERVER_IMAGE, add_python="3.12").entrypoint([])
cpu_image = modal.Image.debian_slim(python_version="3.12").pip_install("fastapi[standard]==0.168.2")
dl_image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("huggingface_hub==2.8.0")
    .env({"HF_XET_HIGH_PERFORMANCE": "1"})
)


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 24), b""):
            h.update(chunk)
    return h.hexdigest()


@app.function(image=dl_image, volumes={"/models": models}, timeout=3600)
def download() -> str:
    """Put the pinned GGUF in the volume once. Run: modal run deploy/modal/inference.py::download"""
    from huggingface_hub import hf_hub_download

    path = f"/models/{MODEL_FILE}"
    if os.path.exists(path) and sha256(path) == MODEL_SHA256:
        return "already present"
    hf_hub_download(MODEL_REPO, MODEL_FILE, revision=MODEL_REV, local_dir="/models")
    got = sha256(path)
    if got != MODEL_SHA256:
        os.remove(path)
        raise RuntimeError(f"sha256 mismatch: {got}")
    models.commit()
    return "downloaded"


@app.cls(
    image=gpu_image,
    gpu="L4",
    volumes={"/models": models},
    max_containers=1,
    scaledown_window=IDLE_S,
    startup_timeout=600,
    timeout=600,
)
@modal.concurrent(max_inputs=SLOTS)
class Llama:
    @modal.enter()
    def start(self):
        self.status = "loading"
        threading.Thread(target=self._heartbeat, daemon=True).start()
        cmd = [
            "/app/llama-server", "-m", f"/models/{MODEL_FILE}", "--host", "127.0.0.1",
            "--port", "8080", "-c", str(CTX), "-np", str(SLOTS), "-ngl", "99", "--jinja",
        ]
        # The server's shared libraries sit beside it in /app.
        env = {**os.environ, "LD_LIBRARY_PATH": "/app:" + os.environ.get("LD_LIBRARY_PATH", "")}
        self.proc = subprocess.Popen(cmd, cwd="/app", env=env)
        t0 = time.time()
        # A failed start does not raise: raising makes Modal restart the GPU container in a loop. The container
        # reports "failed" (health stays 503, so the caller alerts), answers calls with 503, and scales down.
        while True:
            if self.proc.poll() is not None:
                return self._fail(f"llama-server exited with {self.proc.returncode}")
            try:
                with urllib.request.urlopen("http://127.0.0.1:8080/health", timeout=5) as r:
                    if r.status == 200:
                        break
            except (urllib.error.URLError, OSError):
                pass
            if time.time() - t0 > 540:
                return self._fail("llama-server not ready after 540 s")
            time.sleep(1)
        print(f"llama-server ready in {time.time() - t0:.1f} s")
        self.status = "ready"
        state["gpu"] = {"status": "ready", "at": time.time()}

    def _fail(self, why: str):
        print(f"start failed: {why}")
        self.status = "failed"
        state["gpu"] = {"status": "failed", "at": time.time()}

    def _heartbeat(self):
        while self.status != "stopped":
            state["gpu"] = {"status": self.status, "at": time.time()}
            time.sleep(HEARTBEAT_S)

    @modal.exit()
    def stop(self):
        self.status = "stopped"
        state["gpu"] = {"status": "stopped", "at": time.time()}
        self.proc.terminate()

    @modal.method()
    def warm(self) -> str:
        return self.status

    @modal.method()
    def chat(self, body: dict) -> tuple[int, dict]:
        if self.status != "ready":
            return 503, {"error": {"message": f"model server {self.status}"}}
        req = urllib.request.Request(
            "http://127.0.0.1:8080/v1/chat/completions",
            json.dumps(body).encode(),
            {"Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=540) as r:
                return r.status, json.load(r)
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw)
            except ValueError:
                return e.code, {"error": {"message": raw.decode(errors="replace")}}


@app.function(image=cpu_image, max_containers=1, scaledown_window=IDLE_S, timeout=600)
@modal.concurrent(max_inputs=32)
@modal.asgi_app(requires_proxy_auth=True)
def api():
    from fastapi import FastAPI, Request
    from fastapi.responses import JSONResponse

    web = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    llama = Llama()

    async def status() -> str:
        gpu = await state.get.aio("gpu")
        if gpu and time.time() - gpu["at"] < STALE_S and gpu["status"] != "stopped":
            return gpu["status"]
        if time.time() - await state.get.aio("wake_at", 0) < WAKE_GRACE_S:
            return "loading"
        return "asleep"

    @web.post("/wake")
    async def wake():
        now = await status()
        if now == "asleep":
            await state.put.aio("wake_at", time.time())
            await llama.warm.spawn.aio()
            now = "loading"
        return JSONResponse({"status": now}, status_code=202)

    @web.get("/health")
    async def health():
        now = await status()
        return JSONResponse({"status": now}, status_code=200 if now == "ready" else 503)

    @web.post("/v1/chat/completions")
    async def chat(request: Request):
        body = await request.json()
        if body.get("stream"):
            return JSONResponse({"error": {"message": "stream is not supported"}}, status_code=400)
        code, out = await llama.chat.remote.aio(body)
        return JSONResponse(out, status_code=code)

    return web
