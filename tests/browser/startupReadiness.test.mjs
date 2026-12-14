import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { before, after, test } from 'node:test'
import { chromium, firefox } from 'playwright'
import { compileStyle, parse } from 'vue/compiler-sfc'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'
import { createSetupRecoveryFixture } from '../support/setupRecoveryFixture.mjs'

const names = ['AIOStreams', 'PostgreSQL', 'Zilean', 'DUMB API', 'DUMB Frontend']
const startup = (ready = true, extra = {}) => ({
  phase: 'degraded', terminal: true, started_at: 1000, completed_at: 1010,
  expected_services: names,
  services: Object.fromEntries(names.map(name => [name, { state: ready || name !== 'AIOStreams' ? 'ready' : 'failed', reason: 'Current application health probe has not passed.' }])),
  failures: { AIOStreams: 'The configured service failed to start; review its startup logs before retrying.' },
  ...extra,
})
const entry = `
import { createApp, h, reactive } from 'vue'
import Banner from '~/components/StartupStatusBanner.vue'
Banner.__scopeId = 'data-v-startup-fixture'
const state = reactive({ status: window.__startupInput, error: '', refreshes: 0 })
window.startupFixture = { update(value) { Object.assign(state, value) }, snapshot() { return JSON.parse(JSON.stringify(state)) } }
createApp({ setup: () => () => h(Banner, { status: state.status, error: state.error, onRefresh: () => { state.refreshes++ } }) }).mount('#app')
`
let component
before(async () => {
  const bundle = await buildVueComponentHarness(entry)
  const source = await readFile(new URL('../../components/StartupStatusBanner.vue', import.meta.url), 'utf8')
  const { descriptor } = parse(source)
  let css = descriptor.styles.map(style => compileStyle({ source: style.content, id: 'data-v-startup-fixture', scoped: style.scoped }).code).join('\n')
  if (process.env.DUMB_STARTUP_SCREENSHOT_DIR) {
    // A visual review uses the existing packaged utility CSS plus the exact
    // current component styles; ordinary CI does not require a prior build.
    const directory = new URL('../../.output/public/_nuxt/', import.meta.url)
    for (const name of (await readdir(directory)).filter(name => name.endsWith('.css'))) css += '\n' + await readFile(new URL(name, directory), 'utf8')
  }
  const server = http.createServer((request, response) => {
    if (request.url === '/fixture.js') {
      response.setHeader('content-type', 'text/javascript')
      response.end(bundle)
    } else if (request.url === '/fixture.css') {
      response.setHeader('content-type', 'text/css')
      response.end(css)
    } else {
      response.setHeader('content-type', 'text/html')
      response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="app"></div><script type="module" src="/fixture.js"></script></body></html>')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  component = {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) },
  }
})
after(async () => { await component?.close() })

const open = async (type, origin, input) => {
  const browser = await type.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 850 } })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
    await page.addInitScript(value => {
      window.__startupInput = value
      window.__startupVisibility = 'visible'
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__startupVisibility })
    }, input)
    await page.goto(origin)
    await page.locator('[data-startup-status]').waitFor()
    return { browser, page, errors }
  } catch (error) { await browser.close(); throw error }
}
const update = (page, value) => page.evaluate(next => window.startupFixture.update(next), value)
const capture = async (page, browser, scene) => {
  const directory = process.env.DUMB_STARTUP_SCREENSHOT_DIR
  if (directory) await mkdir(directory, { recursive: true })
  for (const mode of ['light', 'dark']) {
    await page.setViewportSize({ width: 430, height: 850 })
    await page.emulateMedia({ colorScheme: mode })
    await page.evaluate(dark => document.documentElement.classList.toggle('dark', dark), mode === 'dark')
    const colors = await page.locator('[data-startup-status]').evaluate(element => ({ background: getComputedStyle(element).backgroundColor, color: getComputedStyle(element).color }))
    const expected = mode === 'light'
      ? scene === 'recovered'
        ? { background: 'rgb(239, 246, 255)', color: 'rgb(23, 37, 84)' }
        : { background: 'rgb(255, 241, 242)', color: 'rgb(76, 5, 25)' }
      : scene !== 'recovered'
        ? { background: 'rgb(76, 5, 25)', color: 'rgb(255, 228, 230)' } : null
    if (expected) assert.deepEqual(colors, expected, `${mode} ${scene} must use the component's real foreground and background colors`)
    if (directory) await page.locator('[data-startup-status]').screenshot({ path: join(directory, `${browser}-${scene}-${mode}-430.png`) })
  }
  await page.setViewportSize({ width: 1100, height: 850 })
  await page.emulateMedia({ colorScheme: null })
  await page.evaluate(() => document.documentElement.classList.remove('dark'))
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': recovered startup preserves failure history without a current degraded warning', { timeout: 30000 }, async () => {
    const { browser, page, errors } = await open(type, component.origin, startup())
    try {
      const banner = page.locator('[data-startup-status]')
      await banner.getByRole('heading', { name: 'Services recovered after startup', exact: true }).waitFor()
      assert.match(await banner.innerText(), /All 5 expected services now report ready/)
      assert.match(await banner.innerText(), /Earlier startup failures \(history\):/)
      assert.match(await banner.innerText(), /AIOStreams.*configured service failed to start/s)
      assert.doesNotMatch(await banner.innerText(), /missed.*readiness deadline/i)
      assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), false)
      assert.deepEqual((await page.evaluate(() => startupFixture.snapshot())).status.failures, startup().failures)
      await capture(page, name, 'recovered')

      await update(page, { error: 'Could not refresh startup readiness.' })
      await banner.getByRole('alert').waitFor()
      assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), true)
      assert.match(await banner.innerText(), /last received startup result/i)
      await banner.getByRole('button', { name: 'Retry startup status' }).click()
      assert.equal((await page.evaluate(() => startupFixture.snapshot())).refreshes, 1)

      await update(page, { error: '', status: startup(false) })
      await banner.getByText('Startup failures:', { exact: true }).waitFor()
      assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), true)
      assert.match(await banner.innerText(), /4 of 5 expected services report ready/)
      assert.doesNotMatch(await banner.innerText(), /Services recovered after startup/)
      await capture(page, name, 'unresolved')
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': genuine recovery holds and unverified startup state never become recovered', { timeout: 30000 }, async () => {
    const { browser, page, errors } = await open(type, component.origin, startup(true, { phase: 'recovery_required' }))
    try {
      const banner = page.locator('[data-startup-status]')
      await banner.getByRole('heading', { name: 'Installation recovery requires attention' }).waitFor()
      assert.match(await banner.innerText(), /Recovery details:/)
      assert.match(await banner.innerText(), /Normal services and background workers are paused/)
      assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), true)
      await capture(page, name, 'recovery-required')

      await update(page, { status: startup(true, { phase: 'recovery_required', maintenance_kind: 'infinidysk_prepared', failures: {} }) })
      await banner.getByRole('heading', { name: 'InfiniDysk migration maintenance' }).waitFor()
      assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), false)
      assert.doesNotMatch(await banner.innerText(), /Services recovered after startup/)

      for (const unverified of [startup(true, { expected_services: [], services: {} }), startup(true, { services: {} }), startup(true, { terminal: false })]) {
        await update(page, { status: unverified })
        await page.waitForFunction(() => !document.querySelector('[data-startup-status] h2').textContent.includes('Services recovered after startup'))
        assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), true)
      }
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': actual app keeps degraded startup current and pauses hidden-page polling', { timeout: 45000 }, async () => {
    const fixture = await createSetupRecoveryFixture()
    fixture.reset({ startup: startup(false) })
    let browser
    let release
    try {
      const opened = await open(type, fixture.origin)
      browser = opened.browser
      const { page, errors } = opened
      const banner = page.locator('[data-startup-status]')
      await banner.getByText('Startup failures:', { exact: true }).waitFor()
      const reads = () => fixture.requests.filter(path => path === '/api/process/startup-status').length
      const initial = reads()
      fixture.state.startup = startup()
      await banner.getByRole('heading', { name: 'Services recovered after startup' }).waitFor({ timeout: 12000 })
      assert.ok(reads() > initial, 'A terminal degraded boot must continue being polled')
      assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), false)

      await page.evaluate(() => {
        window.__startupVisibility = 'hidden'
        document.dispatchEvent(new Event('visibilitychange'))
      })
      const hiddenReads = reads()
      await page.waitForTimeout(5500)
      assert.equal(reads(), hiddenReads, 'Hidden tabs must not keep polling startup state')
      fixture.state.startup = startup(false)
      await page.evaluate(() => {
        window.__startupVisibility = 'visible'
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await banner.getByText('Startup failures:', { exact: true }).waitFor()
      assert.ok(reads() > hiddenReads, 'Returning to the page must refresh current readiness')
      assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), true)

      let heldRequests = 0
      const hold = async route => {
        heldRequests++
        await new Promise(resolve => { release = resolve })
        await route.continue()
      }
      await page.route('**/api/process/startup-status', hold)
      const started = page.waitForRequest(request => new URL(request.url()).pathname === '/api/process/startup-status')
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await started
      await page.waitForTimeout(5500)
      assert.equal(heldRequests, 1, 'The five-second cadence must not overlap a pending startup request')
      const completed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/process/startup-status')
      release()
      await completed
      await page.unroute('**/api/process/startup-status', hold)
      assert.deepEqual(errors, [])
    } finally { release?.(); await browser?.close(); await fixture.close() }
  })
}
