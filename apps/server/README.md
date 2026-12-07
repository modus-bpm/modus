# @modus-bpm/server

The core engine running **live**: the same code the studio simulates with, behind a REST API.
No simulated people or arrivals here — people act through the API, and automated steps
become jobs that registered workers poll and complete. It can also serve the built studio.

```bash
pnpm --filter @modus-bpm/server dev            # http://127.0.0.1:8787/api
PORT=8787 DATA_DIR=./data TIME_SCALE=1 pnpm --filter @modus-bpm/server start
DB_DIALECT=postgres DATABASE_URL=postgres://modus:modus-dev-only@127.0.0.1:5432/modus \
  pnpm --filter @modus-bpm/server dev          # stored in PostgreSQL (`docker compose up -d postgres` gives you one)
pnpm --filter @modus-bpm/server test           # the API end to end, the assistant with a fake model, storage on memory
TEST_DATABASE_URL=postgres://modus:modus-dev-only@127.0.0.1:5432/modus \
  pnpm --filter @modus-bpm/server test:pg      # the storage contract against PostgreSQL too
pnpm --filter @modus-bpm/server build          # one bundled file: dist/server.mjs
pnpm --filter @modus-bpm/studio build && \
  pnpm --filter @modus-bpm/server smoke:live   # the live Monitor and Workspace end to end (see below)
```

`smoke:live` starts the server on a free port (or `SMOKE_PORT`) serving `apps/studio/dist`, checks
that `/` is the Studio, reads the design and the Monitor as the sample administrator, opens the
stream, creates an invoice, and expects `/monitor` to count it and the stream to name it within a
few seconds. Then it follows that invoice through the Workspace routes: in its requester's
Workspace, matched by a worker, in a clerk's Workspace, started and released by them, gone from
theirs and still found by the requester's search. Last it saves a draft of the workflow,
publishes it, and expects a new invoice to run the new version while the one in flight keeps
its own. It runs in memory, or on PostgreSQL when
`SMOKE_DATABASE_URL` names a throwaway database. It stops the server either way and exits non-zero on the first failed check. It needs
the studio build, so it isn't part of `pnpm test`.

| Concern | Where |
| --- | --- |
| HTTP edge (Fastify + zod), static studio | `src/http.ts` |
| What goes over the wire (field security on reads) | `src/dto.ts` |
| Assistant: Claude with read-only tools, built-in fallback | `src/assistant.ts` |
| Configuration (every environment variable) | `src/config.ts` |
| Engine runtime: clock, command serialization, event flushing | `src/runtime.ts` |
| Storage ports (design, live state, event log) | `src/ports.ts` |
| In-memory / JSON-file adapter | `src/adapters/memory.ts` |
| PostgreSQL adapter (Kysely, migrations in code, run at startup) | `src/adapters/postgres.ts` |
| Storage contract every adapter must pass | `src/adapters/storage.contract.ts`, run by `storage.test.ts` |
| Production bundle (esbuild) | `build.mjs` |
| Example registered worker ("device") | `examples/worker.ts` |

