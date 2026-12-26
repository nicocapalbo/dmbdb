# Contributing to dmbdb

Thanks for contributing to the DUMB frontend.

## Coordinate before coding

For people and coding agents: search the [shared DUMB project](https://github.com/users/I-am-PUID-0/projects/7)
and open PRs across DUMB, dmbdb and DUMB_docs. Reuse the issue that describes
the work, or open one in the repository that owns the problem. Post **one
comment** there, starting with `Claim:`, before editing. For example:

```text
Claim: distinguish intentionally skipped setup choices from unresolved inputs
Component: setup review, optional service selection
Repositories: DUMB, dmbdb, DUMB_docs
Acceptance: turning off an optional service no longer blocks a saved run
Dependencies: confirm the backend status contract before changing the UI
```

Name the specific area, not an entire repository. Coordinate any overlaps on
the issue. Link companion PRs as they open, and post `Release claim` on its
own to withdraw your claim. Anyone can declare scope; only invited accounts'
claims are recognised automatically. Otherwise wait for the maintainer to
confirm the claim. Check the **Coordination** and **Review queue** views in
the shared project. Assignment tracks maintainer responsibility, not who is
coding. Contributors need no project write access.

The maintainer controls risk, acceptance, approvals and merges. A claim is
not permission to change a sensitive design.

Discuss service lifecycle, startup, updates and configuration before coding.
Get explicit maintainer agreement before changing authentication, credentials,
backups, migrations, destructive operations or privileged workflows. Use private
reporting for suspected vulnerabilities. Keep credentials and personal data
out of issues, logs and examples.

## Handoff to the maintainer

Open a draft for early coordination. Focused tests are useful while iterating;
do not bypass installed hooks. Before requesting review, run the full gate on
the clean revision you intend to submit. If blocked, keep the PR in draft and
explain the environment, checks that passed, failure and help needed. Refresh
the evidence after each push or rebase. A pending approval is not a test result.

Start the PR description with **six consecutive plain-text lines** in this
order, even when using a CLI. Replace the examples, including the issue number;
do not include a heading, blank line, Markdown fence, HTML or backticks in the
header. Normal Unicode text and plain URLs are welcome. Avoid square brackets,
backslashes, pipes, dollar signs, asterisks, tildes and invisible control
characters. Use underscores only inside words or keys. Add links with custom
text, code samples and other free-form details **after** Blockers.

```text
Refs I-am-PUID-0/DUMB#123
Scope: Display the new setup state without changing other states
Companions: None because the API already returns this state
Tested SHA: FULL_COMMIT_SHA
Checks: pnpm verify: pass
Blockers: None
```

Use a local `Refs #123` or a full ecosystem reference as shown. State the
affected behavior and boundaries, companion PR links or why none are needed,
and the full tested commit from `git rev-parse HEAD`. Use the exact check keys
above once each with `pass`, `fail`, `skipped`, `blocked` or `pending`. Separate
entries with semicolons. Drafts can instead use `Checks: focused: pass`. List
gaps in Blockers or write `None`. Include actual commands, counts, environment
and separate hosted evidence below. Leave completion trailers to maintainers.

The **Contribution evidence (advisory)** Actions summary flags missing details
and highlights sensitive changes for manual review. The workflow normally loads the reviewer
from the base branch. Review workflow changes themselves before relying on
their output. This summary cannot prove a local test ran or authorize a
merge. Maintainers independently check issues, changed files and CI. Fork
checks may require approval before they start.

## Opening issues

Prefer the repository issue forms. If you open an issue from a CLI, start the
title with `[BUG]`, `[FEATURE]` or `[HELP]`. Unambiguous `fix:`, `feat:` and `perf(scope):`
titles also work. On first intake, missing bug or feature metadata and the
question label for help requests can be added after checking existing triage.
GitHub cannot atomically reserve an empty issue type. Wait for intake to finish
before confirming or correcting the final type and voting label. Setting
Feature can add the enhancement label when safe. If a maintainer removes
that label, restore it explicitly to opt back in. Changing the type alone
does not remove a label.

Only eligible open enhancements receive a voting reminder. Adding the label
does not reassign an issue. Conflicting bug or help signals, non-Feature
types, and duplicate, invalid or wontfix labels suppress the reminder.
Use a separate issue for each distinct problem.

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
the squash message. Successful dev CI records tested work even if the PR is already In review; the
matching stable dashboard release closes it, even if dev CI is delayed. A newer
unreleased ready trailer defers closure. Promote dev to main preserving
commit history. A dashboard build does not publish a DUMB container.

### Dependabot pull requests

When enabled, automation can merge an eligible Dependabot PR into `dev`
only after the full checks pass against the current base. It checks the
actual manifest and pnpm lockfile, including transitive changes, not the
group name. Only allowlisted patches and selected low-risk minors qualify.
Major versions, GitHub Actions, sensitive packages, CLI tools and
unexplained lockfile changes need manual review. One ineligible update
holds the whole group.

Maintainers can apply the `manual merge` label to a PR to keep it out of
automatic merging. The `manual status` label controls issue coordination instead.
Removing a hold does not waive any checks or publish a release.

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

After installing the browser runtimes, run `pnpm verify`. Its checks can also be run individually for troubleshooting:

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
