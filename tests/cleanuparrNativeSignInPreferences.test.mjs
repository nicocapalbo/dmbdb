import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test, { afterEach } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { reactive } from 'vue'
import {
  CLEANUPARR_NATIVE_SIGNIN_NOTICE_KIND as kind,
  cleanuparrNativeSignInNoticeSubject,
  normalizeCleanuparrNativeSignInPreferences,
} from '../helper/cleanuparrNativeSignInPreferences.js'
import { normalizeNoticePreferences } from '../helper/noticePreferences.js'
import { normalizeCleanuparrMigrationPreferences } from '../helper/cleanuparrMigrationPreferences.js'
import { cleanuparrNativeSignInPreferencesRepository } from '../services/cleanuparrNativeSignInPreferences.js'

const firstSubject = 'a'.repeat(64)
const secondSubject = 'b'.repeat(64)
const row = (subject = firstSubject, changes = {}) => ({ kind, subject, dismissed: true, snoozed_until: 0, seen_at: 0, updated_at: 100, ...changes })
const snapshot = (changes = {}) => ({ schema_version: 1, installation_id: 'installation_fixture_a', principal_scope: 'account', principal_id: 'principal_fixture_a', server_time: 100, revision: 1, records: [], ...changes })
const supported = { cleanuparr_native_signin_preferences: true, cleanuparr_native_signin_preferences_protocol: 1 }
const tick = () => new Promise(resolve => setImmediate(resolve))
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }

// Exercise the actual Pinia store without Nuxt or network access. Only its auth,
// API-capability reader and preferences repository are replaced with fixtures.
const authModule = 'data:text/javascript,' + encodeURIComponent('export const useAuthStore = () => globalThis.__cleanuparrNativeSignInPreferencesFixture.auth')
const serviceModule = 'data:text/javascript,' + encodeURIComponent('export default () => ({ processService: globalThis.__cleanuparrNativeSignInPreferencesFixture.processService })')
const repositoryModule = 'data:text/javascript,' + encodeURIComponent('export const cleanuparrNativeSignInPreferencesRepository = () => globalThis.__cleanuparrNativeSignInPreferencesFixture.repository')
const source = (await readFile(new URL('../stores/cleanuparrNativeSignInPreferences.js', import.meta.url), 'utf8'))
  .replace("from 'pinia'", 'from ' + JSON.stringify(import.meta.resolve('pinia')))
  .replace("from 'vue'", 'from ' + JSON.stringify(import.meta.resolve('vue')))
  .replace(/from '~\/helper\/([^']+)'/g, (_, name) => 'from ' + JSON.stringify(new URL('../helper/' + name, import.meta.url).href))
  .replace("from '~/stores/auth.js'", 'from ' + JSON.stringify(authModule))
  .replace("from '~/services/useService.js'", 'from ' + JSON.stringify(serviceModule))
  .replace("from '~/services/cleanuparrNativeSignInPreferences.js'", 'from ' + JSON.stringify(repositoryModule))
const { useCleanuparrNativeSignInPreferencesStore } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
const stores = []
afterEach(() => { for (const store of stores.splice(0)) store.$dispose(); delete globalThis.__cleanuparrNativeSignInPreferencesFixture })

