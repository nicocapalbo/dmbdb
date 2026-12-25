Refs #NUMBER
Scope: TODO
Companions: TODO
Tested SHA: TODO
Checks: pnpm verify: pending
Blockers: TODO

<!-- Keep those six lines first. Replace NUMBER or use Refs I-am-PUID-0/DUMB#123.
Use plain text and bare URLs only. No Markdown, HTML, square brackets or hidden characters.
Use underscores inside words only. Supply the full commit from git rev-parse HEAD.
For each key choose pass, fail, blocked, skipped or pending. Drafts may use focused.
Explain companion work or why none. State blockers or None. Put details below.
Never use closing keywords. Leave completion trailers to maintainers. -->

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
