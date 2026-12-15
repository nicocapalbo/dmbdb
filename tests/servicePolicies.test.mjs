import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildRestartDefaultsChanges, buildServicePolicyChanges, createRestartDefaultsDraft,
  createServicePolicyController, createServicePolicyDraft, createServicePolicyState,
} from '../helper/servicePolicies.js'

const copy = value => structuredClone(value)
const defaults = {
  enabled: false, restart_on_unhealthy: true, healthcheck_interval: 30,
  unhealthy_threshold: 3, grace_period_seconds: 30, max_restarts: 3,
  window_seconds: 300, backoff_seconds: [5, 15, 45, 120],
}
const makeRow = (name = 'Sonarr: Movies.4K / Main') => ({
  process_name: name, label: name, config_key: 'sonarr', instance_name: 'Movies.4K', enabled: true,
  revision: '1'.repeat(64),
  policies: {
    auto_update: { enabled: false, mode: 'check_only', interval_hours: 24, start_time: '04:00' },
    auto_restart: { enabled: true, configured: true, overrides: { max_restarts: 7, backoff_seconds: [10, 30] }, effective: { ...defaults, enabled: false, max_restarts: 7 } },
    logging: { log_level: 'INFO', suppress_logging: false },
  },
  support: { auto_update: true, auto_update_mode: true, auto_update_start_time: true, auto_restart: true, logging: { log_level: true, suppress_logging: true } },
  constraints: { update_blocked: false },
})
const snapshot = () => ({ protocol: 1, context_id: 'a'.repeat(64), defaults: { values: copy(defaults), revision: '2'.repeat(64), support: { auto_restart: true } }, services: [makeRow(), makeRow('Sonarr: Unchanged')] })
const fixture = () => {
  const requests = []
  let server = snapshot()
  const repository = {
    getPolicies: async () => copy(server),
    updatePolicies: async payload => { requests.push(copy(payload)); return copy(server) },
  }
  const state = createServicePolicyState()
  const controller = createServicePolicyController({ state, repository })
  return { requests, repository, state, controller, server: () => server, setServer: value => { server = value } }
}

test('clean and unsupported drafts do not invent policies or send configuration snapshots', () => {
  const row = makeRow()
  row.config = { env: { API_KEY: 'fixture-only-private-value' }, port: 1234, release_version: 'keep-pin' }
  const draft = createServicePolicyDraft(row)
  assert.deepEqual(buildServicePolicyChanges(row, draft), {})
  assert.equal(JSON.stringify(draft).includes('fixture-only-private-value'), false)
  row.support.auto_update = false
  draft.auto_update.enabled = true
  assert.deepEqual(buildServicePolicyChanges(row, draft), {})
  assert.throws(() => buildServicePolicyChanges(row, { ...draft, process_name: 'Different instance' }), /exact service/)
})

test('only edited scalar policy fields are emitted for the exact custom instance', () => {
  const row = makeRow()
  const draft = createServicePolicyDraft(row)
  draft.auto_update.enabled = true
  draft.auto_update.interval_hours = '48'
  draft.logging.suppress_logging = true
  assert.deepEqual(buildServicePolicyChanges(row, draft), {
    auto_update: { enabled: true, interval_hours: 48 }, logging: { suppress_logging: true },
  })
})

test('service membership never toggles the global master and inheritance is an explicit null delta', () => {
  const row = makeRow()
  const draft = createServicePolicyDraft(row)
  draft.auto_restart.overrides.max_restarts = null
  assert.deepEqual(buildServicePolicyChanges(row, draft), { auto_restart: { overrides: { max_restarts: null } } })
  draft.auto_restart.enabled = false
  assert.deepEqual(buildServicePolicyChanges(row, draft), { auto_restart: { enabled: false } })
  assert.equal(defaults.enabled, false)
})

test('invalid schedules and restart values fail before creating a request', () => {
  const row = makeRow()
  for (const value of ['', null, -1, 0, Infinity, true]) {
    const draft = createServicePolicyDraft(row)
    draft.auto_update.interval_hours = value
    assert.throws(() => buildServicePolicyChanges(row, draft), /finite number/)
  }
  for (const value of ['24:00', '04:60', '4:00', '']) {
    const draft = createServicePolicyDraft(row)
    draft.auto_update.start_time = value
    assert.throws(() => buildServicePolicyChanges(row, draft), /HH:MM/)
  }
  for (const value of ['10,,20', '10, -1', 'no delay']) {
    const draft = createServicePolicyDraft(row)
    draft.auto_restart.overrides.backoff_seconds = value
    assert.throws(() => buildServicePolicyChanges(row, draft), /finite number/)
  }
})

