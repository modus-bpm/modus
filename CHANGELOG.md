# Changelog

What changed in each release of Modus BPM. Releases are tagged `vX.Y.Z` and published as
container images at `ghcr.io/modus-bpm/modus:X.Y.Z`. Before upgrading a server, read the
entries since your release and see
[docs/DEPLOYMENT.md, "Backups and upgrades"](docs/DEPLOYMENT.md#backups-and-upgrades).

## Unreleased

### Added

- Getting started guide (`docs/GETTING-STARTED.md`), sign-in and integration guide with
  identity-provider setups (`docs/AUTHENTICATION.md`), API reference (`docs/API.md`) and
  production checklist (`docs/PRODUCTION.md`).
- Security policy, code of conduct, issue templates and this changelog.
- `MODUS_SAMPLE_DATA=false` (Helm: `config.sampleData: false`): a server's first start makes a
  design with no applications or people instead of the sample organization. It keeps the starter
  templates and the services they call, and one administrator unless people sign in with OIDC.
- The Studio's application menu removes an application. A server refuses while the application
  has items.

### Fixed

- The Studio no longer hangs on "Loading the server's design…" when the server's design has no
  applications. The Studio and the Workspace show how to make the first one.
- Saving a new workflow to a server no longer says it was saved as a draft: a new workflow runs
  at once, as its version 1.
- `docker compose up` no longer fails when something on the machine already uses port 5432:
  Compose publishes its PostgreSQL on `POSTGRES_PORT` when set, and otherwise on a free port.

## 0.2.0 (2026-12-06)

The first tagged release: the browser Studio and Workspace, and the server.

### The product

- **Studio** for designers and administrators: object types with generated forms and a forms
  designer, line items, file fields, linked lists, the visual workflow designer (people steps,
  automated steps, decisions, parallel split and join, subflows, timers), starter templates by
  department, drafts and published versions, field security, branding, the Monitor and the
  what-if lab.
- **Workspace** for people doing the work: home, my work, queues, dispatch board, supervise, my
  requests, new request, search and Ask Modus.
- Three sample applications: Invoice Processing, Fleet Vehicle Requests and Video Security
  Operations.

### The server

- One container image (amd64 and arm64) serving the API and the Studio on one port; Docker
  Compose and a Helm chart.
- PostgreSQL storage, or in memory with JSON snapshots. Several replicas can share one database.
- One transaction per command: state, audit entries, projections, outbox and clock commit
  together.
- A durable clock that catches up in short commits after time away.
- Each command copies and compares only the items it can change.
- Sign-in as a setting: off (this machine only), a shared password, or OIDC; machine tokens.
  With sign-in off, the server refuses to start where other machines can reach it, and Compose
  publishes on `127.0.0.1`.
- The worker job protocol for automated steps, with each answer fenced to its lease.
- Idempotent creates with `Idempotency-Key`.
- Stored state stamped with its format; a server refuses state a newer release wrote.
- Signed webhooks from an outbox, with retries.
- Attachments stored on the server and sent only to people who may read the field.
- Ask Modus with Claude when `ANTHROPIC_API_KEY` is set, or the built-in interpreter.
- Prometheus metrics at `/api/metrics`.
- OCEL 2.0 export of the event log.
