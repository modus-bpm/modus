# Before real work: the production checklist

What to set up before people depend on a Modus BPM server. Each item links to the details in
[DEPLOYMENT.md](DEPLOYMENT.md) or [AUTHENTICATION.md](AUTHENTICATION.md).

## Know what you're running

Modus BPM is early. These limits hold today:

- **One installation serves one organization.**
- **A new server starts with the sample organization and its three applications**, unless
  `MODUS_SAMPLE_DATA=false` is set before its first start. Then it starts with no applications and
  no people, keeping the starter templates. Nothing arrives in the samples by themselves. Sample
  people can be removed, and so can a sample application until items have been created in it.
- **Each server keeps every application's items in memory**, finished ones included. PostgreSQL
  stores them, but it doesn't page them out, so memory grows with the number of items ever made.
  1 GB is plenty for a pilot; watch `modus_items_held` and the process memory (see
  [Monitor it](#10-monitor-it)).
- **One command at a time per application**, across all replicas. That is plenty for a team or a
  department, and it is why commands never conflict.
- **Automated steps are done by your workers.** Modus BPM hands out jobs; it doesn't call REST,
  MCP or email services by itself yet.

## The checklist

### 1. Pin a release

Use a release tag such as `ghcr.io/modus-bpm/modus:0.2.0`, not `latest` or `main`, so upgrades
happen when you choose them. Images are published for amd64 and arm64.

### 2. Store it in PostgreSQL

Set `DB_DIALECT=postgres` and `DATABASE_URL`. Compose does this by default; a managed PostgreSQL
service works too (tested on PostgreSQL 14 and 18). The server creates and migrates its tables at
startup. Keep the in-memory store (`DB_DIALECT=memory`) for trying things: it is one process
writing JSON files. Several replicas can share one database:
[DEPLOYMENT.md, "Several replicas on PostgreSQL"](DEPLOYMENT.md#several-replicas-on-postgresql).

### 3. Turn sign-in on

- `MODUS_AUTH=oidc` with your identity provider, and `MODUS_OIDC_ADMINS` for the first
  administrators: [AUTHENTICATION.md](AUTHENTICATION.md).
- `MODUS_SESSION_SECRET`: 32 or more random characters, the same on every replica.
- `MODUS_PUBLIC_URL`: the `https` address people use.

The server refuses to start with sign-in off where other machines can reach it, but a reverse
proxy can hide that from it. Never put a proxy in front of a server with `MODUS_AUTH=none`.

### 4. Serve it over HTTPS

Terminate TLS at a reverse proxy or ingress and forward to port 8787. The live stream is
Server-Sent Events, so turn off response buffering and allow long reads:

- **Caddy** works as is: [DEPLOYMENT.md, "A single VM"](DEPLOYMENT.md#a-single-vm).
- **nginx**: `proxy_buffering off;` and `proxy_read_timeout 3600s;` on the location, and send
  `X-Forwarded-Proto`.
- **Kubernetes ingress-nginx**: [DEPLOYMENT.md, "Ingress and TLS"](DEPLOYMENT.md#ingress-and-tls).

### 5. Keep secrets in a secret store

The session secret, the OIDC client secret, `MODUS_API_TOKENS`, the database password,
`WEBHOOK_SECRET` and `ANTHROPIC_API_KEY` go in an untracked `.env` (`chmod 600`) or a Kubernetes
Secret, never in a file you commit: [DEPLOYMENT.md, "Secrets"](DEPLOYMENT.md#secrets).

### 6. Set up people and accounts

- Add your people on **People & Security**, each with the sign-in name your provider sends.
- Keep at least two administrators, so one leaving doesn't lock you out of the Monitor and
  sign-in names.
- Give each program its own account and token, with only the groups and roles it needs, and list
  each worker's account under its service's **May run its jobs**.
- Remove the sample people you don't need.

### 7. Run your workers

Each automated step needs a worker polling its service. Run workers as services of their own
(a container, a systemd unit) with a machine token, and restart them on failure. A job waiting
with no worker shows in `modus_jobs{state="open"}`. Start from `apps/server/examples/worker.ts`
or the protocol in [API.md](API.md).

### 8. Webhooks and attachments, if you use them

- **Webhooks:** set `WEBHOOK_URL` and `WEBHOOK_SECRET` (or `WEBHOOKS_FILE` for several
  endpoints), and verify `Modus-Signature` on every request:
  [DEPLOYMENT.md, "Webhooks"](DEPLOYMENT.md#webhooks).
- **Attachments** are stored in the database, so it grows with what people attach. Set
  `ATTACHMENT_MAX_MB` to your limit: [DEPLOYMENT.md, "Attachments"](DEPLOYMENT.md#attachments).

### 9. Back up, and test a restore

Back up PostgreSQL with `pg_dump` on a schedule, or your provider's point-in-time recovery. Each
command commits in one transaction, so a dump of a running database is consistent. Restore one
into a scratch database before you need to:
[DEPLOYMENT.md, "Backups and upgrades"](DEPLOYMENT.md#backups-and-upgrades).

### 10. Monitor it

- **Probes:** `GET /api/health` (the process is up) and `GET /api/ready` (storage answers and the
  server isn't shutting down). Neither needs a sign-in.
- **Metrics:** `GET /api/metrics` in Prometheus format, scraped with an administrator's machine
  token: [DEPLOYMENT.md, "Observability"](DEPLOYMENT.md#observability).
- **Logs:** JSON on stdout, one request id per request.

Alerts worth having:

```yaml
groups:
  - name: modus
    rules:
      - alert: ModusCommandsFailing        # storage trouble or a bug, not a refused request
        expr: increase(modus_command_failures_total[10m]) > 0
      - alert: ModusWorkStuck              # an item that can't continue: no matching path, a failed call
        expr: sum by (app) (modus_branches{state="stuck"}) > 0
        for: 15m
      - alert: ModusJobsWaiting            # jobs nobody is taking: is the worker running?
        expr: sum by (app, service) (modus_jobs{state="open"}) > 0
        for: 15m
      - alert: ModusNotReady
        expr: up{job="modus"} == 0
        for: 5m
```

### 11. Plan upgrades

Back up, change the image tag, and restart (`docker compose pull && docker compose up -d`, or
`helm upgrade`). Schema migrations run at startup. Stored state is stamped with its format, and a
server refuses state a newer release wrote, so going back after an upgrade means restoring the
backup you took first: [DEPLOYMENT.md, "Backups and upgrades"](DEPLOYMENT.md#backups-and-upgrades).
Read the [changelog](../CHANGELOG.md) before each upgrade.

### 12. Decide about the assistant

Ask Modus answers questions about the work. Without `ANTHROPIC_API_KEY` it uses the built-in
offline interpreter, and nothing leaves your network. With a key it uses Claude, with read-only
tools limited to what the person asking may see:
[DEPLOYMENT.md, "The assistant and your data"](DEPLOYMENT.md#the-assistant-and-your-data).

## Getting help

Questions and deployment stories: [GitHub Discussions](https://github.com/modus-bpm/modus/discussions).
Bugs: [GitHub Issues](https://github.com/modus-bpm/modus/issues). Security problems: see
[SECURITY.md](../SECURITY.md), and please don't open a public issue for one.
