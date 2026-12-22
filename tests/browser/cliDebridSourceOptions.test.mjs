import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { after, before, test } from 'node:test'
import { chromium, firefox } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'
import { createSetupWizardFixture } from '../support/setupWizardFixture.mjs'

let server
let origin
let wizard
before(async () => {
  wizard = await createSetupWizardFixture()
  const bundle = await buildVueComponentHarness(`
    import { createApp } from 'vue'
    import { createPinia } from 'pinia'
    import { useOnboardingStore } from './stores/onboarding.js'
    import Options from './components/onboarding/Step4ServiceOptions.vue'
    const input = window.__cliDebridInput
    const pinia = createPinia()
    const store = useOnboardingStore(pinia)
    store.coreServices = [{ name: 'cli_debrid' }]
    store._coreMeta = [input.metadata]
    store._userServiceOptions = input.edits || {}
    store.step = store.wizardSteps.findIndex(step => step.serviceKey === 'cli_debrid') + 1
    const app = createApp(Options)
    app.use(pinia)
    app.mount('#app')
    window.cliDebridOptions = {
      snapshot: () => JSON.parse(JSON.stringify({
        edits: store._userServiceOptions,
        effective: { ...store.currentServiceOptions.options, ...store._userServiceOptions.cli_debrid },
        payload: store.reviewPayload,
        writes: window.__cliDebridWrites || [],
      })),
      replaceMetadata: metadata => { store._coreMeta = [metadata] },
    }
    addEventListener('pagehide', () => app.unmount(), { once: true })
  `, { modules: {
    '~/services/useService.js': "export default () => ({ configService: { updateConfig() { (window.__cliDebridWrites ||= []).push('update'); throw new Error('Unexpected configuration write') } } })",
    '~/stores/processes.js': "export const useProcessesStore = () => ({ projectName: 'DUMB' })",
    '~/stores/setupArrangements.js': 'export const useSetupArrangementsStore = () => ({})',
  } })
  server = http.createServer((request, response) => {
    response.setHeader('content-type', request.url === '/fixture.js' ? 'text/javascript' : 'text/html')
    response.end(request.url === '/fixture.js' ? bundle : '<!doctype html><html><body><div id="app"></div><script type="module" src="/fixture.js"></script></body></html>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin = 'http://127.0.0.1:' + server.address().port
})
after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await wizard.close() })

const metadata = (source = {}) => ({
  key: 'cli_debrid', name: 'CLI Debrid', dependencies: [],
  service_options: { cli_debrid: {
    release_version_enabled: true, release_version: 'v5.0.0', branch_enabled: false,
    branch: 'main', commit_sha: '', mount_backend: 'auto', battery_mode: 'auto', ...source,
  }, cli_battery: { port: 5001 }, phalanx_db: { port: 5002 } },
  service_option_descriptions: { cli_debrid: { mount_backend: 'Mount support', battery_mode: 'Download API support' } },
  service_option_choices: { cli_debrid: {
    mount_backend: [{ value: 'auto', label: 'Auto' }, { value: 'builtin', label: 'CLI Debrid engine' }, { value: 'zurg', label: 'Managed Zurg' }, { value: 'external', label: 'Existing external mount' }],
    battery_mode: [{ value: 'auto', label: 'Auto' }, { value: 'embedded', label: 'Embedded' }],
  } },
})
const optionInput = (page, key) => page.locator('dt').filter({ hasText: new RegExp('^\\s*' + key + '\\s*$') })
  .locator('xpath=following-sibling::dd[1]').locator('input')
const snapshot = page => page.evaluate(() => cliDebridOptions.snapshot())
async function open(browser, input) {
  const page = await browser.newPage()
  await page.addInitScript(value => { window.__cliDebridInput = value }, input)
  await page.goto(origin)
  await page.waitForFunction(() => window.cliDebridOptions)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  return page
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': opening CLI Debrid options preserves exact release, prerelease, branch and SHA selections', { timeout: 90000 }, async () => {
    const browser = await type.launch()
    try {
      for (const source of [
        {}, { release_version: 'prerelease' },
        { release_version_enabled: false, branch_enabled: true, branch: 'feature/legacy' },
        { release_version_enabled: false, commit_sha: 'a'.repeat(40) },
      ]) {
        const input = metadata(source)
        const page = await open(browser, { metadata: input })
        try {
          await page.getByRole('heading', { name: 'Configure CLI Debrid Options', exact: true }).waitFor()
          assert.equal(await page.getByText('Use PreRelease Version?', { exact: true }).count(), 0)
          const state = await snapshot(page)
          assert.deepEqual(state.effective, input.service_options.cli_debrid)
          assert.deepEqual(state.edits, {})
          assert.deepEqual(state.writes, [])
          assert.equal(state.payload.core_services[0].name, 'cli_debrid')
        } finally { await page.close() }
      }
      const page = await open(browser, { metadata: metadata() })
      await optionInput(page, 'branch').fill('feature/compatibility')
      await optionInput(page, 'branch_enabled').check()
      assert.equal((await snapshot(page)).effective.release_version_enabled, false)
      await page.getByPlaceholder('Full 40-character commit SHA', { exact: true }).fill('B'.repeat(40))
      let state = await snapshot(page)
      assert.equal(state.effective.commit_sha, 'b'.repeat(40))
      assert.equal(state.effective.branch_enabled, false)
      await optionInput(page, 'release_version_enabled').check()
      state = await snapshot(page)
      assert.equal(state.effective.release_version, 'v5.0.0')
      assert.equal(state.effective.commit_sha, '')
      assert.deepEqual(state.writes, [])
    } finally { await browser.close() }
  })

  test(name + ': CLI Debrid mount and Battery choices follow advertised topology without replacing retained values', { timeout: 90000 }, async () => {
    const browser = await type.launch()
    try {
      const input = metadata({ battery_mode: 'standalone', mount_backend: 'external' })
      const page = await open(browser, { metadata: input, edits: { 'cli_debrid.cli_battery': { port: 5111 }, 'cli_debrid.phalanx_db': { port: 5222 } } })
      const battery = page.getByRole('combobox', { name: 'Download API support', exact: true })
      assert.equal(await battery.inputValue(), 'standalone')
      assert.match(await battery.locator('option:checked').textContent(), /Saved selection: standalone/)
      await battery.selectOption('embedded')
      const mount = page.getByRole('combobox', { name: 'Mount support', exact: true })
      assert.deepEqual(await mount.locator('option').evaluateAll(options => options.map(option => option.value)), ['auto', 'builtin', 'zurg', 'external'])
      await mount.selectOption('builtin')
      const state = await snapshot(page)
      assert.equal(state.effective.mount_backend, 'builtin')
      assert.equal(state.effective.battery_mode, 'embedded')
      assert.deepEqual(state.writes, [], 'Selecting DUMB support cannot rewrite native CLI Debrid settings')
      assert.deepEqual(Object.keys(state.payload.core_services[0].service_options), ['cli_debrid'])
      await page.getByText('They do not change the mount configuration inside CLI Debrid.', { exact: false }).waitFor()
    } finally { await browser.close() }
  })

  test(name + ': old CLI metadata keeps standalone options and never acquires unadvertised CLI Debrid controls', { timeout: 90000 }, async () => {
    const browser = await type.launch()
    try {
      const input = metadata()
      input.dependencies = ['cli_battery']
      delete input.service_options.cli_debrid.mount_backend
      delete input.service_options.cli_debrid.battery_mode
      delete input.service_options.cli_debrid.commit_sha
      delete input.service_option_choices
      const page = await open(browser, { metadata: input, edits: { 'cli_debrid.cli_battery': { port: 5111 }, 'cli_debrid.phalanx_db': { port: 5222 } } })
      assert.equal(await page.getByRole('combobox').count(), 0)
      assert.equal(await page.getByPlaceholder('Full 40-character commit SHA', { exact: true }).count(), 0)
      const state = await snapshot(page)
      assert.equal(state.effective.release_version_enabled, true)
      assert.equal(state.payload.core_services[0].service_options.cli_battery.port, 5111)
      assert.equal('phalanx_db' in state.payload.core_services[0].service_options, false)
      assert.deepEqual(state.writes, [])
      await page.evaluate(next => cliDebridOptions.replaceMetadata(next), { ...input, service_option_choices: metadata().service_option_choices })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
      assert.equal(await page.getByRole('combobox').count(), 0, 'A choices map cannot invent a field absent from service_options')
    } finally { await browser.close() }
  })

  test(name + ': CLI Debrid provider setup can continue natively without forcing or deleting a RealDebrid key', { timeout: 90000 }, async () => {
    const browser = await type.launch()
    const page = await browser.newPage()
    const input = {
      capabilities: { optional_only_onboarding: true },
      coreServices: [{ name: 'cli_debrid', debrid_service: 'RealDebrid', debrid_key: 'retained-fixture-key' }],
      coreCatalog: [{ ...metadata(), debrid_providers: ['RealDebrid'], debrid_provider_optional: true }],
      plan: { actions: [], services: [], checks: [] }, run: null,
    }
    await page.addInitScript(value => { window.__setupWizardInput = value }, input)
    try {
      await page.goto(wizard.origin)
      await page.waitForFunction(() => window.setupWizard)
      await page.evaluate(() => setupWizard.jump('provider:0'))
      await page.getByRole('heading', { name: 'Configure CLI Debrid providers', exact: true }).waitFor()
      const key = page.getByPlaceholder('Enter API key', { exact: true })
      assert.equal(await key.inputValue(), 'retained-fixture-key')
      assert.equal(await key.getAttribute('type'), 'password')
      await page.getByRole('radio', { name: 'Configure providers in CLI Debrid', exact: true }).check()
      assert.equal(await key.count(), 0)
      let payload = (await page.evaluate(() => setupWizard.snapshot())).payload.core_services[0]
      assert.equal('debrid_key' in payload, false)
      assert.equal('debrid_service' in payload, false)
      assert.equal('_providerConfiguration' in payload, false)
      await page.getByRole('button', { name: 'Next', exact: true }).click()
      await page.getByRole('button', { name: 'Back', exact: true }).click()
      await page.getByRole('heading', { name: 'Configure CLI Debrid providers', exact: true }).waitFor()
      assert.equal(await page.getByRole('radio', { name: 'Configure providers in CLI Debrid', exact: true }).isChecked(), true)
      await page.getByRole('radio', { name: 'Use the optional RealDebrid shortcut for Zurg', exact: true }).check()
      assert.equal(await key.inputValue(), 'retained-fixture-key')
      await key.fill('')
      assert.equal(await page.getByRole('button', { name: 'Next', exact: true }).isDisabled(), true)
      await page.getByRole('radio', { name: 'Configure providers in CLI Debrid', exact: true }).check()
      assert.equal(await page.getByRole('button', { name: 'Next', exact: true }).isEnabled(), true)
      payload = (await page.evaluate(() => setupWizard.snapshot())).payload.core_services[0]
      assert.equal('debrid_key' in payload, false)
      assert.equal((await page.evaluate(() => setupWizard.snapshot())).requests.some(request => ['start', 'legacy-start', 'action'].includes(request.method)), false)
      const fresh = await browser.newPage()
      await fresh.addInitScript(value => { window.__setupWizardInput = value }, { ...input, coreServices: [{ name: 'cli_debrid' }] })
      await fresh.goto(wizard.origin)
      await fresh.waitForFunction(() => window.setupWizard)
      await fresh.evaluate(() => setupWizard.jump('provider:0'))
      await fresh.getByRole('heading', { name: 'Configure CLI Debrid providers', exact: true }).waitFor()
      assert.equal(await fresh.getByRole('button', { name: 'Next', exact: true }).isDisabled(), true)
      assert.equal(await fresh.getByPlaceholder('Enter API key', { exact: true }).count(), 0)
      await fresh.getByRole('radio', { name: 'Configure providers in CLI Debrid', exact: true }).check()
      await fresh.getByRole('button', { name: 'Next', exact: true }).click()
      const freshState = await fresh.evaluate(() => setupWizard.snapshot())
      assert.equal(freshState.step.id, 'companions')
      assert.equal('debrid_key' in freshState.payload.core_services[0], false)
    } finally { await browser.close() }
  })

  test(name + ': older CLI provider metadata still requires its selected provider and unchanged key', { timeout: 90000 }, async () => {
    const browser = await type.launch()
    const page = await browser.newPage()
    await page.addInitScript(() => {
      window.__setupWizardInput = {
        capabilities: { optional_only_onboarding: true }, coreServices: [{ name: 'cli_debrid' }],
        coreCatalog: [{ key: 'cli_debrid', name: 'CLI Debrid', debrid_providers: ['RealDebrid'], debrid_provider_optional: 'true', dependencies: [], service_options: { cli_debrid: {} } }],
        plan: { actions: [], services: [], checks: [] }, run: null,
      }
    })
    try {
      await page.goto(wizard.origin)
      await page.waitForFunction(() => window.setupWizard)
      await page.evaluate(() => setupWizard.jump('provider:0'))
      await page.getByRole('heading', { name: 'Configure CLI Debrid Debrid Service', exact: true }).waitFor()
      assert.equal(await page.getByRole('radio', { name: 'Configure providers in CLI Debrid', exact: true }).count(), 0)
      const next = page.getByRole('button', { name: 'Next', exact: true })
      assert.equal(await next.isDisabled(), true)
      await page.getByRole('radio', { name: 'RealDebrid', exact: true }).check()
      await page.getByPlaceholder('Enter API key', { exact: true }).fill('raw-provider-key')
      assert.equal(await next.isEnabled(), true)
      const payload = (await page.evaluate(() => setupWizard.snapshot())).payload.core_services[0]
      assert.equal(payload.debrid_service, 'RealDebrid')
      assert.equal(payload.debrid_key, 'raw-provider-key')
    } finally { await browser.close() }
  })
}
