# Modus BPM REST API

This is the reference for the HTTP API of a Modus BPM server: the routes your own systems call to
start processes, do work, run automated steps and watch what happens. The Studio and the Workspace
use the same API, so anything they do on a live server, a program can do too.

It covers every route the server registers, in `apps/server/src/http.ts` and
`apps/server/src/auth.ts`. Where this page and the code disagree, the code is right; please open
an issue.

- [Basics](#basics): base path, response shapes, identity, errors, idempotent creates, field security
- [Quick start](#quick-start): one invoice from creation to a person's basket, with curl
- [Shared shapes](#shared-shapes): item, work item, search hit, job
- [Reference](#reference), by area
- [Webhooks](#webhooks): what Modus BPM sends you
- [The live stream](#the-live-stream)
- [Not in the API yet](#not-in-the-api-yet)

Related: [AUTHENTICATION.md › Connect your systems](AUTHENTICATION.md#connect-your-systems),
[DEPLOYMENT.md › Sign-in](DEPLOYMENT.md#sign-in), the example worker in
`apps/server/examples/worker.ts`, and the product words in [CONCEPTS.md](CONCEPTS.md).

---

## Basics

### Base path and formats

Every route is under `/api`. Requests and answers are JSON (`content-type: application/json`),
with these exceptions: a file upload sends raw bytes, a file download returns raw bytes, metrics
are Prometheus text, the live stream is Server-Sent Events, and the OIDC sign-in routes answer
with redirects and HTML pages.

`GET /api` lists every route the server has.

Send `content-type: application/json` only when you send a body. A POST that takes no body
(`claim`, `start`, `my/next` and others) should go without it: an empty body declared as JSON is
refused with `400`. A JSON body is limited to 1 MB (32 MB for `PUT /api/design`); a file upload
is limited by `ATTACHMENT_MAX_MB`.

### Response shapes

- **Commands** (requests that change something) answer `{ "ok": true, "value": … }`. For most
  work actions `value` is just `true`. A few answer `{ "ok": true }` with no value: completing or
  failing a job, retrying an outbox message, and signing in or out.
- **Reads** answer their data directly, with no envelope: an object or an array. So do three POSTs
  that only read or hand out work: `POST /api/jobs/poll`, `POST …/assistant` and
  `POST …/workspace/ask`.
- **Every error** answers `{ "ok": false, "error": "<a sentence for a person>" }`. Some carry one
  more field: `issues` (a `400` from request validation, zod's list of problems), `revision` (a
  `409` design conflict: the revision now stored) and `auth` (a `401` "Sign in first.": the sign-in
  mode).

**Times** are minutes on the application's clock, not wall-clock timestamps: `clock`,
`createdAt`, `dueBy`, `due`, `history[].at` and `ageMinutes`. The clock starts at 0 and runs at
`TIME_SCALE` simulated minutes per real minute (1 by default). Two exceptions use ISO 8601: a
file's `uploadedAt` and a webhook's `createdAt`.

**Ids.** Applications (`app_invoice`), workflows (`w_invoice`), steps (`n_clerk`), people
(`u_maya`) and groups (`g_clerks`) have the ids the design gives them. An item has an id (`o1`)
and a number (`INV-1001`); every route with `:itemId` takes either, the number in any case. A
work item's id is its branch's id (`o1~1`). It stays the same while that branch moves from step
to step, and a parallel split adds branches (`o1~2`, `o1~3`). A field value of a choice field is
a list item's id (`l_vendors_0`), not its label.

### Identify the caller

Every route except a handful acts as a person in the design. How the server learns who is set by
`MODUS_AUTH`:

| Caller | Sends | Notes |
| --- | --- | --- |
| A program, in every mode | `Authorization: Bearer <token>` | Tokens are listed on the server in `MODUS_API_TOKENS` as `personId:token` (24 or more characters each). The program acts as that person. An unknown token is refused with `401` in every mode. |
| Anyone, `MODUS_AUTH=none` | `x-user-id: <personId>` | Taken at its word. For your own machine only: the server refuses to start where others can reach it. |
| A browser, `MODUS_AUTH=password` | The `modus_session` cookie from `POST /api/session`, then `x-user-id: <personId>` | The shared password lets a browser in; `x-user-id` then says who it works as. Without the cookie, everything but the public routes answers `401`. |
| A browser, `MODUS_AUTH=oidc` | The `modus_session` cookie from the identity provider sign-in | The provider says who signed in; `x-user-id` is ignored. |

- A bearer token is checked first. When one is sent, the cookie and `x-user-id` are not used.
- The server does not check that an `x-user-id` names a person in the design. An id it doesn't
  know sees nothing and may do nothing (an empty basket, `403` on a create).
- A request that rides on the cookie and changes something is refused with `403` when the
  browser marks it as coming from another site (`Sec-Fetch-Site: cross-site`).
- **No sign-in needed:** `GET /api/health`, `GET /api/ready`, `GET`, `POST` and `DELETE
  /api/session`, `GET /api/auth/login` and `GET /api/auth/callback`.
- **A sign-in, but no particular person:** `GET /api`, `GET /api/apps` and
  `GET /api/apps/:app/overview`. With `MODUS_AUTH=none` anyone may call these.
- **Everything else** needs a named person. Without one the answer is `401`, "Say who you are
  working as in the x-user-id header."

Give each program its own person in the design, with only the groups and roles it needs. Setup
and token rotation: [AUTHENTICATION.md › Connect your systems](AUTHENTICATION.md#connect-your-systems)
and [DEPLOYMENT.md › Sign-in](DEPLOYMENT.md#sign-in).

### Errors and status codes

| Status | When |
| --- | --- |
| `200` | Done, or here is what you asked for. |
| `201` | Created: an item (`POST …/items`) or an uploaded file (`POST …/files`). |
| `400` | The body isn't valid JSON, or is empty with a JSON content-type; the request doesn't match the route's schema (`issues` lists why); a file a write names is refused; a design that can't be stored; a malformed `Idempotency-Key`. |
| `401` | No person named, an unknown bearer token, no sign-in (`password`, `oidc`), or a wrong password. |
| `403` | The caller may not do this: not an administrator, not a supervisor of that work, not one of a service's workers, can't create in that workflow, can't set a field. Also a cookie request from another site. |
| `404` | No such application, item, work item, workflow, step, file, job or route, or the caller may not see the item at all. |
| `409` | The engine refused the action, with its reason (a comment is required, the person isn't in the step's group, the queue is empty, it is not in your basket). Also a design conflict (with `revision`), or a design change that would strand work. |
| `410` | A job is no longer open, or the answer names a lease that ran out and went to another worker. |
| `413` | The body is larger than the server takes. |
| `415` | A file upload that isn't sent as `application/octet-stream`. |
| `422` | An `Idempotency-Key` reused with a different request. |
| `429` | Too many wrong passwords (`POST /api/session`); `Retry-After: 60`. |
| `500` | Unexpected error. |
| `502` | OIDC sign-in only: the identity provider could not be reached (an HTML page). |
| `503` | Storage is unavailable (`Retry-After: 5`; a refused command changed nothing and can be retried), the stored state was written by a newer release, or the server isn't ready or is shutting down. |

A `409` from a work action is normal business: someone else claimed the item first, or a
required comment is missing. Show its `error` to the person, or log it and move on.

### Create items safely: `Idempotency-Key`

`POST /api/apps/:app/items` takes an optional `Idempotency-Key` header. Send one with every create
from a program, so a retry after a lost answer can't make a second item.

- The key is 1 to 255 printable ASCII characters, without spaces (otherwise `400`).
- A key belongs to the caller: two callers can use the same key without meeting.
- It is kept for 24 hours.
- The same key with the same request (same workflow and data, whatever the order of the JSON
  keys) answers `201` with the item the first request made, as the caller may see it now, and the
  header `idempotent-replayed: true`. Nothing new is created.
- The same key with a different request answers `422`.

### Field security on every read

Field security is enforced by the engine and applied on the server to everything a caller
receives:

- Fields hidden from the caller (sensitive fields, workflow field locks) are left out of an item's
  `data` and `fields`. They are not shown as empty: they are absent.
- History lines that would show a hidden field's value come back with redacted text.
- Search never matches on, or quotes, a hidden field. A file in a hidden field is not sent.
- The OCEL export leaves out the fields hidden from the person exporting.
- A write to a field the caller may not change is refused: `403` on a create, `409` on a save or
  release (and the attempt is written to the item's history).

---

## Quick start

One invoice, from your system to a person's basket: create it, read it, answer the automated
step's job as a worker, then work it from the AP Exceptions queue. It runs against a local server
with the sample design, started from a clone of the repository after `pnpm install` (Node.js 22
and pnpm 11).

Three people of the sample design take part, each with a machine token:

| Token | Person | Why |
| --- | --- | --- |
| `$CLERK_TOKEN` | `u_maya`, Maya Patel, AP Clerk | AP Clerks may create invoices |
| `$WORKER_TOKEN` | `u_avery`, Avery Brooks, the sample administrator | No service in the sample design lists workers, so only an administrator may take the ERP's jobs |
| `$SPECIALIST_TOKEN` | `u_rosa`, Rosa Delgado, AP Exceptions Specialist | Works the AP Exceptions queue |

```bash
# Terminal 1: make three tokens and start a server with them (in memory, sign-in off, loopback only)
export CLERK_TOKEN=$(openssl rand -hex 24) WORKER_TOKEN=$(openssl rand -hex 24) SPECIALIST_TOKEN=$(openssl rand -hex 24)
echo "export CLERK_TOKEN=$CLERK_TOKEN WORKER_TOKEN=$WORKER_TOKEN SPECIALIST_TOKEN=$SPECIALIST_TOKEN" > /tmp/modus-tokens
MODUS_API_TOKENS="u_maya:$CLERK_TOKEN,u_avery:$WORKER_TOKEN,u_rosa:$SPECIALIST_TOKEN" pnpm --filter @modus-bpm/server start

# Terminal 2
source /tmp/modus-tokens
export MODUS=http://127.0.0.1:8787
```

The same commands work against any server that has these tokens, whatever its sign-in mode. On
a server with sign-in off you can send `-H 'x-user-id: u_maya'` instead of a token. On a fresh
in-memory server the first item is `o1`, number `INV-1001`; on yours, use the ids it answers
with. The times in the answers below (`createdAt`, `dueBy`) depend on how long the server has
been running.

**1. List the applications.**

```bash
curl -s "$MODUS/api/apps" -H "Authorization: Bearer $CLERK_TOKEN"
```

```text
[{"id":"app_invoice","name":"Invoice Processing","description":"Accounts payable: capture, PO match, approvals by amount, and payment.",
  "workflows":[{"id":"w_invoice","name":"Invoice Approval","kind":"process"},{"id":"w_exception","name":"Exception Handling","kind":"subflow"}]},
 {"id":"app_fleet",…},{"id":"app_soc",…}]
```

**2. Create an item.** The data uses the Invoice type's field ids; the design has them
(`GET /api/design`, under `apps[].objectTypes[].fields`). Choice fields take list item ids:
`l_vendors_0` is Acme Office Supply, `l_org_0` and `l_org_1` are the Finance department and its
cost center CC-1100. The amount is calculated from the line items.

```bash
curl -s -X POST "$MODUS/api/apps/app_invoice/items" \
  -H "Authorization: Bearer $CLERK_TOKEN" -H 'content-type: application/json' \
  -H 'Idempotency-Key: erp-A-1001' \
  -d '{"workflowId":"w_invoice","data":{"f_invno":"A-1001","f_vendor":"l_vendors_0","f_invdate":"2026-12-01","f_dept":"l_org_0","f_cc":"l_org_1","f_po":"PO-778","f_lines":[{"id":"r1","c_desc":"Toner cartridges","c_qty":4,"c_price":62.5}]}}'
```

```text
201 {"ok":true,"value":{"id":"o1","number":"INV-1001","type":"Invoice","title":"Acme Office Supply","status":"active","priority":"normal",
  "dueBy":4320.27,"createdAt":0.27,"createdBy":"u_maya",
  "branches":[{"workItemId":"o1~1","stepId":"n_capture","state":"auto"}],
  "fields":[{"id":"f_invno","label":"Invoice Number","type":"text","access":"read"},…],
  "data":{"f_invno":"A-1001","f_vendor":"l_vendors_0","f_amount":250,…,"f_lines":[{"id":"r1","c_desc":"Toner cartridges","c_qty":4,"c_price":62.5,"c_total":250}]},
  "history":[{"at":0.27,"kind":"created","userId":"u_maya","text":"Invoice created by Maya Patel"}]}}
```

The item is at the automated step *Capture & match PO* (`state: "auto"`), waiting for a worker.
`f_bank` (Vendor Bank Account) is not in `fields` or `data`: it is visible to AP Exceptions and
Finance Leadership only. Send the same request again and you get the same item back, with
`idempotent-replayed: true`.

**3. Read it back,** by id or number. A read answers the item itself, with no envelope.

```bash
curl -s "$MODUS/api/apps/app_invoice/items/INV-1001" -H "Authorization: Bearer $CLERK_TOKEN"
```

**4. Take the job, as the ERP worker.** `leaseSeconds` is how long the job is yours.

```bash
curl -s -X POST "$MODUS/api/jobs/poll" \
  -H "Authorization: Bearer $WORKER_TOKEN" -H 'content-type: application/json' \
  -d '{"serviceId":"svc_erp","workerId":"erp-worker-1","max":5,"leaseSeconds":60}'
```

```text
{"jobs":[{"id":"app_invoice:o1~1:1","itemId":"o1","itemNumber":"INV-1001","serviceId":"svc_erp","operation":"POST /purchase-orders/match",
  "attempt":1,"lease":1,"inputs":{"invoiceNumber":"A-1001","vendor":"l_vendors_0","amount":250,"po":"PO-778"},"appId":"app_invoice"}]}
```

**5. Complete the job.** Use the job's `id` exactly as the poll returned it. Here the ERP found
no matching purchase order:

```bash
curl -s -X POST "$MODUS/api/jobs/app_invoice:o1~1:1/complete" \
  -H "Authorization: Bearer $WORKER_TOKEN" -H 'content-type: application/json' \
  -d '{"outputs":{"matched":false}}'
```

```text
{"ok":true}
```

The step stores `matched` on the item's *PO Matched* field. The routing rules send an unmatched
invoice to the *Exception Handling* subflow, where it waits in the AP Exceptions queue. Answering
the same job again now answers `410`.

**6. See the queue, as an AP Exceptions specialist.**

```bash
curl -s "$MODUS/api/apps/app_invoice/my/queues" -H "Authorization: Bearer $SPECIALIST_TOKEN"
```

```text
[{"stepId":"x_triage","label":"Triage exception","group":"AP Exceptions",
  "waiting":[{"id":"o1~1","itemId":"o1","number":"INV-1001","title":"Acme Office Supply",
    "step":{"id":"x_triage","label":"Triage exception","instructions":"Work out why the PO did not match."},
    "workflow":"Exception Handling","path":"Invoice Approval › Exception Handling","state":"unassigned",…,
    "outcomes":[{"id":"o_x_po","label":"PO missing","requireComment":false},{"id":"o_x_data","label":"Data error","requireComment":false},
                {"id":"o_x_rej","label":"Reject invoice","requireComment":true}]}]},
 {"stepId":"x_fix","label":"Correct invoice data","group":"AP Exceptions","waiting":[]}]
```

**7. Claim the work item.** No body, so no `content-type`.

```bash
curl -s -X POST "$MODUS/api/apps/app_invoice/work/o1~1/claim" -H "Authorization: Bearer $SPECIALIST_TOKEN"
```

```text
{"ok":true,"value":true}
```

Claiming it again answers `409`, "It is not waiting to be claimed."

**8. List the basket.** The work item is now Rosa's.

```bash
curl -s "$MODUS/api/apps/app_invoice/my/basket" -H "Authorization: Bearer $SPECIALIST_TOKEN"
```

```text
[{"id":"o1~1","itemId":"o1","number":"INV-1001",…,"state":"assigned","assignee":"u_rosa",…}]
```

**9. Start it.**

```bash
curl -s -X POST "$MODUS/api/apps/app_invoice/work/o1~1/start" -H "Authorization: Bearer $SPECIALIST_TOKEN"
```

**10. Complete it:** release it with one of its outcomes, saving a field the step lets her edit.

```bash
curl -s -X POST "$MODUS/api/apps/app_invoice/work/o1~1/release" \
  -H "Authorization: Bearer $SPECIALIST_TOKEN" -H 'content-type: application/json' \
  -d '{"outcomeId":"o_x_po","comment":"PO-778 is closed. Asked purchasing for a new one.","patch":{"f_desc":"Waiting on a new PO from purchasing."}}'
```

```text
{"ok":true,"value":true}
```

The item moves on to *Get PO from requester*, which is load balanced across AP Exceptions. Read
it again (step 3) to see its `branches` and the new lines in its `history`.

---

## Shared shapes

### Item

What `GET …/items/:itemId` answers, and the `value` of `POST …/items`. Fields hidden from the
caller are left out.

| Field | Type | Meaning |
| --- | --- | --- |
| `id`, `number` | string | `o1`, `INV-1001` |
| `type` | string | The object type's name |
| `title` | string | Built from the type's title field |
| `status` | string | `active`, `completed`, `rejected` or `cancelled` |
| `priority` | string | `low`, `normal`, `high` or `urgent` |
| `expedited` | object, optional | `{ by, at, reason }` when the item is expedited |
| `dueBy`, `createdAt` | number | Minutes on the application's clock |
| `createdBy` | string | The person who created it (for a program, its own person) |
| `branches` | array | `{ workItemId, stepId, state, assignee? }` per active branch |
| `fields` | array | `{ id, label, type, access }`; `access` is `edit` or `read` for this caller |
| `data` | object | Field id → value, for the fields in `fields` that have a value |
| `history` | array | Audit entries `{ at, kind, text, nodeId?, tokenId?, userId?, actor?, comment?, … }`, oldest first |

A branch's `state` is one of `auto` (at an automated step), `queued`, `unassigned`, `assigned`,
`working`, `waiting`, `joining` or `stuck`.

### Work item

What the `my/*` and supervision routes list.

| Field | Type | Meaning |
| --- | --- | --- |
| `id` | string | The work item (branch) id, for `work/*`, `supervise/*` and `admin/work/*` |
| `itemId`, `number`, `title` | string | The item it belongs to |
| `step` | object | `{ id, label, instructions }` |
| `workflow`, `path` | string | The workflow's name, and the path through subflows (`Invoice Approval › Exception Handling`) |
| `state` | string | As for branches |
| `assignee` | string, optional | Who holds it |
| `priority`, `expedited`, `escalated` | | The item's priority; whether it is expedited; whether this work escalated |
| `due`, `overdue` | number, boolean | When this step's work is due (minutes on the clock) |
| `ageMinutes` | number | Minutes since it reached the step |
| `outcomes` | array | `{ id, label, requireComment }`: the ways to release it |

### Search hit

`{ id, number, title, type, where, status, priority, expedited, due, overdue, matches }`. `where`
says where its work is; `matches` holds the snippets that matched, only from fields the caller may
see.

### Job

`{ id, appId, itemId, itemNumber, serviceId, operation, attempt, lease, inputs }`. `id` is
`appId:tokenId:lease`; send it back exactly as given. `operation` is the operation's name.
`inputs` are the step's request parameters with their field placeholders filled in from the item.

---

## Reference

In the paths, `:app` is an application id, `:itemId` an item id or number, `:workItemId` a work
item id, `:stepId` a step id and `:wf` a workflow id. "Anyone named" means any caller who names a
person (see [Identify the caller](#identify-the-caller)). Bodies are JSON unless the route says
otherwise; a field marked `?` is optional.

### Health and discovery

| Route | Who | What it does and answers |
| --- | --- | --- |
| `GET /api/health` | No sign-in | Liveness: the process is up. `{ ok: true, apps }` (how many applications). |
| `GET /api/ready` | No sign-in | Readiness: design and state loaded, storage answers, not shutting down. `{ ok: true, apps, storage }`, or `503` with `{ ok: false, error }` (`storage` too when storage is unreachable). |
| `GET /api` | Signed in | `{ name, identity, routes }`: how this server identifies callers, and every route. |
| `GET /api/apps` | Signed in | The applications: `[{ id, name, description, workflows: [{ id, name, kind }] }]`. `kind` is `process` or `subflow`; only a `process` can be started with `POST …/items`. |

Probe details: [DEPLOYMENT.md › Health and readiness](DEPLOYMENT.md#health-and-readiness).

### Session and sign-in

For browsers. Programs use tokens instead.

**`GET /api/session`** · no sign-in. How this server signs people in, and whether this browser is
signed in. Answers one of:
`{ auth: "none", signedIn: true, choose: true }`,
`{ auth: "password", signedIn, choose: true }`, or
`{ auth: "oidc", signedIn, choose: false, signIn: "/api/auth/login", user?: { id, name } }`.
`choose: true` means the browser picks who to work as (`x-user-id`).

**`POST /api/session`** · no sign-in · `password` mode only (`404` otherwise). Body
`{ password: string }`. Sets the `modus_session` cookie (HttpOnly, SameSite=Lax, Secure behind
https) and answers `{ ok: true }`. `401` for a wrong password; `429` after five wrong passwords
in a minute from one address, or thirty from everywhere; `403` from another site.

**`DELETE /api/session`** · no sign-in. Clears the cookie: `{ ok: true }`. It does not sign you
out of the identity provider.

**`GET /api/auth/login?return=/path`** · no sign-in · `oidc` mode only. Starts the authorization
code flow with PKCE: redirects to the identity provider, and after sign-in back to `return` (a
path on this server; anything else becomes `/`). An HTML page with `502` if the provider can't be
reached.

**`GET /api/auth/callback`** · no sign-in · `oidc` mode only. Where the provider sends the browser
back. Sets the session cookie and redirects. Refusals are HTML pages: `400` (the sign-in expired
or was started elsewhere, or the provider didn't confirm it), `403` (no claim, an unverified
email, or no person in the design with that sign-in name).

### Design

The design is data: applications, object types, lists, workflows, people, groups, services,
templates and the theme. A workflow's map is its draft; items run published versions.

**`GET /api/design`** · anyone named. The design with its `revision` (a number that goes up with
every save). Services come without connection details: only `id`, `name`, `kind`, `description`,
`concurrency`, `status`, `workers` and their `operations`. Designers and administrators get each
workflow with its draft; everyone else gets each workflow as published.

**`PUT /api/design`** · designers and administrators. Body `{ revision: integer, design: object }`,
up to 32 MB, where `revision` is the one you loaded. Saves the whole design: workflow maps are
saved as drafts, everything else takes effect at once. Answers `{ ok: true, value: <the design as
GET /api/design gives it, with its new revision> }`.
- `409` with `revision` when someone saved since you loaded: load again and carry your change
  over.
- `409` when the save would strand work (removing an application, workflow or object type that
  has items, removing a person who holds work, changing the object type of a workflow items run)
  or leave the design without an administrator.
- `403` for changes only an administrator may make: people's roles, sign-in names, who may run a
  service's jobs, removing someone who has a role, and the Workspace's own style rules.
- `400` for a document the server can't store (duplicate ids, a path to a step that isn't on the
  map, and so on).

**`POST /api/apps/:app/workflows/:wf/publish`** · designers and administrators; `who: "all"`
needs an administrator. Publishes the workflow's saved draft as its next version.

| Body field | Type | Meaning |
| --- | --- | --- |
| `revision` | integer | The design revision you loaded (`409` with `revision` if it changed) |
| `note?` | string, up to 1000 | Shown in the version history |
| `who?` | `new` (default) or `all` | `new`: new items start on it, items in flight finish where they are. `all`: items in flight move onto it too |
| `stepMap?` | object | Old step id → new step id, for work at a step the new version removed |

Answers `{ ok: true, value: { revision, version } }`, plus `migration: { moved, skipped }` or
`migrationError` with `who: "all"`. `409` when the draft matches the published version.

**`GET /api/apps/:app/workflows/:wf/items`** · designers, administrators and auditors. The items
in flight that run the workflow, reduced to which version each runs and where its work is (no
field data, no history): `{ clock, items }`.

**`POST /api/apps/:app/workflows/:wf/migrate`** · administrators. Moves items to a version.
Body `{ toVersion: integer ≥ 1, objectIds?: string[], stepMap?: object }`; without `objectIds`,
every item on another version moves. Answers
`{ ok: true, value: { moved, skipped: [{ objectId, number, reason }] } }`.

**`POST /api/apps/:app/workflows/:wf/forecast`** · designers and administrators. Tries the draft
before publishing: a copy of the live state is run forward twice with simulated people and
arrivals, as it is and with the draft published. Nothing is written. Body
`{ who?: "new" | "all", stepMap?: object, hours?: number 1–48 (default 8) }`. Answers
`{ ok: true, value: { hours, version, baseline, scenario, migration? } }`; `baseline` and
`scenario` hold the same measures (completed, throughput, cycle time, work in progress, stuck,
overdue and others). `404` when the workflow has nothing published to compare with.

### Items

**`POST /api/apps/:app/items`** · administrators, and members of a group whose permissions on the
object type allow creating. Starts a process: creates an item in a workflow of kind `process`.
Takes an [`Idempotency-Key`](#create-items-safely-idempotency-key).

| Body field | Type | Meaning |
| --- | --- | --- |
| `workflowId` | string | The workflow to start |
| `data?` | object | Field id → value. Choice fields take list item ids; a table field takes an array of rows, each an object of column id → value (with a row `id`); a file field takes the values `POST …/files` answered. Calculated fields (totals, formula columns) are computed by the server; values sent for them are replaced |

Answers `201` with `{ ok: true, value: <item> }`. Required fields are not checked here; a person
fills them in before releasing the step where they can edit them. `403` when the caller can't
create in that workflow or set one of the fields (hidden or locked for them); `404` for an unknown
workflow; `400` when a file the data names wasn't uploaded by the caller.

**`GET /api/apps/:app/items/:itemId`** · people who may read the item: administrators and
auditors, its requester, anyone who holds or held its work, the supervisors of its process, and
members of a group with read permission on its type. Answers the [item](#item). `404` for anyone
else.

**`POST /api/apps/:app/items/:itemId/expedite`** · as the workflow's expedite policy says: anyone
who can see the item, its requester and supervisors, or supervisors only. Sends the item ahead of
every queue with faster clocks, or stops expediting it. Body
`{ on?: boolean (default true), reason?: string up to 500 }`. Answers `{ ok: true, value: true }`.
`404` if the caller can't see the item; `403` if the policy doesn't let them; `409` when it is
already finished, or the policy requires a reason and none was given.

**`POST /api/apps/:app/items/:itemId/priority`** · the item's requester, or a person holding one
of its work items. Body `{ priority: "low" | "normal" | "high" | "urgent" }`. Answers
`{ ok: true, value: true }`. `404` if the caller can't see the item; `409` if they are neither its
requester nor holding its work, or it already has that priority.

### Files

How files work, and the limits: [DEPLOYMENT.md › Attachments](DEPLOYMENT.md#attachments).

**`POST /api/apps/:app/files?name=<file name>&kind=<media type>`** · any person in the design.
The body is the file's bytes, sent as `content-type: application/octet-stream`, up to
`ATTACHMENT_MAX_MB` (25 MB by default). Answers `201` with
`{ ok: true, value: { id, name, size, kind, sha256, uploadedBy, uploadedAt } }`. Put that value,
in an array, into a file field when you create an item, save or release a work item, or complete
a job. A file no item takes is deleted after `ATTACHMENT_KEEP_UNUSED_HOURS` (24 by default).
`415` when not sent as octet-stream; `400` for an empty file; `413` when too large.

```bash
curl -s -X POST "$MODUS/api/apps/app_invoice/files?name=scan.pdf&kind=application/pdf" \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/octet-stream' --data-binary @scan.pdf
```

**`GET /api/apps/:app/items/:itemId/files/:fileId`** · whoever may read the field the file is in,
on that item, as it stands now. Answers the bytes as a download. With `?inline=1`, pictures (PNG,
JPEG, GIF, WebP), PDF and plain text come back to be shown in place. `404` for anyone else.

**`GET /api/apps/:app/files/:fileId`** · the uploader, while no item holds the file yet (a form
still open). Same answer and `?inline=1` as above.

### Search and Ask Modus

**`GET /api/apps/:app/search`** · anyone named. Searches the items the caller may read.

| Query | Type | Meaning |
| --- | --- | --- |
| `q?` | string, up to 500 | Free text plus filters: words, `"phrases"`, `-exclude`, `priority:urgent`, `is:overdue`, `is:mine`, `step:"manager approval"`, `assignee:me`, `created:<2d`, `amount>10k`, `vendor:acme` and more (the language is described at the top of `packages/core/src/engine/search.ts`) |
| `sort?` | `relevance`, `newest`, `due` or `priority` | |
| `limit?` | 1–200, default 50 | |

Answers `{ query, total, hits: [<search hit>], facets }`. `facets` counts the matches by status,
priority, step and type.

**`POST /api/apps/:app/assistant`** · anyone named. Ask Modus: a plain-language answer about the
work, as the caller may see it. With `ANTHROPIC_API_KEY` set on the server, Claude answers with
read-only tools; otherwise, or when the model fails, the built-in interpreter does. Body
`{ question: string 1–2000, history?: [{ role: "user" | "assistant", text }] (up to 40) }`.
Answers `{ text, query?, hits?: [<search hit>], suggestions, source: "model" | "built-in",
notice? }`. `query` is the search the answer relied on; `notice` says why the built-in assistant
answered although a model is configured. What is sent to Anthropic:
[DEPLOYMENT.md › The assistant and your data](DEPLOYMENT.md#the-assistant-and-your-data).

### The Workspace's reads

The Studio's Workspace runs on these four routes. They answer the engine's own item records
(`id`, `number`, `typeId`, `workflowId`, `data`, `tokens`, `history` and more), with hidden fields
left out; someone who meets an item only in a worklist gets the row only. For an integration,
prefer the item, search and `my/*` routes: their shapes are the ones documented on this page.

| Route | Who | Answers |
| --- | --- | --- |
| `GET /api/apps/:app/workspace` | Anyone named | `{ clock, items, olderRequests, loads }`: the active items that reach the caller, the finished requests they made (the newest 200; `olderRequests` counts the rest), and in `loads` the open work of the colleagues they may see |
| `GET /api/apps/:app/workspace/items?ids=a,b&pin=c` | Anyone named | `{ items, gone, clock, loads }`: those items (up to 500 `ids`, 100 `pin`) as the caller may see them now; ones that left their Workspace come back in `gone`. `pin` keeps items opened from a search while they are readable |
| `GET /api/apps/:app/workspace/search?q=&sort=&limit=` | Anyone named | The search result with each hit's item record: `{ query, hits: [{ obj, score, title, where, matches }], total, facets }`. Same query parameters as `…/search` |
| `POST /api/apps/:app/workspace/ask` | Anyone named | Body `{ question: string up to 2000 }`. The built-in assistant's reply (never the model), with the item records it found |

### My work

All for anyone named, about the caller's own work.

| Route | What it does and answers |
| --- | --- |
| `GET /api/apps/:app/my/basket` | The caller's work items, most urgent first: `[<work item>]` |
| `GET /api/apps/:app/my/queues` | The queues the caller works: `[{ stepId, label, group, waiting: [<work item>] }]` |
| `GET /api/apps/:app/my/distribution` | The steps whose work the caller hands out (a distribution group): `[{ stepId, label, group, waiting: [<work item>], assigned: [<work item>] }]` |
| `GET /api/apps/:app/my/requests` | The items the caller created, newest first: `[{ itemId, number, status, where: [{ label, state, who }], due, overdue }]` |
| `GET /api/apps/:app/my/supervision` | What the caller supervises: `{ processes: [{ id, name }], steps: [{ stepId, label, path, workflowId, groupId, escalated, items: [<work item>] }] }`. `escalated` is a count |
| `POST /api/apps/:app/my/next` | Get next: claims the most urgent, oldest work item from any queue the caller works. `{ ok: true, value: "<workItemId>" }`; `409` "Your queues are empty. Nice work." |
| `POST /api/apps/:app/my/distribution/:stepId/evenly` | A dispatcher spreads everything waiting at a step evenly across its available members. `{ ok: true, value: <how many> }`; `404` if `:stepId` isn't a people step; `409` when nothing is waiting or the caller doesn't hand out that step's work |

### Acting on a work item

`POST /api/apps/:app/work/:workItemId/<action>`. Each answers `{ ok: true, value: true }`, or
`409` with the engine's reason (the work moved on, it isn't in your basket, a comment is
required…).

| Action | Who | Body | What it does |
| --- | --- | --- | --- |
| `claim` | A member of the step's group | none | Takes a work item waiting in a queue into the caller's basket. Refused for steps whose work dispatchers hand out, and by separation of duties |
| `start` | The person holding it | none | Marks it as being worked on now |
| `save` | The person holding it | `{ patch?: object }` | Saves field changes without releasing. Only fields the caller may edit at this step; a change to any other field is refused (`409`). Keys that aren't fields of the type, calculated fields and unchanged values are ignored |
| `release` | The person holding it | `{ outcomeId: string, comment?: string, patch?: object }` | Saves `patch`, then finishes the caller's part with one of the work item's `outcomes`. A comment is needed when the outcome's `requireComment` is true. Required fields the caller can edit here must be filled first, unless the outcome reads as a rejection (its label says reject, deny, return, cancel or could not) |
| `return` | The person holding it | `{ comment?: string }` | Gives it back to the queue, the pool or the dispatchers. Refused at a step that always goes to one person |
| `delegate` | The person holding it | `{ to: personId, comment?: string }` | Hands it to a colleague in the step's group, when the step allows delegation |
| `distribute` | A dispatcher of the step | `{ to: personId }` | Hands it to a member of the step's group |

Files named in a `patch` follow the same rules as on a create. Separation of duties applies to
`claim`, `delegate` and `distribute`: someone who did an earlier step the design separates from
this one is refused.

### Supervising

For administrators and the supervisors of that work (of its process, of its step, or of the
step's group). `404` when there is no such active work item, `403` when the caller doesn't
supervise it, `409` when the engine refuses. Each answers `{ ok: true, value: … }`.

| Route | Body | What it does |
| --- | --- | --- |
| `POST /api/apps/:app/supervise/:workItemId/assign` | `{ to: personId }` | Reassigns it to a member of the step's group. On an automated step, takes the work off the step and gives it to a member of the step's fallback group. Administrators may pick anyone |
| `POST /api/apps/:app/supervise/:workItemId/return` | none | Takes it from the person holding it, so it waits unassigned at the step again |
| `POST /api/apps/:app/supervise/:workItemId/release` | `{ outcomeId: string, comment?: string }` | Releases it on the holder's behalf |
| `POST /api/apps/:app/supervise/:workItemId/retry` | none | Tries a failed automated call again, or runs routing again for stuck work. `409` "Nothing to retry." otherwise |
| `POST /api/apps/:app/supervise/steps/:stepId/redistribute` | none | Evens out the work not yet being worked at a people step across its available members. `value` is how many moved |
| `POST /api/apps/:app/supervise/items/:itemId/priority` | `{ priority }` | Changes the priority of an active item the caller supervises (`404` if it isn't active) |

### Administration

For administrators, and for the supervisors of that work. Same errors as supervising.

| Route | Body | What it does |
| --- | --- | --- |
| `POST /api/apps/:app/admin/work/:workItemId/assign` | `{ to: personId, sameGroupOnly?: boolean (default true) }` | Assigns it to a person. Only an administrator's `sameGroupOnly: false` reaches outside the step's group (or, on an automated step, its fallback group); for a supervisor it is always `true` |
| `POST /api/apps/:app/admin/work/:workItemId/move` | `{ stepId: string }` | Moves it to another step of the same workflow, skipping the routing rules |
| `POST /api/apps/:app/admin/work/:workItemId/retry` | none | As `supervise/:workItemId/retry` |

### Worker jobs

An automated step on the server becomes a **job**. A worker polls for its service's jobs, does
the work and completes or fails each one. Workers only make outbound requests. Who may: only the
people a service lists under **May run its jobs** (Studio › Integrations) and administrators
(`403` for anyone else). A working example: `apps/server/examples/worker.ts`.

**`POST /api/jobs/poll`**

| Body field | Type | Meaning |
| --- | --- | --- |
| `serviceId` | string | The registered service whose jobs to take (`svc_erp`) |
| `workerId` | string | A name for this worker process, for your own tracing |
| `max?` | integer 1–100, default 1 | How many jobs at most |
| `leaseSeconds?` | integer 5–3600, default 300 | How long each job is leased to this worker, in real seconds whatever the time scale |

Answers `{ jobs: [<job>] }`, an empty list when there is nothing to do. Jobs come from every
application, most urgent first within each. A job you took is yours until you answer it or its
lease runs out; then another worker may take it.

**`POST /api/jobs/:jobId/complete`** · body `{ outputs?: object }`. Reports success. The step
stores each output on the item field it maps that output to, and the item moves on along the
routing rules (outputs are data; the routing comes from the design). An output stored on a file
field must name files this worker uploaded with `POST …/files`, or ones the item already holds.
Answers `{ ok: true }`.

**`POST /api/jobs/:jobId/fail`** · body `{ error?: string }` (default `"failed"`). Reports
failure. The call is retried as the step says, then follows the step's failure policy: the
*Failed* path, a person in a fallback group, or stopped for an administrator. Answers
`{ ok: true }`.

For both:
- `:jobId` is `appId:tokenId:lease`, exactly as the poll returned it (URL-encoding the colons is
  fine). An id without its lease matches no job and answers `410`.
- `410` when the job is no longer open: finished, cancelled, taken over by a person, or its lease
  ran out and another worker took it. A late answer still counts while nobody else has taken the
  job. So a job is never answered twice.
- `404` for an id that isn't in that form, or an unknown application.

A `job.ready` [webhook](#webhooks) can wake a worker, which then polls.

### Monitor

`GET /api/apps/:app/overview` is for anyone signed in; the rest are for administrators (`403`
otherwise).

| Route | Answers |
| --- | --- |
| `GET /api/apps/:app/overview` | Live counts, the numbers the map shows: `{ clock, active, completed, rejected, stuck, overdue, bottleneckId?, steps, services }`. `steps` maps each step id to its counts (`total`, `unassigned`, `assigned`, `working`, `stuck`, `automated`, `queued`, timing, SLA breaches, load by person and more) |
| `GET /api/apps/:app/monitor` | The Studio Monitor's whole view: `{ clock, view, expeditedByStep, working }` |
| `GET /api/apps/:app/monitor/series?since=<minute>` | Work in flight over time, a point every 15 minutes of the clock (the last 3000): `{ points: [{ t, wip, done }] }`; only points after `since` when given |
| `GET /api/apps/:app/monitor/feed?limit=<1–300, default 100>` | The activity feed, newest first: `{ entries: [{ at, objectId, number, kind, text, … }] }` |
| `GET /api/apps/:app/monitor/items` | The item explorer over every item, newest first: `{ items, total, next? }`. Query: `status` (`all` default, `active`, `completed`, `rejected`), `type`, `step`, `assignee`, `q` (text), `limit` (1–200, default 50), `cursor` (the `next` of the previous page). Later pages neither repeat nor skip the items that existed at the first; newer ones wait for a fresh first page |

### Export

**`GET /api/apps/:app/export/ocel`** · administrators and auditors. The application's event log
as OCEL 2.0 JSON (`{ objectTypes, eventTypes, objects, events }`) for process-mining tools, sent
as a download named `<app>-ocel2.json`. Fields hidden from the person exporting are left out.

### Outbox

Administrators only (`403` otherwise). Deliveries name their endpoint, never its URL or secret.

**`GET /api/admin/outbox?status=pending|delivered|failed&limit=<1–500, default 100>`** ·
`{ deliveries: [{ outboxId, endpoint, appId, itemId, kind, payload, createdAt, status, attempts,
since, nextAt, lastStatus?, lastError?, deliveredAt? }] }`, newest message first, across every
application. Times here are epoch milliseconds.

**`POST /api/admin/outbox/:id/retry`** · sends a message again: its failed deliveries go back to
pending, due now, with a fresh 24-hour schedule. `{ ok: true }`; `404` when it has no failed
deliveries.

### Live stream and metrics

**`GET /api/apps/:app/stream`** · anyone named. Server-Sent Events: see
[The live stream](#the-live-stream).

**`GET /api/metrics`** · administrators. Prometheus metrics (`text/plain; version=0.0.4`): counts
only, never item data. Scrape with an administrator's machine token. The metrics and a scrape
config: [DEPLOYMENT.md › Observability](DEPLOYMENT.md#observability).

---

## Webhooks

Modus BPM posts every outbox message to the endpoints you configure, signed, at least once. The
message is written in the same transaction as the change that caused it.

| Kind | Sent when | `payload` |
| --- | --- | --- |
| `job.ready` | A job is ready for a worker | `{ tokenId, serviceId, nodeId, attempt }` |
| `notify` | A notification or an escalation | The item's audit entry (an escalation has `payload.kind: "escalated"`) |

Each request is a `POST` with:

- headers `Content-Type: application/json`, `User-Agent: Modus-Webhooks/1`,
  `Modus-Signature: t=<unix seconds>,v1=<hex>` and `Modus-Delivery: <message id>`;
- the body `{ id, kind, appId, itemId, createdAt, payload }`, where `id` is the message id and
  `createdAt` is ISO 8601.

To verify it, compute the HMAC-SHA256 of `"<t>.<raw body>"` with the endpoint's secret and compare
it with `v1` in constant time, and refuse a `t` more than five minutes from now. Use the raw body
exactly as received, before parsing it. Answer with any 2xx within 10 seconds. Anything else is
retried for up to 24 hours, so the same `id` can arrive more than once: drop ids you have
handled.

Endpoints are set with `WEBHOOK_URL` and `WEBHOOK_SECRET`, or a `WEBHOOKS_FILE` with filters by
application and kind. Settings, a verification function, retries and administration:
[DEPLOYMENT.md › Webhooks](DEPLOYMENT.md#webhooks).

---

## The live stream

```bash
curl -N "$MODUS/api/apps/app_invoice/stream" -H "Authorization: Bearer $TOKEN"
```

`GET /api/apps/:app/stream` keeps the connection open and sends Server-Sent Events
(`text/event-stream`) about one application:

```text
: connected

event: change
data: {"clock":2.41,"items":["o6"],"counts":{"n_capture":3,"n_exception":2,"x_triage":1,…},"active":6}

event: design
data: {"revision":3}

: ping
```

- **`change`**: something changed. `clock` is the application's clock, `items` the ids of the
  items that changed, `counts` the branches at each step (every step id, zeros included) and
  `active` the items in flight. When too much changed to list (or a slow reader fell more than
  1000 ids behind), `items` is `null`: fetch again what you show. Clock ticks with no item
  changes come at most once a second.
- **`design`**: the design changed (saved, published, or loaded from another server); `revision`
  is the new one. Reload it with `GET /api/design`.
- Comment lines: `: connected` when the stream opens, then `: ping` every 25 seconds so proxies
  keep a quiet connection open.

Events carry ids and counts only, never field data. To show what changed, read the items with
the routes above, which apply field security.

**Authentication.** The stream is an ordinary `GET` under `/api` and needs a named person:

- A **bearer token** works in every mode (`Authorization: Bearer <token>`).
- With `MODUS_AUTH=oidc`, the session **cookie** is enough, so a browser's `EventSource` on the
  same address works.
- With `none` or `password`, the person is named in the `x-user-id` header, which `EventSource`
  can't send. Read the stream with `fetch` and a streaming body instead, as the Studio does.

Without a person the server answers `401` before the stream opens.

---

## Not in the API yet

Things you may look for that the server does not have today:

- **An OpenAPI description.** There is no machine-readable schema. `GET /api` lists the routes,
  and the zod schemas in `apps/server/src/http.ts` are the source of truth.
- **Identity-provider tokens.** A bearer token must be one of the static tokens in
  `MODUS_API_TOKENS`. Access tokens or ID tokens from your identity provider (JWTs) are refused
  with `401`. There is no route to create or revoke tokens; they are server settings.
- **CORS.** The server sends no CORS headers, so a web page on another origin can't call it from
  the browser. Call it from your back end, or serve the page from the same address.
- **Creating on behalf of someone.** The caller is always the item's creator (`createdBy`). To
  route work to the real requester, store them in a Person field and use a step that assigns
  the person on the item.
- **Bulk creates.** `POST …/items` creates one item per request.
- **Cancelling or deleting an item, or editing its data from outside.** An item's data changes
  only through a work item the caller holds (`save`, `release`) or a job's outputs.
- **Paging search.** Search answers at most 200 hits, with no cursor. Administrators can page
  through every item with the Monitor's item explorer (`…/monitor/items`).
- **Routes for people, groups or services alone.** They are part of the design and change with
  `PUT /api/design`, which saves the whole design. There is no SCIM.
- **More webhook kinds, or managing endpoints over the API.** Only `job.ready` and `notify` are
  sent; there are no events for an item created, moved or finished (the live stream carries the
  ids of changed items). Endpoints are server settings.
- **A versioned path.** Routes are under `/api`, with no version segment.
