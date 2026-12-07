# Sign-in and connecting your systems

How a Modus BPM server knows who is calling: people in the browser, signed in with your identity
provider, and your own programs, with tokens. Then the ways your systems connect to it.

- [How Modus BPM knows who is calling](#how-modus-bpm-knows-who-is-calling)
- [Choose how people sign in](#choose-how-people-sign-in)
- [Sign people in with your identity provider](#sign-people-in-with-your-identity-provider)
- [Provider setups](#provider-setups): Keycloak, Microsoft Entra ID, Okta, Google, Auth0
- [Connect your systems](#connect-your-systems)
- [What isn't supported yet](#what-isnt-supported-yet)

The full list of settings is in [DEPLOYMENT.md, "Configuration reference"](DEPLOYMENT.md#configuration-reference).

---

## How Modus BPM knows who is calling

**Every action is done as a person in the design.** People are kept in the Modus BPM design
(Studio › **People & Security**), together with their groups and roles. Who may start a
process, who gets a work item, which fields someone can see or change, and who may administer
are all decided by the engine from that person. Your identity provider says *who signed in*;
the design says *what they may do*.

A caller is identified in one of three ways:

| Caller | How | When |
| --- | --- | --- |
| A person in a browser | A session cookie, set after they sign in | `MODUS_AUTH=password` or `oidc` |
| A program (a worker, a script, your application's backend) | `Authorization: Bearer <token>`, from `MODUS_API_TOKENS` | Every mode |
| Anyone, naming a person | The `x-user-id` header (the Studio's **Working as** and **Acting as**) | `MODUS_AUTH=none` and `password` only; ignored in `oidc` |

**Roles.** Three organization roles sit on each person: **Administrator** (the Monitor, the
outbox, metrics, changing sign-in names and who may run a service's jobs), **Designer**
(changing the design on the server) and **Auditor** (reading the event log). Everything else
(starting a process, working a step, supervising) comes from groups and the workflow.

## Choose how people sign in

`MODUS_AUTH` sets it. Pick by who can reach the server.

| `MODUS_AUTH` | Who gets in | Who they are | Use it for |
| --- | --- | --- | --- |
| `none` (default) | Anyone who can reach the server | Whoever they say | Your own machine. The server refuses to start where other machines can reach it. |
| `password` | Anyone with the one shared password | Whoever they choose | A demo for a team. It keeps strangers out; it doesn't tell people apart. |
| `oidc` | People your identity provider signs in who are also people in the design | Themselves | Real work. |

A shared password for a demo:

```bash
MODUS_AUTH=password
MODUS_AUTH_PASSWORD=<what you hand out, 8+ characters>
MODUS_SESSION_SECRET=<32+ random characters: openssl rand -hex 32>
```

Everyone with the password can act as any person in the design, administrators included. That
is the point of a demo, and the reason to keep real work off it.

In `password` and `oidc`, everything under `/api` needs a sign-in except the health and
readiness probes and the sign-in routes themselves (`/api/session` and `/api/auth/*`). The Studio's page still loads for anyone; without a sign-in it runs the
browser simulation, with a **Sign in** button that turns on Live.

## Sign people in with your identity provider

Modus BPM signs people in with OpenID Connect (OIDC): the authorization code flow with PKCE.
Any provider with OIDC discovery (a `/.well-known/openid-configuration` document) should work.

### 1. Register Modus BPM with your provider

Create a **web application** client (also called a confidential client) with:

- **Redirect (callback) URL:** `https://<where people reach Modus BPM>/api/auth/callback`
- **Grant:** authorization code. PKCE with S256 is always sent.
- **Scopes:** `openid email profile` (change them with `MODUS_OIDC_SCOPES`).

Note the **issuer URL**, the **client ID** and the **client secret**.

### 2. Configure the server

```bash
MODUS_AUTH=oidc
MODUS_PUBLIC_URL=https://modus.example.org         # where browsers reach Modus BPM
MODUS_OIDC_ISSUER=https://id.example.org/...        # from your provider
MODUS_OIDC_CLIENT_ID=modus
MODUS_OIDC_CLIENT_SECRET=<from the provider>       # leave out for a public client
MODUS_OIDC_ADMINS=you@example.org                  # the first administrators
MODUS_SESSION_SECRET=<32+ random characters>
# MODUS_OIDC_CLAIM=preferred_username              # which claim names the person (default: email)
```

Keep the client secret and the session secret in your secret store, not in a file you commit:
an untracked `.env` for Compose, a Kubernetes Secret for Helm.

### 3. How a sign-in becomes a person

- **Matching.** The provider's `email` claim (or the claim named in `MODUS_OIDC_CLAIM`) is
  matched, ignoring case, against each person's **Sign-in name** on the People page. Nobody is
  matched by id, and no two people can share a sign-in name.
- **The first administrators.** Someone whose claim is listed in `MODUS_OIDC_ADMINS` is added to
  the design as an administrator at their first sign-in. From there, they give everyone else a
  sign-in name in the Studio. Only administrators can change sign-in names.
- **Everyone else** who signs in at the provider but has no sign-in name in Modus BPM is told so
  and gets nothing. That's what keeps an open provider (any Google account, say) from letting
  strangers in.
- **Unverified addresses are refused.** With the `email` claim, the provider must also send
  `email_verified: true`. For a provider whose addresses your organization assigns and that
  doesn't send the flag, set `MODUS_OIDC_TRUST_EMAIL=true`, or match on another claim.
- **Leaving.** Removing a person from the design, or clearing their sign-in name, ends their
  access at once. Signing out of Modus BPM doesn't sign them out of the provider.

So, for a new installation: register the client, set the variables, sign in as one of the
`MODUS_OIDC_ADMINS`, then add your people on **People & Security** with their sign-in names.
People are added one at a time today; there is no directory sync yet.

### Sessions

A sign-in is a cookie signed with `MODUS_SESSION_SECRET` (HttpOnly, SameSite=Lax, and Secure
when `MODUS_PUBLIC_URL` is `https` or a proxy sends `X-Forwarded-Proto: https`). It lasts
`MODUS_SESSION_HOURS` (default 12). Nothing is stored on the server, so every replica with the
same secret accepts it. Without the setting each process makes its own secret at startup, so
sign-ins end at every restart and replicas refuse each other's. Changing it signs everyone out.

### Behind a reverse proxy

Terminate HTTPS at your proxy or ingress and forward to port 8787. Set `MODUS_PUBLIC_URL` to the
address people use, register the callback at that address, and have the proxy send
`X-Forwarded-Proto: https`. The issuer must be reachable at the same address from the server and
from people's browsers.

## Provider setups

Each of these ends with the variables to set. Keycloak is tested; the others follow each
provider's standard OIDC setup but haven't been tried against Modus BPM yet. If one doesn't work
for you, please [open an issue](https://github.com/modus-bpm/modus/issues).

### Keycloak (tested with Keycloak 26)

1. In your realm, **Clients › Create client**: type OpenID Connect, client ID `modus`.
2. Turn on **Client authentication** (a confidential client) and **Standard flow**.
3. **Valid redirect URIs:** `https://modus.example.org/api/auth/callback`.
4. Copy the secret from the **Credentials** tab.

```bash
MODUS_OIDC_ISSUER=https://id.example.org/realms/<realm>
MODUS_OIDC_CLIENT_ID=modus
MODUS_OIDC_CLIENT_SECRET=<from Credentials>
```

Keycloak sends `email_verified` from each user's **Email verified** switch. To try it on your
machine, Compose has a Keycloak with a development realm: see
[DEPLOYMENT.md, "An identity provider (OIDC)"](DEPLOYMENT.md#an-identity-provider-oidc).

### Microsoft Entra ID

1. **App registrations › New registration.** Supported account types: this organizational
   directory only. Redirect URI: platform **Web**, `https://modus.example.org/api/auth/callback`.
2. **Certificates & secrets › New client secret.** Copy its value.
3. Note the **Application (client) ID** and the **Directory (tenant) ID**.

```bash
MODUS_OIDC_ISSUER=https://login.microsoftonline.com/<tenant-id>/v2.0
MODUS_OIDC_CLIENT_ID=<application id>
MODUS_OIDC_CLIENT_SECRET=<secret value>
MODUS_OIDC_CLAIM=preferred_username
```

Entra ID doesn't send `email_verified`, so match on `preferred_username` (the person's sign-in
name in your directory, usually their address) and use that as each person's sign-in name in
Modus BPM.

### Okta

1. **Applications › Create App Integration**: OIDC, **Web Application**.
2. **Sign-in redirect URIs:** `https://modus.example.org/api/auth/callback`.
3. Assign the people or groups who may use it. Copy the client ID and secret.

```bash
MODUS_OIDC_ISSUER=https://<your-okta-domain>/oauth2/default   # or https://<your-okta-domain> for the org server
MODUS_OIDC_CLIENT_ID=<client id>
MODUS_OIDC_CLIENT_SECRET=<client secret>
```

### Google

1. In Google Cloud: **APIs & Services › Credentials › Create credentials › OAuth client ID**,
   type **Web application**.
2. **Authorized redirect URIs:** `https://modus.example.org/api/auth/callback`.
3. For a Google Workspace organization, set the OAuth consent screen to **Internal** so only
   your domain's accounts can sign in at all.

```bash
MODUS_OIDC_ISSUER=https://accounts.google.com
MODUS_OIDC_CLIENT_ID=<client id>.apps.googleusercontent.com
MODUS_OIDC_CLIENT_SECRET=<client secret>
```

### Auth0

1. **Applications › Create Application**, type **Regular Web Application**.
2. **Allowed Callback URLs:** `https://modus.example.org/api/auth/callback`.

```bash
MODUS_OIDC_ISSUER=https://<your-tenant>.auth0.com/
MODUS_OIDC_CLIENT_ID=<client id>
MODUS_OIDC_CLIENT_SECRET=<client secret>
```

## Connect your systems

Programs talk to Modus BPM over its REST API ([API.md](API.md)), as an account of their own.

### Give each program an account and a token

1. In the Studio, add a person for the program (for example *Billing system*), with only the
   groups and roles it needs. It has no sign-in name, because it never signs in.
2. Give it a token on the server, 24 or more characters:

   ```bash
   MODUS_API_TOKENS=u_billing:$(openssl rand -hex 24),u_worker:$(openssl rand -hex 24)
   ```

3. The program sends `Authorization: Bearer <token>` and acts as that account, in every sign-in
   mode. Everything it does is recorded under that account in each item's history.

To rotate a token, list the new one beside the old one, move the program over, then remove the
old one. Tokens are compared by hash and never sent back by the server.

### Start a process from your application

Your application creates an item in a workflow, for example when a form is submitted or an order
arrives:

```bash
curl -X POST https://modus.example.org/api/apps/app_invoice/items \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -H "Idempotency-Key: invoice-$INVOICE_ID" \
  -d '{"workflowId": "w_invoice", "data": {"f_invno": "INV-2291", "f_vendor": "l_vendors_0"}}'
```

- The item is requested by your application's account. To route work to the real person (the
  requester, their manager), put a field of type **Person** on the object type, set it when you
  create the item, and set the people step's **Who does the work** to **Person on the item**. A
  person's id is in the design (`GET /api/design`), where you can find them by sign-in name.
- Send an `Idempotency-Key` with each create. A retry after a lost answer then returns the same
  item instead of making a second one.

### Do the work of automated steps with workers

An automated step becomes a **job** on the server. A worker polls for its service's jobs, does
the work (calls your ERP, a model, a camera system) and completes or fails each one. Each job is
leased to one worker; an answer under an expired lease is refused, so a job is never answered
twice. Only the accounts listed under the service's **May run its jobs** (Studio ›
**Integrations**), and administrators, can take its jobs. See [API.md](API.md) and the example
worker in `apps/server/examples/worker.ts`.

### React to events with webhooks

The server sends signed webhooks (`job.ready` when a job is waiting, `notify` for escalations
and notices) from an outbox, with retries. Verify the `Modus-Signature` header before you trust
one: [DEPLOYMENT.md, "Webhooks"](DEPLOYMENT.md#webhooks).

### Follow live changes

`GET /api/apps/:app/stream` is a Server-Sent Events stream of every change to an application's
items, for dashboards and screens that update as work moves. See [API.md](API.md).

### Bring people to the work

People do their part in the Modus BPM Workspace. With `oidc` and the same identity provider your
other applications use, they sign in with the account they already have, usually without typing
a password again if they're signed in at the provider. Link to the server's address from your
application.

### Take the history out

`GET /api/apps/:app/export/ocel` exports the event log as OCEL 2.0 for process-mining tools
(administrators and auditors; fields hidden from the caller are left out).

## What isn't supported yet

So you can plan around them:

- **Groups and roles from the provider.** Groups and roles are kept in the Modus BPM design;
  group claims in the provider's tokens are not read.
- **Directory sync (SCIM), SAML sign-in, and Login.gov** (`private_key_jwt` client
  authentication).
- **Your provider's access tokens on the API.** Bearer tokens are the server's own
  (`MODUS_API_TOKENS`). A backend can't yet call Modus BPM *as* a signed-in user with that
  user's token; it calls as its own account and names the person in a field, as above.
- **Embedding the Workspace in another application's page.** The session cookie is
  `SameSite=Lax`, so a sign-in doesn't carry into a page framed by another site.
- **Deep links to one item.** The Workspace opens at its home page; there is no address for a
  single item yet.
- **Signing out of the provider** when someone signs out of Modus BPM.

Questions, or a provider that needs something different:
[GitHub Discussions](https://github.com/modus-bpm/modus/discussions).
