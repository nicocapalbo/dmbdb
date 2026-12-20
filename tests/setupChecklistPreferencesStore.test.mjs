import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { reactive } from 'vue'
import { SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY } from '../helper/setupChecklistVisibility.js'
import { SETUP_WALKTHROUGH_STORAGE_KEY } from '../helper/setupWalkthrough.js'

const commonModule = 'data:text/javascript,' + encodeURIComponent('export const useNoticePreferencesStore = () => globalThis.__checklistNoticeFixture')
const source = (await readFile(new URL('../stores/setupChecklistVisibility.js', import.meta.url), 'utf8'))
  .replace("from 'pinia'", 'from ' + JSON.stringify(import.meta.resolve('pinia')))
  .replace(/from '~\/helper\/([^']+)'/g, (_, name) => 'from ' + JSON.stringify(new URL('../helper/' + name, import.meta.url).href))
  .replace("from '~/stores/noticePreferences.js'", 'from ' + JSON.stringify(commonModule))
const { useSetupChecklistVisibilityStore } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))

const run = { run_id: 'setup:run.1', actions: [{ id: 'plex::account' }, { id: 'plex::library' }], values: { password: 'not-for-position' } }
const fixture = (mode = 'server') => {
  const values = new Map()
  const records = reactive(new Map())
  const calls = []
  const storage = { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
  const common = reactive({ mode, ready: true, error: '', saving: false, contextVersion: 0,
    async ensureLoaded() { return null },
    record: (kind, subject) => records.get(kind + ':' + subject),
    isHidden: (kind, subject) => records.get(kind + ':' + subject)?.dismissed === true,
    async change(kind, subject, action, options) {
      calls.push({ kind, subject, action, options })
      if (action === 'dismiss') records.set(kind + ':' + subject, { dismissed: true })
      if (action === 'restore') records.delete(kind + ':' + subject)
      return true
    },
  })
  globalThis.window = { localStorage: storage }
  globalThis.__checklistNoticeFixture = common
  setActivePinia(createPinia())
  return { values, records, calls, common, storage, visibility: useSetupChecklistVisibilityStore() }
}

test('server-backed checklist and walkthrough never import old browser choices or form values', async () => {
  const { values, records, calls, visibility } = fixture()
  values.set(SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY, JSON.stringify({ schema_version: 1, user_applied: true, runId: run.run_id, hidden: true }))
  values.set(SETUP_WALKTHROUGH_STORAGE_KEY, JSON.stringify({ runId: run.run_id, activeActionId: 'plex::library', includeOptionalChecks: true, paused: true }))
  await visibility.load(run)
  assert.equal(visibility.hidden(run), false)
  assert.equal(visibility.walkthroughPosition(run).activeActionId, null)
  records.set('setup_walkthrough:' + run.run_id, { value: { runId: run.run_id, activeActionId: 'plex::account', includeOptionalChecks: false, paused: true } })
  assert.equal(visibility.walkthroughPosition(run).activeActionId, 'plex::account')
  await visibility.saveWalkthrough(run, { runId: run.run_id, activeActionId: 'plex::library', paused: false, includeOptionalChecks: true, password: 'not-for-position', consents: true, completed: true })
  assert.deepEqual(calls, [{ kind: 'setup_walkthrough', subject: run.run_id, action: 'position', options: { value: { runId: run.run_id, activeActionId: 'plex::library', paused: false, includeOptionalChecks: true } } }])
  assert.doesNotMatch(JSON.stringify(calls), /password|not-for-position|consents|completed/)
  assert.equal(JSON.parse(values.get(SETUP_WALKTHROUGH_STORAGE_KEY)).paused, true)
})

test('a refused server write keeps confirmed visibility and never substitutes browser persistence', async () => {
  const { visibility, values, common, calls } = fixture()
  common.change = async (...args) => { calls.push(args); common.error = 'Server persistence is unavailable.'; return false }
  await visibility.load(run)
  assert.equal(await visibility.dismiss(run), false)
  assert.equal(visibility.hidden(run), false)
  assert.match(visibility.error, /Server persistence/)
  assert.equal(await visibility.saveWalkthrough(run, { runId: run.run_id, activeActionId: 'plex::account', paused: true }), false)
  assert.match(visibility.positionError, /Server persistence/)
  assert.equal(values.size, 0)
  assert.equal(calls.length, 2)
})

test('account context changes while hydration is pending cannot replay old walkthrough writes', async () => {
  const { visibility, common, calls } = fixture('unknown')
  let finish
  common.ensureLoaded = () => new Promise(resolve => { finish = resolve })
  const pending = visibility.saveWalkthrough(run, { runId: run.run_id, activeActionId: 'plex::library', paused: true })
  common.contextVersion++
  common.mode = 'server'
  finish()
  assert.equal(await pending, false)
  assert.deepEqual(calls, [])
})

test('a pending old-account position response cannot install an error in the new account', async () => {
  const { visibility, common } = fixture()
  let finish
  common.change = () => new Promise(resolve => { finish = resolve })
  const pending = visibility.saveWalkthrough(run, { runId: run.run_id, activeActionId: 'plex::account', paused: true })
  common.contextVersion++
  finish(false)
  assert.equal(await pending, false)
  assert.equal(visibility.positionError, '')
})

test('unconfirmed supported position state cannot turn a navigation click into a default-pointer write', async () => {
  const { visibility, common, calls, values } = fixture()
  common.ready = false
  common.error = 'The saved server position could not be loaded.'
  assert.equal(await visibility.saveWalkthrough(run, { runId: run.run_id, activeActionId: 'plex::library', paused: true }), false)
  assert.match(visibility.positionError, /could not be loaded/)
  assert.deepEqual(calls, [])
  assert.equal(values.size, 0)
})

test('explicit unsupported-browser fallback retains run-scoped dismissal and nonsecret position only', async () => {
  const { visibility, values, common } = fixture('browser')
  common.change = () => { throw new Error('Unsupported backends must not write the server API') }
  await visibility.load(run)
  assert.equal(await visibility.dismiss(run), true)
  assert.equal(visibility.hidden(run), true)
  assert.equal(visibility.hidden({ run_id: 'different-run' }), false)
  assert.equal(await visibility.saveWalkthrough(run, { runId: run.run_id, activeActionId: 'plex::account', paused: true, private_input: 'not-for-position' }), true)
  assert.doesNotMatch(values.get(SETUP_WALKTHROUGH_STORAGE_KEY), /private_input|not-for-position/)
  assert.equal(await visibility.restore(), true)
  assert.equal(values.has(SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY), false)
})

test('denied browser position writes remain navigable but are not described as saved', async () => {
  const { visibility } = fixture('browser')
  window.localStorage = { getItem: () => null, setItem() { throw new Error('Denied') } }
  assert.equal(await visibility.saveWalkthrough(run, { runId: run.run_id, activeActionId: 'plex::library', paused: true }), false)
  assert.match(visibility.positionError, /could not save walkthrough position/)
})