test('existing fractional durations remain clean and can be adjusted without integer coercion', () => {
  const row = makeRow()
  row.policies.auto_update.interval_hours = 0.5
  row.policies.auto_restart.overrides.backoff_seconds = [0.25, 1.5]
  const draft = createServicePolicyDraft(row)
  assert.deepEqual(buildServicePolicyChanges(row, draft), {})
  draft.auto_update.interval_hours = '0.25'
  draft.auto_restart.overrides.backoff_seconds = '0.5, 1.5'
  assert.deepEqual(buildServicePolicyChanges(row, draft), { auto_update: { interval_hours: 0.25 }, auto_restart: { overrides: { backoff_seconds: [0.5, 1.5] } } })
  const global = createRestartDefaultsDraft(defaults)
  global.healthcheck_interval = 0.5
  global.grace_period_seconds = 1.5
  assert.deepEqual(buildRestartDefaultsChanges(defaults, global), { healthcheck_interval: 0.5, grace_period_seconds: 1.5 })
})

test('global defaults emit only edited defaults, not services or other configuration', () => {
  const draft = createRestartDefaultsDraft(defaults)
  assert.deepEqual(buildRestartDefaultsChanges(defaults, draft), {})
  draft.enabled = true
  draft.backoff_seconds = '10, 30'
  draft.services = [{ process_name: 'must-not-be-sent' }]
  assert.deepEqual(buildRestartDefaultsChanges(defaults, draft), { enabled: true, backoff_seconds: [10, 30] })
})

test('opening and clean saves are read-only; selected saves carry only revision-bound deltas', async () => {
  const f = fixture()
  assert.equal(await f.controller.load(), true)
  assert.equal(await f.controller.saveService(), true)
  assert.equal(f.requests.length, 0)
  f.state.draft.auto_update.enabled = true
  f.state.draft.auto_update.interval_hours = 48
  f.server().services[0].policies.auto_update = { ...f.server().services[0].policies.auto_update, enabled: true, interval_hours: 48 }
  f.server().services[0].revision = '3'.repeat(64)
  assert.equal(await f.controller.saveService(), true)
  assert.deepEqual(f.requests, [{
    process_name: 'Sonarr: Movies.4K / Main', expected_revision: '1'.repeat(64),
    changes: { auto_update: { enabled: true, interval_hours: 48 } }, persist: true,
  }])
  assert.equal(f.state.snapshot.services[1].policies.auto_update.enabled, false)
  assert.equal(f.state.snapshot.defaults.values.enabled, false)
  assert.equal(f.controller.isServiceDirty(), false)
  assert.match(f.state.message, /Policies saved for Sonarr:/)
})

test('disabled services can save future policies while backend runtime feedback stays visible', async () => {
  const f = fixture()
  f.server().services[0].enabled = false
  await f.controller.load()
  f.state.draft.auto_update.enabled = true
  f.server().services[0].policies.auto_update.enabled = true
  f.server().warnings = ['Saved for the next service start; no update job was registered.']
  assert.equal(await f.controller.saveService(), true)
  assert.deepEqual(f.requests[0].changes, { auto_update: { enabled: true } })
  assert.deepEqual(f.state.warnings, f.server().warnings)
  assert.match(f.state.message, /review the scheduling/)
})

test('a saved-but-unapplied schedule has truthful feedback and a scoped retry without rewriting settings', async () => {
  const f = fixture()
  await f.controller.load()
  f.state.draft.auto_update.enabled = true
  f.server().services[0].policies.auto_update.enabled = true
  f.server().services[0].revision = '3'.repeat(64)
  f.server().effects = { persisted: true, update_schedule: 'retry_required' }
  assert.equal(await f.controller.saveService(), true)
  assert.match(f.state.warnings[0], /saved.*schedule could not be confirmed/)
  assert.match(f.state.message, /review/)
  assert.equal(f.controller.select('Sonarr: Unchanged'), true)
  assert.equal(f.state.effects, null)
  assert.deepEqual(f.state.warnings, [])
  assert.equal(await f.controller.retrySchedule(), false)
  assert.equal(f.requests.length, 1)
  assert.equal(f.controller.select('Sonarr: Movies.4K / Main'), true)
  assert.equal(f.state.effects.update_schedule, 'retry_required')
  assert.match(f.state.warnings[0], /saved.*schedule could not be confirmed/)
  f.server().effects = { persisted: false, update_schedule: 'applied' }
  assert.equal(await f.controller.retrySchedule(), true)
  assert.deepEqual(f.requests[1], {
    process_name: 'Sonarr: Movies.4K / Main', expected_revision: '3'.repeat(64),
    changes: { auto_update: { enabled: true } }, persist: true,
  })
  assert.deepEqual(f.state.warnings, [])
  assert.match(f.state.message, /reapplied/)
  assert.equal(await f.controller.retrySchedule(), false)
  assert.equal(f.requests.length, 2)
})

