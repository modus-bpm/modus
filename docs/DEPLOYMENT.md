# Deploying Modus BPM

Modus BPM ships as one container image, `ghcr.io/modus-bpm/modus`, that holds the studio and the
server. This guide covers running it on a laptop, on a single VM, on Kubernetes as a hosted
(SaaS) service, and self-hosted in a closed network. Each section says plainly what works
today and what is planned.

New here? Start with [GETTING-STARTED.md](GETTING-STARTED.md). Before real work goes on a server,
go through the [production checklist](PRODUCTION.md). Identity-provider setups (Entra ID, Okta,
Google, Keycloak) and connecting your own systems are in [AUTHENTICATION.md](AUTHENTICATION.md).

- [What is real today](#what-is-real-today)
- [Run it locally](#run-it-locally)
- [A single VM](#a-single-vm)
- [Kubernetes and SaaS](#kubernetes-and-saas)
- [Self-hosted and air-gapped](#self-hosted-and-air-gapped)
- [Webhooks](#webhooks), [Attachments](#attachments), [Sign-in](#sign-in)
- [Configuration reference](#configuration-reference)
- [Health and readiness](#health-and-readiness)
- [Backups and upgrades](#backups-and-upgrades)
- [The assistant and your data](#the-assistant-and-your-data)

## What is real today

| Area | Today | Planned |
| --- | --- | --- |
| Packaging | One image (amd64 and arm64), Docker Compose, a Helm chart, CI that builds every PR and publishes `main` | Signed images, release bundles |
| Storage | **PostgreSQL** (`DB_DIALECT=postgres`, the Compose default): design, each application's live state, the event log, item and work-item projections and an outbox, all written in one transaction per command, with versioned migrations run at startup. Or **in memory**, snapshotted to JSON files in `DATA_DIR`. | Per-item locking (after M1); SQL Server (M6), Oracle (v1.1) behind the same storage ports |
| Scale | On PostgreSQL, several replicas share one database, one command at a time per application. In memory, one process. | Roles split across deployments |
| Design | The first design (the sample, or an empty one with `MODUS_SAMPLE_DATA=false`) is written at the first start only. After that the stored design is what runs, and designers change it from the Studio in Live: save (workflow maps as drafts), publish a version, move work in flight. Every replica picks a change up without a restart. | Roles from the identity provider's claims |
| Identity | A setting, `MODUS_AUTH` ([Sign-in](#sign-in)): `none` (the caller says who they are), `password` (one shared password, for demos) or `oidc` (an identity provider; tested against Keycloak). Machine tokens in each. | Entra ID, Okta and Login.gov tested; roles and groups from claims; SAML; SCIM group sync |
| Tenancy | One organization per installation | Tenant id in every key; Postgres row-level security for hosted; a database per tenant for regulated customers |
| Observability | JSON logs on stdout, live counts per step (`/overview`), OCEL 2.0 export, Prometheus metrics (`/api/metrics`) | OpenTelemetry traces |
| Outbox | Every message is posted to configured webhook endpoints, signed, with retries, shared by all replicas ([Webhooks](#webhooks)) | Email from Modus BPM, REST and MCP connectors (M4) |
| Assistant | Claude through read-only tools when `ANTHROPIC_API_KEY` is set; the built-in interpreter otherwise | |
| Attachments | Files are uploaded to the server and kept in PostgreSQL, or under `DATA_DIR/files` with the memory store ([Attachments](#attachments)) | S3-compatible storage for large files; virus scanning |
| Forms and look | A form design per object type and the Workspace's look are part of the design: saved, versioned by revision and sent to every replica like the rest of it | |

> **The default trusts whoever calls.** With `MODUS_AUTH=none` anyone who can reach the API can
> act as anyone, administrators included, so it is for your own machine. The server refuses to
> start with `none` on any interface but loopback (see [Sign-in](#sign-in)), and Compose
> publishes the port on `127.0.0.1` only. Before other people can reach a server, set
> `MODUS_AUTH=password` (a demo) or `MODUS_AUTH=oidc` (real work), and serve it over https.

## Run it locally

From a clone, with Node.js 22 and pnpm (via `corepack enable`):

```bash
pnpm install
pnpm dev                                      # the studio alone, simulating in the browser: http://localhost:5180
pnpm --filter @modus-bpm/server dev           # the API: http://127.0.0.1:8787/api

# The studio served by the server, as in the image:
pnpm --filter @modus-bpm/studio build
STATIC_DIR=$PWD/apps/studio/dist pnpm --filter @modus-bpm/server dev
# Its Monitor, Workspace and designer pages work on the server; the Live / Simulation switch keeps the in-browser simulation.

# The production bundle (one file, no node_modules needed to run it):
pnpm --filter @modus-bpm/server build
STATIC_DIR=$PWD/apps/studio/dist node apps/server/dist/server.mjs
```

The server on a local PostgreSQL (any 16–18; the Compose one is fine):

```bash
POSTGRES_PORT=5432 docker compose up -d postgres   # PostgreSQL 18 on 127.0.0.1:5432
DB_DIALECT=postgres DATABASE_URL=postgres://modus:modus-dev-only@127.0.0.1:5432/modus \
  pnpm --filter @modus-bpm/server dev
TEST_DATABASE_URL=postgres://modus:modus-dev-only@127.0.0.1:5432/modus \
  pnpm --filter @modus-bpm/server test:pg      # the storage contract suite against it
```

`pnpm test` runs the contract suite against the memory adapter only and skips Postgres unless
`TEST_DATABASE_URL` is set; `test:pg` fails without it. Each Postgres test works in a schema of its
own and drops it afterwards, so it never touches the tables Modus BPM itself uses.

With Docker:

```bash
docker compose up --build                     # Modus BPM and PostgreSQL: http://localhost:8787
ANTHROPIC_API_KEY=… docker compose up -d      # with the language-model assistant
docker compose down                           # stop; the postgres-data volume keeps the state
docker compose down -v                        # stop and delete the data
DB_DIALECT=memory docker compose up --no-deps modus   # no database: JSON snapshots in modus-data
```

Compose starts `postgres` (PostgreSQL 18, data in the `postgres-data` volume, published on
`127.0.0.1:$POSTGRES_PORT`, or when that is unset on a free port Docker picks, so a PostgreSQL
already on 5432 doesn't stop it; `docker compose port postgres 5432` says which) and starts `modus` once Postgres reports healthy, with
`DB_DIALECT=postgres` and a `DATABASE_URL` pointing at it. Modus BPM applies its schema migrations
at startup. The password is a development-only default (`modus-dev-only`); set
`POSTGRES_PASSWORD` in an untracked `.env` before the volume is first created (it is spliced
into the connection string, so use URL-safe characters). Two optional profiles hold
extras: `nats` (NATS JetStream with an MQTT listener, for event ingest; on the roadmap, not used
yet) and `keycloak` (an identity provider with a development realm, for trying
[`MODUS_AUTH=oidc`](#sign-in)). They never start unless named:
`docker compose --profile nats up -d`.

Or run the image directly (in memory, unless you pass `DB_DIALECT` and `DATABASE_URL`). With sign-in
off, publish the port on this machine only and say so with `MODUS_PUBLISHED_HOST`:

```bash
docker run -d --name modus -p 127.0.0.1:8787:8787 -e MODUS_PUBLISHED_HOST=127.0.0.1 \
  -v modus-data:/data ghcr.io/modus-bpm/modus:main
```

To let other machines reach it, publish it on all interfaces (`-p 8787:8787`, no
`MODUS_PUBLISHED_HOST`) and turn sign-in on (`-e MODUS_AUTH=password -e MODUS_AUTH_PASSWORD=…`).

## A single VM

The simplest real deployment: one Linux VM with Docker Engine and the Compose plugin.

1. Copy `docker-compose.yml` to the VM (or clone the repository) and point it at a published
   release instead of building: in the `modus` service, delete the `build: .` line and set
   `image: ghcr.io/modus-bpm/modus:0.2.0`. Pin a release like this rather than `latest`, so an
   upgrade happens when you choose it (see [Backups and upgrades](#backups-and-upgrades)).
2. Keep secrets out of the file. Put them in a `.env` next to it, readable only by the
   operator (`chmod 600 .env`), or export them in the shell that runs Compose:
   ```bash
   ANTHROPIC_API_KEY=…
   MODUS_AUTH=oidc            # or password for a demo; see Sign-in
   MODUS_SESSION_SECRET=…
   ```
3. Compose publishes the port on localhost only. Put a TLS proxy in front. With Caddy, which gets
   certificates automatically and streams Server-Sent Events without buffering:
   ```bash
   docker compose up -d
   ```
   ```caddyfile
   modus.example.com {
     reverse_proxy 127.0.0.1:8787
   }
   ```
   The proxy lets everyone reach the server, and the server can't see that, so the sign-in from
   step 2 is what keeps strangers out. Don't run a proxied server with `MODUS_AUTH=none`.
4. `restart: unless-stopped` brings Modus BPM and Postgres back after a reboot. Back up the
   database (see [Backups](#backups-and-upgrades)).

Sizing: an idle server uses about 50 MB of memory. Memory grows with the number of live items,
since every server keeps each application's live state in memory (Postgres stores it, it does
not page it); 1 GB is plenty for pilots.

## Kubernetes and SaaS

The chart is in `deploy/helm/modus`. It needs Kubernetes 1.27 or later and Helm 3.

```bash
kubectl create namespace modus
# Optional: the language-model assistant. Prefer External Secrets, Sealed Secrets or a CSI
# driver in production; never commit the key.
kubectl -n modus create secret generic modus-anthropic --from-literal=ANTHROPIC_API_KEY="$ANTHROPIC_API_KEY"
# Sign-in: the pods refuse to start with MODUS_AUTH=none (see Sign-in). A shared password here;
# use oidc for real work.
kubectl -n modus create secret generic modus-sign-in \
  --from-literal=MODUS_AUTH_PASSWORD='<a password to hand out, 8+ characters>' \
  --from-literal=MODUS_SESSION_SECRET="$(openssl rand -hex 32)"
cat > sign-in.yaml <<'YAML'
config:
  extraEnv:
    - { name: MODUS_AUTH, value: password }
    - { name: MODUS_AUTH_PASSWORD, valueFrom: { secretKeyRef: { name: modus-sign-in, key: MODUS_AUTH_PASSWORD } } }
    - { name: MODUS_SESSION_SECRET, valueFrom: { secretKeyRef: { name: modus-sign-in, key: MODUS_SESSION_SECRET } } }
YAML

helm install modus deploy/helm/modus -n modus -f sign-in.yaml \
  --set image.tag=main \
  --set assistant.existingSecret=modus-anthropic \
  --set ingress.enabled=true --set ingress.className=nginx \
  --set ingress.hosts[0].host=modus.example.com --set ingress.hosts[0].paths[0].path=/ \
  --set ingress.hosts[0].paths[0].pathType=Prefix
```

What the chart creates: one Deployment per entry in `deployments` (by default a single
all-in-one deployment), a Service on the pods that play the `api` role, a ConfigMap with the
non-secret settings, a PersistentVolumeClaim for `/data` (memory only; kept on uninstall), a ServiceAccount
without an API token, and optionally an Ingress, a HorizontalPodAutoscaler and a
PodDisruptionBudget. Pods run as user 1000 with a read-only root filesystem, no capabilities
and the runtime-default seccomp profile.

**With `database.dialect: memory` (the default) the chart runs one pod.** It fails to render
with more than one replica, more than one deployment, or autoscaling, because each pod would
hold its own copy of the live state. The Deployment uses the `Recreate` strategy, so an upgrade
has a short gap while the old pod stops and the new one loads.

**With `database.dialect: postgres` you can run several replicas.** Point
`database.existingSecret` at a Secret holding `DATABASE_URL`; the server migrates the schema at
startup. Then set `deployments.all.replicas`, or turn on `autoscaling`, and turn on
`podDisruptionBudget` once you run two or more. The Deployment uses `RollingUpdate` unless you
set `deployments.<name>.strategy: Recreate` (needed once when upgrading from a release before M2;
see [Upgrades](#backups-and-upgrades)).

```bash
helm install modus deploy/helm/modus -n modus -f sign-in.yaml --set image.tag=main \
  --set database.dialect=postgres --set database.existingSecret=modus-db \
  --set deployments.all.replicas=3 --set podDisruptionBudget.enabled=true
```

### Several replicas on PostgreSQL

Every replica serves every request and keeps each application's state in memory. A command locks
its application's row in Postgres, so commands to one application run one at a time across all
replicas, and commands to different applications run in parallel. Each commit sends a
`NOTIFY`; the other replicas reload that application, so their reads and live streams catch up
within moments. One replica per application, the one holding its advisory lock, moves the
clock (timers, SLAs, escalations, retries). If it stops, another takes over on its next tick.

- **`503` busy.** A command waits up to 5 seconds (`lock_timeout`) for its application's row. If
  another replica still holds it, the command fails with `503`, a `Retry-After: 5` header and
  "Another server is busy with this application. Try again shortly." Nothing changed; retry it.
- **Stalled transactions.** A command's transaction may not run a statement for more than 30
  seconds (`statement_timeout`) or sit idle for more than 15 (`idle_in_transaction_session_timeout`).
  Postgres then ends it and releases the row, so a hung or cut-off replica can't hold an
  application for the others.
- **Readiness.** Each replica keeps one extra connection open to `LISTEN` for the others'
  changes. While that connection is down, `/api/ready` answers `503` so traffic goes to replicas
  that are current. When it comes back, the replica reloads every application.
- **Connections.** Each replica uses up to `DB_POOL_MAX + 1` connections (the pool, default 10,
  plus the listening one), all from `DATABASE_URL`. Replicas × (`DB_POOL_MAX` + 1), plus the
  extra pods a rolling update starts, must stay under Postgres `max_connections` minus its
  reserved connections (`superuser_reserved_connections` and any others), or under your pooler's
  limit. In the chart, set `database.poolMax`. `DATABASE_URL` must point at Postgres directly or
  at a session-mode pooler (PgBouncer `pool_mode = session`). Transaction pooling breaks `LISTEN`
  and the session advisory locks that pick each clock's ticker.

To try two replicas with Compose, uncomment `modus-2` in `docker-compose.yml`, run
`docker compose up -d`, and open http://localhost:8787 and http://localhost:8788 side by side.

To put 1-3 replicas under load on your machine, run `pnpm load`; see
[tools/load/README.md](../tools/load/README.md). Its numbers are for comparing runs, not for
sizing production.

### Ingress and TLS

Set `ingress.tls` and let cert-manager issue the certificate:

```yaml
ingress:
  enabled: true
  className: nginx
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt
    # The live stream is Server-Sent Events: no buffering, long reads.
    nginx.ingress.kubernetes.io/proxy-buffering: "off"
    nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
  hosts:
    - host: modus.example.com
      paths: [{ path: /, pathType: Prefix }]
  tls:
    - secretName: modus-tls
      hosts: [modus.example.com]
```

### Roles and scaling

Every process can play six roles. Today each process plays all of them (`MODUS_ROLES` is
accepted and logged). On PostgreSQL you scale out by adding replicas of the all-in-one
deployment; in memory you scale up. Once processes honor their roles, the same image runs as
separate deployments, each scaled on its own signal:

| Role | Does | Scales on |
| --- | --- | --- |
| `api` | REST edge, search, the assistant, the studio's files | requests per second, CPU |
| `engine` | Commands against the process engine (per-application locks in SQL; per item later) | command latency |
| `automation` | Outbox dispatch, REST and MCP connectors, worker job leases | outbox depth |
| `scheduler` | Timers, SLAs, escalations, retries | due-timer backlog (few replicas, claims with `SKIP LOCKED`) |
| `ingest` | Stream intake and triage from NATS, MQTT or Kafka | consumer lag |
| `realtime` | The live stream to studios and workspaces | open connections |

`values.yaml` shows the split (`deployments.api`, `deployments.engine`, …) as a commented example.

### Multi-tenancy (planned)

Modus BPM is designed to be hosted for many organizations from one installation:

- **Tenant id in every key and every query**, enforced by the storage ports so application code
  can't forget it. Events, items, work items, timers and the outbox are all keyed by tenant.
- **Hosted SaaS:** one PostgreSQL cluster shared by tenants, with **row-level security** as
  defense in depth (each transaction sets the tenant; policies filter every table).
- **Regulated customers:** a **database per tenant** (or a dedicated installation), selected by
  the tenant's connection string, for hard separation, separate keys and separate backups.

`TENANT_MODE=multi` is accepted today with a warning and changes nothing. **The way to separate
customers today is one Helm release per customer**, each in its own namespace with its own
volume, Secret and host name.

### Secrets

The chart only references Secrets that already exist; it never creates one from values:

| Value | Secret key | Used for |
| --- | --- | --- |
| `assistant.existingSecret` | `assistant.apiKeyKey` (default `ANTHROPIC_API_KEY`) | The language-model assistant |
| `database.existingSecret` | `database.urlKey` (default `DATABASE_URL`) | PostgreSQL storage (`database.dialect: postgres`) |
| `webhooks.existingSecret` | every key, as an environment variable | Webhook secrets named by `secretEnv` (or `WEBHOOK_URL` and `WEBHOOK_SECRET`) |

### Observability

Logs are JSON on stdout (Fastify's pino logger) with a request id per request; health and
readiness probes are only logged when they fail. Collect them with your cluster's log agent.
Live numbers per step are at `GET /api/apps/:app/overview`, and the event log exports as OCEL 2.0
for process-mining tools at `GET /api/apps/:app/export/ocel`. OpenTelemetry traces (click →
command → job → connector call) are planned.

**Prometheus metrics** are at `GET /api/metrics`, for administrators. Scrape with a machine token
that belongs to an administrator (`MODUS_API_TOKENS=u_admin:<token>`):

```yaml
scrape_configs:
  - job_name: modus
    metrics_path: /api/metrics
    authorization: { credentials: <the token> }
    static_configs: [{ targets: ['modus.example.org:8787'] }]
```

They hold counts only, never anything of an item:

| Metric | What it says |
| --- | --- |
| `modus_commands_total`, `modus_command_failures_total`, `modus_command_seconds` | Commands per application, how many threw, and how long they took (a histogram). `kind="tick"` is the clock moving on its own. |
| `modus_items`, `modus_items_finished_total`, `modus_items_held` | Items in flight, finished so far by result, and held in memory (finished ones included). |
| `modus_branches` | Branches of items in flight by state: `stuck` and a growing `unassigned` are worth an alert. |
| `modus_jobs` | Automated calls by service: `open` (waiting for a worker) and `leased`. A growing `open` means no worker is polling. |
| `modus_state_version`, `modus_clock_minutes`, `modus_clock_behind_seconds` | The state this server holds, and how long since its clock was committed. |
| `process_resident_memory_bytes`, `nodejs_heap_used_bytes`, `process_cpu_seconds_total`, `modus_build_info` | The process, and the release running. |

Each server reports its own: scrape every replica (in Kubernetes, the pods behind the service).

## Self-hosted and air-gapped

Modus BPM is built to run where nothing leaves the network.

- **No phone-home.** There is no telemetry. The studio loads nothing from the internet. The
  server makes outbound connections only to the Anthropic API, and only when
  `ANTHROPIC_API_KEY` is set; leave it unset and the built-in assistant answers offline.
- **Offline bundle.** On a connected machine, copy the image (both architectures) and package
  the chart; carry the files across; load them into your registry:
  ```bash
  skopeo copy --all docker://ghcr.io/modus-bpm/modus:sha-abc1234 oci-archive:modus-sha-abc1234.tar
  helm package deploy/helm/modus                                 # modus-0.2.0.tgz
  # inside:
  skopeo copy --all oci-archive:modus-sha-abc1234.tar docker://registry.internal/modus:sha-abc1234
  helm install modus modus-0.2.0.tgz --set image.repository=registry.internal/modus --set image.tag=sha-abc1234
  ```
  `docker save` / `docker load` work too for a single architecture. Pin by digest
  (`--set image.digest=sha256:…`) so what was reviewed is what runs.
- **Building from source inside** needs the npm packages: run `pnpm fetch` outside to fill a
  pnpm store, carry it in, and build with `pnpm install --offline --frozen-lockfile`.
- **What's in the image.** `/app/server.mjs` (the bundled server), `/app/public` (the studio),
  `/app/LICENSE`, `/app/NOTICE` and `/app/THIRD-PARTY-NOTICES.txt` (the license of every package
  bundled into the server). Nothing else is installed on top of `node:22-alpine`.
- **SBOM and signing.** Images pushed from CI carry a BuildKit SBOM (SPDX) and SLSA provenance
  attestation: `docker buildx imagetools inspect ghcr.io/modus-bpm/modus:main --format '{{ json .SBOM }}'`.
  Planned: keyless cosign signatures in CI with a verification policy you can enforce
  (Kyverno or the Sigstore policy controller), CycloneDX SBOMs attached to releases, signed
  Helm charts, and a NIST 800-53 control mapping.

## Webhooks

Every outbox message (`job.ready` when a service job is ready, `notify` for notifications and
escalations) is posted to the webhook endpoints you configure, signed, at least once. Use them to
send email, post to chat or wake a worker; sending email from Modus BPM itself comes in M4.

Every server runs a sender. Servers sharing a PostgreSQL database share the work: each delivery is
claimed by one of them at a time, and a server that dies mid-send loses its claim after 60 seconds,
when another takes it. With no endpoint configured, messages are marked sent at once.

The memory store keeps deliveries in the process only: a restart loses pending and failed ones
(and unsent messages). Its message ids keep growing across restarts, so receivers can still drop
ids they have seen.

### Settings

| Variable | What it does |
| --- | --- |
| `WEBHOOK_URL` + `WEBHOOK_SECRET` | One endpoint, named `default`, for every message. |
| `WEBHOOKS_FILE` | A JSON file listing endpoints (below). Can be combined with the two above. |
| `WEBHOOKS_ALLOW_HTTP` | `true` allows `http://` URLs, for receivers inside the cluster and tests. Otherwise `https://` only. |
| `WEBHOOKS_KEEP_DAYS` | Days to keep messages that went out (default 7). |
| `WEBHOOKS_KEEP_FAILED_DAYS` | Days to keep messages with a failed delivery (default 30). |

```json
[
  { "name": "ops", "url": "https://hooks.example.com/modus", "secretEnv": "OPS_HOOK_SECRET", "kinds": ["notify"] },
  { "name": "erp", "url": "https://erp.example.com/in", "secretEnv": "ERP_HOOK_SECRET", "apps": ["app_invoice"] }
]
```

`name` is 1 to 40 of `a-z 0-9 _ -`. `secretEnv` names the environment variable that holds the
secret (`secret` inline also works, but keep secrets out of files you commit). Secrets are at
least 16 characters. `apps` and `kinds` are optional filters; leave them out for everything. URLs
may not carry a username or password. A bad file, a missing secret or a bad URL stops the server
at startup with a message that names the problem; the startup line lists each endpoint's name,
host and filters, never its secret or path.

### The request

```http
POST /modus HTTP/1.1
Content-Type: application/json
User-Agent: Modus-Webhooks/1
Modus-Signature: t=1791896001,v1=5f1c…
Modus-Delivery: 42

{"id":42,"kind":"notify","appId":"app_invoice","itemId":"o_17","createdAt":"2026-10-13T12:53:20.000Z",
 "payload":{"at":95,"kind":"notify","nodeId":"n_reject","text":"Email to Vendor Contact Email: “Invoice INV-17 was rejected”"}}
```

`id` (also in `Modus-Delivery`) is the outbox message id. A message can arrive more than once, so
drop ids you have already handled. A `job.ready` payload is
`{ tokenId, serviceId, nodeId, attempt }`. A `notify` payload is the item's audit entry, so an
escalation also arrives as `kind: "notify"`, with `payload.kind` set to `"escalated"`. `Modus-Signature` holds the time the request was signed
(`t`, Unix seconds) and `v1`, the hex HMAC-SHA256 of `"<t>.<raw body>"` with the endpoint's
secret.

### Verifying the signature (Node)

```js
import { createHmac, timingSafeEqual } from 'node:crypto'

// rawBody: the request body exactly as received (a string), before any JSON parsing.
function verify(secret, rawBody, header) {
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.trim().split('=')))
  const t = Number(parts.t)
  if (!Number.isInteger(t) || Math.abs(Date.now() / 1000 - t) > 300) return false // older than 5 min
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest()
  const got = Buffer.from(parts.v1 ?? '', 'hex')
  return got.length === expected.length && timingSafeEqual(got, expected)
}
```

Answer with any 2xx once you have the message. Answer quickly: a request times out after 10
seconds.

### Retries and giving up

- A 2xx is delivered.
- Network errors, timeouts, 408, 429 and 5xx are retried after 10 s, 30 s, 2 min, 10 min and 1 h,
  then every hour. A longer `Retry-After` is honored.
- Any other answer fails at once, including 3xx: redirects are not followed.
- An endpoint this server doesn't know (another pod may, during a rollout) is retried on the same
  schedule.
- No retry is scheduled past 24 hours after the first attempt (or after an administrator's retry):
  a delivery still failing then fails.

Each endpoint has its own delivery, so a failing endpoint never delays or repeats another. The
status and the first 500 characters of the answer are kept; failures are logged with the endpoint's
name and status.

### Administration

Administrators only (`403` for everyone else):

| Route | What it does |
| --- | --- |
| `GET /api/admin/outbox?status=failed\|pending\|delivered&limit=100` | Deliveries, newest message first, with attempts, the last status and error. Endpoints appear by name only. `limit` is 1 to 500. |
| `POST /api/admin/outbox/:id/retry` | Send a message again: its failed deliveries go back to pending, due now, with a fresh 24-hour schedule. `404` when it has none failed. |

### Helm

```yaml
webhooks:
  endpoints:
    - name: ops
      url: https://hooks.example.com/modus
      secretEnv: OPS_HOOK_SECRET
      kinds: [notify]
  existingSecret: modus-webhooks   # a Secret with a key OPS_HOOK_SECRET
  allowHttp: false
  keepDays: 7
  keepFailedDays: 30
```

```bash
kubectl create secret generic modus-webhooks --from-literal=OPS_HOOK_SECRET="$(openssl rand -hex 32)"
```

The chart writes the list to `webhooks.json` in its own `<release>-modus-webhooks` ConfigMap,
mounts it at `/etc/modus/webhooks.json` and sets `WEBHOOKS_FILE`. It refuses an inline `secret`,
keys other than `name`, `url`, `secretEnv`, `apps` and `kinds`, and `secretEnv` without
`existingSecret`. Every key of `existingSecret` becomes an environment variable, so `secretEnv`
names resolve; it may instead hold `WEBHOOK_URL` and `WEBHOOK_SECRET` for a single endpoint.
Changing the list or the settings rolls the pods (checksum annotations). The checksums don't
cover Secrets: after rotating a webhook secret, restart the pods
(`kubectl -n modus rollout restart deploy/modus-all`). With an empty list and no Secret, nothing
is rendered.

### Known limits

- A slow endpoint holds a sending round for up to 10 seconds (the timeout); other deliveries
  claimed in that round wait for it.
- The outbox list isn't scoped per application: it shows every application's deliveries, because
  roles are organization-wide.
- Each server routes messages with its own endpoint list. During a rollout that adds an endpoint,
  messages that old pods fan out are not sent to the new endpoint.

## Attachments

A file field on a form takes real files. A file is uploaded to the server, which keeps its bytes
and says in the item's data what the file is: its name, size, kind, SHA-256, and who uploaded it
when.

| Variable | Default | What it does |
| --- | --- | --- |
| `ATTACHMENT_MAX_MB` | `25` | The largest file an upload may be, in megabytes (1 to 1024). A field can ask for less. |
| `ATTACHMENT_KEEP_UNUSED_HOURS` | `24` | Hours an uploaded file waits for an item to take it. A file from an abandoned form or a refused command is deleted after that. |

**Where the bytes are.** With PostgreSQL, in the `file` table (`bytea`), so they are in the same
backup as everything else and every replica reads the same files. With the memory store, under
`DATA_DIR/files`: one file per upload, named by its id, beside a small `.json` that says what it
is. Without `DATA_DIR` they live in memory and are gone at a restart.

**Who can get a file.** Someone who can read the field it sits in, on that item, as the item stands
now. Field security applies: a file in a field hidden from you is not sent to you. Before an item
has taken a file, only its uploader can fetch it. A write may name only files its caller uploaded
(or ones the item already holds), and what the item's data says about a file always comes from
storage, never from the caller.

**How a file is sent.** As a download (`Content-Disposition: attachment`,
`X-Content-Type-Options: nosniff`, a sandboxing `Content-Security-Policy`), so nothing in an
uploaded file can run as a page of your site. Pictures, PDFs and plain text can be shown in the
browser when asked for (`?inline=1`); everything else is only ever saved.

**In front of the server.** A proxy or ingress has a body-size limit of its own, often 1 MB. Raise
it to match: with ingress-nginx, the annotation `nginx.ingress.kubernetes.io/proxy-body-size: 30m`;
with nginx, `client_max_body_size 30m;`. With Helm, `attachments.maxMb` and
`attachments.keepUnusedHours` set the two variables.

**Per field.** In the Studio, a file field can limit the file types it takes (`pdf, png, jpg`), how
many files, and how large each may be. The server enforces the same limits on every write.

### Known limits

- A file is read into memory whole while it is uploaded or sent, and PostgreSQL holds it in a row.
  That suits documents and scans; it is the wrong place for video or files of hundreds of megabytes.
  S3-compatible storage behind the same port is planned.
- Files are not scanned for malware. Put a scanner in front of the upload route if you need one.
- A file taken off an item stays stored (the item's history still names it) but can no longer be
  fetched. Nothing deletes it yet.
- Downloads are not written to the item's history.

## Sign-in

`MODUS_AUTH` says how the server learns who is calling. Pick by who can reach it. This section is
the reference; [AUTHENTICATION.md](AUTHENTICATION.md) walks through it, with a setup for each
identity provider.

| `MODUS_AUTH` | Who gets in | Who they are | Use it for |
| --- | --- | --- | --- |
| `none` (default) | Anyone who can reach the server | Whoever they say (the `x-user-id` header; the Studio's "Working as" and "Acting as") | Your own machine: it refuses to start where others can reach it |
| `password` | Anyone with the one shared password | Whoever they choose, as above | A demo for a team to try: it keeps strangers out, it does not tell people apart |
| `oidc` | People your identity provider signs in, who are also people in the Modus BPM design | Themselves; `x-user-id` is ignored | Real work |

With `none`, the server refuses to start unless only this machine can reach it: `HOST` is a
loopback address (`127.0.0.1`, the default outside the image), or, in a container, the port is
published on loopback and `MODUS_PUBLISHED_HOST=127.0.0.1` says so (Compose sets it from
`MODUS_BIND`). The image listens on `0.0.0.0`, so `docker run -p 8787:8787` with sign-in off stops
with a message saying what to set. A proxy in front makes a loopback server reachable from
everywhere without the server knowing: turn sign-in on before you add one.

In `password` and `oidc` everything under `/api` needs a sign-in, except the health and
readiness probes and the sign-in routes themselves (`/api/session` and `/api/auth/*`). The Studio itself still loads for anyone: without signing in it is the
simulation in the browser, with a **Sign in** button that turns on Live.

### A demo with a shared password

```bash
MODUS_AUTH=password
MODUS_AUTH_PASSWORD=<what you hand out, 8+ characters>
MODUS_SESSION_SECRET=<32+ random characters, e.g. openssl rand -hex 32>
```

Everyone who has the password can act as any person in the design, administrators included:
that is the point of a demo, and the reason not to keep real work behind it. Five wrong
passwords in a minute from one address (thirty from everywhere) pause sign-in for a minute.

### An identity provider (OIDC)

```bash
MODUS_AUTH=oidc
MODUS_PUBLIC_URL=https://modus.example.org        # where browsers reach Modus BPM
MODUS_OIDC_ISSUER=https://id.example.org/realms/modus
MODUS_OIDC_CLIENT_ID=modus
MODUS_OIDC_CLIENT_SECRET=<from the provider>      # leave out for a public client
MODUS_OIDC_ADMINS=you@example.org                 # the first administrators
MODUS_SESSION_SECRET=<32+ random characters>
```

At the provider, register a client for the authorization code flow with PKCE (S256) and the
redirect address `<MODUS_PUBLIC_URL>/api/auth/callback`.

- **Who a sign-in is.** The provider's `email` claim (or the claim named in
  `MODUS_OIDC_CLAIM`, such as `preferred_username`) is matched, ignoring case, against each
  person's **Sign-in name** on the Studio's People page. Nobody is matched by id.
- **The first administrator.** Someone whose claim is listed in `MODUS_OIDC_ADMINS` is added to
  the design as an administrator at their first sign-in. They give everyone else a sign-in
  name. Only administrators can change sign-in names, and no two people share one.
- **Everyone else** who signs in at the provider but has no sign-in name in Modus BPM is told so
  and gets nothing.
- **Unverified addresses are refused.** With the `email` claim, the provider must also send
  `email_verified: true`. Set `MODUS_OIDC_TRUST_EMAIL=true` only for a provider whose addresses
  your organization assigns and that doesn't send the flag. For Entra ID prefer
  `MODUS_OIDC_CLAIM=preferred_username`.
- **Leaving.** Removing a person from the design ends their sign-in at once. Signing out of
  Modus BPM does not sign out of the provider.

Tested against Keycloak 26. Any provider with OIDC discovery should work; Entra ID, Okta and
Google have not been tried yet, and Login.gov (`private_key_jwt`) is not supported yet. Roles
and groups stay in the Modus BPM design: nothing is read from the provider's group claims yet.

To try it on your machine, the Compose file has a Keycloak with a development realm (client
`modus`, people `admin@example.org` and `clerk@example.org`, every secret `modus-dev-only`):

```bash
docker compose --profile keycloak up -d keycloak
pnpm --filter @modus-bpm/studio build
MODUS_AUTH=oidc MODUS_PUBLIC_URL=http://localhost:8787 \
  MODUS_OIDC_ISSUER=http://localhost:8180/realms/modus MODUS_OIDC_ALLOW_HTTP=true \
  MODUS_OIDC_CLIENT_ID=modus MODUS_OIDC_CLIENT_SECRET=modus-dev-only \
  MODUS_OIDC_ADMINS=admin@example.org STATIC_DIR=../studio/dist \
  pnpm --filter @modus-bpm/server start
```

The server and the browser must reach the provider at the same address, so the `modus`
container in Compose cannot use this Keycloak as `localhost`: run the server on the host as
above, or point it at a provider with a real name.

### Sessions

A sign-in is a cookie signed with `MODUS_SESSION_SECRET` (HttpOnly, SameSite=Lax, and Secure
behind https), good for `MODUS_SESSION_HOURS`. Nothing is stored, so every replica with the
same secret accepts it. Without the variable each process makes its own secret at startup:
sign-ins end at a restart and replicas refuse each other's, so set it for anything but a
quick try. Changing it signs everyone out.

### Machines

Workers and scripts send `Authorization: Bearer <token>`. `MODUS_API_TOKENS` lists them as
`personId:token`, comma-separated, each token 24 or more characters; a caller with a token
acts as that person, in every mode. Give a machine its own person in the design, with only
the roles it needs.

A worker that takes jobs for a service needs more than a token: in the Studio, open the service
under **Integrations** and add the worker's person to **May run its jobs**. Only the people
listed there, and administrators, can poll that service's jobs or report a result, and only an
administrator can change the list. A worker for one service cannot answer for another.

```bash
MODUS_API_TOKENS=u_worker:$(openssl rand -hex 24)
curl -H "Authorization: Bearer $TOKEN" https://modus.example.org/api/apps
```

### Known limits

- The Studio's designer pages show a signed-in person who is not a designer the simulation,
  with a note that they can't change the server's design.
- A person's sign-in name goes out with the design, so colleagues can read it.
- The load tools and the live smoke check sign in with `x-user-id` only (`MODUS_AUTH=none`).
- The Helm chart has no values for these yet: pass them through `extraEnv`, the secrets from
  a Secret.

## Configuration reference

Every setting is an environment variable, read and checked once at startup by
`apps/server/src/config.ts`. An empty value counts as unset. Invalid values stop the server with
a message that names the variable.

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8787` | Port the HTTP server listens on. |
| `HOST` | `127.0.0.1` (image: `0.0.0.0`) | Interface to bind. |
| `DATA_DIR` | unset (image: `/data`) | Where the in-memory store writes its files: `design.json`, `state-<app>.jsonl`, `events.jsonl`. Unset: nothing is written and a restart starts from the sample design. Ignored, with a warning, for `postgres`. |
| `TIME_SCALE` | `1` | Simulated minutes per real minute for timers, due dates and escalations. Demos may run faster. |
| `MODUS_SAMPLE_DATA` | `true` | What the first start writes when storage holds no design yet. `true`: the sample organization and its three applications. `false`: no applications, people or groups; the starter templates and the registered services they call; and, unless `MODUS_AUTH=oidc`, one administrator (`u_admin`, no sign-in name). With `oidc`, name the first administrators in `MODUS_OIDC_ADMINS`. Ignored once a design is stored. Helm: `config.sampleData`. |
| `STATIC_DIR` | unset (image: `/app/public`) | A built studio to serve at `/`, with single-page-app fallback. `/api/*` stays the API. Unset: API only. The directory must contain `index.html`. |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. |
| `ANTHROPIC_API_KEY` | unset | Turns on the language-model assistant. Secret: never logged. |
| `MODUS_ASSISTANT_MODEL` | `claude-opus-5-5` | The Claude model the assistant uses. |
| `MODUS_ASSISTANT_EFFORT` | `medium` | Reasoning effort: `low`, `medium`, `high`, `xhigh`, `max`, or `off` for models without the setting. |
| `MODUS_ASSISTANT_FALLBACKS` | `default` | `default` lets the API retry a declined question on its recommended fallback model; `off` for models or platforms without server-side fallback. |
| `DB_DIALECT` | `memory` (Compose: `postgres`) | Storage: `memory` or `postgres`. `mssql` and `oracle` are validated (with `DATABASE_URL`) and then refused with a clear message until their adapters ship. |
| `DATABASE_URL` | unset | Connection string, required for a SQL dialect: `postgres://` or `postgresql://` (`mssql://` or `sqlserver://`, `oracle://` later). Secret: the startup log shows only host, port and database. Ignored, with a warning, for `memory`. |
| `DB_POOL_MAX` | `10` | Most database connections each process keeps in its pool, 1 to 200 (`postgres`). Each process also holds one more to listen for other replicas' changes. Ignored, with a warning, for `memory`. |
| `WEBHOOK_URL` | unset | One webhook endpoint (`default`) for every outbox message; needs `WEBHOOK_SECRET`. See [Webhooks](#webhooks). |
| `WEBHOOK_SECRET` | unset | Signs requests to `WEBHOOK_URL`, at least 16 characters. Secret: never logged. |
| `WEBHOOKS_FILE` | unset (Helm: `/etc/modus/webhooks.json` when endpoints are listed) | A JSON file of webhook endpoints with filters. |
| `WEBHOOKS_ALLOW_HTTP` | `false` | `true` allows `http://` webhook URLs. |
| `WEBHOOKS_KEEP_DAYS` | `7` | Days to keep outbox messages that went out, 1 to 365. |
| `WEBHOOKS_KEEP_FAILED_DAYS` | `30` | Days to keep outbox messages with a failed delivery, 1 to 365. |
| `ATTACHMENT_MAX_MB` | `25` | The largest uploaded file, in megabytes, 1 to 1024 ([Attachments](#attachments)). |
| `ATTACHMENT_KEEP_UNUSED_HOURS` | `24` | Hours an uploaded file waits for an item before it is deleted, 1 to 720. |
| `MODUS_AUTH` | `none` | How the server learns who is calling: `none`, `password` or `oidc`. See [Sign-in](#sign-in). With `none` on any interface but loopback the server refuses to start. |
| `MODUS_PUBLISHED_HOST` | unset (Compose: `MODUS_BIND`, default `127.0.0.1`) | In a container, the host address its port is published on. A loopback address lets `MODUS_AUTH=none` start with `HOST=0.0.0.0`. |
| `MODUS_AUTH_PASSWORD` | unset | The shared password for `MODUS_AUTH=password`, 8 or more characters. Secret: never logged. |
| `MODUS_SESSION_SECRET` | a random one per start | Signs the sign-in cookies, 32 or more characters. Every replica needs the same one. Secret: never logged. |
| `MODUS_SESSION_HOURS` | `12` | Hours a sign-in lasts. |
| `MODUS_PUBLIC_URL` | unset | Where browsers reach Modus BPM. Required for `oidc` (the redirect address is `<it>/api/auth/callback`); `https://` here marks cookies Secure. |
| `MODUS_OIDC_ISSUER` | unset | The identity provider's issuer address. Required for `oidc`; `https://` unless `MODUS_OIDC_ALLOW_HTTP=true`. |
| `MODUS_OIDC_CLIENT_ID` | unset | The client registered for Modus BPM at the provider. Required for `oidc`. |
| `MODUS_OIDC_CLIENT_SECRET` | unset | The client's secret; leave unset for a public client. Secret: never logged. |
| `MODUS_OIDC_CLAIM` | `email` | The claim matched against people's sign-in names. |
| `MODUS_OIDC_SCOPES` | `openid email profile` | Scopes asked of the provider. |
| `MODUS_OIDC_ADMINS` | unset | Comma-separated claim values added as administrators at their first sign-in. |
| `MODUS_OIDC_TRUST_EMAIL` | `false` | `true` takes an `email` claim without `email_verified: true`. |
| `MODUS_OIDC_ALLOW_HTTP` | `false` | `true` accepts an `http://` issuer (a local Keycloak). |
| `MODUS_API_TOKENS` | unset | Machine tokens, `personId:token` comma-separated, 24 or more characters each. Secret: never logged. |
| `TENANT_MODE` | `single` | `multi` is planned; accepted with a warning, runs as one tenant. |
| `MODUS_ROLES` | all six | Comma-separated roles this process plays (`api,engine,automation,scheduler,ingest,realtime`). Unknown roles stop the server; a subset is accepted with a warning and every role still runs. |
| `NODE_ENV` | image: `production` | Standard Node.js setting. |
| `NODE_OPTIONS` | image: `--enable-source-maps` | Stack traces point at the TypeScript sources. |

The example worker (`apps/server/examples/worker.ts`) reads `MODUS_URL` (default
`http://127.0.0.1:8787`) and `SERVICE` (the service id whose jobs it polls).

## Health and readiness

| Endpoint | Meaning | Use for |
| --- | --- | --- |
| `GET /api/health` | The process is up and serving: `{ ok: true, apps }`. | Liveness probe, Docker `HEALTHCHECK`, load-balancer checks |
| `GET /api/ready` | The design and state are loaded, storage answers (for Postgres, a `select 1`), the server is receiving other replicas' changes, and it is not shutting down: `200 { ok: true, apps, storage }`, or `503` while stopping, while the database is unreachable, or while the listening connection is down. | Readiness probe |

On `SIGTERM` the server stops accepting connections (new requests get `503`), ends open live
streams, finishes in-flight commands, gives up its clocks and closes its database connections,
then exits; this takes well under a second, inside the default 30-second grace period. Every
commit is already stored, so there is nothing to write on the way out. The
image's `HEALTHCHECK` calls `/api/health` every 30 seconds.

If Postgres goes away while the server runs, readiness turns `503` (the reason goes to the log,
not the response) and changes are refused with `503` and `Retry-After`. A command either commits
everything (state, audit entries, projections, outbox) or nothing, so a refused command changed
nothing and can be retried. Reads keep working from memory. At startup the server exits with a
message if it cannot reach the database or apply its migrations (Compose and Kubernetes restart
it).

## Backups and upgrades

**PostgreSQL:** back up the database with your usual tooling: `pg_dump` for a logical copy, or
base backups with WAL archiving (pgBackRest, Barman, a managed service's point-in-time
recovery). With Compose:

```bash
docker compose exec -T postgres pg_dump -U modus -Fc modus > modus-$(date +%F).dump
docker compose exec -T postgres pg_restore -U modus -d modus --clean < modus-2026-10-06.dump   # restore
```

Each command commits the state, its events, the projections and the outbox in one transaction,
so a dump of a running database is consistent. Uploaded files are in the same database (the `file`
table), so the dump holds them too; expect it to be as large as what people have attached.

**In memory:** back up the `/data` volume, which holds `files/` (uploaded files), `design.json` (applications, workflows,
people), `state-<app>.jsonl` (every live item, work item and counter) and `events.jsonl` (the
append-only audit trail). Each change appends one line to the application's state log: its
version, clock time, counters and the items it changed. Once the log has grown past a full
snapshot of the state, a change rewrites it as one full line instead, through a temporary file
and an atomic rename. A torn last line (a crash or a copy mid-append) is skipped on load, so
copying a running volume never yields half a change, but the state and event files can be a
change apart. For an exact point in time, stop the container first or take a volume snapshot.
Data directories from before the log (`state-<app>.json` and `meta-<app>.json`) load as they
are, and their first change converts them.

```bash
# Compose: archive the volume
docker run --rm -v modus_modus-data:/data:ro -v "$PWD":/backup alpine \
  tar czf /backup/modus-$(date +%F).tgz -C /data .

# Kubernetes: a CSI VolumeSnapshot of the modus-data claim, or copy the files out
POD=$(kubectl -n modus get pods -l app.kubernetes.io/instance=modus -o jsonpath='{.items[0].metadata.name}')
kubectl -n modus cp "$POD":/data ./modus-backup
```

**Restore** by putting the files back into an empty volume and starting Modus BPM.

**Upgrades:** pull the new tag and restart (`docker compose pull && docker compose up -d`, or
`helm upgrade modus deploy/helm/modus --reuse-values --set image.tag=…`). Back up first. The
stored `design.json` always wins over the sample design built into the image; delete it to pick
up a new sample. The same holds on PostgreSQL: the sample is written only when the `design` table
is empty, and a stored design is never replaced or patched from the image. With PostgreSQL, the
server applies pending schema migrations at startup (recorded in the `kysely_migration` table).
A Helm pre-upgrade migration job is planned, and SQL Server and Oracle installs will get migration
scripts DBAs can review and run.

The state itself (the snapshots, and the JSON in PostgreSQL's rows) is stamped with its format on
every change. A server reads its own format and older ones. It refuses to start on a state a newer
release wrote, and a running server refuses a newer release's changes (answering `503`), with a
message saying to upgrade it. So going back to an older release after an upgrade that raised the
format means restoring a backup from before the upgrade. Every release so far writes format 1.

**Upgrading Helm from a release before M2** (before one transaction per command): the old pods
don't know about versions, other replicas or the clock lock. During a rolling update an old pod
would keep writing its whole state every few seconds, tick its own clock and number its own log
entries, so changes would be lost, timers would fire twice and log writes would fail. Stop the
old pods first, once:

```bash
helm upgrade modus deploy/helm/modus -n modus --reuse-values --set image.tag=… \
  --set deployments.all.strategy=Recreate
# afterwards, roll again as usual:
helm upgrade modus deploy/helm/modus -n modus --reuse-values --set deployments.all.strategy=
```

(Scaling to zero first, `kubectl -n modus scale deploy/modus-all --replicas=0`, works too.)
Compose is unaffected: `docker compose up -d` stops the old container before starting the new
one. Going back to a release before M2 means restoring a backup: once migration `0002` has run,
the older server refuses to start because it doesn't know that migration.

From now on pods roll while one of them migrates, so the release before a migration keeps
running against the new schema for a moment. Every migration must work with the previous
release, with one exception so far:

**Upgrading Helm to migration `0005_item_state`** (each item's state in its own row): an older
pod reads the whole state from `app_state`, which no longer holds the items, so for the moment
both run it would show empty worklists and could write wrong counters. Stop the old pods first,
once, with `deployments.all.strategy=Recreate` as above. The migration itself runs at startup,
like every other, and rewrites every item's row (about half a second for 3,500 items on a laptop).

**Upgrading to the release with webhooks** (migration `0003`): messages written before it were
never sent, and the migration marks them sent, so the first sender doesn't post that backlog as
new. Only messages committed after the upgrade go to your endpoints.

## The assistant and your data

With `ANTHROPIC_API_KEY` set, `POST /api/apps/:app/assistant` answers with Claude. Each request
sends Anthropic:

- a fixed system prompt and tool list (the same for everyone, cached);
- the question and the recent conversation the client sent;
- a short context block: the application's name and description, the item types with the field
  labels **this person** may see, the workflows' step labels, and the person's name, title and
  groups;
- the results of the tools the model calls: search hits, one item, the person's own work, the
  process overview, help text. Every tool runs as the person asking, so fields hidden from them
  never reach the model.

The tools only read; the model can't change anything. Each answer may take up to six rounds of
tool calls. If the key is missing, rejected, rate-limited or unreachable, or the model declines,
the built-in interpreter answers instead and the response says why (`source: 'built-in'`, with a
`notice`). Leave the key unset where nothing may leave the network.
