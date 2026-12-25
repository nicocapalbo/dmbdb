// Only reduce a verified dev PR merge diff. Unknown input must never narrow CI.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const quick = new Set([
  'README.md', 'CONTRIBUTING.md', 'SUPPORT.md', 'AGENTS.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
  '.github/ISSUE_TEMPLATE/1-bug.yml', '.github/ISSUE_TEMPLATE/2-feature.yml',
  '.github/ISSUE_TEMPLATE/3-help.yml', '.github/ISSUE_TEMPLATE/config.yml',
  'scripts/issue-lifecycle.mjs', 'tests/issue-lifecycle.test.mjs',
]);

// The only reduced runtime route is a draft-only presentation helper.
// Its two consumers are the review wizard and the saved checklist panel.
const presentation = new Set([
  'helper/setupReviewPresentation.js', 'tests/setupReviewPresentation.test.mjs',
]);

export function plan(paths, draft = false) {
  if (!paths.length) return 'full';
  if (paths.every(path => quick.has(path))) return 'quick';
  if (draft && paths.every(path => quick.has(path) || presentation.has(path))) return 'presentation';
  return 'full';
}

function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'],
  });
}

export function route(env, read = git) {
  const { GITHUB_EVENT_NAME, GITHUB_SHA, PR_BASE, PR_HEAD, GITHUB_BASE_REF } = env;
  if (GITHUB_EVENT_NAME !== 'pull_request' || GITHUB_BASE_REF !== 'dev' ||
      env.FORCE_FULL !== 'false' ||
      ![GITHUB_SHA, PR_BASE, PR_HEAD].every(sha => /^[0-9a-f]{40}$/.test(sha))) return 'full';
  try {
    if (read('show', '-s', '--format=%P', GITHUB_SHA).trim() !== PR_BASE + ' ' + PR_HEAD) return 'full';
    // Raw records include file modes. Accept normal file additions/edits only;
    // renames have a deletion side. Never parse a truncated or quoted path.
    const tokens = read('diff', '--raw', '--no-abbrev', '--no-renames', '-z', PR_BASE, GITHUB_SHA, '--').split('\0');
    if (tokens.pop() !== '' || tokens.length % 2) return 'full';
    const paths = [];
    for (let i = 0; i < tokens.length; i += 2) {
      if (!/^:(?:000000|100644) 100644 [a-f0-9]{40} [a-f0-9]{40} [AM]$/.test(tokens[i])) return 'full';
      paths.push(tokens[i + 1]);
    }
    return plan(paths, env.PR_DRAFT === 'true' && env.PR_ACTION !== 'ready_for_review');
  } catch {
    return 'full';
  }
}

if (import.meta.main) {
  const profile = route(process.env);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'profile=' + profile + '\n');
  const details = {
    full: 'Unit tests, production build, artwork and both complete browser suites.',
    quick: 'Unit tests, production build and artwork. No application changes; browsers omitted.',
    presentation: 'Draft only: unit tests, production build, artwork and source + built setup browser regressions.',
  };
  const report = '### CI coverage: ' + profile + '\n\n' + details[profile] +
    '\n\nVersion automation runs independently. Use the full-ci label for full PR coverage.\n';
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, report); }
    catch { console.warn('Could not write the coverage summary.'); }
  }
}
