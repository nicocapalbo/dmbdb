# Contributing to dmbdb

Thanks for contributing to the DUMB frontend.

## Voting on feature requests

Add a **thumbs-up reaction to the opening post** of an existing feature
request. Reactions on comments and separate +1 replies do not count.
Votes help maintainers prioritise work but do not guarantee a delivery date.

## Branch model

- `dev` is the collaboration and integration branch.
- `main` is the production and release branch.
- Open normal feature and bugfix pull requests against `dev`.

Use non-closing issue references on dev. Maintainers squash ordinary PRs and
keep one `Issue-ready: #123` trailer per completed local issue at the end of
the squash message. Successful dev CI moves active work to In review; the
matching stable dashboard release closes it, even if dev CI is delayed. A newer
unreleased ready trailer defers closure. Promote dev to main preserving
commit history. A dashboard build does not publish a DUMB container.

## Basic workflow

1. Fork the repository.
2. Create a focused branch from `dev`.
3. Make the change and add or update tests where practical.
4. Run the relevant validation commands.
5. Update DUMB_docs when user-facing behavior changes.
6. Open a pull request to `dev`.

Use Conventional Commit style for commits and pull request titles, for example
`fix(proxy): preserve embedded websocket routing`.

## Development environment

The supported local baseline is:

- Node.js 24
- pnpm 10
- A reachable DUMB API

The repository devcontainer provides the expected Node runtime. When working
outside it, install the versions declared in `package.json`.

Create a local `.env` with the backend address:

```dotenv
DUMB_API_URL=http://127.0.0.1:8000
DUMB_TRAEFIK_URL=http://127.0.0.1:18080
```

Use the actual Traefik web listener when it differs from `18080`. DUMB injects
this value automatically for its managed frontend; standalone development must
set it explicitly when using a reassigned port.

Then install dependencies and start Nuxt:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Do not commit `.env`, tokens, cookies, API keys, private hostnames, or other
deployment-specific values.

## Required checks

Git does not clone hooks. New devcontainers install them automatically. In an
existing checkout, run `pnpm exec playwright install --with-deps chromium firefox`,
then `pnpm hooks:install` and `pnpm hooks:check`. The commit hook runs unit
tests; the push hook runs `pnpm verify` (unit, browser, build, artwork and
built browser checks). Both check the working tree. Custom hooks are preserved;
wire the same commands into them manually. Hosted CI runs independently.

Run the same core checks used by CI:

```bash
pnpm install --frozen-lockfile
pnpm test:log-parsers
pnpm exec playwright install --with-deps chromium firefox
pnpm test:embedded-browser
pnpm build
DUMB_TEST_REQUIRE_BUILT_ASSETS=1 node --test tests/serviceBrands.test.mjs
pnpm test:embedded-built
```

The embedded browser suites use fixture applications and do not prove real app
logins. For login changes, also start disposable, initialized InfiniDysk and
Seerr instances with temporary accounts and run:

```bash
TEST_INFINIDYSK_URL=http://127.0.0.1:9002 \
TEST_SEERR_URL=http://127.0.0.1:9003 \
TEST_EMBEDDED_CREDENTIALS_FILE=/tmp/embedded-test-credentials.json \
node --test tests/real-apps/embeddedLogin.test.mjs
```

The untracked credentials file contains `username`, `email`, and `password` for
the temporary accounts. This opt-in suite checks real local authentication and
session persistence in Chromium and Firefox. It also checks Seerr popup polling
with a simulated Plex provider and intercepts the callback before authentication.
It skips when these variables are
absent. Never point it at production accounts. Plex provider authentication must
be verified separately; local login is not evidence that Plex sign-in works.
Remove disposable instances, credentials, and runtime state after testing.

For dependency changes, also run:

```bash
pnpm audit --audit-level moderate
```

If a check cannot be run, explain why in the pull request.

## Testing guidance

- Add focused Node tests under `tests/` for reusable helpers, parsers, proxy
  routing, cookie handling, provider metadata, and normalization logic.
- Test browser-facing changes at desktop and mobile widths.
- For embedded UI changes, verify normal DUMB API routes remain isolated from
  service-root APIs, app routes, static assets, and WebSockets.
- For auth, proxy, or cookie changes, check that secrets are not logged or
  forwarded to unrelated services.
- Include screenshots for visible UI changes when they help reviewers.

## Cross-repository coordination

dmbdb is the frontend for the
[DUMB backend](https://github.com/I-am-PUID-0/DUMB), and
[DUMB_docs](https://github.com/I-am-PUID-0/DUMB_docs) documents both projects.

- If a frontend change depends on a new API, capability, config key, or
  response shape, coordinate the backend change and state the required release
  order.
- If a change affects onboarding, settings, service pages, operator workflows,
  or troubleshooting, update DUMB_docs in the same logical change.
- Prefer capability-gated additions so newer frontends remain usable with
  older supported backends.

## Pull request expectations

- Keep the change scoped to one logical purpose.
- Explain the problem, implementation, and validation.
- Link related issues.
- Call out security, compatibility, migration, or rollout concerns.
- Do not commit generated Nuxt output, dependencies, local caches, or runtime
  data.

By contributing, you agree that your contribution is licensed under the
[GNU General Public License version 3](LICENSE).
