import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import { compileScript, parse } from 'vue/compiler-sfc'

test('supporting notice UI never replaces a missing stable key with a timestamp or legacy browser ID', () => {
  const { descriptor } = parse(fs.readFileSync(new URL('../components/UpdateNotice.vue', import.meta.url), 'utf8'))
  const script = compileScript(descriptor, { id: 'notice-preference-subject' })
  const wanted = new Set(['noticeId', 'preferenceSubject', 'canDismiss', 'isDismissed'])
  const declarations = script.scriptSetupAst.filter(statement => statement.type === 'VariableDeclaration'
    && statement.declarations.some(declaration => wanted.has(declaration.id.name)))
  assert.equal(declarations.length, wanted.size)
  const code = declarations.map(statement => descriptor.scriptSetup.content.slice(statement.start, statement.end)).join('\n')
  const key = 'update:v1:' + 'a'.repeat(64)
  const preferences = { mode: 'server', ready: true, saving: false, isHidden: (kind, subject) => kind === 'project_update' && subject === key }
  const notice = { id: 'legacy:timestamp:100', type: 'available', checked_at: 100, process_name: 'DUMB API' }
  const model = vm.runInNewContext(code + '\n;({ canDismiss, isDismissed })', { preferences, dismissedIds: { value: new Set([notice.id]) } })
  assert.equal(model.canDismiss(notice), false)
  assert.equal(model.isDismissed(notice), false, 'Unscoped browser choices are never imported into an account')
  assert.equal(model.canDismiss({ ...notice, preference_key: key }), true)
  assert.equal(model.isDismissed({ ...notice, preference_key: key, checked_at: 200 }), true)
  preferences.ready = false
  assert.equal(model.canDismiss({ ...notice, preference_key: key }), false)
  preferences.ready = true; preferences.mode = 'browser'
  assert.equal(model.canDismiss(notice), true)
  assert.equal(model.isDismissed(notice), true, 'Explicit unsupported fallback retains its browser-only behavior')
})

test('project notice cache discards old-controller feed responses after a preference context change', async () => {
  const source = fs.readFileSync(new URL('../stores/projectUpdateNotices.js', import.meta.url), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/^import .*\n/gm, '').replace('export const useProjectUpdateNoticesStore', 'const useProjectUpdateNoticesStore')
  let resolveOld
  let get = () => new Promise(resolve => { resolveOld = resolve })
  const options = vm.runInNewContext(source + '\n;useProjectUpdateNoticesStore', {
    defineStore: (_name, value) => value,
    useService: () => ({ processService: { getUpdateNotices: () => get() } }),
    console: { warn() {} },
  })
  const state = options.state()
  for (const [name, action] of Object.entries(options.actions)) state[name] = action.bind(state)
  const old = state.loadNotices()
  state.clear()
  get = async () => ({ available: [{ id: 'new_controller', type: 'available' }] })
  await state.loadNotices()
  resolveOld({ available: [{ id: 'old_controller', type: 'available' }] })
  await old
  assert.equal(state.notices.length, 1)
  assert.equal(state.notices[0].id, 'new_controller')
  assert.equal(state.loading, false)
})

test('a failed preference refresh cannot pair a new controller feed with an old confirmed binding', async () => {
  const { descriptor } = parse(fs.readFileSync(new URL('../components/UpdateNotice.vue', import.meta.url), 'utf8'))
  const script = compileScript(descriptor, { id: 'notice-preference-feed-binding' })
  const declaration = script.scriptSetupAst.find(statement => statement.type === 'VariableDeclaration'
    && statement.declarations.some(value => value.id.name === 'loadNotices'))
  const code = descriptor.scriptSetup.content.slice(declaration.start, declaration.end).replace('import.meta.client', 'false')
  let reads = 0, synced = null
  const preferences = { mode: 'server', ready: true, ensureLoaded: async () => synced }
  const load = vm.runInNewContext(code + '\n;loadNotices', { preferences, canLoadNotices: { value: true }, updateNoticesStore: { loadNotices: async () => { reads++ } } })
  await load()
  assert.equal(reads, 0)
  synced = { installation_id: 'confirmed_current' }
  await load()
  assert.equal(reads, 1)
  preferences.mode = 'browser'; synced = null
  await load()
  assert.equal(reads, 2, 'Explicit unsupported fallback still reads its ordinary notice feed')
})
