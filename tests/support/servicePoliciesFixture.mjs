import http from 'node:http'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { compileStyle, parse } from 'vue/compiler-sfc'
import { buildVueComponentHarness } from './vueComponentHarness.mjs'

const digest = value => createHash('sha256').update(String(value)).digest('hex')
const clone = value => JSON.parse(JSON.stringify(value))
const defaults = () => ({ enabled: false, restart_on_unhealthy: true, healthcheck_interval: 30, unhealthy_threshold: 3, max_restarts: 3, window_seconds: 300, backoff_seconds: [0.5, 5, 15], grace_period_seconds: 30 })
export const servicePolicySnapshot = ({ silo = false } = {}) => {
  const values = defaults()
  const row = (name, instance, enabled, { member = false, overrides = {}, update = true, level = true, pin = null } = {}) => ({
    process_name: name, label: name, config_key: instance ? 'sonarr' : 'plex', instance_name: instance || null, enabled,
    revision: digest(name),
    policies: {
      auto_update: { enabled: false, mode: 'install', interval_hours: 24, start_time: '04:00' },
      auto_restart: { enabled: member, configured: member, overrides, effective: { ...values, ...overrides, enabled: values.enabled && member } },
      logging: { ...(level ? { log_level: 'INFO' } : {}), suppress_logging: false },
    },
    support: { auto_update: update, auto_update_mode: update, auto_update_start_time: update, auto_restart: true, logging: { log_level: level, suppress_logging: true } },
    constraints: { update_blocked: Boolean(pin), update_block_reason: pin, update_effect: enabled ? 'reschedule' : 'future_start', auto_restart_effect: 'live', logging_effect: 'service_restart' },
  })
  const services = [
    row('Sonarr Series', 'Series', true, { member: true, overrides: { max_restarts: 5 }, pin: 'commit' }),
    row('Plex', null, true, { update: false, level: false }),
    row('Sonarr Kids', 'Kids', false),
  ]
  if (silo) {
    const api = row('Silo API', null, true, { member: true })
    api.config_key = 'silo'
    // The server's Silo engine preset is effective without a user override.
    api.policies.auto_restart.effective.grace_period_seconds = 600
    services.push(api)
  }
  return { protocol: 1, context_id: digest('controller-context'), defaults: { values, revision: digest('defaults'), support: { auto_restart: true } }, services }
}

