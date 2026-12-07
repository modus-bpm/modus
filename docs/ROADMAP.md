# Roadmap

Status of the capabilities the [competitive analysis](research/competitive-analysis.md#6-best-features-to-adopt)
ranked, plus what Modus BPM already does. *Working* means it works end to end in the browser
Studio (simulated) and in the engine the server runs; *First version* means the server path
works in a first form; *Done* means it is built and tested on the server.

## Next

The next work is what one organization needs to run its real work on a Modus BPM server for months,
not days. An architecture review on November 13, 2026 set the order:

1. **A command costs what it touches.** *Started: a live clock no longer looks at every item every
   minute, and a server back from time away catches up in short commits (measured: a week away with
   20,000 timers took the server down; it is now under two seconds). A command copies and compares
   only the items in flight and the ones it changes, not every finished item (measured at 30,000
   items, 28,600 of them finished: from about 88 ms of copying and comparing per command to 13 ms).*
   Still to do: finished items stay in memory for good. Move them out of the working state.
2. **State that survives upgrades, and jobs that cannot be answered twice.** *Done: stored state
   is stamped with its format, and a server refuses to start on (or apply) a state a newer release
   wrote; a job's answer is checked against the lease it was taken under, so a worker whose lease
   ran out (and went to another worker) is refused, and so is an answer meant for an earlier
   attempt; and creates accept an `Idempotency-Key`, so a retried create makes one item.*
3. **Running one deployment**: backups and restore, and upgrades. *Done: the server refuses to
   start with sign-in off where other machines can reach it, and Compose publishes on
   `127.0.0.1` (pulled forward from M2); Prometheus metrics at `/api/metrics`.*

Done first:

- **Attached files are real.** A file field uploads to the server, which keeps the bytes (in
  PostgreSQL, or a directory with the memory store) and sends a file only to someone who may read
  the field it is in. See [DEPLOYMENT.md](DEPLOYMENT.md#attachments).
- **A forms designer and branding.** Design each object type's form on a canvas that is the form
  itself, and give the Workspace your organization's name, logo, colors and style.
- **Who may take the event log out, and who may answer for a service.** The OCEL export is for
  administrators and auditors and leaves out the fields hidden from them; a service's jobs can be
  taken and finished only by its listed workers and administrators.
- **A starter library of ready-made templates** by department, and a new application from any of them
  ([TEMPLATES.md](TEMPLATES.md)).
- **Sign-in is a setting** (`MODUS_AUTH`): the `x-user-id` header for a laptop, one shared
  password for a demo, or OIDC (tested against Keycloak) where the server knows who each
  person is. Machines use tokens. See [DEPLOYMENT.md](DEPLOYMENT.md#sign-in).

And on a served Studio in Live:

- The **Workspace on the server**: it works the server's live work through the API (see
  [ARCHITECTURE.md](ARCHITECTURE.md#the-studio-on-a-server-the-workspace-m3)).
- **Designing on the server**: the designer pages edit the server's design, save it, publish a
  workflow's draft as a version and move work in flight, and every replica runs the result
  without a restart (see
  [ARCHITECTURE.md](ARCHITECTURE.md#the-studio-on-a-server-designing-m3)).

Still waiting until a real deployment shows the need: the rest of the M1 engine split, locking
per item, several organizations on one deployment, and the M5 load targets.

## Model and design

| Capability | Status |
| --- | --- |
| Dynamic object types, generated forms, numbering, title and summary fields | Working |
| Forms designer: the form as the canvas, drag and drop, resize by pulling an edge, one to four columns, section looks and colors, labels above or beside, callouts, space, pictures; tablet and phone widths | Working |
| Branding: the Workspace's name, logo, colors, typeface, corners, room, field and label styles, side panel, own style rules; per organization and per application | Working |
| File uploads stored on the server, with per-field limits on kind, number and size | Done |
| Per-step form layouts; conditional sections (show when a field has a value) | Planned |
| S3-compatible storage for large files; malware scanning hook; retention for removed files | Planned |
| Line items (table fields): typed columns, calculated columns, totals, row limits; rules on rows (count, sum, any/every row) | Working |
| Linked (cascading) lists | Working |
| Visual workflow designer with live counts on every step | Working |
| Draft → publish with workflow versions: what changes, a note, who uses it (new items, in-flight items too, nobody yet), version history, restore a version as the draft | Working |
| Migration of in-flight items to a new version, with a preview of the steps to map: at publish, all of an old version's items, or one item | Working |
| Decisions on object metadata (ordered rules + Otherwise) | Working |
| Parallel split (all / inclusive) and join (all / first / N-of-M, cancel the rest) | Working |
| Subflows (call a reusable process; route on its named ending); blow a step out into a subflow | Working |
| Timers | Working |
| Templates: save a workflow, stamp it into any app with field mapping | Working |
| Starter library: ready-made templates by department ([list](TEMPLATES.md)); start a new application from one | Working |
| Templates as files: export one or many, import with keep both / replace / skip; the starter library is the files in `templates/` | Working |
| Event-stream, API, schedule and inbox start triggers (modeled; simulated arrivals) | Working (ingest planned M5) |
| DMN decision tables bound to object fields | Planned |
| Case handling: stages, milestones, ad-hoc tasks | Planned |
| Natural language → draft workflow (always editable as a diagram) | Planned |
| Try a draft before publishing: run the live state forward with and without the new version (new items only, or work in flight moved too) and compare; steps the draft adds or changes marked on the map | Working |
| BPMN 2.0 XML export / import | Planned |

## Work and people

| Capability | Status |
| --- | --- |
| Load balanced, queue (claim / get next), distribution groups (dispatchers), direct, from a field (retain familiar) | Working |
| Priority and due dates; urgency-ordered queues and baskets | Working |
| Expedite: ahead of urgent work, faster clocks, fast-lane rules, per-process policy (who, reason, factor), simulated rate | Working |
| Expedite budget per process (cap the share of expedited work) | Planned |
| Task and process supervisors (Supervise page: reassign, return, release on behalf, retry, priority, expedite, redistribute); escalations notify supervisors | Working |
| Organization roles: administrator, designer, auditor | Working |
| Escalation (raise priority, notify, return to dispatchers) | Working |
| Reassign within group, delegate, return, redistribute evenly, move, release on behalf, cancel | Working |
| End-user Workspace: home, basket, queues, dispatch board, my requests, new request, work form | Working |
| Out of office (availability) and "reassign their work" | Working |
| Separation of duties ("not the same person as step X"), enforced in allocation, claims, delegation and dispatch | Working (engine) |
| Capability / skills-based allocation, shifts and business calendars | Planned |
| Mobile Workspace (PWA) for field users such as officers | Planned |
| Search: one query language (words, phrases, filters on any field or line-item column), ranking, snippets, facets, field security | Working |
| Ask Modus: built-in plain-language search and help (offline) | Working |
| Ask Modus with an AI model (Claude, tool use scoped to the person) | First version (server) |
| Database-backed search (Postgres full-text, trigram, field/row indexes); similar items (pgvector); OpenSearch for very large tenants | Planned (M3+) |

## Automation and integration

| Capability | Status |
| --- | --- |
| Service registry: REST, MCP, worker pools, AI agents, email; capacity, status, typed outputs | Working |
| Retries, failure path, hand to a person, stop for an administrator; take work off automation | Working |
| Worker job protocol (poll with lease, complete with outputs, fail) | First version |
| Outbox sender: signed webhooks with retries, shared by every replica, admin list and retry | Done |
| REST/OpenAPI connector, MCP client connector, email from Modus BPM | Planned (M4) |
| Worker SDKs (TypeScript, Python, .NET, Java) | Planned (M4) |
| Processes exposed as MCP tools (other agents can start and query them) | Planned |
| Stream ingest (NATS JetStream / MQTT / Kafka) with triage and bulk create | Planned (M5) |

## Visibility and control

| Capability | Status |
| --- | --- |
| Live heat map, bottleneck detection (people and automated steps), SLA breaches | Working |
| Monitor: KPIs, work in flight over time, workload per person, services, activity, item explorer | Working |
| Monitor on the server: the served Studio shows the server's live state, with a switch back to the simulation | Done (M3) |
| Complete audit history per item | Working |
| What-if lab on the live state (staffing, handling time, arrivals, distribution, capacity, outages), apply to design | Working |
| Three-layer field security enforced by the engine; security matrix; "check as a person" | Working |
| Process mining export: OCEL 2.0 JSON (studio and API) | Working |
| XES export; simulation calibrated from history | Planned (M5) |
| Predicted SLA breach, AI-assisted routing suggestions | Later |

## Platform

| Capability | Status |
| --- | --- |
| Same engine in browser and server (live mode) | First version |
| REST API + live stream (SSE) | First version |
| Workspace on the server: the served Studio's Workspace works the server's live work through the API (home, my work and its form, queues, dispatch board, supervise, requests, new request, search, Ask Modus), kept current from the stream, with a switch back to the simulation | Done (M3) |
| Designing on the server: the served Studio saves the design (workflow maps as drafts, the rest at once), publishes a draft as a version for new items or for items in flight too, moves items between versions with the step mapping, restores a version as the draft and forecasts a draft on the live state; replicas pick it up without a restart | Done (M3) |
| PostgreSQL storage: design, live state and the event log, with migrations at startup; Compose runs Modus BPM on Postgres by default | Done (M2) |
| One transaction per command: state, audit entries, item and work-item projections, outbox and clock commit together | Done (M2) |
| Durable clock: one replica per application moves it (advisory lock); a restart catches it up | Done (M2) |
| Several replicas on one PostgreSQL database; changes reach the others through LISTEN/NOTIFY | Done (M2) |
| Outbox messages (`job.ready`, `notify`) written in each command's transaction, then sent to webhooks | Done |
| Locking per application: one command at a time across replicas | Done (M2) |
| Locking per item | Later (after M1) |
| Prometheus metrics for each server (`/api/metrics`, administrators): commands and their duration, items, branches by state, jobs open and leased, clock, process | Done |
| Load tests (local harness): `pnpm load` runs 1-3 servers on a throwaway Postgres under k6 and saves a comparable report ([tools/load](../tools/load/README.md)) | Done |
| Load targets: 100 signals/s sustained, 1,000 concurrent Workspace users | Planned (M5) |
| Sign-in as a setting: none, a shared password, or OIDC (authorization code + PKCE; tested against Keycloak); machine tokens | Done |
| OIDC against Entra ID, Okta and Login.gov (`private_key_jwt`); roles and groups from the provider's claims | Planned |
| SAML sign-in, SCIM group sync | Planned (M6) |
| Backup, restore and upgrade runbooks for a running deployment | Next |
| Cost per command independent of how many items exist; finished items out of memory; a due-time index for timers | Next |
| Version stamp on stored state; fenced job completion; idempotent creates | Done |
| Audit log with a per-item hash chain; a log of design changes | Planned |
| SQL Server adapter (certified) | Planned (M6) |
| Oracle adapter (certified) | Planned (v1.1) |
| One container image (server + studio), Docker Compose, Helm chart (several replicas on PostgreSQL), GHCR images | Done |
| Multi-tenancy (pooled with row-level security, database per tenant, dedicated cells), SaaS control plane | Planned (M6) |
| Air-gapped bundle, SBOM and signed images | Planned (M5–M6) |

See [ARCHITECTURE.md](ARCHITECTURE.md#from-first-release-to-production-milestones) for the milestone plan and
[TECH-STACK.md](TECH-STACK.md) for the full technology stack.
