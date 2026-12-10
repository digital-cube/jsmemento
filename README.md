# jsmemento

[![CI](https://github.com/digital-cube/jsmemento/actions/workflows/ci.yml/badge.svg)](https://github.com/digital-cube/jsmemento/actions/workflows/ci.yml)
[![Release](https://github.com/digital-cube/jsmemento/actions/workflows/release.yml/badge.svg)](https://github.com/digital-cube/jsmemento/actions/workflows/release.yml)

Self-hosted activity ledger: applications push machine events, memento keeps them as an
immutable, tenant-isolated audit trail and serves them back per entity, per actor, as a feed.
TypeScript port of Memento (Fastify + Drizzle + PostgreSQL + Redis — or, for one server process
on one host, a SQLite file and nothing else).

| package | |
|---|---|
| [`@jsmemento/core`](packages/core) | Zod schemas + inferred types, API key / scope helpers, Filter DSL, envelope |
| [`@jsmemento/lookups`](packages/lookups) | `lookups.yaml` vocabulary, CSV translations, candidate recorder, TS/Zod codegen |
| [`@jsmemento/server`](packages/server) | Fastify plugin & standalone server, Drizzle schema + migrations, Handlebars rendering, WebSocket stream, UDC collections |
| [`@jsmemento/cli`](packages/cli) | `memento` CLI: setup wizard, tenants, API keys, templates, lookups, chats, `tail`, `cpu-monitor` |
| [`@jsmemento/react`](packages/react) | React UI: `MementoProvider`, live event table, chat, search, hooks |
| [`apps/example`](apps/example) | Vite + React demo of `@jsmemento/react`: paste a key, watch the live table |
| [`apps/examples`](apps/examples) | the examples site (served at `/` and `/en/`): a sidebar from the `menu` UDC collection, the live CPU monitor (`memento cpu-monitor` → `cpu_load` → `@jsudc/react`) as its first example |
| [`apps/service`](apps/service) | the service site (`service.memento-service.org`, a second container of the image): register, create API keys, watch what each key writes; admin |
| [`apps/website`](apps/website) | the website, `memento-service.org` (Astro + Starlight, static; `stage.memento-service.org`): what memento is, getting started, concepts, reference — not part of the image |
| [`packages/ui-shell`](packages/ui-shell) | private: the shell both sites share (menu sidebar, header, locale, refetch hooks, chart window, feed lines) |
| [`packages/e2e`](packages/e2e) | end-to-end suite: the built server ×2 against PostgreSQL + Redis (not published) |

## Run it with Docker

```bash
docker compose -f docker-compose.yaml up -d --wait      # memento :3000 + PostgreSQL + Redis
docker compose -f docker-compose.yaml exec memento memento create-tenant acme --name "Acme Inc"
docker compose -f docker-compose.yaml exec memento memento create-key --tenant acme --scopes read,write
curl localhost:3000/memento/api/health
```

Image: `ghcr.io/digital-cube/jsmemento:<version>` (`latest`, `main`). Environment variables,
volumes, reverse proxy and scaling: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). That stack is
PostgreSQL + Redis; the image on one SQLite file, with no other service, is in
[docs/SQLITE.md](docs/SQLITE.md#the-image-on-sqlite).

## Features by database

PostgreSQL is the default and scales out. A SQLite file (`DATABASE_URL=file:<path>`) runs the
same server without a database service and without Redis, for one server process on one host:

| | PostgreSQL (default) | SQLite (`file:<path>`) |
|---|---|---|
| events, Filter DSL, entity history, templates and rendering, chats, tenants, API keys, lookups, the CLI | yes | yes |
| UDC collections (filters, sorts, paging, the activity chart, the service site's collections) | yes | yes — the same answers |
| the `/ws` stream, self-service accounts, mails, daily quotas, usage per hour, retention | yes | yes — in the one process |
| the examples site and the service site side by side | yes — two containers | no — one process serves one of them |
| Redis (`REDIS_URL`) | optional | optional — not needed |
| several server processes (or hosts) on one database | yes | **no** — one server process |

Which one fits, a quick start on a SQLite file, the image without `postgres` and `redis`,
embedding, accounts and the service site, backups and the limits:
**[docs/SQLITE.md](docs/SQLITE.md)**.

## Quick start (development)

Requires Node 24+ (CI, the Docker image and the deploys run Node 26 LTS) and pnpm, and a
database: PostgreSQL + Redis in containers (the default, what the test suites use), or a SQLite
file and no service at all ([docs/SQLITE.md](docs/SQLITE.md)). Details, tests and the release
process:
[docs/CONTRIBUTING.md](docs/CONTRIBUTING.md).

```bash
cp .env.example .env            # adjust if needed; the server/CLI read the environment
pnpm install

# the database, either PostgreSQL + Redis in containers …
docker compose up -d            # PostgreSQL + Redis (creates jsmemento and jsmemento_test)
pnpm db:migrate && pnpm db:migrate:test
# … or one SQLite file, no containers. An absolute path: `pnpm dev` and `pnpm memento` run in
# different package directories, so a relative file: URL would name two different files.
export DATABASE_URL=file://$HOME/.local/share/memento/dev.db
pnpm db:migrate

pnpm memento create-tenant acme --name "Acme Inc"
pnpm memento create-key --tenant acme --scopes read,write --name local   # prints mk_… once
# (or, in a terminal: `pnpm memento setup` asks for the tenant and the key step by step)

pnpm dev                        # http://localhost:8000/memento
curl -X POST localhost:8000/memento/events -H "Authorization: Bearer mk_…" \
  -H 'content-type: application/json' \
  -d '{"event_type":"USER_LOGIN","instance_type":"user","instance_id":42,"actor_id":"igor"}'
curl "localhost:8000/memento/entities/user/42/events?locale=sr" -H "Authorization: Bearer mk_…"
# → "rendered": "Korisnik igor se prijavio."

# live stream of the tenant's events (any WebSocket client; key as subprotocol)
npx wscat -c "ws://localhost:8000/memento/ws?event_type=USER_LOGIN" -s memento.v1 -s "bearer.mk_…"

# the same from the CLI, like tail -f
MEMENTO_API_KEY=mk_… pnpm memento tail --chat-id chat-123      # [10:00:00] igor: Pozdrav!

# the React demo: live table, search, chat (proxies /memento to :8000)
cd apps/example && pnpm dev                                     # http://localhost:5173, paste the key

pnpm memento create-template --tenant acme --event-type USER_LOGIN --locale en \
  --body '{{upper actor_id}} signed in to Acme'          # per-tenant override
pnpm memento lookups validate                            # lookups.yaml + i18n/translations.csv
```

`.env` is not loaded automatically: export the variables (`set -a; . ./.env; set +a`) or rely
on the defaults, which match `compose.yaml`.

## Examples site: live CPU monitor

[`apps/examples`](apps/examples) holds every memento example behind one sidebar, drawn from the
`menu` UDC collection (`menu.yaml`). The first example is the whole stack end to end — auth,
event push, UDC, WebSocket, React — on one screen: the CLI pushes this machine's load averages
every second, the server serves them as the `cpu_load` UDC collection
(`POST /memento/udc/list`), and the page draws them with `@jsudc/react`, refreshed by the stream.
With a read-only `MEMENTO_DEMO_API_KEY` the server hands the page its key (`GET /api/demo`), so
nobody has to paste one.

```bash
pnpm memento create-tenant demo --name Demo
pnpm memento create-key --tenant demo --scopes write --name cpu-monitor        # mk_… (pusher)
pnpm memento create-key --tenant demo --scopes read --name examples-demo       # mk_… (page)
MEMENTO_DEMO_API_KEY=mk_… pnpm dev                                             # terminal 1
pnpm memento cpu-monitor --interval 1 --tenant demo --key mk_…                 # terminal 2
cd apps/examples && pnpm dev                                                   # terminal 3, :5173
```

In the Docker stack the site is served at `/` and `/en/`, the pusher is the optional
`cpu-monitor` service (`docker compose -f docker-compose.yaml --profile demo up -d`) and the
page's key is `DEMO_API_KEY` in `.env` — see [Demo pusher](docs/DEPLOYMENT.md#demo-pusher-profile-demo)
and [Demo key](docs/DEPLOYMENT.md#demo-key-examples-site).

![The examples site: sidebar menu and the live CPU monitor](apps/examples/screenshot.png)

## Commands

| | |
|---|---|
| `pnpm build` / `pnpm typecheck` | Turbo over all packages |
| `pnpm test` / `pnpm test:coverage` | Vitest; server + CLI run every suite twice, on PostgreSQL at `TEST_DATABASE_URL` and on a temporary SQLite file (`MEMENTO_TEST_DIALECT=postgres\|sqlite`, or `pnpm test:pg` / `test:sqlite` in the package, for one); coverage ≥ 80 % per package, HTML in `packages/*/coverage/` |
| `pnpm test:e2e` | builds the server, runs two processes against PostgreSQL + Redis, tests HTTP + WebSocket |
| `pnpm lint` / `pnpm format` | Biome |
| `pnpm db:generate` | new Drizzle migration after editing `packages/server/src/db/schema.ts` |
| `pnpm memento lookups codegen` | regenerate typed lookups after editing `lookups.yaml` |

## Docs

- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Docker image, `docker-compose.yaml`, environment variables
- [docs/SQLITE.md](docs/SQLITE.md) — running on a SQLite file: SQLite or PostgreSQL, the quick start, the image, embedding, accounts, backups, limits
- [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) — dev setup, running tests, coverage, E2E, releasing
- [CHANGELOG.md](CHANGELOG.md) — releases
- [docs/API.md](docs/API.md) — endpoints with examples
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — packages, database schema, request lifecycle
- [docs/TEMPLATES.md](docs/TEMPLATES.md) — rendering, locale fallback, tenant templates, lookups
- [docs/CHATS.md](docs/CHATS.md) — chats: messages, seen tracking, participants, permissions, CLI
- [docs/STREAMING.md](docs/STREAMING.md) — WebSocket `/memento/ws`: auth, filters, messages, slow consumers
- [docs/REACT.md](docs/REACT.md) — `@jsmemento/react` components and hooks, the example app
- [docs/CLI.md](docs/CLI.md) — every `memento` command, prompts, `tail`, error messages
- [docs/CLIENTS.md](docs/CLIENTS.md) — the client programs in `clients/` (eight languages: push, query, tail) and their CI
- [docs/ANALYSIS.md](docs/ANALYSIS.md), [docs/PHILOSOPHY.md](docs/PHILOSOPHY.md) — background
