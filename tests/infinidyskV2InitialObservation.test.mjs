import test from 'node:test'
import assert from 'node:assert/strict'
import { createInfiniDyskV2Controller, initialInfiniDyskV2State } from '../helper/infinidyskV2Controller.js'
import { infinidyskV2NeedsAttention, infinidyskV2NoticeVisible } from '../helper/infinidyskV2.js'

const capabilities = { api_version: '2.24.0', infinidysk_v2: true, infinidysk_v2_migration: true, infinidysk_v2_migration_protocol: 1, infinidysk_v2_postgres: true }
const tick = () => new Promise(resolve => setImmediate(resolve))
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const fixture = (overrides = {}, remembered = {}) => {
  const state = { value: initialInfiniDyskV2State() }
  const storage = { value: JSON.stringify(remembered), getItem() { return this.value }, setItem(key, value) { this.value = value }, removeItem() { this.value = null } }
  const repository = {
    capabilities: async () => capabilities,
    status: async () => ({ protocol: 1, runtime_generation: '2', job: null }),
    postgresStatus: async () => ({ protocol: 1, provider: 'sqlite', job: null }),
    ...overrides,
  }
  return { state, storage, repository, ...createInfiniDyskV2Controller({ state, repository, storage }) }
}

test('unknown initial capabilities and slow empty status do not invent migration or database recovery', async () => {
  const caps = deferred(), major = deferred(), postgres = deferred()
  const app = fixture({ capabilities: () => caps.promise, status: () => major.promise, postgresStatus: () => postgres.promise })
  const pending = app.refresh()
  await tick()
  assert.equal(app.state.value.majorJob, null)
  assert.equal(app.state.value.postgresJob, null)
  caps.resolve(capabilities); await tick()
  assert.equal(app.state.value.majorStatusConfirmed, false)
  assert.equal(app.state.value.postgresStatusConfirmed, false)
  assert.equal(infinidyskV2NeedsAttention(app.state.value.majorJob), false)
  assert.equal(infinidyskV2NoticeVisible(app.state.value.postgresJob), false)
  major.resolve({ protocol: 1, runtime_generation: '2', job: null })
  postgres.resolve({ protocol: 1, provider: 'sqlite', job: null })
  await pending
  assert.equal(app.state.value.majorStatusConfirmed, true)
  assert.equal(app.state.value.postgresStatusConfirmed, true)
  assert.equal(app.state.value.majorJob, null)
  assert.equal(app.state.value.postgresJob, null)
})

test('remembered identities are classified before warning, rather than asserting recovery during a slow reload', async () => {
  const major = deferred(), postgres = deferred()
  const app = fixture({ status: () => major.promise, postgresStatus: () => postgres.promise }, { major: 'finished-major', postgres: 'finished-database' })
  const pending = app.refresh()
  await tick()
  assert.equal(app.state.value.majorJob, null, 'An opaque identity alone is not evidence that recovery is required')
  assert.equal(app.state.value.postgresJob, null)
  assert.deepEqual(JSON.parse(app.storage.value), { major: 'finished-major', postgres: 'finished-database' }, 'Pending observations must preserve recovery references')
  major.resolve({ protocol: 1, runtime_generation: '2', job: { job_id: 'finished-major', status: 'completed' } })
  postgres.resolve({ protocol: 1, provider: 'postgres', job: { job_id: 'finished-database', status: 'completed' } })
  await pending
  assert.equal(infinidyskV2NeedsAttention(app.state.value.majorJob), false)
  assert.equal(infinidyskV2NoticeVisible(app.state.value.postgresJob), false)
})

test('explicit empty status and an empty exact lookup do not turn old identities into recovery incidents', async () => {
  const app = fixture({ job: async () => ({ job: null }) }, { major: 'old-major', postgres: 'old-database' })
  await app.refresh()
  assert.equal(app.state.value.majorStatusConfirmed, true)
  assert.equal(app.state.value.postgresStatusConfirmed, true)
  assert.equal(app.state.value.majorJob, null)
  assert.equal(app.state.value.postgresJob, null)
  assert.equal(app.state.value.error, '')
  assert.deepEqual(JSON.parse(app.storage.value), { major: 'old-major', postgres: 'old-database' }, 'Observation does not destroy opaque recovery references')
})

test('a failed initial observation retains remembered recovery identities without granting mutation authorization', async () => {
  for (const postgresOnly of [false, true]) {
    const major = deferred(), postgres = deferred()
    const app = fixture({ status: () => major.promise, postgresStatus: () => postgres.promise }, { major: 'retained-major', postgres: 'retained-database' })
    const pending = app.refresh({ postgresOnly })
    await tick()
    assert.equal(app.state.value.majorJob, null)
    assert.equal(app.state.value.postgresJob, null)
    major.reject(new Error('Unavailable migration status'))
    postgres.reject(new Error('Unavailable database status'))
    await pending
    await app.refresh()
    assert.equal(app.state.value.majorJob.job_id, 'retained-major')
    assert.equal(app.state.value.postgresJob.job_id, 'retained-database')
    assert.equal(infinidyskV2NeedsAttention(app.state.value.majorJob), true)
    assert.equal(infinidyskV2NoticeVisible(app.state.value.postgresJob), true)
    assert.equal(app.state.value.majorStatusConfirmed, false)
    assert.equal(app.state.value.postgresStatusConfirmed, false)
    await assert.rejects(app.mutate('major', 'rollback', {}))
    await assert.rejects(app.mutate('postgres', 'postgresStart', {}))
  }
})

test('confirmed recovery warnings stay present while a subsequent observation is pending or fails', async () => {
  const recovery = { job_id: 'actual-recovery', status: 'recovery_required', recovery_required: true }
  const app = fixture({ status: async () => ({ protocol: 1, runtime_generation: '2', job: recovery }) })
  await app.refresh()
  const gate = deferred()
  app.repository.status = () => gate.promise
  const pending = app.refresh()
  await tick()
  assert.equal(app.state.value.majorJob, recovery)
  assert.equal(infinidyskV2NeedsAttention(app.state.value.majorJob), true)
  gate.reject(new Error('Offline status'))
  await pending
  assert.equal(app.state.value.majorJob, recovery)
  assert.equal(infinidyskV2NeedsAttention(app.state.value.majorJob), true)
  assert.equal(app.state.value.majorStatusConfirmed, false)
})

test('an identity reset prevents a held failed observation from resurrecting the previous recovery notice', async () => {
  const gate = deferred()
  const app = fixture({ status: () => gate.promise }, { major: 'previous-context' })
  const pending = app.refresh()
  await tick(); app.reset()
  gate.reject(new Error('Old context unavailable'))
  await pending
  assert.deepEqual(app.state.value, initialInfiniDyskV2State())
  assert.equal(app.storage.value, null)
})