test('stored outcomes cannot authorize retries after policy revision or backend context changes', async () => {
  const f = fixture()
  await f.controller.load()
  f.state.draft.auto_update.enabled = true
  f.server().services[0].policies.auto_update.enabled = true
  f.server().effects = { update_schedule: 'retry_required' }
  await f.controller.saveService()
  f.server().services[0].revision = '9'.repeat(64)
  await f.controller.load()
  assert.equal(f.state.effects, null)
  assert.equal(await f.controller.retrySchedule(), false)
  assert.equal(f.requests.length, 1)
  assert.equal(f.state.resultsByProcess.size, 0)
})

test('dirty selection changes and refreshes do not silently discard the current service edit', async () => {
  const f = fixture()
  await f.controller.load()
  f.state.draft.logging.log_level = 'DEBUG'
  assert.equal(f.controller.select('Sonarr: Unchanged'), false)
  assert.equal(await f.controller.load(), false)
  assert.equal(f.state.selectedProcess, 'Sonarr: Movies.4K / Main')
  assert.equal(f.state.draft.logging.log_level, 'DEBUG')
  f.controller.resetService()
  assert.equal(f.controller.select('Sonarr: Unchanged'), true)
  assert.equal(f.state.draft.process_name, 'Sonarr: Unchanged')
})

test('the two editors cannot overwrite each other or mix global defaults with row saves', async () => {
  const f = fixture()
  await f.controller.load()
  f.state.defaultsDraft.enabled = true
  f.state.draft.logging.log_level = 'DEBUG'
  assert.equal(await f.controller.saveService(), false)
  assert.equal(await f.controller.saveDefaults(), false)
  assert.equal(f.requests.length, 0)
  f.controller.resetService()
  f.server().defaults.values.enabled = true
  assert.equal(await f.controller.saveDefaults(), true)
  assert.deepEqual(f.requests, [{ expected_defaults_revision: '2'.repeat(64), defaults: { enabled: true }, persist: true }])
})

test('conflicts preserve the draft, never show Saved and require explicit reload before retry', async () => {
  const f = fixture()
  await f.controller.load()
  f.state.draft.auto_restart.overrides.max_restarts = 9
  let attempts = 0
  f.repository.updatePolicies = async () => { attempts++; throw { response: { status: 409, data: { detail: 'changed' } } } }
  assert.equal(await f.controller.saveService(), false)
  assert.equal(f.state.conflict, true)
  assert.equal(f.state.draft.auto_restart.overrides.max_restarts, 9)
  assert.equal(f.state.message, '')
  assert.equal(await f.controller.saveService(), false)
  assert.equal(attempts, 1)
  assert.equal(await f.controller.load({ discard: true }), true)
  assert.equal(f.state.conflict, false)
  assert.equal(f.state.draft.auto_restart.overrides.max_restarts, 7)
})

test('auth changes and older load completions cannot publish stale policy state', async () => {
  let context = 'account:first'
  const resolvers = []
  const repository = { getPolicies: () => new Promise(resolve => resolvers.push(resolve)) }
  const state = createServicePolicyState()
  const controller = createServicePolicyController({ state, repository, getContext: () => context })
  const first = controller.load()
  context = 'account:second'
  controller.clear()
  const second = controller.load()
  const current = snapshot(); current.context_id = 'b'.repeat(64)
  resolvers[1](current)
  assert.equal(await second, true)
  resolvers[0](snapshot())
  assert.equal(await first, false)
  assert.equal(state.snapshot.context_id, 'b'.repeat(64))
  assert.equal(state.loading, false)
})

test('a response from a replaced backend is not treated as a confirmed save', async () => {
  const f = fixture()
  await f.controller.load()
  f.state.draft.auto_update.enabled = true
  f.server().context_id = 'f'.repeat(64)
  assert.equal(await f.controller.saveService(), false)
  assert.equal(f.state.conflict, true)
  assert.equal(f.state.message, '')
  assert.equal(f.state.draft.auto_update.enabled, true)
})

test('ambiguous or unsupported snapshots cannot enable a policy editor', async () => {
  const f = fixture()
  f.server().services[1].process_name = f.server().services[0].process_name
  assert.equal(await f.controller.load(), false)
  assert.equal(f.state.snapshot, null)
  assert.match(f.state.error, /ambiguous/)
  f.setServer({ ...snapshot(), protocol: 2 })
  assert.equal(await f.controller.load(), false)
  assert.equal(f.state.snapshot, null)
  assert.equal(f.state.loading, false)
})

test('truthy support strings and missing nested values cannot invent editable policy defaults', async () => {
  for (const corrupt of [
    data => { data.services[0].support.auto_update = 'true' },
    data => { delete data.services[0].policies.auto_update },
    data => { data.services[0].policies.auto_restart.effective.enabled = 'false' },
    data => { delete data.defaults.values.healthcheck_interval },
    data => { data.services[0].policies.logging.suppress_logging = 'false' },
  ]) {
    const f = fixture()
    corrupt(f.server())
    assert.equal(await f.controller.load(), false)
    assert.equal(f.state.snapshot, null)
    assert.match(f.state.error, /malformed/)
    assert.equal(f.requests.length, 0)
  }
})
