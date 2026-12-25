import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { plan, route } from './ci-routing.mjs';

const event = {
  GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'dev', FORCE_FULL: 'false',
  PR_BASE: 'a'.repeat(40), PR_HEAD: 'b'.repeat(40), GITHUB_SHA: 'c'.repeat(40),
  PR_ACTION: 'opened', PR_DRAFT: 'false',
};
const entry = (path, modes = '100644 100644', state = 'M') =>
  ':' + modes + ' ' + event.PR_BASE + ' ' + event.PR_HEAD + ' ' + state + '\0' + path + '\0';
const diff = records => command => command === 'show' ? event.PR_BASE + ' ' + event.PR_HEAD : records;
const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
const job = name => workflow.split('\n  ' + name + ':\n')[1].split(/\n  [^ \n]/, 1)[0];

test('only allowlisted dev PR changes may narrow validation', () => {
  const read = diff(entry('README.md') + entry('scripts/issue-lifecycle.mjs'));
  assert.equal(route(event, read), 'quick');
  assert.equal(route({ ...event, PR_DRAFT: 'true' }, read), 'quick');
  for (const overrides of [
    { GITHUB_EVENT_NAME: 'push' }, { GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { GITHUB_BASE_REF: 'release' }, { FORCE_FULL: 'true' }, { FORCE_FULL: '' },
    { PR_BASE: '' }, { GITHUB_SHA: 'wrong' }, { PR_HEAD: event.PR_BASE },
  ]) assert.equal(route({ ...event, ...overrides }, read), 'full');
});

test('renames, deletions, mode changes, incomplete or untrusted diffs default to full', () => {
  for (const path of ['server/auth.js', 'utils/auth.py', 'README.md\n', 'README.md/fake',
    'scripts/ci-routing.mjs', '.github/workflows/ci.yml', 'unknown/path', 'package.json', 'poetry.lock']) {
    for (const paths of [[path, 'README.md'], ['README.md', path]]) assert.equal(plan(paths), 'full');
  }
  for (const read of [
    () => { throw Error('no history'); }, () => 'wrong parents', diff(''), diff('truncated'),
    diff(entry('README.md') + 'half\0'), diff(entry('README.md', '100644 120000', 'T')),
    diff(entry('README.md', '100644 100755')), diff(entry('README.md', '100644 000000', 'D')),
  ]) assert.equal(route(event, read), 'full');
});

test('CI uses the actual base policy, keeps non-PR validation and reruns at ready-for-review', () => {
  assert.match(workflow, /^    types: \[opened, synchronize, reopened, ready_for_review, labeled\]$/m);
  assert.match(workflow, /^  workflow_dispatch:$/m);
  assert.match(job('route'), /git show HEAD\^1:scripts\/ci-routing.mjs/);
  assert.match(job('route'), /git diff --quiet HEAD\^1 HEAD -- scripts\/ci-routing.mjs/);
  for (const name of ['route', 'node-required']) {
    assert.ok(job(name).includes("github.run_attempt > 1 || contains(github.event.pull_request.labels.*.name, 'full-ci')"));
  }
  assert.ok(workflow.includes("github.event_name == 'pull_request' && github.run_attempt == 1 && github.ref || github.run_id"));
  assert.match(job('route'), /contains\(github.event.pull_request.labels\.\*\.name, 'full-ci'\)/);
  assert.match(job('route'), /persist-credentials: false/);
  assert.match(job('route'), /fetch-depth: 2/);
  assert.match(workflow, /^  contents: read$/m);
  assert.doesNotMatch(workflow, /pull_request_target|self-hosted/);
});

function runStep(text, env) {
  const script = text.split('        run: |\n').at(-1).split('\n').map(line => line.slice(10)).join('\n');
  return spawnSync('bash', ['-eo', 'pipefail', '-c', script], { env: { PATH: process.env.PATH, ...env } }).status;
}

test('only a draft presentation change gets focused setup coverage', () => {
  const read = diff(entry('helper/setupReviewPresentation.js') + entry('README.md'));
  const draft = { ...event, PR_DRAFT: 'true' };
  assert.equal(route(draft, read), 'presentation');
  assert.equal(route({ ...draft, FORCE_FULL: 'true' }, read), 'full');
  assert.equal(route({ ...draft, PR_ACTION: 'ready_for_review' }, read), 'full');
  assert.equal(route(event, read), 'full');
  assert.equal(route(draft, diff(entry('helper/setupReviewPresentation.js') + entry('pages/settings.vue'))), 'full');
  for (const role of ['source-browser', 'build']) {
    assert.match(job(role), /^    needs: route$/m);
    assert.match(job(role), /playwright install --with-deps chromium firefox/);
    assert.ok(job(role).includes('tests/browser/setupWizard.test.mjs tests/browser/setupChecklistPresentation.test.mjs'));
    assert.doesNotMatch(job(role), /continue-on-error/);
  }
  assert.match(job('source-browser'), /pnpm test:embedded-browser/);
  assert.match(job('build'), /pnpm test:embedded-built/);
  assert.match(job('build'), /DUMB_TEST_BUILT=1 node --test/);
  assert.match(job('build'), /pnpm test:log-parsers/);
  assert.match(job('build'), /pnpm build/);
  assert.match(job('build'), /DUMB_TEST_REQUIRE_BUILT_ASSETS: "1"/);
});

test('required Node 24 checks both browser jobs and rejects unplanned skips', () => {
  const gate = job('node-required');
  assert.match(gate, /^    name: Node 24$/m);
  assert.match(gate, /^    if: always\(\)$/m);
  assert.match(gate, /^    needs: \[route, build, source-browser\]$/m);
  assert.match(gate, /needs\.build\.outputs\.browser/);
  assert.match(job('build'), /steps\.built\.outcome/);
  assert.doesNotMatch(gate, /continue-on-error/);
  const pass = { ...event, DRAFT: 'false', PLAN_RESULT: 'success', BUILD_RESULT: 'success',
    SOURCE_RESULT: 'success', BUILT_RESULT: 'success', PROFILE: 'full' };
  const quick = { ...pass, PROFILE: 'quick', SOURCE_RESULT: 'skipped', BUILT_RESULT: 'skipped' };
  const focused = { ...pass, PROFILE: 'presentation', DRAFT: 'true' };
  for (const env of [pass, quick, focused]) {
    assert.equal(runStep(gate, env), 0);
    for (const key of ['PLAN_RESULT', 'BUILD_RESULT', 'SOURCE_RESULT', 'BUILT_RESULT']) {
      for (const status of ['failure', 'skipped', 'cancelled', '']) {
        if (status !== env[key]) assert.notEqual(runStep(gate, { ...env, [key]: status }), 0);
      }
    }
  }
  for (const env of [{ ...pass, PROFILE: '' }, { ...pass, PROFILE: 'unknown' },
    { ...quick, GITHUB_EVENT_NAME: 'push' }, { ...quick, FORCE_FULL: 'true' },
    { ...quick, GITHUB_BASE_REF: 'main' }, { ...focused, DRAFT: 'false' },
    { ...focused, PR_ACTION: 'ready_for_review' }]) assert.notEqual(runStep(gate, env), 0);
});

test('CI gate and issue delivery depend on the verified Node result and version checks', () => {
  const gate = job('ci-gate');
  assert.match(gate, /^    if: always\(\)$/m);
  assert.match(gate, /^    needs: \[route, node-required, dev-version\]$/m);
  assert.match(job('development-issues'), /^    needs: \[node-required, dev-version, ci-gate\]$/m);
  assert.match(job('development-issues'), /github.event_name == 'push'/);
  assert.ok(gate.includes('ATTEMPT: ${{ github.run_attempt }}'));
  const ok = { ATTEMPT: '1', PROFILE: 'full', PLAN_RESULT: 'success', NODE_REQUIRED_RESULT: 'success', DEV_VERSION_RESULT: 'success', GITHUB_STEP_SUMMARY: '/' };
  assert.equal(runStep(gate, ok), 0);
  assert.equal(runStep(gate, { ...ok, ATTEMPT: '2' }), 0);
  assert.notEqual(runStep(gate, { ...ok, PROFILE: 'unknown' }), 0);
  for (const PROFILE of ['quick', 'presentation']) {
    assert.equal(runStep(gate, { ...ok, PROFILE }), 0);
    for (const ATTEMPT of ['2', '15', '']) {
      assert.notEqual(runStep(gate, { ...ok, PROFILE, ATTEMPT }), 0);
    }
  }
  for (const key of ['PLAN_RESULT', 'NODE_REQUIRED_RESULT', 'DEV_VERSION_RESULT']) {
    for (const result of ['failure', 'cancelled', 'skipped']) assert.notEqual(runStep(gate, { ...ok, [key]: result }), 0);
  }
});
