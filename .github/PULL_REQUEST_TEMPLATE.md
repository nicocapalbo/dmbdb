## Summary

Describe the change clearly and concisely.

## Why

Explain the problem this solves or the reason for the change.

## Scope

- [ ] Frontend UI or state
- [ ] Onboarding
- [ ] Nuxt server proxy or WebSockets
- [ ] Authentication or security
- [ ] Tests
- [ ] Documentation
- [ ] DUMB backend coordination
- [ ] Other

## Testing

Describe what you tested and how.

- [ ] Not run (explain below)
- [ ] `pnpm test:log-parsers` passes
- [ ] `pnpm build` passes
- [ ] `pnpm verify` passes, including source and built browser suites and artwork integrity (or list skipped checks and why)
- [ ] Manual browser testing completed
- [ ] Mobile or responsive behavior checked when relevant

## Contribution handoff

<!-- Replace the hints on each line. Keep evidence current after a push or rebase. -->
Refs <!-- #123 or I-am-PUID-0/DUMB#123; no closing keywords or completion trailers on fork PRs -->

Scope: <!-- Behavior and boundaries; name any sensitive or release paths. -->

Companions: <!-- Related backend, dashboard or docs PRs and order, or explain why none. -->

Tested SHA: <!-- Full commit tested, from git rev-parse HEAD. -->

Checks: <!-- Replace with commands and results, including pnpm verify. -->

<!-- Use passed, failed, skipped, blocked, pending or exit N per command; separate runs with semicolons. -->

Blockers: <!-- Failures, skips, environment limits and help needed; otherwise None. -->

<!-- Use a draft until ready. Hosted CI is separate from reported local tests. -->

## Checklist

- [ ] PR targets `dev` unless it is release automation or an exceptional
      maintainer change
- [ ] PR title follows Conventional Commits
- [ ] Changes are focused and scoped to one logical purpose
- [ ] DUMB backend compatibility or release ordering is documented
- [ ] DUMB_docs was updated when user-facing behavior changed
- [ ] Sensitive values and local-only artifacts were not committed

## Notes

Add rollout notes, compatibility concerns, screenshots, or anything reviewers
should know.
