// Projects auto-add and status sync are configured on the board, not via a PAT.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const available = 'Pushed to Dev Branch';
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const git = (...args) => run('git', ...args);
const api = (...args) => run('gh', 'api', ...args);

export function readyIssues(log) {
  const ready = new Map();
  // git log returns newest first. Only accept complete, local issue trailers.
  for (const line of log.split('\n')) {
    const match = /^(\d+) (#\d+(?:,#\d+)*)$/.exec(line);
    if (!match) continue;
    for (const ref of match[2].split(',')) {
      const number = Number(ref.slice(1));
      if (number && !ready.has(number)) ready.set(number, Number(match[1]) * 1000);
    }
  }
  return ready;
}

export function transition(mode, issue, readyAt) {
  if (issue.state !== 'OPEN') return;
  const status = issue.status?.name;
  const reopened = issue.timelineItems.nodes[0]?.createdAt;
  if (!readyAt || Date.parse(issue.createdAt) > readyAt || Date.parse(reopened) >= readyAt) return;
  if (mode === 'dev' && ['In progress', 'In review'].includes(status)) return 'In review';
  // Stable publication can win the race with dev CI. Only a verified
  // release containing the latest explicit ready trailer may finish active work.
  if (mode === 'main' && status === 'In progress') return 'Done';
  if (mode === 'main' && status === 'In review' &&
      issue.labels.nodes.some(label => label.name === available)) return 'Done';
}

function publishedIssues(branch, version) {
  if (!['dev', 'main'].includes(branch)) throw Error('Unexpected publication branch');
  if (branch === 'main') {
    if (!/^v\d+\.\d+\.\d+$/.test(version) ||
        git('rev-parse', 'refs/tags/' + version + '^{commit}') !== process.env.GITHUB_SHA ||
        api('repos/{owner}/{repo}/releases/tags/' + version, '--jq', '.draft or .prerelease') !== 'false') {
      throw Error('Expected a published stable release at the built commit');
    }
  }
  const head = branch === 'main' ? version : 'HEAD';
  if (branch === 'main') git('merge-base', '--is-ancestor', head, 'refs/remotes/origin/main');
  const base = git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*.[0-9]*.[0-9]*', head + '^');
  if (!/^v\d+\.\d+\.\d+$/.test(base)) throw Error('Unexpected release baseline');
  const log = range => git('log', '--no-merges',
    '--format=%ct %(trailers:key=Issue-ready,valueonly,separator=%x2C)', range);
  const ready = readyIssues(log(base + '..' + head));
  if (branch === 'main') {
    // Compare reachability, not timestamps: a later fix can share a second
    // with the released one or be committed with a skewed clock.
    return releasedIssues(ready, log(head + '..refs/remotes/origin/dev'));
  }
  return ready;
}

export function releasedIssues(ready, unreleasedLog) {
  const pending = readyIssues(unreleasedLog);
  return new Map([...ready].filter(([number]) => !pending.has(number)));
}

function notifyPublication(endpoint, mode, readyAt, request) {
  const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_SHA, RELEASE_VERSION } = process.env;
  const repo = GITHUB_SERVER_URL + '/' + GITHUB_REPOSITORY;
  let key, message;
  if (mode === 'dev') {
    if (!/^[0-9a-f]{40}$/.test(GITHUB_SHA) || !/^\d+$/.test(GITHUB_RUN_ID)) {
      throw Error('Expected a development commit and workflow run');
    }
    // A later build can contain the same ready commit. Notify once per fix.
    key = 'dev:' + readyAt;
    message = '🧪 This change passed [dashboard CI](' + repo + '/actions/runs/' +
      GITHUB_RUN_ID + ') on [dev at ' + GITHUB_SHA.slice(0, 8) + '](' + repo +
      '/commit/' + GITHUB_SHA + '). Please share any testing feedback here. ' +
      'This is a dashboard source update, not a DUMB image release.';
  } else {
    // publishedIssues already verified the tag, commit and published release.
    key = 'stable:' + RELEASE_VERSION;
    message = '✅ This change is included in [dmbdb ' + RELEASE_VERSION +
      '](' + repo + '/releases/tag/' + RELEASE_VERSION + '). Thank you for your contribution!';
  }

  // Publication workflows are serialized. Check all pages on retry, including if
  // GitHub accepted a comment but the following status mutation failed.
  const marker = '<!-- dumb:publication:' + key + ' -->';
  const comments = endpoint + '/comments';
  const bodies = request(comments + '?per_page=100', '--paginate', '--jq',
    '.[] | select(.user.login == "github-actions[bot]") | .body | @json');
  if (!bodies.split('\n').some(line => line && JSON.parse(line).endsWith(marker))) {
    request(comments, '-f', 'body=' + message + '\n\n' + marker);
  }
}