const fixture = ({ capabilities = supported, initial = snapshot() } = {}) => {
  let current = structuredClone(initial)
  const calls = []
  const auth = reactive({ isAuthEnabled: true, isAuthenticated: true, authMode: 'local', user: { username: 'fixture-account-a' } })
  const repository = {
    get: async () => { calls.push({ method: 'GET' }); return structuredClone(current) },
    patch: async payload => {
      calls.push({ method: 'PATCH', payload: structuredClone(payload) })
      if (payload.expected_installation_id !== current.installation_id || payload.expected_principal_id !== current.principal_id) throw { response: { status: 409 } }
      const records = new Map(current.records.map(record => [record.subject, record]))
      for (const update of payload.updates) {
        assert.equal(update.kind, kind)
        assert.ok(cleanuparrNativeSignInNoticeSubject(update.subject))
        assert.ok(['dismiss', 'restore'].includes(update.action))
        records.set(update.subject, row(update.subject, { dismissed: update.action === 'dismiss' }))
      }
      current = { ...current, revision: current.revision + 1, records: [...records.values()] }
      return structuredClone(current)
    },
  }
  const processService = { getCapabilities: async () => { calls.push({ method: 'CAPABILITIES' }); return capabilities } }
  globalThis.__cleanuparrNativeSignInPreferencesFixture = { auth, repository, processService }
  setActivePinia(createPinia())
  const store = useCleanuparrNativeSignInPreferencesStore()
  stores.push(store)
  return { store, auth, repository, calls, setSnapshot: value => { current = structuredClone(value) } }
}

test('native sign-in subjects accept only untouched server-issued raw lowercase 64-hex identities', () => {
  assert.equal(cleanuparrNativeSignInNoticeSubject(firstSubject), firstSubject)
  for (const value of [undefined, null, 1, {}, new String(firstSubject), 'Cleanuparr Example', firstSubject.toUpperCase(), ' ' + firstSubject, firstSubject + '\n', firstSubject.slice(1)]) {
    assert.equal(cleanuparrNativeSignInNoticeSubject(value), '')
  }
})

test('native sign-in visibility has an isolated bounded dismiss-only schema, not a global or migration notice kind', () => {
  const value = snapshot({ records: [row()] })
  assert.equal(normalizeCleanuparrNativeSignInPreferences(value).records[0].kind, kind)
  assert.throws(() => normalizeNoticePreferences(value))
  assert.throws(() => normalizeCleanuparrMigrationPreferences(value))
  for (const record of [row(firstSubject, { kind: 'cleanuparr_migration' }), row('display-name-guess'), row(firstSubject, { snoozed_until: 101 })]) {
    assert.throws(() => normalizeCleanuparrNativeSignInPreferences(snapshot({ records: [record] })))
  }
  const records = Array.from({ length: 64 }, (_, index) => row(index.toString(16).padStart(64, '0')))
  assert.equal(normalizeCleanuparrNativeSignInPreferences(snapshot({ records })).records.length, 64)
  assert.throws(() => normalizeCleanuparrNativeSignInPreferences(snapshot({ records: [...records, row('f'.repeat(64))] })))
})

test('the native sign-in repository uses only its dedicated GET/PATCH endpoint and preserves the bound payload', async () => {
  const calls = []
  const payload = { expected_installation_id: 'installation_fixture_a', expected_principal_id: 'principal_fixture_a', updates: [{ kind, subject: firstSubject, action: 'dismiss' }] }
  const client = {
    get: async (...args) => { calls.push(['GET', ...args]); return { data: snapshot() } },
    patch: async (...args) => { calls.push(['PATCH', ...args]); return { data: snapshot({ records: [row()] }) } },
  }
  const repository = cleanuparrNativeSignInPreferencesRepository(client)
  assert.deepEqual(await repository.get(), snapshot())
  assert.deepEqual((await repository.patch(payload)).records, [row()])
  assert.deepEqual(calls, [
    ['GET', '/api/preferences/cleanuparr-native-signin', { timeout: 15000 }],
    ['PATCH', '/api/preferences/cleanuparr-native-signin', payload, { timeout: 15000 }],
  ])
})

test('constructing the actual store does not hydrate or fetch credentials, and unrelated notice support grants no browser fallback', async () => {
  for (const capabilities of [{ notice_preferences: true, notice_preferences_protocol: 1 }, { ...supported, cleanuparr_native_signin_preferences: false }]) {
    const model = fixture({ capabilities })
    assert.deepEqual(model.calls, [])
    assert.equal(model.store.mode, 'unknown')
    assert.equal(model.store.ready, false)
    await model.store.ensureLoaded()
    assert.equal(model.store.mode, 'unsupported')
    assert.equal(model.store.ready, false)
    assert.equal(await model.store.change(kind, firstSubject, 'dismiss'), false)
    assert.ok(model.calls.length > 0)
    assert.equal(model.calls.every(call => call.method === 'CAPABILITIES'), true, 'Unsupported support checks must never access preference or credential repositories')
  }
})

