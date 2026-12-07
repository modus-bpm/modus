# Security policy

## Reporting a vulnerability

Please don't open a public issue, discussion or pull request for a security problem.

Report it privately through GitHub: on the repository's **Security** tab, choose
**Report a vulnerability**
([direct link](https://github.com/modus-bpm/modus/security/advisories/new)). Only the
maintainers can see it.

Include what you can: the version or commit, how the server was set up (sign-in mode, storage),
the steps to reproduce, and what an attacker could do with it. You'll get an answer within a
week. We'll work with you on a fix and on when to publish, and credit you in the advisory if you
want.

## Supported versions

Security fixes go into the latest release and `main`. Modus BPM is early, so there are no
long-term support branches yet: upgrade to the latest release to get a fix.

| Version | Supported |
| --- | --- |
| 0.2.x | Yes |
| Older commits | No |

## Running it safely

Most security depends on how a server is set up. Before anyone else can reach one, read
[docs/PRODUCTION.md](docs/PRODUCTION.md) and [docs/AUTHENTICATION.md](docs/AUTHENTICATION.md).
In short:

- Turn sign-in on (`MODUS_AUTH=oidc`, or `password` for a demo). With it off, anyone who reaches
  the server can act as anyone, and the server refuses to start where other machines can reach
  it. A reverse proxy can hide that from it: never proxy a server with `MODUS_AUTH=none`.
- Serve it over HTTPS, and set `MODUS_SESSION_SECRET`.
- Keep secrets (session secret, client secret, API tokens, database password, webhook secret)
  in a secret store, never in a committed file.
- Give each program its own account with only the roles it needs.
