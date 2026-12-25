import test from 'node:test';
import assert from 'node:assert/strict';
import { releasedIssues, readyIssues, transition, update } from '../scripts/issue-lifecycle.mjs';

const issue = (name, labels = []) => ({
  state: 'OPEN', status: name && { name }, createdAt: '2026-01-01T00:00:00Z',
  removedLabels: { nodes: [], pageInfo: { hasPreviousPage: false } },
  timelineItems: { nodes: [] }, labels: { nodes: labels.map(name => ({ name })) },
});
const ready = Date.parse('2026-01-02T00:00:00Z');

test('only local issue numbers in explicit trailers, newest wins', () => {
  assert.deepEqual([...readyIssues('30 #12,#13\n20 #12\n10 org/repo#9\n9 Refs #10\n8 #5 bad\n7 ')],
    [[12, 30000], [13, 30000]]);
});

test('intake only adds the owner, even if triage races assignment or a replay', t => {
  const env = { ...process.env, GITHUB_REPOSITORY_OWNER: 'owner' };
  t.mock.property(process, 'env', env);
  for (const status of [null, 'Draft', 'Backlog', 'Todo', 'In progress', 'In review']) {
    const current = issue(status);
    const calls = [];
    const request = (endpoint, ...args) => {
      if (endpoint === 'graphql' && args[1].startsWith('query=query(')) {
        return JSON.stringify({ data: { repository: { issue: current } } });
      }
      calls.push([endpoint, ...args]);
      current.status = { name: 'In progress' };
    };
    const add = ['repos/{owner}/{repo}/issues/12/assignees', '-f', 'assignees[]=owner'];
    update('intake', 12, undefined, request);
    update('intake', 12, undefined, request);
    assert.deepEqual(calls, [add, add]);
  }
});

