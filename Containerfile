# budgie's image. hawk builds it on the box: podman build --build-arg VERSION=<v>. hawk passes the commands (deploy/hawk.json).
# Until the jobs are ported, it also carries the Python CLI (/app/.venv/bin/newsletter) that the jobs and source discovery run.
FROM docker.io/library/node:24-slim AS build
WORKDIR /app
ENV CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG VERSION=0.0.0
RUN pnpm pkg set version="$VERSION" && pnpm build && pnpm prune --prod

FROM docker.io/library/node:24-slim AS python
COPY --from=ghcr.io/astral-sh/uv:0.11.26 /uv /usr/local/bin/uv
ENV UV_PYTHON_INSTALL_DIR=/opt/python UV_PROJECT_ENVIRONMENT=/app/.venv UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
WORKDIR /src
COPY pyproject.toml uv.lock README.md ./
COPY src/newsletter src/newsletter
RUN uv python install 3.12 && uv sync --frozen --no-dev --no-editable

FROM docker.io/library/node:24-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 BUDGIE_PYTHON=/app/.venv/bin/newsletter
COPY --from=python /opt/python /opt/python
COPY --from=python /app/.venv /app/.venv
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/dist ./dist
COPY sources.yaml ./
