# Contributing to Modus BPM

Thanks for helping. Modus BPM is early: the Studio and Workspace work end to end in the browser
and on the server, and the [roadmap](docs/ROADMAP.md) lists what comes next. Questions and ideas
are welcome in [Discussions](https://github.com/modus-bpm/modus/discussions); bugs go in
[Issues](https://github.com/modus-bpm/modus/issues). Report security problems privately: see
[SECURITY.md](SECURITY.md). Everyone taking part follows the
[code of conduct](CODE_OF_CONDUCT.md).

## Set up

```bash
corepack enable            # or install pnpm 11
pnpm install
pnpm dev                   # studio at http://localhost:5180
pnpm --filter @modus-bpm/server dev   # the API at http://127.0.0.1:8787/api
pnpm test                  # engine + server tests
pnpm typecheck
```

The storage tests also run against PostgreSQL when `TEST_DATABASE_URL` names a throwaway
database (they are skipped otherwise):

```bash
docker run -d --name modus-test-pg -e POSTGRES_USER=modus -e POSTGRES_PASSWORD=modus-test \
  -e POSTGRES_DB=modus -p 127.0.0.1:5544:5432 --tmpfs /var/lib/postgresql postgres:18-alpine
TEST_DATABASE_URL=postgres://modus:modus-test@127.0.0.1:5544/modus pnpm --filter @modus-bpm/server test:pg
```

## Where things live

- `packages/core` — the model and the engine. Pure TypeScript, no UI, no I/O, deterministic.
  Every behavior change here needs a test in `src/engine/engine.test.ts`.
- `apps/studio` — the React studio and Workspace. One folder per screen in `src/features`.
- `apps/server` — the engine live behind the API. Server behavior changes need a test beside
  the code (`src/*.test.ts`).
- `templates` — the starter library, one JSON file each.
- `docs` — getting started, sign-in, API, deployment, architecture, concepts, roadmap.

## Ground rules

- Keep the engine deterministic: no `Date.now()` or `Math.random()` in `packages/core`; use the
  simulation clock and the seeded generator in `engine/rng.ts`.
- The engine enforces rules (field security, who may act); the UI only reflects them.
- Plain language in the product. Standard terms belong in hints and docs.
- Match the surrounding style (Prettier settings in `.prettierrc`); format only files you change.
- Never commit secrets. Services reference credentials by name only.

## Pull requests

- Keep each one to one change, with tests, and say in the description what it changes and why.
- `pnpm typecheck` and `pnpm test` should pass; CI runs them on every pull request.
- If you change behavior that the docs describe, change the docs in the same pull request.
- For something large, open a discussion or an issue first, so we can agree on the approach
  before you spend the time.

## Before your first pull request

Contributions are accepted under the [contributor license agreement](CLA.md). You keep the
copyright in what you write, and you give the project owner the right to distribute it under the
Apache License 2.0 or other terms. Agree by checking the box in the pull request template.

The project's name and logo are covered separately: see [TRADEMARKS.md](TRADEMARKS.md).