test('intake rejects missing issues before assignment', () => {
  const request = endpoint => {
    assert.equal(endpoint, 'graphql');
    return JSON.stringify({ data: { repository: { issue: null } } });
  };
  assert.throws(() => update('intake', 12, undefined, request), /Not an issue: #12/);
});

test('intake propagates an assignment failure', () => {
  const failure = new Error('Assignment rejected');
  const request = endpoint => {
    if (endpoint === 'graphql') {
      return JSON.stringify({ data: { repository: { issue: issue('Backlog') } } });
    }
    assert.equal(endpoint, 'repos/{owner}/{repo}/issues/12/assignees');
    throw failure;
  };
  assert.throws(() => update('intake', 12, undefined, request), error => error === failure);
});

test('intake skips a closed issue', () => {
  const closed = { ...issue('Todo'), state: 'CLOSED' };
  const calls = [];
  update('intake', 12, undefined, (endpoint, ...args) => {
    calls.push(endpoint);
    assert.ok(args[1].startsWith('query=query('));
    return JSON.stringify({ data: { repository: { issue: closed } } });
  });
  assert.deepEqual(calls, ['graphql']);
});

test('only active work moves to review and stable can finish active work before delayed dev CI', () => {
  assert.equal(transition('dev', issue('In progress'), ready), 'In review');
  assert.equal(transition('dev', issue('Todo'), ready), undefined);
  assert.equal(transition('dev', issue('In review'), ready), 'In review');
  assert.equal(transition('main', issue('In review'), ready), undefined);
  assert.equal(transition('main', issue('In progress'), ready), 'Done');
  assert.equal(transition('main', issue('In review', ['Pushed to Dev Branch']), ready), 'Done');
});

test('old builds do not act on later or reopened issues', () => {
  const active = issue('In progress');
  assert.equal(transition('dev', active, 1), undefined);
  active.timelineItems.nodes.push({ createdAt: '2026-01-03T00:00:00Z' });
  assert.equal(transition('dev', active, ready), undefined);
  assert.equal(transition('dev', active, ready + 172800000), 'In review');
});

function publication(t, current) {
  t.mock.property(process, 'env', {
    ...process.env, GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'Example/DUMB',
    GITHUB_RUN_ID: '456', GITHUB_SHA: 'a'.repeat(40), RELEASE_VERSION: 'v1.2.3',
  });
  const comments = [];
  const writes = [];
  const path = 'repos/{owner}/{repo}/issues/12';
  const request = (endpoint, ...args) => {
    if (endpoint === 'graphql' && args[1].startsWith('query=query(')) {
      const nodes = ['In review', 'Done'].map(name => ({ name, id: name }));
      return JSON.stringify({ data: { repository: { issue: current, planningStatuses: { nodes } } } });
    }
    if (endpoint === path + '/comments?per_page=100') {
      assert.deepEqual(args.slice(0, 2), ['--paginate', '--jq']);
      assert.match(args[2], /github-actions\[bot\]/);
      return comments.filter(row => row.user.login === 'github-actions[bot]')
        .map(row => JSON.stringify(row.body)).join('\n');
    }
    if (endpoint === path + '/comments') {
      assert.equal(args[0], '-f');
      assert.ok(args[1].startsWith('body='));
      comments.push({ id: comments.length + 1, user: { login: 'github-actions[bot]' }, body: args[1].slice(5) });
    } else {
      writes.push([endpoint, args.at(-1)]);
    }
  };
  return { comments, writes, request };
}

test('dev notifies once per ready change, not once per build or retry', t => {
  const { comments, writes, request } = publication(t, issue('In progress'));
  const marker = '<!-- dumb:publication:dev:' + ready + ' -->';
  comments.push({ id: 42, user: { login: 'someone' }, body: marker });
  update('dev', 12, ready, request);
  assert.ok(comments[1].body.includes('[dashboard CI](https://github.com/Example/DUMB/actions/runs/456)'));
  assert.ok(comments[1].body.includes('https://github.com/Example/DUMB/commit/' + 'a'.repeat(40)));
  assert.deepEqual(writes, [
    ['repos/{owner}/{repo}/issues/12/labels', 'labels[]=Pushed to Dev Branch'],
    ['graphql', 's=In review'],
  ]);
  process.env.GITHUB_SHA = 'b'.repeat(40);
  update('dev', 12, ready, request);
  assert.equal(comments.length, 2);
  update('dev', 12, ready + 1000, request);
  assert.equal(comments.length, 3);
});

test('stable links the exact tag once even if the status write fails and retries', t => {
  const current = issue('In review', ['Pushed to Dev Branch']);
  const { comments, writes, request } = publication(t, current);
  assert.throws(() => update('main', 12, ready, (endpoint, ...args) => {
    if (endpoint === 'graphql' && args[1].startsWith('query=mutation')) throw Error('status failed');
    return request(endpoint, ...args);
  }), /status failed/);
  assert.equal(comments.length, 1);
  assert.ok(comments[0].body.includes('[dmbdb v1.2.3](https://github.com/Example/DUMB/releases/tag/v1.2.3)'));
  update('main', 12, ready, request);
  assert.equal(comments.length, 1);
  assert.deepEqual(writes, [
    ['graphql', 's=Done'],
    ['repos/{owner}/{repo}/issues/12/labels/Pushed%20to%20Dev%20Branch', 'DELETE'],
  ]);
});

test('no notification for ineligible issues and no transition after a failed comment', t => {
  const current = issue('In progress');
  const { comments, writes, request } = publication(t, current);
  update('main', 12, 1, request);
  update('dev', 12, 1, request);
  assert.throws(() => update('dev', 12, ready, (endpoint, ...args) => {
    if (endpoint.endsWith('/comments')) throw Error('post failed');
    return request(endpoint, ...args);
  }), /post failed/);
  assert.deepEqual(comments, []);
  assert.deepEqual(writes, []);
});

test('a maintainer move during notification is not reset', t => {
  const current = issue('In progress');
  const { comments, writes, request } = publication(t, current);
  update('dev', 12, ready, (endpoint, ...args) => {
    if (endpoint.endsWith('/comments')) current.status.name = 'Todo';
    return request(endpoint, ...args);
  });
  assert.equal(comments.length, 1);
  assert.deepEqual(writes, []);
});

test('a dev-only follow-up blocks closure even with an earlier clock', () => {
  assert.deepEqual([...releasedIssues(readyIssues('30 #12,#13'), '20 #12')], [[13, 30000]]);
});

test('stable wins a delayed dev run without deleting an absent label', t => {
  const current = issue('In progress');
  const { comments, writes, request } = publication(t, current);
  update('main', 12, ready, request);
  current.state = 'CLOSED';
  current.status.name = 'Done';
  update('dev', 12, ready, request);
  assert.equal(comments.length, 1);
  assert.deepEqual(writes, [['graphql', 's=Done']]);
});

test('retry after Done cleans up the label without another notification', t => {
  const current = { ...issue('Done', ['Pushed to Dev Branch']), state: 'CLOSED' };
  const { comments, writes, request } = publication(t, current);
  update('main', 12, ready, request);
  assert.deepEqual(comments, []);
  assert.deepEqual(writes, [['repos/{owner}/{repo}/issues/12/labels/Pushed%20to%20Dev%20Branch', 'DELETE']]);
});

test('a new feature gets one voting hint; no issue body edits, replay spam or manual backfill', t => {
  const current = issue('Todo', ['enhancement']);
  const { comments, writes, request } = publication(t, current);
  process.env.GITHUB_EVENT_NAME = 'workflow_dispatch';
  update('intake', 12, undefined, request);
  assert.equal(comments.length, 0);
  process.env.GITHUB_EVENT_NAME = 'issues';
  comments.push({ user: { login: 'someone' }, body: '<!-- dumb:community-voting -->' });
  update('intake', 12, undefined, request);
  update('intake', 12, undefined, request);
  assert.equal(comments.length, 2);
  assert.match(comments[1].body, /thumbs-up reaction/);
  assert.ok(writes.every(([endpoint]) => endpoint.endsWith('/assignees')));
});

test('fresh untyped issues use only known title prefixes, with additive metadata and no status change', t => {
  t.mock.property(process, 'env', { ...process.env, GITHUB_EVENT_NAME: 'issues', GITHUB_RUN_ATTEMPT: '1' });
  for (const [title, type, label] of [
    ['[BUG] A problem', 'Bug', 'bug'], ['fix(api): handle restarts', 'Bug', 'bug'],
    ['[FEATURE] Better reports', 'Feature', 'enhancement'], ['perf(map): batch requests', 'Feature', 'enhancement'], ['feat(ui)!: new screen', 'Feature', 'enhancement'],
    ['[help] Setup question', null, 'question'],
  ]) {
    const current = { ...issue('Backlog'), title };
    const calls = [];
    update('intake', 12, undefined, (endpoint, ...args) => {
      if (endpoint === 'graphql') {
        assert.ok(args[1].startsWith('query=query('));
        return JSON.stringify({ data: { repository: { issue: current } } });
      }
      if (endpoint.endsWith('/assignees')) current.status.name = 'Todo';
      else if (endpoint.endsWith('/comments?per_page=100')) return '';
      else if (endpoint.endsWith('/comments')) calls.push('voting hint');
      else {
        calls.push(args.at(-1));
        if (endpoint.endsWith('/labels')) current.labels.nodes.push({ name: label });
        else { assert.equal(args[1], 'PATCH'); current.issueType = { name: type }; }
      }
    });
    assert.deepEqual(calls, [...(type ? ['type=' + type] : []), 'labels[]=' + label,
      ...(label === 'enhancement' ? ['voting hint'] : [])]);
  }
});

test('intake preserves manual decisions, ignores ambiguous titles, and does not classify replays', t => {
  t.mock.property(process, 'env', { ...process.env, GITHUB_EVENT_NAME: 'issues', GITHUB_RUN_ATTEMPT: '1' });
  for (const data of [
    { title: 'fix the dashboard' }, { title: '[BUG] [FEATURE] UI' }, { title: 'perf: requests' },
    { issueType: { name: 'Task' } }, issue('In progress'), issue('Todo', ['documentation']),
    { timelineItems: { nodes: [{ createdAt: '2026-01-05' }] } }, { duringAssignment: true },
    { event: 'workflow_dispatch' }, { attempt: '2' },
  ]) {
    process.env.GITHUB_EVENT_NAME = data.event || 'issues';
    process.env.GITHUB_RUN_ATTEMPT = data.attempt || '1';
    const current = { ...issue('Todo'), title: '[BUG] Startup', ...data };
    update('intake', 12, undefined, endpoint => {
      if (endpoint === 'graphql') return JSON.stringify({ data: { repository: { issue: current } } });
      assert.ok(endpoint.endsWith('/assignees'));
      if (data.duringAssignment) current.issueType = { name: 'Feature' };
    });
  }
});

test('a reviewed PR is not a dev publication until a ready change passes dashboard CI', t => {
  const current = issue('In review');
  const { comments, writes, request } = publication(t, current);
  update('main', 12, ready, request);
  update('dev', 12, undefined, request);
  assert.deepEqual([comments, writes], [[], []]);
  update('dev', 12, ready, request);
  current.labels.nodes.push({ name: 'Pushed to Dev Branch' });
  update('dev', 12, ready, request);
  assert.equal(comments.length, 1);
  assert.deepEqual(writes, [['repos/{owner}/{repo}/issues/12/labels', 'labels[]=Pushed to Dev Branch']]);
  assert.equal(transition('main', current, ready), 'Done');
});

test('an enhancement added after opening sends one hint, without reassigning or classifying', t => {
  const current = { ...issue('In progress', ['enhancement']), title: 'Current behavior' };
  const { comments, request, writes } = publication(t, current);
  process.env.GITHUB_EVENT_NAME = 'issues';
  process.env.GITHUB_RUN_ATTEMPT = '1';
  update('remind', 12, undefined, request);
  update('remind', 12, undefined, request);
  assert.equal(comments.length, 1);
  assert.deepEqual(writes, []);
});

test('a Feature type gets an additive enhancement label and a single voting hint', t => {
  const current = { ...issue('Todo'), title: 'An improvement', issueType: { name: 'Feature' } };
  const { comments, request, writes } = publication(t, current);
  process.env.GITHUB_EVENT_NAME = 'issues';
  process.env.GITHUB_RUN_ATTEMPT = '1';
  const apply = (endpoint, ...args) => {
    const result = request(endpoint, ...args);
    if (endpoint.endsWith('/labels') && !current.labels.nodes.length) current.labels.nodes.push({ name: 'enhancement' });
    return result;
  };
  update('typed', 12, undefined, apply);
  assert.deepEqual(writes, [['repos/{owner}/{repo}/issues/12/labels', 'labels[]=enhancement']]);
  update('remind', 12, undefined, apply);
  update('intake', 12, undefined, apply);
  assert.equal(comments.length, 1);
  assert.ok(writes[1][0].endsWith('/assignees'));
  assert.equal(writes.length, 2);
});

test('no voting reminders for closed issues, bug conflicts, removed labels, or unknown types', t => {
  const current = issue('Todo', ['enhancement']);
  const { comments, request, writes } = publication(t, current);
  process.env.GITHUB_EVENT_NAME = 'issues';
  process.env.GITHUB_RUN_ATTEMPT = '1';
  for (const data of [
    { state: 'CLOSED' }, { issueType: { name: 'Bug' } }, { issueType: { name: 'Task' } },
    { title: '[BUG] Fix this' }, { title: 'fix(api): handle missing state' },
    issue('Todo', ['bug', 'enhancement']),
    { ...issue('Todo', ['bug']), issueType: { name: 'Feature' } }, issue('Todo'),
  ]) {
    Object.assign(current, issue('Todo', ['enhancement']), { title: '', issueType: null }, data);
    update('remind', 12, undefined, request);
    update('typed', 12, undefined, request);
  }
  assert.deepEqual([comments, writes], [[], []]);
});

test('a failed Feature label write recovers on rerun without inferring again or repeating the hint', t => {
  const current = { ...issue('Todo'), title: 'feat(ui): status' };
  const { comments, writes, request } = publication(t, current);
  process.env.GITHUB_EVENT_NAME = 'issues';
  process.env.GITHUB_RUN_ATTEMPT = '1';
  let typed = 0;
  const apply = (endpoint, ...args) => {
    if (args[1] === 'PATCH') {
      current.issueType = { name: 'Feature' };
      typed++;
    } else if (endpoint.endsWith('/labels')) {
      if (process.env.GITHUB_RUN_ATTEMPT === '1') throw Error('interrupted');
      if (!current.labels.nodes.length) current.labels.nodes.push({ name: 'enhancement' });
    }
    return request(endpoint, ...args);
  };
  assert.throws(() => update('intake', 12, undefined, apply), /interrupted/);
  assert.equal(comments.length, 0);
  process.env.GITHUB_RUN_ATTEMPT = '2';
  update('intake', 12, undefined, apply);
  update('typed', 12, undefined, apply);
  assert.equal(typed, 1);
  assert.equal(writes.filter(([path]) => path.endsWith('/labels')).length, 1);
  assert.equal(comments.length, 1);
});

test('never restore an intentionally removed voting label or guess from incomplete history', t => {
  const current = { ...issue('Todo'), title: 'feat(ui): selection', issueType: { name: 'Feature' } };
  const { comments, writes, request } = publication(t, current);
  process.env.GITHUB_EVENT_NAME = 'issues';
  for (const history of [
    { nodes: [{ label: { name: 'Enhancement' } }], pageInfo: { hasPreviousPage: false } },
    { nodes: [], pageInfo: { hasPreviousPage: true } },
    { nodes: [{ label: null }], pageInfo: { hasPreviousPage: false } },
    null,
  ]) {
    current.removedLabels = history;
    for (const attempt of ['1', '2']) {
      process.env.GITHUB_RUN_ATTEMPT = attempt;
      update('typed', 12, undefined, request);
      update('intake', 12, undefined, request);
    }
  }
  assert.deepEqual(comments, []);
  assert.equal(writes.length, 8);
  assert.ok(writes.every(([path]) => path.endsWith('/assignees')));
});

test('Bug intake retries only an unfinished label write and never hints or overrides removal', t => {
  const current = { ...issue('Todo'), title: '[BUG] setup choice' };
  const { comments, writes, request } = publication(t, current);
  process.env.GITHUB_EVENT_NAME = 'issues';
  process.env.GITHUB_RUN_ATTEMPT = '1';
  const apply = (endpoint, ...args) => {
    if (args[1] === 'PATCH') current.issueType = { name: 'Bug' };
    if (endpoint.endsWith('/labels')) {
      if (process.env.GITHUB_RUN_ATTEMPT === '1') throw Error('interrupted');
      current.labels.nodes = [{ name: 'bug' }];
    }
    return request(endpoint, ...args);
  };
  assert.throws(() => update('intake', 12, undefined, apply), /interrupted/);
  process.env.GITHUB_RUN_ATTEMPT = '2';
  update('intake', 12, undefined, apply);
  assert.deepEqual(current.labels.nodes, [{ name: 'bug' }]);
  current.labels.nodes = [];
  current.removedLabels.nodes.push({ label: { name: 'bug' } });
  update('intake', 12, undefined, apply);
  assert.equal(writes.filter(([path]) => path.endsWith('/labels')).length, 1);
  assert.equal(writes.filter(([, value]) => value === 'type=Bug').length, 1);
  assert.deepEqual(comments, []);
});

test('an interrupted untyped intake asks for manual triage without repeating title inference', t => {
  const current = { ...issue('Todo'), title: '[BUG] untrusted issue title' };
  const { comments, writes, request } = publication(t, current);
  const log = t.mock.method(console, 'log', () => {});
  for (const [event, attempt] of [['issues', '2'], ['workflow_dispatch', '1']]) {
    process.env.GITHUB_EVENT_NAME = event;
    process.env.GITHUB_RUN_ATTEMPT = attempt;
    update('intake', 12, undefined, request);
  }
  assert.equal(log.mock.calls.length, 2);
  for (const call of log.mock.calls) {
    assert.match(call.arguments[0], /^::warning::Issue intake/);
    assert.doesNotMatch(call.arguments[0], /untrusted/);
  }
  assert.equal(writes.length, 2);
  assert.ok(writes.every(([path]) => path.endsWith('/assignees')));
  assert.deepEqual(comments, []);
});
