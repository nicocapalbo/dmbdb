import assert from 'node:assert/strict'
import test from 'node:test'
import { createNoticePreferencesController, initialNoticePreferences, normalizeNoticePreferences, noticePreferencesReady } from '../helper/noticePreferences.js'

const supported = { notice_preferences: true, notice_preferences_protocol: 1 }
const row = (subject = 'notice', changes = {}) => ({ kind: 'project_update', subject, dismissed: true, snoozed_until: 0, seen_at: 0, updated_at: 100, ...changes })
const snapshot = (changes = {}) => ({ schema_version: 1, installation_id: 'installation_A', principal_scope: 'account', principal_id: 'principal_A', server_time: 100, revision: 1, records: [], ...changes })
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const fixture = ({ capabilities = supported, initial = snapshot() } = {}) => {
  const state = initialNoticePreferences()
  const calls = []
  let context = 'account:local:operator', current = initial, now = 1000000
  const repository = {
    get: async () => structuredClone(current),
    patch: async payload => {
      calls.push(payload)
      const records = new Map(current.records.map(value => [value.kind + ':' + value.subject, value]))
      for (const update of payload.updates) records.set(update.kind + ':' + update.subject, row(update.subject, { kind: update.kind, dismissed: update.action === 'dismiss', value: update.value }))
      current = { ...current, installation_id: current.installation_id || 'installation_A', principal_id: 'principal_A', revision: current.revision + 1, records: [...records.values()] }
      return structuredClone(current)
    },
  }
  const controller = createNoticePreferencesController({ state, repository, getCapabilities: async () => capabilities, getContext: () => context, clock: () => now })
  return { state, calls, repository, ...controller, setSnapshot: value => { current = value }, setContext: value => { context = value; controller.resetContext() }, setClock: value => { now = value } }
}

test('supporting empty controller is authoritative and first confirmed save replaces its binding', async () => {
  const model = fixture({ initial: snapshot({ installation_id: null, principal_id: 'uninitialized_binding', revision: 0 }) })
  await model.ensureLoaded()
  assert.equal(model.state.mode, 'server')
  assert.equal(noticePreferencesReady(model.state), true)
  assert.equal(await model.change('project_update', 'release_A', 'dismiss'), true)
  assert.equal(model.calls[0].expected_installation_id, null)
  assert.equal(model.calls[0].expected_principal_id, 'uninitialized_binding')
  assert.equal(model.state.snapshot.installation_id, 'installation_A')
  assert.equal(model.isHidden('project_update', 'release_A'), true)
})

test('only confirmed legacy capabilities permit browser-only fallback', async () => {
  for (const capabilities of [{}, { notice_preferences: false }]) {
    const model = fixture({ capabilities })
    let reads = 0
    model.repository.get = async () => { reads++; return snapshot() }
    await model.ensureLoaded()
    assert.equal(model.state.mode, 'browser')
    assert.equal(reads, 0)
    assert.equal(await model.change('project_update', 'release_A', 'dismiss'), false)
    assert.equal(model.calls.length, 0)
  }
  for (const capabilities of [undefined, null, [], new Date(), 'unsupported', { notice_preferences: 'true' }, { notice_preferences: true, notice_preferences_protocol: 2 }]) {
    const model = fixture({ capabilities: capabilities === undefined ? null : capabilities })
    await model.ensureLoaded()
    assert.equal(noticePreferencesReady(model.state), false)
    assert.notEqual(model.state.mode, 'browser')
    assert.match(model.state.error, /Could not sync/)
  }
})

test('unavailable or malformed server snapshots never substitute local choices', async () => {
  for (const initial of [snapshot({ server_time: undefined }), snapshot({ records: [row(), row()] }), snapshot({ installation_id: null, records: [row()] })]) {
    const model = fixture({ initial })
    await model.ensureLoaded()
    assert.equal(model.state.mode, 'server')
    assert.equal(noticePreferencesReady(model.state), false)
    assert.equal(model.isHidden('project_update', 'notice'), false)
  }
  const model = fixture()
  model.repository.get = async () => { throw Object.assign(new Error('private payload'), { response: { status: 409 } }) }
  await model.ensureLoaded()
  assert.equal(noticePreferencesReady(model.state), false)
  assert.doesNotMatch(model.state.error, /private payload/)
})

test('logout/account switch discards an in-flight preference read', async () => {
  const model = fixture()
  const old = deferred()
  model.repository.get = () => old.promise
  const request = model.ensureLoaded()
  await Promise.resolve()
  model.setContext('account:local:second')
  model.repository.get = async () => snapshot({ principal_id: 'principal_B' })
  await model.ensureLoaded()
  old.resolve(snapshot({ records: [row('old_account')] }))
  await request
  assert.equal(model.state.snapshot.principal_id, 'principal_B')
  assert.equal(model.isHidden('project_update', 'old_account'), false)
})

