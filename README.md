# Modus BPM

*As in modus operandi: the way your organization gets things done.*

**An open-source process manager where the model is the system.** Draw a process, watch work
move through it, find the bottleneck, test a fix, and change it — on the same model that runs
the work.

<p>
  <a href="https://modus-bpm.github.io/modus/"><b>Try the live demo</b></a> ·
  <a href="docs/GETTING-STARTED.md"><b>Get started</b></a> ·
  <a href="docs/AUTHENTICATION.md">Sign-in and integration</a> ·
  <a href="docs/API.md">API</a> ·
  <a href="docs/DEPLOYMENT.md">Deploy</a> ·
  <a href="docs/PRODUCTION.md">Production checklist</a> ·
  <a href="docs/CONCEPTS.md">Concepts</a> ·
  <a href="docs/ROADMAP.md">Roadmap</a>
</p>

![The studio: an invoice process with live counts, parallel steps and a subflow](docs/images/studio.jpg)

Modus BPM is for organizations whose work moves through people and systems: approvals,
requests, case work — and also processes that aren't "business" at all, like camera signals
screened by AI, enriched in parallel, and routed to the officer who should look. Business
people can read and change every step. Administrators see the whole picture: how many items
are at each step right now, where work piles up, who is overloaded, and what would happen if
they changed something.

> **Status: early.** Try the Studio and the Workspace in your browser with sample data, or run
> Modus BPM on premises or in the cloud: one container image with Docker Compose or the Helm chart,
> on PostgreSQL (several replicas on one database) or in memory, with sign-in. Served by it, the
> Workspace, the Monitor and the designer pages work on the server's design and live work. See the
> [roadmap](docs/ROADMAP.md).

## What it does

**Design**

- **Dynamic object types** with generated forms, **line items** (an invoice's lines with
  calculated totals), **file uploads** stored on the server, and **linked lists** (Model Year →
  Make → Model).
- A **forms designer**: the form is the canvas. Drag fields onto it, pull an edge to resize,
  style each section, add headings, callouts and pictures, and check it at tablet and phone width.
- **Branding**: give the Workspace your organization's name, logo, colors, type and field style,
  for everyone or per application, with your own style rules for the rest.
- A **visual workflow designer**: people steps, automated steps, decisions on field values and
  line items ("any line where Category is Software"), **parallel split / join** (all, first one
  wins, N of M), **subflows**, timers.
- **Starter templates** by department — invoice approval, new hire onboarding, access request,
  work order, public records request, building permit review and [the rest](docs/TEMPLATES.md). Start a new
  application from one, or add it to an application you have.
- **Templates of your own**: save any workflow, stamp it into another application with a field
  mapping, or blow a single step out into its own subflow. Templates are files: export them to
  share or keep, and import the ones others send.
- **Drafts and versions**: change the map freely, then **publish** a new version for new items
  only, for items in flight too (choosing where work at removed steps goes), or for nobody yet.
  Every version is kept with a note, you can see which items run on which, and move them to the
  latest one at a time or all at once.

**Work**

- Five ways to hand out work: **load balanced**, **queue** (claim / get next), **distribution
  groups** (dispatchers hand each item out), **direct**, and **the person named on the item**.
- **Priorities and due dates**, escalation, reassign within a group, delegate, return — and
  **expedite**: flag an item to jump every queue with faster clocks and a fast lane, under a
  per-process policy.
- **Supervisors** for processes and for individual steps, plus **roles** (administrator,
  designer, auditor). Supervisors see everything at their steps and can reassign, release on
  behalf, re-prioritize, expedite and rebalance.
- An end-user **Workspace**: home dashboard, my basket, queues, a dispatch board, my requests,
  new request, the work form with field security applied, **search** across everything you may
  see (`is:overdue amount>10k vendor:acme`), and **Ask Modus**, a chat that answers questions
  about the work in plain words.

**Automate**

- A **service registry**: REST/OpenAPI, **MCP servers**, **worker pools** (registered services
  that poll for jobs), **AI agents**, email — each with capacity, status and typed outputs.
- Retries, a *Failed* path, or hand the work to a person; administrators can take work off an
  automated step at any time.

**Control**

- **Live counts and bottlenecks** on the map, including automated steps that run out of capacity.
- **What-if lab**: copy the live state, change staffing, handling time, arrivals, distribution
  or capacity, run both forward with the same random numbers, compare — then apply the fix.
- **Field security** in three layers (sensitive fields, workflow locks, step access), enforced
  by the engine, with a security matrix and "check as a person".
- A complete **audit history** for every item, exportable as **OCEL 2.0** for process mining.

<table>
  <tr>
    <td width="50%"><img src="docs/images/workspace.jpg" alt="The Workspace: a watch commander's basket and the work form, with field security applied"><br><sub><b>Workspace.</b> What people doing the work see: their basket by priority and due date, and the form with exactly what they may change at this step.</sub></td>
    <td width="50%"><img src="docs/images/what-if.jpg" alt="What-if: raising GPU capacity clears the AI detection backlog"><br><sub><b>What-if.</b> Double the GPU pool behind AI detection: 231 more camera events handled in 8 hours, and the bottleneck moves to dispatch.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/search-ask.jpg" alt="Search with matches inside line items, and Ask Modus answering a question with the search it ran"><br><sub><b>Search and Ask Modus.</b> Words and filters across every field and line item you may see, and plain-language questions that show the search they ran.</sub></td>
    <td width="50%"><img src="docs/images/supervise.jpg" alt="Supervise: a watch commander's escalated dispatches, with an expedited event at the top"><br><sub><b>Supervise.</b> A watch commander sees what escalated to her, expedited work first, and can reassign, release or re-prioritize on the spot.</sub></td>
  </tr>