test('advertised malformed protocols, malformed records and unavailable endpoints never substitute browser choices', async () => {
  for (const scenario of ['protocol', 'record', '404']) {
    const model = fixture({ capabilities: scenario === 'protocol' ? { ...supported, cleanuparr_native_signin_preferences_protocol: 2 } : supported,
      initial: snapshot({ records: scenario === 'record' ? [row(firstSubject, { snoozed_until: 101 })] : [] }) })
    if (scenario === '404') model.repository.get = async () => { throw { response: { status: 404, data: { detail: 'private diagnostic must not be rendered' } } } }
    await model.store.ensureLoaded()
    assert.equal(model.store.mode, 'server')
    assert.equal(model.store.ready, false)
    assert.equal(model.store.isHidden(kind, firstSubject), false)
    assert.match(model.store.error, /Could not sync/)
    assert.doesNotMatch(model.store.error, /private diagnostic/)
    assert.equal(model.calls.some(call => call.method === 'PATCH'), false)
  }
})

test('confirmed hide and restore are exact-subject account-bound changes without importing secrets or touching another instance', async () => {
  const model = fixture()
  await model.store.ensureLoaded()
  assert.equal(model.store.$id, 'cleanuparrNativeSignInPreferences')
  assert.equal(model.store.ready, true)
  assert.equal(await model.store.change(kind, firstSubject, 'dismiss'), true)
  assert.equal(model.store.isHidden(kind, firstSubject), true)
  assert.equal(model.store.isHidden(kind, secondSubject), false)
  assert.deepEqual(model.calls.find(call => call.method === 'PATCH').payload, {
    expected_installation_id: 'installation_fixture_a', expected_principal_id: 'principal_fixture_a',
    updates: [{ kind, subject: firstSubject, action: 'dismiss' }],
  })
  assert.equal(await model.store.change(kind, firstSubject, 'restore'), true)
  assert.equal(model.store.isHidden(kind, firstSubject), false)
  assert.equal(model.store.isHidden(kind, secondSubject), false)
  assert.equal(model.calls.filter(call => call.method === 'PATCH').length, 2)
})

test('failed persistence and refresh retain the last confirmed visibility without replay or secret-shaped errors', async () => {
  const model = fixture({ initial: snapshot({ records: [row()] }) })
  await model.store.ensureLoaded()
  let patches = 0
  model.repository.patch = async () => { patches++; throw { response: { status: 409, data: { detail: 'private password must not be rendered' } } } }
  assert.equal(await model.store.change(kind, secondSubject, 'dismiss'), false)
  assert.equal(patches, 1)
  assert.equal(model.store.isHidden(kind, firstSubject), true)
  assert.equal(model.store.isHidden(kind, secondSubject), false)
  assert.match(model.store.error, /not been replayed/)
  assert.doesNotMatch(model.store.error, /private password/)
  model.repository.get = async () => { throw { response: { status: 503 } } }
  await model.store.ensureLoaded({ force: true })
  assert.equal(model.store.ready, true)
  assert.equal(model.store.isHidden(kind, firstSubject), true)
  assert.equal(model.store.isHidden(kind, secondSubject), false)
  assert.equal(patches, 1)
  assert.match(model.store.error, /browser-only choices have not been substituted/)
})