test('same-name controller switch invalidates queued and in-flight save intents', async () => {
  const model = fixture()
  await model.ensureLoaded()
  const pending = deferred()
  model.repository.patch = payload => { model.calls.push(payload); return pending.promise }
  const first = model.change('project_update', 'first', 'dismiss')
  await new Promise(resolve => setImmediate(resolve))
  const queued = model.change('project_update', 'queued', 'dismiss')
  model.setSnapshot(snapshot({ installation_id: 'installation_B', principal_id: 'principal_B', revision: 0 }))
  await model.ensureLoaded({ force: true })
  pending.resolve(snapshot({ revision: 2, records: [row('first')] }))
  assert.equal(await first, false)
  assert.equal(await queued, false)
  assert.equal(model.calls.length, 1, 'An old intent must not be retargeted to the new controller')
  assert.equal(model.calls[0].expected_installation_id, 'installation_A')
  assert.equal(model.state.snapshot.installation_id, 'installation_B')
  assert.equal(model.isHidden('project_update', 'first'), false)
})

test('account switch discards an in-flight PATCH response without importing preferences', async () => {
  const model = fixture()
  await model.ensureLoaded()
  const old = deferred()
  model.repository.patch = payload => { model.calls.push(payload); return old.promise }
  const write = model.change('project_update', 'old_account', 'dismiss')
  await new Promise(resolve => setImmediate(resolve))
  model.setContext('account:oidc:second')
  model.setSnapshot(snapshot({ principal_id: 'principal_B' }))
  await model.ensureLoaded()
  old.resolve(snapshot({ records: [row('old_account')], revision: 2 }))
  assert.equal(await write, false)
  assert.equal(model.isHidden('project_update', 'old_account'), false)
  assert.equal(model.state.saving, false)
})

test('failed writes keep previous confirmed preferences and do not retry context conflicts', async () => {
  const model = fixture()
  await model.ensureLoaded()
  let requests = 0
  model.repository.patch = async () => { requests++; throw { response: { status: 409 } } }
  assert.equal(await model.change('project_update', 'release_A', 'dismiss'), false)
  assert.equal(requests, 1)
  assert.equal(model.isHidden('project_update', 'release_A'), false)
  assert.match(model.state.error, /not been replayed/)
})

test('capacity failures request explicit record management rather than misleading refresh/replay', async () => {
  const model = fixture()
  await model.ensureLoaded()
  model.repository.patch = async () => { throw { response: { status: 409, data: { detail: { code: 'preferences_capacity' } } } } }
  assert.equal(await model.change('project_update', 'release_A', 'dismiss'), false)
  assert.equal(model.state.errorCode, 'preferences_capacity')
  assert.match(model.state.error, /Remove obsolete presentation records/)
  assert.equal(model.isHidden('project_update', 'release_A'), false)
  await model.ensureLoaded({ force: true })
  assert.equal(model.state.errorCode, 'preferences_capacity', 'A successful read does not free the full budget')
})

test('late GET cannot overwrite a newer confirmed save for the same account', async () => {
  const model = fixture()
  await model.ensureLoaded()
  const write = deferred(), read = deferred()
  model.repository.patch = () => write.promise
  const saving = model.change('project_update', 'new_notice', 'dismiss')
  await new Promise(resolve => setImmediate(resolve))
  model.repository.get = () => read.promise
  const refreshing = model.ensureLoaded({ force: true })
  write.resolve(snapshot({ revision: 2, records: [row('new_notice')] }))
  assert.equal(await saving, true)
  read.resolve(snapshot({ revision: 1 }))
  await refreshing
  assert.equal(model.isHidden('project_update', 'new_notice'), true)
  assert.equal(model.state.snapshot.revision, 2)
})

test('snooze expiry uses server time while a force refresh discovers another browser save', async () => {
  const model = fixture({ initial: snapshot({ records: [row('invitation', { snoozed_until: 110, dismissed: false })] }) })
  await model.ensureLoaded()
  assert.equal(model.isHidden('project_update', 'invitation'), true)
  model.setClock(1011000)
  assert.equal(model.isHidden('project_update', 'invitation'), false)
  model.setSnapshot(snapshot({ revision: 2, records: [row('another_browser')] }))
  await model.ensureLoaded({ force: true })
  assert.equal(model.isHidden('project_update', 'another_browser'), true)
})

test('grouped restores use bounded batches and the new binding after bootstrap', async () => {
  const model = fixture({ initial: snapshot({ installation_id: null, principal_id: 'empty_binding', revision: 0 }) })
  await model.ensureLoaded()
  assert.equal(await model.changeMany(Array.from({ length: 35 }, (_, index) => ({ kind: 'project_update', subject: 'notice_' + index, action: 'restore' }))), true)
  assert.deepEqual(model.calls.map(call => call.updates.length), [16, 16, 3])
  assert.equal(model.calls[0].expected_installation_id, null)
  assert.equal(model.calls[1].expected_installation_id, 'installation_A')
})

test('walkthrough snapshots retain navigation only and reject secret-shaped extra fields', () => {
  const position = { runId: 'run_A', activeActionId: 'plex::account', includeOptionalChecks: false, paused: true }
  assert.deepEqual(normalizeNoticePreferences(snapshot({ records: [row('run_A', { kind: 'setup_walkthrough', value: position })] })).records[0].value, position)
  assert.equal(normalizeNoticePreferences(snapshot({ records: [row('run_A', { kind: 'setup_walkthrough', value: { ...position, activeActionId: 'action:' + 'x'.repeat(500) } })] })).records[0].value.activeActionId.length, 507)
  assert.throws(() => normalizeNoticePreferences(snapshot({ records: [row('run_A', { kind: 'setup_walkthrough', value: { ...position, password: 'must-not-persist' } })] })))
})
