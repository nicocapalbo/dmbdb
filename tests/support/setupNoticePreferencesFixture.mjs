import http from 'node:http'
import { once } from 'node:events'
import { readFile, readdir } from 'node:fs/promises'
import { buildVueComponentHarness } from './vueComponentHarness.mjs'

const entry = `
import { createApp, h, reactive, ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { createPinia } from 'pinia'
import axios from 'axios'
import Panel from '~/components/SetupStatusPanel.vue'
import Preferences from '~/components/SetupChecklistPreferences.vue'
import Walkthrough from '~/components/SetupWalkthrough.vue'
import UpdateNotice from '~/components/UpdateNotice.vue'
import InfiniNotice from '~/components/InfiniDyskV2Notice.vue'
import NoticeSettings from '~/components/InAppNoticePreferences.vue'
import NoticeStatus from '~/components/NoticePreferencesStatus.vue'
import { initialInfiniDyskV2State } from '~/helper/infinidyskV2Controller.js'
import { useSetupArrangementsStore } from '~/stores/setupArrangements.js'
import { useSetupChecklistVisibilityStore } from '~/stores/setupChecklistVisibility.js'
import { useNoticePreferencesStore } from '~/stores/noticePreferences.js'
import { useProjectUpdateNoticesStore } from '~/stores/projectUpdateNotices.js'
const view = ref(window.__setupNoticeView || 'dashboard')
window.__noticeNativeState = ref({ ...initialInfiniDyskV2State(), ...window.__setupNoticeNative })
window.__setupNoticeAuth = reactive({ isAuthEnabled: window.__setupNoticeShared !== true, isAuthenticated: true, authMode: 'local', user: { username: window.__setupNoticeAccount || 'primary' } })
axios.defaults.headers.common['X-Fixture-Account'] = window.__setupNoticeAuth.user.username
const states = new Map()
Object.assign(globalThis, { ref, computed, watch, onMounted, onBeforeUnmount, nextTick, useRoute: () => ({ path: '/', query: {} }),
  useState(key, init) { if (!states.has(key)) states.set(key, ref(init())); return states.get(key) } })
const pinia = createPinia()
const setup = useSetupArrangementsStore(pinia)
setup.rememberRun(window.__setupNoticeRun)
const visibility = useSetupChecklistVisibilityStore(pinia)
const preferences = useNoticePreferencesStore(pinia)
const updates = useProjectUpdateNoticesStore(pinia)
const app = createApp({ setup: () => () => h('main', [
  ['updates', 'infini', 'notice-settings'].includes(view.value) ? h(NoticeStatus) : null,
  view.value === 'updates' ? h(UpdateNotice) : view.value === 'infini' ? h(InfiniNotice) : view.value === 'notice-settings' ? h(NoticeSettings)
  : view.value === 'preferences' ? h(Preferences)
  : view.value === 'guide' ? h(Walkthrough, { run: setup.run, busy: !!setup.actionBusy, onOperate: ({ action, operation }) => setup.operate(operation, action.id), onPause: () => { view.value = 'dashboard' } })
  : h(Panel, view.value === 'explicit' ? { always: true, checklistInitially: true } : view.value === 'guided-entry' ? { always: true, guidedEntry: true, startGuided: true } : {}),
]) })
app.use(pinia)
app.component('NuxtLink', { props: ['to'], setup: (props, { attrs, slots }) => () => h('a', { ...attrs, href: props.to, onClick: event => {
  if (attrs.target !== '_blank') { event.preventDefault(); view.value = props.to.startsWith('/setup-connections') ? 'explicit' : 'dashboard' }
} }, slots.default?.()) })
app.mount('#app')
window.setupNoticeFixture = {
  snapshot() { return { mode: preferences.mode, ready: preferences.ready, error: preferences.error, saving: preferences.saving, contextVersion: preferences.contextVersion, snapshot: preferences.snapshot, run: setup.run, storage: { ...localStorage }, position: visibility.walkthroughPosition(setup.run), positionError: visibility.positionError, updateCount: updates.notices.length, updatesLoading: updates.loading, native: window.__noticeNativeState.value } },
  navigate(mode) { view.value = mode },
  refresh() { return preferences.ensureLoaded({ force: true }) },
  setBusy(value) { setup.actionBusy = value }, setError(value) { setup.error = value }, setHold(value) { setup.installationHold = value },
  setRun(value) { setup.rememberRun(value) },
  setNative(changes) { window.__noticeNativeState.value = { ...window.__noticeNativeState.value, ...changes } },
  async switchAccount(name) { axios.defaults.headers.common['X-Fixture-Account'] = name; window.__setupNoticeAuth.user = { username: name }; await preferences.ensureLoaded({ force: true }) },
}
addEventListener('pagehide', () => app.unmount(), { once: true })
`
const service = `
import axios from 'axios'
const get = async path => (await axios.get(path)).data
export default () => ({ processService: {
  getCapabilities: () => get('/api/process/capabilities'),
  getUpdateNotices: () => get('/api/process/update-notices'),
  getLatestSetupRun: () => get('/api/process/setup/runs/latest'),
  getSetupRun: id => get('/api/process/setup/runs/' + encodeURIComponent(id)),
  applySetupAction: async (id, action, values) => (await axios.post('/api/process/setup/runs/' + encodeURIComponent(id) + '/actions/' + encodeURIComponent(action), values)).data,
}, configService: { getServiceUiStatus: async () => ({ enabled: false, services: [] }) } })
`
let bundle
export const noticeSetupRun = () => ({
  run_id: 'saved-setup-run', status: 'waiting_input', values: { password: 'private-navigation-fixture-password' },
  services: [{ id: 'plex', service_key: 'plex', process_name: 'Plex' }], arrangement_schema: { fields: [] },
  actions: ['account', 'library', 'extras'].map(id => ({ id, service_key: 'plex', source: 'plex', label: 'Review ' + id, automation: 'manual', required: id !== 'extras', explicit_only: id === 'extras', execution: 'waiting_input', verification: 'not_checked' })),
})
export const createSetupNoticePreferencesFixture = async () => {
  bundle ||= await buildVueComponentHarness(entry, { defines: { 'import.meta.client': 'true' }, modules: {
    '~/services/useService.js': service,
    '~/stores/auth.js': 'export const useAuthStore = () => window.__setupNoticeAuth',
    '~/stores/processes.js': 'export const useProcessesStore = () => ({ projectName: "DUMB", getProcesses: async () => [], needsOnboarding: false, getProcessesList: [{ process_name: "DUMB API", version: "2.25.0" }], enabledProcesses: [{ config_key: "infinidysk", config: { enabled: true, runtime_generation: "1" } }] })',
    '~/stores/status.js': 'export const useStatusStore = () => ({ observeMigrationServices() {}, resetMigrationServices() {} })',
    '~/composables/useWebSocket.js': 'export const useWebSocket = () => ({ on() {}, reset() {} })',
    '~/composables/useInfiniDyskV2Polling.js': 'export const useInfiniDyskV2Polling = () => {}',
    '~/composables/useInfiniDyskV2State.js': 'export const useInfiniDyskV2State = () => ({ state: window.__noticeNativeState, refresh: async () => window.__noticeNativeState.value, update(changes) { window.__noticeNativeState.value = { ...window.__noticeNativeState.value, ...changes } }, reset() {} })',
    '~/components/InfiniDyskV2Panel.vue': 'export default { render: () => null }',
    '~/components/InfiniDyskV2PostgresPanel.vue': 'export default { render: () => null }',
  } })
  let css = ''
  const assets = new Map()
  if (process.env.DUMB_NOTICE_SCREENSHOT_DIR) {
    const root = new URL('../../.output/public/_nuxt/', import.meta.url)
    for (const name of await readdir(root)) {
      if (name.endsWith('.css')) css += '\n' + await readFile(new URL(name, root), 'utf8')
      else if (name.endsWith('.woff2')) assets.set('/' + name, await readFile(new URL(name, root)))
    }
  }
  const state = { run: noticeSetupRun(), time: 1700000000, failRead: false, failWrite: false, failWriteCode: 503, readDelay: 0, holdReads: false, pendingReads: [], holdWrites: false, pending: [], calls: [], accounts: new Map(), shared: false,
    supported: true, notices: { available: [], applied: [], info: [] }, native: null }
  const accountState = name => {
    const key = state.shared ? 'shared' : name
    if (!state.accounts.has(key)) state.accounts.set(key, { revision: 0, records: new Map() })
    return state.accounts.get(key)
  }
  const snapshot = name => ({ schema_version: 1, installation_id: 'fixture-installation', principal_scope: state.shared ? 'shared' : 'account', principal_id: 'fixture-principal-' + (state.shared ? 'shared' : name), server_time: state.time, revision: accountState(name).revision, records: [...accountState(name).records.values()] })
  const setRecord = (kind, subject, value = {}, account = 'primary') => {
    accountState(account).records.set(kind + ':' + subject, { kind, subject, dismissed: false, snoozed_until: 0, seen_at: state.time, updated_at: state.time, ...value })
    accountState(account).revision++
  }
  const server = http.createServer(async (request, response) => {
    const path = new URL(request.url, 'http://fixture.invalid').pathname
    const account = request.headers['x-fixture-account'] || 'primary'
    if (path === '/fixture.js') { response.setHeader('content-type', 'text/javascript'); response.end(bundle); return }
    if (path === '/fixture.css') { response.setHeader('content-type', 'text/css'); response.end(css); return }
    if (assets.has(path)) { response.setHeader('content-type', 'font/woff2'); response.end(assets.get(path)); return }
    if (!path.startsWith('/api/')) { response.setHeader('content-type', 'text/html'); response.end('<!doctype html><html class="dark" data-appearance-mode="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="app" style="padding:12px"></div><script type="module" src="/fixture.js"></script></body></html>'); return }
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null
    state.calls.push({ path, method: request.method, account, body })
    const send = (value, status = 200) => { response.statusCode = status; response.setHeader('content-type', 'application/json'); response.end(JSON.stringify(value)) }
    if (path === '/api/process/capabilities') return send({ setup_arrangements: true, ...(state.supported ? { notice_preferences: true, notice_preferences_protocol: 1 } : {}) })
    if (path === '/api/process/update-notices') return send(state.notices)
    if (path.startsWith('/api/process/setup/runs/')) return request.method === 'GET' || (request.method === 'POST' && body?.operation === 'recheck') ? send(state.run) : send({ detail: 'Fixture refuses setup mutations.' }, 409)
    if (path === '/api/preferences/notices' && request.method === 'GET') {
      if (state.holdReads) await new Promise(resolve => state.pendingReads.push(resolve))
      if (state.readDelay) await new Promise(resolve => setTimeout(resolve, state.readDelay))
      return state.failRead ? send({ detail: 'Fixture persistence unavailable.' }, 503) : send(snapshot(account))
    }
    if (path === '/api/preferences/notices' && request.method === 'PATCH') {
      if (state.holdWrites) await new Promise(resolve => state.pending.push(resolve))
      if (state.failWrite) return send({ detail: 'Fixture persistence unavailable.' }, state.failWriteCode)
      const current = snapshot(account)
      if (body.expected_installation_id !== current.installation_id || body.expected_principal_id !== current.principal_id) return send({ detail: 'Fixture context changed.' }, 409)
      for (const update of body.updates) {
        if (update.action === 'forget') { accountState(account).records.delete(update.kind + ':' + update.subject); accountState(account).revision++; continue }
        const existing = accountState(account).records.get(update.kind + ':' + update.subject) || {}
        const value = update.action === 'position' ? { ...existing, value: update.value }
          : update.action === 'dismiss' ? { ...existing, dismissed: true, snoozed_until: 0 }
            : update.action === 'snooze' ? { ...existing, dismissed: false, snoozed_until: state.time + update.duration_seconds }
              : { ...existing, dismissed: false, snoozed_until: 0 }
        setRecord(update.kind, update.subject, value, account)
      }
      return send(snapshot(account))
    }
    send({ detail: 'Unknown fixture endpoint.' }, 404)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { state, setRecord, snapshot, origin: 'http://127.0.0.1:' + server.address().port,
    releaseReads() { state.holdReads = false; for (const finish of state.pendingReads.splice(0)) finish() },
    release() { state.holdWrites = false; for (const finish of state.pending.splice(0)) finish() },
    close: async () => { for (const finish of [...state.pending.splice(0), ...state.pendingReads.splice(0)]) finish(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) },
  }
}
