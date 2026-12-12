# syntax=docker/dockerfile:1
# JSMemento server image.
#   docker build -t jsmemento .
#   docker run -p 3000:3000 -e DATABASE_URL=… -e REDIS_URL=… jsmemento
# See docs/DEPLOYMENT.md.

ARG NODE_VERSION=26
# Node 25 and later ship without corepack, so the build stage installs it from npm.
ARG COREPACK_VERSION=0.37.0

# --- build: install the workspace and compile — on the BUILD platform, once for all targets ----
# Nothing in this stage depends on the target: a multi-arch build (release.yml: linux/amd64 and
# linux/arm64 on an amd64 runner) runs pnpm, turbo, vite and tsc natively and one time. Under
# QEMU, as the arm64 leg used to, Node 26 crashed now and then ("Illegal instruction").
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-bookworm-slim AS build
ARG COREPACK_VERSION
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# corepack gives the pnpm that package.json's packageManager pins.
RUN npm install -g "corepack@${COREPACK_VERSION}" && corepack enable
WORKDIR /src
COPY . .
RUN pnpm install --frozen-lockfile
# …the examples site (apps/examples, Vite build), served by the server at / and /en/
# (MEMENTO_UI_DIR), its sidebar the menu.yaml copied next to lookups.yaml (MEMENTO_MENU_PATH),
# and the service site (apps/service) the second container serves from /app/ui-service with
# MEMENTO_MENU_PATH=/app/config/menu-service.yaml (docker-compose.yaml, service `service`),
# or next to the examples site from one process with MEMENTO_SERVICE_UI_DIR=/app/ui-service
# (MEMENTO_SERVICE_MENU_PATH, set below; docs/SQLITE.md).
RUN pnpm turbo run build --filter=@jsmemento/cli... --filter=@jsmemento/examples --filter=@jsmemento/service

# --- bundle: the production trees for ONE target, still on the build platform ------------------
# Standalone copies of @jsmemento/server and @jsmemento/cli with their production dependencies;
# the workspace packages they use (@jsmemento/core, @jsmemento/lookups, …) are copied in, not
# symlinked. The trees are JavaScript except for one native binding, @node-rs/argon2's, which
# npm ships as an optional dependency per platform: --os/--cpu/--libc make pnpm install the
# target's (linux, glibc: the runtime is Debian) instead of this machine's. No package of the
# production tree has an install script, so nothing has to run on the target. check-native.mjs
# then reads the ELF header of every *.node file: a wrong or missing binding fails the build.
FROM build AS bundle
ARG TARGETOS
ARG TARGETARCH
RUN case "${TARGETOS}/${TARGETARCH}" in \
      linux/amd64) cpu=x64 ;; \
      linux/arm64) cpu=arm64 ;; \
      *) echo "unsupported target platform '${TARGETOS}/${TARGETARCH}' (linux/amd64, linux/arm64)" >&2; exit 1 ;; \
    esac \
 && pnpm --config.inject-workspace-packages=true --filter @jsmemento/server deploy --prod \
      --os=linux --cpu="$cpu" --libc=glibc /out/app \
 && pnpm --config.inject-workspace-packages=true --filter @jsmemento/cli deploy --prod \
      --os=linux --cpu="$cpu" --libc=glibc /out/cli \
 && node docker/check-native.mjs "$cpu" /out/app /out/cli \
 && mkdir -p /out/app/config /out/data/candidates \
 && cp -r lookups.yaml menu.yaml menu-service.yaml i18n /out/app/config/ \
 && cp -r apps/examples/dist /out/app/ui \
 && cp -r apps/service/dist /out/app/ui-service \
 && printf '#!/bin/sh\nexec node /opt/memento-cli/dist/main.js "$@"\n' > /out/memento \
 && chmod 755 /out/memento

# --- runtime: the target platform; COPY only, so no build step runs on it ----------------------
FROM node:${NODE_VERSION}-bookworm-slim
ARG VERSION=dev
LABEL org.opencontainers.image.title="jsmemento" \
      org.opencontainers.image.description="Self-hosted activity ledger: tenant-isolated event API with real-time streaming" \
      org.opencontainers.image.source="https://github.com/digital-cube/jsmemento" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}"
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    LOG_LEVEL=info \
    MEMENTO_API_PREFIX=/memento \
    MEMENTO_LOOKUPS_PATH=/app/config/lookups.yaml \
    MEMENTO_CANDIDATES_DIR=/data/candidates \
    MEMENTO_MENU_PATH=/app/config/menu.yaml \
    MEMENTO_SERVICE_MENU_PATH=/app/config/menu-service.yaml \
    MEMENTO_UI_DIR=/app/ui
WORKDIR /app
COPY --from=bundle --chown=node:node /out/app /app
# `memento` CLI (tenants, API keys, templates…): `docker compose exec memento memento --help`
COPY --from=bundle /out/cli /opt/memento-cli
COPY --from=bundle /out/memento /usr/local/bin/memento
COPY --chmod=755 docker/healthcheck.mjs /usr/local/bin/memento-healthcheck
# /data/candidates, owned by node (a COPY, not `RUN mkdir && chown`: that would execute on the target).
COPY --from=bundle --chown=node:node /out/data /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD ["memento-healthcheck"]
# Applies pending migrations, then listens; SIGTERM closes connections and exits.
CMD ["node", "dist/server.js"]
