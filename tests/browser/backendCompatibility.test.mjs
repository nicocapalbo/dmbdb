import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import fs from 'node:fs/promises'
import http from 'node:http'
import { once } from 'node:events'
import { chromium, firefox } from 'playwright'
import { createSetupWizardFixture } from '../support/setupWizardFixture.mjs'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

// These are exact historical metadata producers run against their tracked
// defaults, not current metadata with flags removed. No application was started.
const historical = JSON.parse(await fs.readFile(new URL('../fixtures/backendCompatibility.json', import.meta.url), 'utf8'))
const versions = ['2.21.0', '2.22.1', '2.23.0']
let wizard, guards

const guardEntry = `
import * as Vue from 'vue';
import { createPinia } from 'pinia';
import Backup from '~/components/InstallationBackupPanel.vue';
import Storage from '~/components/BackupStorageSelector.vue';
import Major from '~/components/InfiniDyskV2Panel.vue';
import Postgres from '~/components/InfiniDyskV2PostgresPanel.vue';
import Setup from '~/components/SetupStatusPanel.vue';
import Utilities from '~/components/SettingsUtilitiesPanel.vue';
import { useInfiniDyskV2State } from '~/composables/useInfiniDyskV2State.js';
const states = new Map();
Object.assign(globalThis, { computed:Vue.computed, watch:Vue.watch,
 useState:(key,initial)=>{if(!states.has(key))states.set(key,Vue.ref(initial()));return states.get(key)},
 useToast:()=>Object.fromEntries(['success','warning','error'].map(key=>[key,()=>{}])),
 useRoute:()=>({path:'/',query:{}}),
});
const input=window.__backendCompatibilityInput;
const native=useInfiniDyskV2State();
const app=Vue.createApp({render:()=>Vue.h('div',[
 Vue.h(Backup),Vue.h(Storage,{capabilities:input.capabilities}),
 Vue.h(Major,{open:false}),Vue.h(Postgres,{open:false}),Vue.h(Setup,{always:true}),
 Vue.h(Utilities,{capabilities:input.capabilities,processes:[
  {process_name:'InfiniDysk',config_key:'infinidysk',enabled:true,config:{enabled:true}},
 ]}),
])});
app.use(createPinia());app.mount('#app');
native.refresh().then(()=>{window.__backendCompatibilityReady=true});
addEventListener('pagehide',()=>app.unmount(),{once:true});
`

async function createGuardsFixture() {
  const bundle = await buildVueComponentHarness(guardEntry, { modules: {
    '~/stores/auth.js': 'export const useAuthStore = () => ({ authSupported: false })',
    '~/services/useService.js': `export default()=>({processService:{getCapabilities:async()=>{const response=await fetch('/api/process/capabilities');return response.json()}}})`,
  } })
  const calls = []
  let capabilities = {}
  const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://fixture.invalid').pathname
    if (pathname === '/fixture.js') { response.setHeader('content-type', 'text/javascript'); response.end(bundle); return }
    if (pathname === '/') { response.setHeader('content-type', 'text/html'); response.end('<!doctype html><html><body><div id="app"></div><script type="module" src="/fixture.js"></script></body></html>'); return }
    if (pathname === '/favicon.ico') { response.writeHead(204).end(); return }
    calls.push({ path: pathname, method: request.method })
    response.setHeader('content-type', 'application/json')
    if (pathname === '/api/process/capabilities') { response.end(JSON.stringify(capabilities)); return }
    response.writeHead(404).end(JSON.stringify({ detail: 'This endpoint does not exist in the selected historical release.' }))
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    select(value) { capabilities = structuredClone(value); calls.length = 0 },
    calls,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }),
  }
}

before(async () => { wizard = await createSetupWizardFixture(); guards = await createGuardsFixture() })
after(async () => { await Promise.all([wizard?.close(), guards?.close()]) })