</table>

![Camera events: AI detection on a GPU worker pool, four enrichment checks in parallel, dispatch, and an incident-report subflow](docs/images/camera-triage.png)

## Three sample applications

| Application | Shows |
| --- | --- |
| **Invoice Processing** | ERP matching with manual fallback, routing by amount, a dispatched approval step that becomes a bottleneck, an exception **subflow**, and a **parallel** pay-and-file step. |
| **Fleet Vehicle Requests** | Cascading lists, dispatched reviews, and a purchase subflow that asks three dealers in parallel and continues after **two of three** reply. |
| **Video Security Operations** | 120 camera events an hour screened by a **GPU worker pool**, four enrichment checks in parallel (watchlist over **MCP**, adjacent cameras, clip export, an **AI agent**), watch commanders dispatching officers, and an incident-report subflow that goes back to the officer who responded. |

## Get started

**In your browser, nothing to install:** the [live demo](https://modus-bpm.github.io/modus/)
runs the Studio and the Workspace on a simulated sample organization.

**On your machine, one command** (Docker): the server, with the Studio and the API on one port.

```bash
docker run --rm -p 127.0.0.1:8787:8787 -e MODUS_PUBLISHED_HOST=127.0.0.1 ghcr.io/modus-bpm/modus:0.2.0
```

Open http://localhost:8787. Sign-in is off, so it only answers this machine. With PostgreSQL, the
way you'd run it for real: clone this repository and run `docker compose up --build`.

**Then follow [GETTING-STARTED.md](docs/GETTING-STARTED.md)**: walk an item through a process,
answer an automated step with your own worker, publish a change, set it up for your organization
and put it on a server with sign-in.

## Documentation

| You want to | Read |
| --- | --- |
| Try it and learn your way around | [Getting started](docs/GETTING-STARTED.md) · [Demo script](docs/DEMO.md) · [Concepts](docs/CONCEPTS.md) · [Templates](docs/TEMPLATES.md) |
| Sign people in with your identity provider (Entra ID, Okta, Google, Keycloak...) | [Sign-in and connecting your systems](docs/AUTHENTICATION.md) |
| Connect your applications, workers and webhooks | [API reference](docs/API.md) · [Platform overview](docs/PLATFORM-OVERVIEW.md) |
| Deploy it with Docker, Compose or Kubernetes | [Deployment](docs/DEPLOYMENT.md) · [Production checklist](docs/PRODUCTION.md) |
| Understand how it works inside | [Architecture](docs/ARCHITECTURE.md) · [Tech stack](docs/TECH-STACK.md) |
| See what's built and what's next | [Roadmap](docs/ROADMAP.md) · [Changelog](CHANGELOG.md) |

## Develop

```bash
corepack enable                            # pnpm 11; needs Node.js 22+
pnpm install
pnpm dev                                   # the Studio at http://localhost:5180 (simulation in the browser)
pnpm --filter @modus-bpm/server dev        # the API at http://127.0.0.1:8787/api
pnpm test                                  # engine and server tests
pnpm build:standalone                      # one self-contained HTML file (double-click to open)
```

[CONTRIBUTING.md](CONTRIBUTING.md) has the rest.

## How it is built

```
packages/core   the model and the engine: pure, deterministic TypeScript, no UI, no I/O
apps/studio     React 19 + Vite + Tailwind + React Flow: Studio and Workspace
apps/server     the same engine live behind a REST API, a worker job protocol and a live stream
templates       the starter library: one template file each, importable and exportable
deploy          Helm chart (Dockerfile and docker-compose.yml at the root)
docs            architecture, tech stack, deployment, concepts, roadmap, demo script, research
```

The engine that simulates in the browser is the engine the server runs; the server simply
switches off the simulated people and turns automated steps into jobs for real workers. How it
fits together, and the milestones ahead, are in [ARCHITECTURE.md](docs/ARCHITECTURE.md); every
layer of the stack is in [TECH-STACK.md](docs/TECH-STACK.md). Both are backed by a [competitive analysis](docs/research/competitive-analysis.md)
of Appian, Pega, Camunda, ServiceNow, Power Automate, Temporal, n8n and others, and a survey of
[backend options](docs/research/backend-options.md).

## Follow along

Questions and ideas go in [Discussions](https://github.com/modus-bpm/modus/discussions), bugs in
[Issues](https://github.com/modus-bpm/modus/issues). Found a security problem? Please report it
privately: see [SECURITY.md](SECURITY.md). Everyone taking part follows the
[code of conduct](CODE_OF_CONDUCT.md). Updates and
short demos are on [X (@modusbpm)](https://x.com/modusbpm), [LinkedIn](https://www.linkedin.com/company/modus-bpm/)
and the [Modus BPM playlist on YouTube](https://www.youtube.com/playlist?list=PLGVn4__psJD0).

## License

[Apache License 2.0](LICENSE). Copyright 2026 Randy Michak and the contributors (see [NOTICE](NOTICE)).

The license covers the code, not the name or logo: see [TRADEMARKS.md](TRADEMARKS.md).
Contributions are welcome under the [contributor license agreement](CLA.md) — see
[CONTRIBUTING.md](CONTRIBUTING.md).
