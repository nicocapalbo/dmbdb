import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { after, before, test } from 'node:test'
import { chromium, firefox } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

let server
let origin
let bundle

before(async () => {
  bundle = await buildVueComponentHarness(`
    import { createApp, h } from 'vue'
    import ServicePage from '~/pages/services/[serviceId]/index.vue'
    const app = createApp(ServicePage)
    app.component('TabBar', {
      props: ['selectedTab', 'optionList'],
      emits: ['selected-tab'],
      setup(props, { emit }) {
        return () => h('nav', { 'aria-label': 'Service tabs' }, (props.optionList || []).map(option =>
          h('button', { type: 'button', key: option.value, onClick: () => emit('selected-tab', option.value) }, option.text)))
      },
    })
    app.component('ServiceToolsMenu', { render: () => null })
    app.mount('#app')
    window.__serviceRouteReady = true
    addEventListener('pagehide', () => app.unmount(), { once: true })
  `, { modules: {
    'vanilla-jsoneditor/themes/jse-theme-dark.css': '',
    '~/components/SetupStatusPanel.vue': 'export default { render: () => null }',
    '~/components/CleanuparrTransitionPanel.vue': 'export default { render: () => null }',
    '~/components/CleanuparrNativeCredentials.vue': 'export default { render: () => null }',
    '~/components/SelectComponent.vue': 'export default { render: () => null }',
    '~/components/WhisparrVersionPanel.vue': 'export default { render: () => null }',
    '~/components/BackupStorageSelector.vue': 'export default { render: () => null }',
    '~/services/useService.js': `
      const makeService = kind => new Proxy({}, { get: (_, property) => {
        if (property === 'then') return undefined
        return async (...args) => {
          const fixture = window.__serviceRouteFixture
          fixture.calls.push({ kind, method: String(property), args })
          if (property === 'fetchProcess') return fixture.inventory.find(service => service.process_name === args[0]) || null
          if (property === 'fetchProcesses') return fixture.inventory
          if (property === 'fetchServiceLogs') return { reset: true, chunk: 'CLI Debrid starting\\n', cursor: 20, file_id: 'fixture-log', size: 20 }
          if (property === 'getProcessConfigSchema' || property === 'getCapabilities' || property === 'getConfig' || property === 'getServiceUiStatus') return {}
          if (property === 'fetchServiceConfig') return null
          return {}
        }
      } })
      const processService = makeService('process')
      export default () => ({ processService, configService: makeService('config'), logsService: makeService('logs'), seerrSyncService: makeService('seerr'), aiService: makeService('ai') })
    `,
    '~/stores/processes.js': `export const useProcessesStore = () => ({ projectName: 'DUMB', processesLoaded: true, get processes() { return window.__serviceRouteFixture.inventory }, get getProcessesList() { return window.__serviceRouteFixture.inventory }, async getProcesses() { return window.__serviceRouteFixture.inventory } })`,
    '~/stores/status.js': `export const useStatusStore = () => ({ async refreshService(processName) { window.__serviceRouteFixture.calls.push({ kind: 'status', method: 'refreshService', args: [processName] }); return { status: 'Running', healthy: true, health_status: 'healthy' } }, statusForService() { return { status: 'Running' } } })`,
    '~/stores/ui.js': `export const useUiStore = () => ({ loadLogTimestampFormat() {}, getSidebarPreferences() {} })`,
    '~/composables/useAiProviderProfiles.js': `import { ref } from 'vue'; export const useAiProviderProfiles = () => ({ selectedProfileId: ref(''), profileName: ref(''), profileBusy: ref(false), profileHydrating: ref(false), profileOptions: ref([]), selectedProfile: ref(null), editingProfile: ref(false), syncProfileSettings() {}, startNewProfile() {}, markProfileDirty() {}, async saveProfile() {}, async activateProfile() {}, async deleteProfile() {} })`,
    '~/composables/useInfiniDyskMigrationState.js': `import { ref } from 'vue'; export const useInfiniDyskMigrationState = () => ({ state: ref({}) })`,
    '~/composables/useInfiniDyskV2State.js': `import { ref } from 'vue'; export const useInfiniDyskV2State = () => ({ state: ref({ capabilities: {} }), update() {} })`,
    '@/composables/serviceActions': 'export const performServiceAction = async () => ({})',
  } })

  server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://fixture.invalid').pathname
    if (pathname === '/fixture.js') {
      response.setHeader('content-type', 'text/javascript')
      response.end(bundle)
      return
    }
    response.setHeader('content-type', 'text/html')
    response.end('<!doctype html><html><body><div id="app"></div><script type="module" src="/fixture.js"></script></body></html>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
})

const service = (process_name, instance_name = undefined) => ({
  process_name,
  ...(instance_name ? { instance_name } : {}),
  config_key: 'cli_debrid',
  enabled: true,
  config: { logging: { log_file: '/config/logs/cli-debrid.log' } },
})

const cases = [
  { route: 'clyde', inventory: [service('CLI Debrid')], expectedProcess: 'CLI Debrid', expectedLabel: 'Clyde' },
  { route: 'cli-debrid', inventory: [service('CLI Debrid')], expectedProcess: 'CLI Debrid', expectedLabel: 'Clyde' },
  {
    route: 'clyde-archive',
    inventory: [service('CLI Debrid Main', 'Main'), service('CLI Debrid Archive', 'Archive')],
    expectedProcess: 'CLI Debrid Archive',
    expectedLabel: 'Clyde Archive',
  },
]

async function open(page, input) {
  page.on('pageerror', error => console.error('detail fixture page error:', error.message))
  page.on('console', message => { if (message.type() === 'error') console.error('detail fixture console error:', message.text()) })
  await page.addInitScript(value => {
    window.__serviceRouteFixture = { ...value, calls: [] }
    globalThis.process = { client: true }
    globalThis.useRoute = () => ({ params: { serviceId: value.route }, query: {} })
    globalThis.useToast = () => Object.fromEntries(['success', 'warning', 'error'].map(name => [name, () => {}]))
    const states = new Map()
    globalThis.useState = (key, initial) => {
      if (!states.has(key)) states.set(key, initial())
      return states.get(key)
    }
    globalThis.navigateTo = async () => {}
  }, input)
  await page.goto(origin)
  await page.waitForFunction(() => window.__serviceRouteReady && document.querySelector('.dumb-page-title')?.textContent?.trim())
}

for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: Clyde aliases resolve in the real service detail page without changing saved process names`, { timeout: 90000 }, async () => {
    const browser = await browserType.launch({ headless: true })
    try {
      for (const fixture of cases) {
        const page = await browser.newPage()
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        await open(page, fixture)
        assert.equal(await page.locator('.dumb-page-title').innerText(), fixture.expectedLabel)
        const retainedLookups = await page.evaluate(expected => window.__serviceRouteFixture.calls.filter(call => call.method === 'fetchProcess' && call.args[0] === expected), fixture.expectedProcess)
        assert.equal(retainedLookups.length, 1, 'detail lookup uses the exact saved process_name')
        const routeScopedCalls = await page.evaluate(() => window.__serviceRouteFixture.calls.filter(call => [
          'fetchProcess', 'getProcessConfigSchema', 'fetchServiceConfig', 'refreshService',
        ].includes(call.method)))
        assert.ok(routeScopedCalls.length >= 3, 'the detail page loads its process, config schema and status')
        assert.ok(routeScopedCalls.every(call => call.args[0] === fixture.expectedProcess), 'all route-scoped API lookups keep the exact saved process_name')

        await page.getByRole('button', { name: 'Service Logs', exact: true }).click()
        await page.getByRole('cell', { name: fixture.expectedLabel, exact: true }).waitFor()
        const logCalls = await page.evaluate(expected => window.__serviceRouteFixture.calls.filter(call => call.kind === 'logs' && call.method === 'fetchServiceLogs' && call.args[0] === expected), fixture.expectedProcess)
        assert.equal(logCalls.length, 1, 'log requests use the exact saved process_name')
        assert.deepEqual(errors, [])
        await page.close()
      }
    } finally {
      await browser.close()
    }
  })
}