test('the actual auth-context watch clears old visibility and ignores a late previous-account GET', async () => {
  const model = fixture()
  const old = deferred()
  model.repository.get = () => old.promise
  const pending = model.store.ensureLoaded()
  await tick()
  const previousVersion = model.store.contextVersion
  model.auth.user = { username: 'fixture-account-b' }
  assert.ok(model.store.contextVersion > previousVersion)
  assert.equal(model.store.snapshot, null)
  model.repository.get = async () => snapshot({ principal_id: 'principal_fixture_b', records: [row(secondSubject)] })
  await model.store.ensureLoaded()
  old.resolve(snapshot({ records: [row()] }))
  await pending
  assert.equal(model.store.snapshot.principal_id, 'principal_fixture_b')
  assert.equal(model.store.isHidden(kind, firstSubject), false)
  assert.equal(model.store.isHidden(kind, secondSubject), true)
  model.auth.isAuthenticated = false
  assert.equal(model.store.snapshot, null)
  assert.equal(model.store.ready, false)
})

test('a same-name installation/principal rebind invalidates queued and late PATCH intents instead of retargeting them', async () => {
  const model = fixture()
  await model.store.ensureLoaded()
  const old = deferred()
  model.repository.patch = payload => { model.calls.push({ method: 'PATCH', payload }); return old.promise }
  const first = model.store.change(kind, firstSubject, 'dismiss')
  await tick()
  const queued = model.store.change(kind, secondSubject, 'dismiss')
  const previousVersion = model.store.contextVersion
  model.setSnapshot(snapshot({ installation_id: 'installation_fixture_b', principal_id: 'principal_fixture_b', revision: 0 }))
  await model.store.ensureLoaded({ force: true })
  assert.ok(model.store.contextVersion > previousVersion)
  old.resolve(snapshot({ revision: 2, records: [row()] }))
  assert.equal(await first, false)
  assert.equal(await queued, false)
  assert.equal(model.calls.filter(call => call.method === 'PATCH').length, 1)
  assert.equal(model.calls.find(call => call.method === 'PATCH').payload.expected_installation_id, 'installation_fixture_a')
  assert.equal(model.store.snapshot.installation_id, 'installation_fixture_b')
  assert.equal(model.store.isHidden(kind, firstSubject), false)
  assert.equal(model.store.isHidden(kind, secondSubject), false)
})

test('the backend-emitted first-write DTO creates its binding only after the exact initial CAS is confirmed', async () => {
  // These opaque values came from the backend's disposable interoperability
  // fixture. The frontend consumes the server subject; it never hashes Books.
  const subject = '9d23f870bb829e2d0b913662a617cff35330c63b925cb387a3104d343151ddc6'
  const initial = {
    schema_version: 1, installation_id: null, principal_scope: 'account',
    principal_id: '52c24175a7494e1bcba4064caa952b7f14d9942988f3141409f56e3a38fb8853',
    server_time: 1000, revision: 0, records: [],
  }
  const hidden = {
    schema_version: 1, installation_id: '84775b8f-0651-4501-a6f4-202ad168e8cb', principal_scope: 'account',
    principal_id: '80276fce329c8f5880dba99824e308b071453624780b8dfc18bda0aa731b8ef6',
    server_time: 1000, revision: 1,
    records: [{ kind, subject, dismissed: true, snoozed_until: 0, seen_at: 0, updated_at: 1000 }],
  }
  assert.deepEqual(normalizeCleanuparrNativeSignInPreferences(initial), initial)
  assert.deepEqual(normalizeCleanuparrNativeSignInPreferences(hidden), hidden)
  const model = fixture({ initial })
  const writes = []
  model.repository.patch = async payload => { writes.push(structuredClone(payload)); return structuredClone(hidden) }
  await model.store.ensureLoaded()
  assert.equal(model.store.isHidden(kind, subject), false)
  assert.equal(await model.store.change(kind, subject, 'dismiss'), true)
  assert.deepEqual(writes, [{ expected_installation_id: null, expected_principal_id: initial.principal_id,
    updates: [{ kind, subject, action: 'dismiss' }] }])
  assert.deepEqual(model.store.snapshot, hidden)
  assert.equal(model.store.isHidden(kind, subject), true)
})
