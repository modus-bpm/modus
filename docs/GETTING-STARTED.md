# Getting started with Modus BPM

This guide takes you from nothing to a process running on your own Modus BPM server, then on to
making it your organization's. Pick where to start:

| You want to | Start at | Takes |
| --- | --- | --- |
| See what it does, without installing anything | [1. Look around in the browser](#1-look-around-in-the-browser) | 5 minutes |
| Run the server on your machine | [2. Run it on your machine](#2-run-it-on-your-machine) | 5 minutes |
| See real work move through a process | [3. Walk one item through](#3-walk-one-item-through) | 10 minutes |
| Change a process that is running | [4. Change the process](#4-change-the-process) | 10 minutes |
| Set it up for your own organization | [5. Make it yours](#5-make-it-yours) | an afternoon |
| Put it in front of other people | [6. Put it on a server](#6-put-it-on-a-server) | an hour or more |

The words used here (item, work item, basket, queue, automated step) are explained in
[CONCEPTS.md](CONCEPTS.md).

---

## 1. Look around in the browser

Open the live demo: **https://modus-bpm.github.io/modus/**

It runs entirely in your browser on a sample organization of about 50 people working three
applications: invoice processing, fleet vehicle requests and video security operations. People,
arrivals and service calls are simulated, so you can watch work pile up and clear. Nothing you do
leaves your browser.

Things to try:

- **Studio**: press **Run simulation** (or Space) on the invoice map. Counts appear on every step,
  and a *Bottleneck* tag shows where work piles up.
- **Workspace**: pick a person under **Working as** and work their basket. Try **Search** (⌘K) and
  **Ask Modus**.
- **What-if**: change staffing on the bottleneck step and compare the two runs.

[DEMO.md](DEMO.md) is a 25-minute tour in ten parts, if you want a script.

## 2. Run it on your machine

Running the server is what turns the simulation into real work: people act through the Workspace
or the API, and automated steps become jobs for your own programs. The server serves the Studio
and the API on one port. You need [Docker](https://docs.docker.com/get-docker/).

### Quickest: one container, no clone

```bash
docker run --rm -p 127.0.0.1:8787:8787 -e MODUS_PUBLISHED_HOST=127.0.0.1 ghcr.io/modus-bpm/modus:0.2.0
```

Open **http://localhost:8787**. This keeps everything in memory, so it starts fresh each time. To
keep your work between runs, add a volume: `-v modus-data:/data`.

### With PostgreSQL, the way you'd run it for real

```bash
git clone https://github.com/modus-bpm/modus.git
cd modus
docker compose up --build
```

The first build takes a few minutes. Then open **http://localhost:8787**. Compose starts Modus BPM
and PostgreSQL, and the server creates its tables at startup. Your design, live work and history
are kept in the `postgres-data` volume.

### What you're looking at

- **http://localhost:8787** opens the landing page. **Open the Studio** goes to the Studio
  (`#/studio`), and the Workspace is at `#/workspace`.
- Served by a server, the Studio works on the **server's design**: you see *Server design* beside
  the application name, and your changes are saved to the server. The Workspace and the Monitor
  show the server's live work (**Live**). You can switch either one back to **Simulation** to play
  with the browser copy.
- **Sign-in is off.** You choose who you are: **Working as** in the Workspace, **Acting as** in the
  Monitor. That is fine on your own machine, and it's why the commands above publish the port on
  `127.0.0.1` only. The server refuses to start with sign-in off where other machines can reach
  it. [Section 6](#6-put-it-on-a-server) turns sign-in on.
- The server starts with the same sample organization and applications as the demo, but nothing
  arrives by itself: items come only from people and programs. To start with no applications
  instead, set `MODUS_SAMPLE_DATA=false` before the first start (see
  [section 5](#5-make-it-yours)).

## 3. Walk one item through

This follows one invoice from the person who submits it, through an automated step your own
program answers, to the next person's basket.

1. **Submit an invoice.** Open the Workspace. Under **Working as**, pick **Maya Patel** (AP
   Clerk). Choose **New request**, then the invoice process, fill in the required fields and
   submit it.
2. **See where it waits.** In the Studio, open **Monitor**, set **Acting as** to **Avery Brooks**
   (the sample administrator) and choose **Live**. The invoice sits at the step that matches its
   purchase order against the ERP. That is an *automated step*: on a server nothing is simulated,
   so it becomes a **job** and waits for a worker to take it.
3. **Answer the job with a worker.** A worker is any program that asks the server for jobs, does
   the work and reports the result: three HTTP calls. The repository has an example. From a clone
   (Node.js 22 and pnpm 11; run `corepack enable` once, then `pnpm install`):

   ```bash
   MODUS_URL=http://127.0.0.1:8787 SERVICE=svc_erp pnpm --filter @modus-bpm/server worker
   ```

   It takes the job, pretends to call the ERP, and reports `matched`. The same three calls with
   curl are in [API.md](API.md), so you can do it by hand without a clone.
4. **Work the next step.** The invoice moves on to the next step on the map and lands in someone's
   basket. Open the item in the Monitor's item explorer to see whose, switch **Working as** to
   that person, open the work item and complete it.
5. **Read its history.** Every step, decision, assignment and change is in the item's history, and
   the whole log exports as OCEL 2.0 for process-mining tools.

Your own programs create items and act on work through the same API the Workspace uses: see
[API.md](API.md) and [AUTHENTICATION.md](AUTHENTICATION.md#connect-your-systems).

## 4. Change the process

On a server, a change to how work flows is an edit and a publish, not a deployment.

1. In the Studio, open **Workflows** and change the map: add a step, change who does it, change a
   decision. Changes to a workflow's map are saved to the server as a **draft**. Nothing running
   changes yet.
2. Optional: in **What-if**, run the live state forward with and without the draft and compare.
3. Choose **Publish**, write a note, and decide who gets the new version: new items only, items
   already in flight too, or nobody yet. Each item records the version it started on, and items
   can be moved to another version one at a time or all together.

Other parts of the design (fields, forms, lists, people, groups, branding) are saved as you make
them, and every server running the design picks them up without a restart.

## 5. Make it yours

A new server starts with the sample organization and its three applications. Build your own
beside them, or start without them: set `MODUS_SAMPLE_DATA=false` before the server's first start
(in Compose, `MODUS_SAMPLE_DATA=false docker compose up`). That server starts with no applications
and no people, keeps the starter templates and the services they call, and has one
**Administrator** to design as. With an identity provider signing people in, it has nobody until
the people named in `MODUS_OIDC_ADMINS` first sign in, as administrators. The setting counts only
when the database holds no design yet: on a server that has run before, it changes nothing.

- **An application.** Use the application menu at the top of the Studio, or start from one of the
  ready-made templates on the **Templates** page (grouped by department), so you don't start from
  a blank page. An application has its object types (the fields and the form), lists and
  workflows. Templates are JSON files you can also export and import.
- **Your people.** On **People & Security**, add the people who will do the work, put them in
  groups, and give administrators, designers and auditors their roles. When sign-in is on, each
  person needs a **Sign-in name** that matches what your identity provider sends: see
  [AUTHENTICATION.md](AUTHENTICATION.md). Remove the sample people you don't want; the page says
  if a person is still named in a workflow.
- **Remove what you don't need.** The application menu removes an application, a sample one
  included, until items have been created in it. Press **Save** to remove it from the server.
- **How work is handed out.** On each people step, **Who does the work**: load balanced, a queue
  people take work from, a distribution group whose dispatchers hand items out, direct
  assignment, or the person named in one of the item's fields.
- **Your systems.** On **Integrations**, register each system an automated step calls (a REST
  API, an MCP server, a worker pool, an AI agent, email) and list the accounts that may run its
  jobs. Your workers take those jobs through the API. Modus BPM doesn't call REST, MCP or email
  services by itself yet; your worker makes the call.
- **Who sees what.** Field security has three layers (sensitive fields, workflow locks and step
  access), and **Check as a person** shows exactly what someone can see and change.

Known limits for a real installation today: one installation serves one organization; the sample
applications can't be removed from the Studio, so they stay beside yours (nothing arrives in them
by itself); and people are added one at a time in the Studio (no directory sync yet).

## 6. Put it on a server

Before anyone else can reach it, turn sign-in on. Three ways, by who will use it:

| For | Set | What it does |
| --- | --- | --- |
| A demo for your team | `MODUS_AUTH=password` | One shared password keeps strangers out. Everyone with it can act as anyone, so keep real work off it. |
| Real work | `MODUS_AUTH=oidc` | People sign in with your identity provider (Entra ID, Okta, Google, Keycloak...). Each is matched to a person in the design. |
| Your programs | `MODUS_API_TOKENS` | Workers and scripts send a bearer token and act as their own account, in every mode. |

[AUTHENTICATION.md](AUTHENTICATION.md) explains each one, with provider setups.

Then pick where it runs:

- **One virtual machine**, with Docker Compose and a reverse proxy for HTTPS:
  [DEPLOYMENT.md, "A single VM"](DEPLOYMENT.md#a-single-vm).
- **Kubernetes**, with the Helm chart (several replicas on one PostgreSQL database):
  [DEPLOYMENT.md, "Kubernetes and SaaS"](DEPLOYMENT.md#kubernetes-and-saas).

Before real work goes on it, go through the [production checklist](PRODUCTION.md): PostgreSQL,
sign-in, HTTPS, secrets, backups, monitoring and upgrades.

## Where to go next

- [AUTHENTICATION.md](AUTHENTICATION.md): sign-in, identity providers, and connecting your systems
- [API.md](API.md): every REST route, with examples
- [PRODUCTION.md](PRODUCTION.md): the checklist before real work
- [DEPLOYMENT.md](DEPLOYMENT.md): Docker, Compose, Helm, webhooks, attachments and every setting
- [PLATFORM-OVERVIEW.md](PLATFORM-OVERVIEW.md): how the parts fit together, with diagrams
- [CONCEPTS.md](CONCEPTS.md): the words, and their standard BPM names
- Questions: [GitHub Discussions](https://github.com/modus-bpm/modus/discussions)