const inputFor = version => {
  const record = historical.refs[version]
  assert.match(record.sha, /^[a-f0-9]{40}$/)
  assert.equal(record.api_version, version)
  return {
    capabilities: structuredClone(record.capabilities_fixture),
    coreCatalog: structuredClone(record.core_services_fixture.core_services),
    optionalCatalog: structuredClone(record.optional_services_fixture.optional_services),
    coreServices: [], optionalServices: [],
  }
}
const snapshot = page => page.evaluate(() => window.setupWizard.snapshot())
const next = page => page.getByRole('button', { name: 'Next', exact: true }).click()

for (const [browserName, browserType] of [['chromium', chromium], ['firefox', firefox]]) {
  for (const version of versions) {
    test(`${browserName}: DUMB ${version} metadata keeps legacy onboarding and hides unsupported utilities`, { timeout: 90000 }, async () => {
      const input = inputFor(version)
      const browser = await browserType.launch({ headless: true })
      try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        await page.addInitScript(value => { window.__setupWizardInput = value }, input)
        await page.goto(wizard.origin)
        await page.waitForFunction(() => window.setupWizard)
        await page.getByRole('button', { name: 'Expand all', exact: true }).click()
        for (const service of input.coreCatalog) {
          assert.equal(await page.getByRole('checkbox', { name: service.name, exact: true }).count(), 1, service.key)
        }
        const cli = input.coreCatalog.find(service => service.key === 'cli_debrid')
        await page.getByRole('checkbox', { name: cli.name, exact: true }).check()
        await next(page)
        await page.getByRole('heading', { name: 'Preflight Checks' }).waitFor()
        await next(page)
        await page.getByRole('heading', { name: /Configure .* Debrid Service/ }).waitFor()
        assert.equal(await page.getByText('Configure providers in CLI Debrid', { exact: true }).count(), 0)
        const provider = cli.debrid_providers[0]
        await page.getByRole('radio', { name: provider, exact: true }).check()
        await page.getByPlaceholder('Enter API key').fill('fixture-provider-credential')
        await next(page)
        await page.getByRole('heading', { name: 'Companion services', exact: true }).waitFor()
        await page.getByRole('button', { name: 'Expand all', exact: true }).click()
        for (const service of input.optionalCatalog) {
          assert.equal(await page.getByRole('checkbox', { name: service.name, exact: true }).count(), 1, service.key)
        }
        await page.getByRole('checkbox', { name: input.optionalCatalog.find(service => service.key === 'tautulli').name, exact: true }).check()
        await next(page)
        await page.waitForFunction(() => window.setupWizard.snapshot().step.component === 'options')
        assert.equal(await page.getByText('Configure providers in CLI Debrid', { exact: true }).count(), 0)
        const cliDescription = cli.service_option_descriptions.cli_debrid
        const descriptions = await page.locator('dt').allTextContents()
        for (const key of ['release_version', 'release_version_enabled', 'branch', 'branch_enabled']) {
          assert.ok(descriptions.some(text => text.includes(cliDescription[key])), `${version} retains ${key}`)
        }
        await page.evaluate(() => window.setupWizard.jump('review'))
        await page.getByRole('heading', { name: 'Review your setup', exact: true }).waitFor()
        assert.equal(await page.locator('[data-setup-review-choices]').count(), 0)
        assert.equal(await page.locator('[data-setup-native-transition]').count(), 0)
        assert.equal(await page.getByTestId('installation-onboarding-restore').count(), 0)
        const reviewed = await snapshot(page)
        assert.equal(reviewed.payload.core_services[0].name, 'cli_debrid')
        assert.equal(reviewed.payload.core_services[0].debrid_service, provider)
        assert.equal(reviewed.payload.core_services[0].debrid_key, 'fixture-provider-credential')
        assert.deepEqual(reviewed.payload.optional_services, ['tautulli'])
        assert.equal(Object.hasOwn(reviewed.payload, 'arrangement'), false)
        await page.getByRole('button', { name: 'Start services', exact: true }).click()
        await page.getByRole('heading', { name: 'Startup request finished', exact: true }).waitFor()
        const submitted = await snapshot(page)
        assert.equal(submitted.requests.filter(call => call.method === 'legacy-start').length, 1)
        assert.deepEqual(submitted.requests.find(call => call.method === 'legacy-start').payload, reviewed.payload)
        assert.equal(submitted.requests.some(call => ['plan', 'start', 'get', 'latest', 'action', 'retry', 'recheck'].includes(call.method)), false)
        await page.getByRole('button', { name: 'Continue to dashboard', exact: true }).click()
        await page.waitForFunction(() => window.setupWizard.snapshot().navigation === '/')
        assert.equal((await snapshot(page)).requests.filter(call => call.method === 'complete').length, 1)
        assert.deepEqual(errors, [])
        await page.close()

        // The same historical optional metadata also supports an installation
        // with no core service. Do not invent a modern setup capability for it.
        const optionalPage = await browser.newPage()
        const optionalErrors = []
        optionalPage.on('pageerror', error => optionalErrors.push(error.message))
        await optionalPage.addInitScript(value => { window.__setupWizardInput = value }, input)
        await optionalPage.goto(wizard.origin)
        await optionalPage.waitForFunction(() => window.setupWizard)
        assert.equal(await optionalPage.getByRole('button', { name: 'Next', exact: true }).isDisabled(), false)
        await next(optionalPage)
        await optionalPage.getByRole('heading', { name: 'Preflight Checks' }).waitFor()
        await next(optionalPage)
        await optionalPage.getByRole('heading', { name: 'Companion services', exact: true }).waitFor()
        await optionalPage.getByRole('button', { name: 'Expand all', exact: true }).click()
        await optionalPage.getByRole('checkbox', { name: input.optionalCatalog.find(service => service.key === 'tautulli').name, exact: true }).check()
        await next(optionalPage)
        await optionalPage.evaluate(() => window.setupWizard.jump('review'))
        await optionalPage.getByRole('heading', { name: 'Review your setup', exact: true }).waitFor()
        const optionalReview = await snapshot(optionalPage)
        assert.deepEqual(optionalReview.payload.core_services, [])
        assert.deepEqual(optionalReview.payload.optional_services, ['tautulli'])
        await optionalPage.getByRole('button', { name: 'Start services', exact: true }).click()
        await optionalPage.getByRole('heading', { name: 'Startup request finished', exact: true }).waitFor()
        const optionalSubmitted = await snapshot(optionalPage)
        assert.deepEqual(optionalSubmitted.requests.find(call => call.method === 'legacy-start').payload, optionalReview.payload)
        assert.equal(optionalSubmitted.requests.some(call => ['plan', 'start', 'get', 'latest', 'action'].includes(call.method)), false)
        assert.deepEqual(optionalErrors, [])
        await optionalPage.close()

        guards.select(input.capabilities)
        const utilityPage = await browser.newPage()
        const utilityErrors = []
        utilityPage.on('pageerror', error => utilityErrors.push(error.message))
        await utilityPage.addInitScript(capabilities => { window.__backendCompatibilityInput = { capabilities } }, input.capabilities)
        await utilityPage.goto(guards.origin)
        await utilityPage.waitForFunction(() => window.__backendCompatibilityReady)
        await utilityPage.getByText('This backend does not advertise installation backup and restore.', { exact: false }).waitFor()
        assert.equal(await utilityPage.getByTestId('backup-storage').count(), 0)
        assert.equal(await utilityPage.getByTestId('v2-panel').count(), 0)
        assert.equal(await utilityPage.locator('[data-setup-status]').count(), 0)
        assert.equal(await utilityPage.locator('[data-testid="settings-utility-infinidysk-v2-migration"], [data-testid="settings-utility-infinidysk-v2-postgres"]').count(), 0)
        assert.ok(guards.calls.length >= 2)
        assert.ok(guards.calls.every(call => call.method === 'GET' && call.path === '/api/process/capabilities'), JSON.stringify(guards.calls))
        assert.deepEqual(utilityErrors, [])
        await utilityPage.close()
      } finally { await browser.close() }
    })
  }
}