const entry = `
import * as Vue from 'vue'
import axios from 'axios'
import {createPinia} from 'pinia'
import {createRouter,createWebHistory,RouterView,useRoute} from 'vue-router'
import Settings from '~/pages/settings.vue'
import Section from '~/components/SettingsSection.vue'
import Policies from '~/components/ServicePoliciesPanel.vue'
import {useProcessesStore} from '~/stores/processes.js'
Settings.__scopeId='data-v-policy-settings';Section.__scopeId='data-v-policy-section';Policies.__scopeId='data-v-policy-editor'
const bootstrap=await (await fetch('/fixture/bootstrap')).json()
window.__servicePoliciesAuth=Vue.reactive({authSupported:false,isAuthEnabled:true,isAuthenticated:true,authMode:'local',user:{username:'operator-a'},hasUsers:true})
Object.assign(globalThis,{ref:Vue.ref,reactive:Vue.reactive,computed:Vue.computed,onMounted:Vue.onMounted,onBeforeUnmount:Vue.onBeforeUnmount,watch:Vue.watch,useRoute})
const get=async path=>(await axios.get(path)).data
window.__servicePoliciesBackend={authRepository:()=>({}),processService:{getCapabilities:()=>get('/api/process/capabilities'),getUpdateNotices:()=>get('/api/process/update-notices')},configService:{getConfig:async()=>({dumb:{}}),getServiceUiStatus:async()=>({enabled:false,services:[]})}}
const router=createRouter({history:createWebHistory(),routes:[{path:'/settings',component:Settings},{path:'/services/:serviceId',component:{render:()=>Vue.h('p','Existing service page')}}]})
const app=Vue.createApp({render:()=>Vue.h(RouterView)});const pinia=createPinia();app.use(pinia);app.use(router)
app.component('SettingsSection',Section);app.component('InfoBar',{render:()=>null});app.component('NotificationSettings',{render:()=>Vue.h(Section,{sectionId:'notifications',title:'Notifications'})})
useProcessesStore(pinia).processesList=bootstrap.processes
await router.isReady();app.mount('#app')
window.servicePoliciesFixture={ready:true,router,setAuth(value){Object.assign(window.__servicePoliciesAuth,value)},setTheme(value){document.documentElement.dataset.appearanceTheme=value}}
addEventListener('pagehide',()=>app.unmount(),{once:true})
`
const modules = {
  '~/services/useService.js': 'export default()=>window.__servicePoliciesBackend',
  '~/services/auth': 'export const authRepository=()=>({})',
  '~/stores/auth.js': 'export const useAuthStore=()=>window.__servicePoliciesAuth',
  '~/stores/processes.js': `import {defineStore} from 'pinia';export const useProcessesStore=defineStore('policy-process-fixture',{state:()=>({projectName:'DUMB',processesList:[]}),getters:{getProcessesList:state=>state.processesList},actions:{async getProcesses(){return this.processesList}}})`,
  '~/stores/status.js': `import {defineStore} from 'pinia';export const useStatusStore=defineStore('policy-status-fixture',{state:()=>({status:'disconnected',statusByName:new Map()})})`,
  '~/stores/onboarding.js': `import {defineStore} from 'pinia';export const useOnboardingStore=defineStore('policy-onboarding-fixture',{state:()=>({})})`,
  '~/stores/ui.js': `import {defineStore} from 'pinia';export const useUiStore=defineStore('policy-ui-fixture',{state:()=>({sidebarPreferences:{geek_mode:false},logTimestampFormat:{dateOrder:'MDY',hourFormat:'12',zeroPad:false}}),actions:{async getSidebarPreferences(){return this.sidebarPreferences},async loadLogTimestampFormat(){},async saveSidebarPreferences(value){this.sidebarPreferences=value}}})`,
  '~/composables/useAppearance.js': `import {ref} from 'vue';const selectedTheme=ref('light');export const useAppearance=()=>({selectedTheme,setAppearanceTheme:value=>{selectedTheme.value=value},initAppearance(){}})`,
  '~/components/InstallationBackupPanel.vue': `export default {render:()=>null}`,
  '~/components/SetupChecklistPreferences.vue': `export default {render:()=>null}`,
  '~/components/MediaProtectionPanel.vue': `export default {render:()=>null}`,
}
let bundle
export const createServicePoliciesFixture = async () => {
  bundle ||= await buildVueComponentHarness(entry, { modules, defines: { 'import.meta.client': 'true' } })
  const rawCss = await readFile(new URL('../../assets/css/main.css', import.meta.url), 'utf8')
  const colors = (rawCss.match(/(?::root,\s*)?\[data-appearance-theme='(?:dark|light|retro)'\]\s*\{[^}]*\}/g) || []).join('\n')
  const assets = new Map()
  let packagedCss = ''
  if (process.env.DUMB_SERVICE_POLICIES_SCREENSHOTS) {
    const directory = new URL('../../.output/public/_nuxt/', import.meta.url)
    for (const name of await readdir(directory)) {
      if (name.endsWith('.css')) packagedCss += '\n' + await readFile(new URL(name, directory), 'utf8')
      if (name.endsWith('.woff2')) {
        const data = await readFile(new URL(name, directory))
        assets.set('/_nuxt/' + name, data); assets.set('/' + name, data)
      }
    }
  }
  let css = packagedCss + colors + '\n*{box-sizing:border-box}body{margin:0;font:16px/1.45 system-ui;background:var(--app-bg);color:var(--app-text)}button,input,select{font:inherit}main{padding:1rem;max-width:80rem;margin:auto}'
  for (const [name, id] of [['ServicePoliciesPanel', 'policy-editor'], ['SettingsSection', 'policy-section'], ['../pages/settings', 'policy-settings']]) {
    const file = name.startsWith('../') ? new URL('../../pages/settings.vue', import.meta.url) : new URL('../../components/' + name + '.vue', import.meta.url)
    const { descriptor } = parse(await readFile(file, 'utf8'))
    css += descriptor.styles.map(style => compileStyle({ source: style.content, id: 'data-v-' + id, scoped: style.scoped }).code).join('\n')
  }
  const state = { requests: [], patches: [], snapshot: servicePolicySnapshot(), capStatus: 200, capabilities: { service_policies: true, service_policies_protocol: 1 }, patchStatus: 200, warnings: [], effects: null, getGate: null, patchGate: null, serial: 1 }
  const gates = new Set()
  const reset = changes => {
    for (const release of gates) release()
    gates.clear()
    Object.assign(state, { requests: [], patches: [], snapshot: servicePolicySnapshot(), capStatus: 200, capabilities: { service_policies: true, service_policies_protocol: 1 }, patchStatus: 200, warnings: [], effects: null, getGate: null, patchGate: null, serial: 1 }, changes)
    if (changes.snapshot) state.snapshot = clone(changes.snapshot)
  }
  const defer = key => {
    let release
    state[key] = new Promise(resolve => { release = resolve })
    const done = () => { state[key] = null; gates.delete(done); release() }
    gates.add(done)
    return done
  }
  const server = http.createServer(async (request, response) => {
    const path = new URL(request.url, 'http://fixture.invalid').pathname
    const send = (status, value) => { if (!response.destroyed) { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)) } }
    if (assets.has(path)) { response.writeHead(200, { 'content-type': 'font/woff2' }); response.end(assets.get(path)); return }
    if (path === '/fixture.js') { response.writeHead(200, { 'content-type': 'text/javascript' }); response.end(bundle); return }
    if (path === '/fixture.css') { response.writeHead(200, { 'content-type': 'text/css' }); response.end(css); return }
    if (path === '/fixture/bootstrap') { send(200, { processes: state.snapshot.services.map(row => ({ process_name: row.process_name, config_key: row.config_key, config: { enabled: row.enabled } })) }); return }
    if (path === '/favicon.ico') { response.writeHead(204).end(); return }
    if (!path.startsWith('/api/')) { response.writeHead(200, { 'content-type': 'text/html' }); response.end('<!doctype html><html data-appearance-theme="light"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="app"></div><script type="module" src="/fixture.js"></script></body></html>'); return }
    let raw = ''; for await (const chunk of request) raw += chunk
    const body = raw ? JSON.parse(raw) : null
    state.requests.push({ path, method: request.method, body })
    if (path === '/api/process/capabilities') { send(state.capStatus, state.capStatus === 200 ? state.capabilities : { detail: 'Capability lookup unavailable.' }); return }
    if (path === '/api/process/update-notices') { send(200, { available: [] }); return }
    if (path !== '/api/config/service-policies') { send(404, { detail: 'Unexpected fixture request.' }); return }
    if (request.method === 'GET') { const snapshot = clone(state.snapshot); if (state.getGate) await state.getGate; send(200, snapshot); return }
    if (request.method !== 'PATCH') { send(405, {}); return }
    state.patches.push(clone(body))
    if (state.patchGate) await state.patchGate
    if (state.patchStatus !== 200) { send(state.patchStatus, { detail: 'The current policy revision changed.' }); return }
    if (body.persist !== true) { send(400, { detail: 'Persistence must be explicit.' }); return }
    if (body.process_name) {
      const row = state.snapshot.services.find(item => item.process_name === body.process_name)
      if (!row || row.revision !== body.expected_revision || body.defaults) { send(409, {}); return }
      for (const [kind, changes] of Object.entries(body.changes || {})) {
        if (kind === 'auto_restart') {
          if (Object.hasOwn(changes, 'enabled')) row.policies.auto_restart.enabled = changes.enabled
          for (const [key, value] of Object.entries(changes.overrides || {})) { if (value === null) delete row.policies.auto_restart.overrides[key]; else row.policies.auto_restart.overrides[key] = value }
          row.policies.auto_restart.configured = row.policies.auto_restart.enabled
        } else Object.assign(row.policies[kind], changes)
      }
      row.revision = digest('service-' + ++state.serial)
    } else {
      if (body.expected_defaults_revision !== state.snapshot.defaults.revision || body.changes) { send(409, {}); return }
      Object.assign(state.snapshot.defaults.values, body.defaults)
      state.snapshot.defaults.revision = digest('defaults-' + ++state.serial)
    }
    for (const row of state.snapshot.services) row.policies.auto_restart.effective = { ...state.snapshot.defaults.values, ...row.policies.auto_restart.overrides, enabled: state.snapshot.defaults.values.enabled && row.policies.auto_restart.enabled }
    send(200, { ...clone(state.snapshot), ...(state.warnings.length ? { warnings: clone(state.warnings) } : {}), ...(state.effects ? { effects: clone(state.effects) } : {}) })
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return { state, reset, deferGet: () => defer('getGate'), deferPatch: () => defer('patchGate'), origin: 'http://127.0.0.1:' + server.address().port,
    async close() { for (const release of gates) release(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) },
  }
}