// Explicit label removal takes precedence over automatic recovery. If the
// removal history is incomplete, leave addition to the maintainer instead.
function mayAddLabel(issue, label) {
  const history = issue?.removedLabels;
  return history?.pageInfo?.hasPreviousPage === false && Array.isArray(history.nodes) &&
    history.nodes.every(event => event?.label?.name && event.label.name.toLowerCase() !== label);
}

// Title conventions fill missing metadata only at intake. Never replace
// maintainer decisions or infer a category from unstructured issue text.
function classification(issue) {
  if (issue?.state !== 'OPEN' || ![undefined, 'Backlog', 'Todo'].includes(issue.status?.name) ||
      issue.timelineItems.nodes.length) return;
  const prefix = /^(?:\[(bug|feature|help)\]|((?:feat|fix)(?:\([a-z0-9_.-]+\))?|perf\([a-z0-9_.-]+\))!?:)\s+(.+)$/i;
  const match = prefix.exec(issue.title?.trim() || '');
  if (!match || prefix.test(match[3])) return;
  const kind = (match[1] || match[2]).split('(')[0].toLowerCase();
  const [label, type] = kind === 'help' ? ['question', null]
    : ['bug', 'fix'].includes(kind) ? ['bug', 'Bug'] : ['enhancement', 'Feature'];
  if (issue.issueType && issue.issueType.name !== type) return;
  if (!mayAddLabel(issue, label)) return;
  if (issue.labels.nodes.some(item => item.name !== label)) return;
  return { label: issue.labels.nodes.length ? null : label, type: issue.issueType ? null : type };
}

function labelsOf(issue) {
  return new Set(issue.labels.nodes.map(item => item.name.toLowerCase()));
}

function votingEligible(issue) {
  if (issue?.state !== 'OPEN' || (issue.issueType && issue.issueType.name !== 'Feature')) return false;
  if (/^(?:\[(?:bug|help)\]|fix(?:\([^)]*\))?!?:)/i.test(issue.title?.trim() || '')) return false;
  const labels = labelsOf(issue);
  return !['bug', 'question', 'invalid', 'duplicate', 'wontfix'].some(label => labels.has(label)) &&
    (issue.issueType?.name === 'Feature' || labels.has('enhancement'));
}

function completeClassification(issue, read, endpoint, request, mode) {
  // Never infer from a title on replay. A confirmed type can still
  // recover if its first label write failed after a successful type write.
  const expected = mode === 'intake' && process.env.GITHUB_RUN_ATTEMPT === '1'
    ? classification(issue) : null;
  const typedLabel = row => {
    if (row?.state !== 'OPEN') return;
    if (row.issueType?.name === 'Feature' && votingEligible(row) &&
        !labelsOf(row).has('enhancement') && mayAddLabel(row, 'enhancement')) return 'enhancement';
    // A failed intake can leave Bug set but no label. Do not re-infer
    // type, add voting eligibility, or modify active or reopened triage.
    if (mode === 'intake' && row.issueType?.name === 'Bug' && !row.labels.nodes.length &&
        [undefined, 'Backlog', 'Todo'].includes(row.status?.name) && !row.timelineItems.nodes.length &&
        mayAddLabel(row, 'bug')) return 'bug';
  };
  const repair = typedLabel(issue);
  if (!repair && !expected?.label && !expected?.type) return issue;
  // Assignment can race triage. Recheck before each write and send only
  // the missing type or an additive label, never a full set of labels.
  let current = read().issue;
  if (current?.title !== issue.title) return current;
  if (expected?.type && classification(current)?.type === expected.type) {
    request(endpoint, '-X', 'PATCH', '-f', 'type=' + expected.type);
    current = read().issue;
  }
  if (current?.title !== issue.title) return current;
  const label = typedLabel(current) || (expected?.label && classification(current)?.label);
  if (label && (label === expected?.label || label === repair)) {
    request(endpoint + '/labels', '-f', 'labels[]=' + label);
    current = read().issue;
  }
  return current;
}

function votingHint(read, endpoint, request) {
  // The opening post owns the count. Never edit its text or trust a
  // contributor's own copy of the marker. Intake jobs serialize by issue.
  const marker = '<!-- dumb:community-voting -->';
  const comments = endpoint + '/comments';
  const existing = request(comments + '?per_page=100', '--paginate', '--jq',
    '.[] | select(.user.login == "github-actions[bot]") | .body | @json');
  if (existing.split('\n').some(line => line && JSON.parse(line).endsWith(marker))) return;
  const current = read().issue;
  if (votingEligible(current) && labelsOf(current).has('enhancement')) {
    request(comments, '-f', 'body=Interested in this feature? Please add a thumbs-up reaction to the ' +
      '**opening post** instead of a +1 reply. [Community requests](https://github.com/users/I-am-PUID-0/projects/7/views/7) ' +
      'help prioritise work, but votes do not guarantee delivery.\n\n' + marker);
  }
}