Who is calling is a setting, `MODUS_AUTH`: the `x-user-id` header (the default, used in the
examples below), a shared password, or OIDC sign-in, with bearer tokens for machines
([Sign-in](../../docs/DEPLOYMENT.md#sign-in)). The call stack, the database strategy
(Postgres first, then SQL Server and Oracle behind the same ports) and the milestones to
production are in [`docs/ARCHITECTURE.md`](../../docs/ARCHITECTURE.md); running it in Docker,
on a VM or on Kubernetes, and every setting, are in [`docs/DEPLOYMENT.md`](../../docs/DEPLOYMENT.md).

## Endpoints

Routes under `/api/apps/:app` act on one application. Personal routes need `x-user-id`
(`401` without it). Refusals come back as `{ ok: false, error }`: `403` when the caller may not
do it, `404` when the thing doesn't exist (or they can't see it), `409` when the engine refuses
(a comment is required, the person isn't in the step's group, it's already expedited…).

| Area | Endpoints |
| --- | --- |
| Discovery | `GET /api` (route list), `GET /api/apps`, `GET …/overview` |
| Health | `GET /api/health` (liveness), `GET /api/ready` (readiness; `503` while shutting down or while the database is unreachable) |
| Items | `POST …/items`, `GET …/items/:idOrNumber` (only what the caller may see), `POST …/items/:id/expedite` `{ on, reason }`, `POST …/items/:id/priority` `{ priority }` (the requester, or whoever is working it) |
| Files | `POST …/files?name=&kind=` with the bytes as `application/octet-stream` → what to put in the item's data; `GET …/items/:id/files/:fileId` (whoever may read that field), `GET …/files/:fileId` (the uploader, until an item has it); `?inline=1` to show a picture, PDF or text |
| Search | `GET …/search?q=&sort=relevance\|newest\|due\|priority&limit=` → `{ total, hits, facets }` |
| Assistant | `POST …/assistant` `{ question, history?: [{ role, text }] }` → `{ text, query?, hits?, suggestions, source, notice? }` |
| My work | `GET …/my/basket · queues · distribution · requests · supervision`, `POST …/my/next`, `POST …/my/distribution/:stepId/evenly` (a dispatcher hands out everything waiting at a step) |
| Designing | `PUT /api/design` `{ revision, design }` (designers and administrators: workflow maps are saved as drafts, the rest of the design takes effect at once; `409` with the stored `revision` when someone else saved first, or when the save would strand work), `POST …/workflows/:wf/publish` `{ revision, note?, who: 'new' \| 'all', stepMap? }` (`all` moves the items in flight and needs an administrator), `GET …/workflows/:wf/items` (items in flight by version and step, no data), `POST …/workflows/:wf/migrate` `{ toVersion, objectIds?, stepMap? }` (administrators), `POST …/workflows/:wf/forecast` `{ who, stepMap?, hours }` |
| Workspace | `GET …/workspace` → `{ clock, items, olderRequests, loads }` (the caller's share of the state, as they may see it), `GET …/workspace/items?ids=&pin=` → `{ items, gone, clock, loads }`, `GET …/workspace/search?q=&sort=&limit=` (hits with their items), `POST …/workspace/ask` `{ question }` (the built-in assistant, with the items it found). The Studio's Workspace runs on these. |
| Work items | `POST …/work/:id/claim · start · save · release · return · delegate · distribute` |
| Supervisors | `POST …/supervise/:id/assign` `{ to }` · `return` · `release` `{ outcomeId, comment }` · `retry`, `POST …/supervise/steps/:stepId/redistribute`, `POST …/supervise/items/:id/priority` `{ priority }` |
| Administration | `POST …/admin/work/:id/assign · move · retry` (administrators, or supervisors of that work) |
| Workers | `POST /api/jobs/poll`, `POST /api/jobs/:id/complete`, `POST /api/jobs/:id/fail` |
| Process mining | `GET …/export/ocel` (OCEL 2.0 JSON of the event log) |
| Design | `GET /api/design` (the design with its `revision`, services without connection details; any named user, with workflow drafts only for designers and administrators) |
| Monitor | `GET …/monitor`, `…/monitor/series?since=`, `…/monitor/feed?limit=`, `…/monitor/items?status&type&step&assignee&q&limit&cursor` (administrators) |
| Live | `GET …/stream` (Server-Sent Events; any named user) |
| Studio | Everything outside `/api` when `STATIC_DIR` is set, with single-page-app fallback |

**Search** uses the same language as the studio's search box (words, `"phrases"`, `-exclude`,
`priority:urgent`, `is:overdue`, `step:"manager approval"`, `assignee:me`, `amount>10k`,
`vendor:acme`, `created:<2d` …; see `packages/core/src/engine/search.ts`). Hits never include, or
match on, fields hidden from the caller.

**The assistant** answers with Claude (`claude-opus-5-5` unless `MODUS_ASSISTANT_MODEL` says
otherwise) when `ANTHROPIC_API_KEY` is set. The model gets read-only tools that call core as the
caller: `search_items`, `get_item`, `my_work`, `process_overview` and `explain`. The system
prompt and tools never change, so they are cached across requests. Without a key, or when the
model fails or declines, the built-in interpreter (core `ask`) answers in the same shape with
`source: 'built-in'`. What is sent to Anthropic: [DEPLOYMENT.md › The assistant and your data](../../docs/DEPLOYMENT.md#the-assistant-and-your-data).

## Try it

```bash
# A person creates an item
curl -X POST localhost:8787/api/apps/app_invoice/items -H 'x-user-id: u_maya' \
  -H 'content-type: application/json' \
  -d '{"workflowId":"w_invoice","data":{"f_invno":"A-1","f_lines":[{"c_desc":"Toner","c_qty":4,"c_price":105}],"f_dept":"l_org_0","f_cc":"l_org_1"}}'

# A worker for the ERP service picks up the job and completes it. Only an administrator
# (u_avery in the sample) or a person the service lists under "May run its jobs" may.
curl -X POST localhost:8787/api/jobs/poll -H 'x-user-id: u_avery' -H 'content-type: application/json' \
  -d '{"serviceId":"svc_erp","workerId":"erp-1"}'
# Complete it with the id the poll answered: appId:workItemId:lease, e.g. app_invoice:o1~1:1.
curl -X POST 'localhost:8787/api/jobs/app_invoice:o1~1:1/complete' -H 'x-user-id: u_avery' -H 'content-type: application/json' \
  -d '{"outputs":{"matched":true}}'

# Or run the example worker, which polls, works and completes jobs for one service
SERVICE=svc_erp pnpm --filter @modus-bpm/server worker

# The clerk it was load balanced to sees it, and releases it
curl localhost:8787/api/apps/app_invoice/my/basket -H 'x-user-id: u_jordan'
curl -N localhost:8787/api/apps/app_invoice/stream -H 'x-user-id: u_maya'   # live counts per step (SSE)

# Search, ask, supervise, expedite
curl 'localhost:8787/api/apps/app_invoice/search?q=toner%20is:open' -H 'x-user-id: u_maya'
curl -X POST localhost:8787/api/apps/app_invoice/assistant -H 'x-user-id: u_maya' \
  -H 'content-type: application/json' -d '{"question":"What should I work on next?"}'
curl localhost:8787/api/apps/app_invoice/my/supervision -H 'x-user-id: u_carla'
curl -X POST localhost:8787/api/apps/app_invoice/items/o1/expedite -H 'x-user-id: u_maya' \
  -H 'content-type: application/json' -d '{"on":true,"reason":"Early-payment discount ends Friday"}'
```

## In Docker

```bash
docker compose up --build                      # studio and API on http://localhost:8787, with PostgreSQL
docker build -t modus:local . && docker run --rm -p 8787:8787 -v modus-data:/data modus:local   # in memory
```

The image serves the studio from `/app/public`, runs as user 1000 and answers its
`HEALTHCHECK` on `/api/health`. With `DB_DIALECT=postgres` everything lives in the database;
with `memory` (the image's default) snapshots go to `/data`.

## Storage

`DB_DIALECT` picks the adapter behind the ports in `src/ports.ts`:

- **`memory`** (default): everything in the process, snapshotted to JSON files in `DATA_DIR`.
- **`postgres`**: `DATABASE_URL=postgres://…`. On startup the server applies any pending
  migrations (Kysely's migrator; the history is in `kysely_migration`) and refuses to start if
  it can't. Tables: `design` (one row, JSONB), `app_state` (one JSONB row per application, with
  its `version` and `ticked_at`), `event` (the append-only log: `app_id`, `item_id`,
  `item_number`, `seq`, `at`, `kind`, the full audit entry as JSONB;
  `UNIQUE (app_id, item_id, seq)`), and the projections `item` and `work_item` with an `outbox`.

Every command runs in one `Storage.transact`: under the application's row lock it catches the
clock up, runs on a copy of the state, and commits the state, audit entries, projection rows,
outbox rows and clock time together, or nothing. A lock not granted within 5 seconds answers
`503` (busy). Several servers can share one database: each `LISTEN`s for the others' commits
and reloads, and one server per application (the holder of its advisory lock) moves the clock.
Locking is per application; per item waits for the engine split (M1). Outbox rows are written
but nothing sends them yet (M4). The Helm chart is in
[`deploy/helm/modus`](../../deploy/helm/modus).