export function update(mode, number, readyAt, request = api) {
  const endpoint = 'repos/{owner}/{repo}/issues/' + number;
  const removals = ['intake', 'typed'].includes(mode) ? `removedLabels:timelineItems(last:100,itemTypes:[UNLABELED_EVENT]){
          nodes{... on UnlabeledEvent{label{name}}} pageInfo{hasPreviousPage}
        }` : '';
  const query = `query($owner:String!,$repo:String!,$number:Int!){
    repository(owner:$owner,name:$repo){
      planningStatuses(first:50){nodes{id name}}
      issue(number:$number){
        id state title issueType{name} createdAt status{name} labels(first:100){nodes{name}}
        ${removals}
        timelineItems(last:1,itemTypes:[REOPENED_EVENT]){nodes{... on ReopenedEvent{createdAt}}}
      }
    }
  }`;
  const read = () => JSON.parse(request('graphql', '-f', 'query=' + query,
    '-F', 'owner={owner}', '-F', 'repo={repo}', '-F', 'number=' + number)).data.repository;
  const { issue, planningStatuses } = read();
  if (!issue) throw Error('Not an issue: #' + number);
  if (['intake', 'typed', 'remind'].includes(mode)) {
    if (issue.state !== 'OPEN') return;
    if (mode === 'intake') {
      // Assignment can promote Backlog to Todo. Never reset active triage.
      request(endpoint + '/assignees', '-f', 'assignees[]=' + process.env.GITHUB_REPOSITORY_OWNER);
      if (!issue.issueType && !issue.labels.nodes.length &&
          (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' || Number(process.env.GITHUB_RUN_ATTEMPT) > 1)) {
        console.log('::warning::Issue intake did not infer a type on replay. Check the issue type and labels manually.');
      }
    }
    if (process.env.GITHUB_EVENT_NAME !== 'issues') return;
    if (mode === 'typed' && issue.issueType?.name !== 'Feature') return;
    const latest = mode === 'remind' ? issue : completeClassification(issue, read, endpoint, request, mode);
    if (votingEligible(latest) && labelsOf(latest).has('enhancement')) votingHint(read, endpoint, request);
    return;
  }
  const hasLabel = issue.labels.nodes.some(label => label.name === available);
  const removeLabel = () => request(endpoint + '/labels/' + encodeURIComponent(available), '-X', 'DELETE');
  if (mode === 'main' && issue.state === 'CLOSED' && issue.status?.name === 'Done' && hasLabel &&
      Date.parse(issue.createdAt) <= readyAt && !(Date.parse(issue.timelineItems.nodes[0]?.createdAt) >= readyAt)) {
    removeLabel();
    return;
  }
  const target = transition(mode, issue, readyAt);
  if (!target) return;
  const status = planningStatuses.nodes.find(item => item.name === target);
  if (!status) throw Error('Missing issue status: ' + target);
  // Notify before advancing, so a failed post stays eligible for a retry.
  notifyPublication(endpoint, mode, readyAt, request);
  const fresh = read().issue;
  if (fresh.status?.name !== issue.status?.name || transition(mode, fresh, readyAt) !== target) return;
  // The coordination register can move work into review before dev CI.
  // Keep that status, but still record and notify a tested dashboard change.
  if (target === 'In review' && !fresh.labels.nodes.some(label => label.name === available)) {
    request(endpoint + '/labels', '-f', 'labels[]=' + available);
  }
  if (fresh.status?.name !== target) {
    request('graphql', '-f', 'query=mutation($i:ID!,$s:ID!){setIssueStatus(input:{issueId:$i,statusId:$s}){clientMutationId}}',
      '-f', 'i=' + issue.id, '-f', 's=' + status.id);
  }
  if (target === 'Done' && hasLabel) removeLabel();
  console.log('#' + number + ' → ' + target);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ISSUE_NUMBER, GITHUB_REF_NAME, RELEASE_VERSION } = process.env;
  if (['intake', 'typed', 'remind'].includes(process.argv[2]) && /^[1-9]\d*$/.test(ISSUE_NUMBER)) {
    update(process.argv[2], Number(ISSUE_NUMBER));
  } else if (process.argv[2] === 'publish') {
    const branch = RELEASE_VERSION ? 'main' : GITHUB_REF_NAME;
    for (const [number, readyAt] of publishedIssues(branch, RELEASE_VERSION)) {
      try {
        update(branch, number, readyAt);
      } catch (error) {
        console.error('Failed to update #' + number, error.message);
        process.exitCode = 1;
      }
    }
  } else {
    throw Error('Expected intake with ISSUE_NUMBER or publish');
  }
}
