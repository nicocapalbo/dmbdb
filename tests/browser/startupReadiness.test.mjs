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
createApp({ setup: () => () => h(Banner, { status: state.status, error: state.error, canRecheck: state.canRecheck, canDismiss: state.canDismiss, onRefresh: () => { state.refreshes++ } }) }).mount('#app')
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


async function installStartupProofClockProbe(page) {
  await page.addInitScript(() => {
    const nativeSetInterval = window.setInterval.bind(window)
    const probe = window.__startupProofClockProbe = { registered: 0, holdBefore: 0, hold: false, pending: [], mounts: [], lastTickAt: null }
    window.setInterval = (callback, period, ...args) => {
      // Pause clocks already present after healthy startup, including App.
      // Any newly mounted Banner receives a later ID and keeps its native clock.
      if (period !== 1000) return nativeSetInterval(callback, period, ...args)
      const registered = ++probe.registered
      return nativeSetInterval(() => {
        const run = () => { probe.lastTickAt = Date.now(); callback(...args) }
        if (probe.hold && registered <= probe.holdBefore) probe.pending.push(run)
        else run()
      }, period)
    }
    probe.resume = () => { probe.hold = false; for (const run of probe.pending.splice(0)) run() }
    let previous = null
    new MutationObserver(() => {
      const banner = document.querySelector('[data-startup-status]')
      if (probe.hold && banner && banner !== previous) probe.mounts.push({ heading: banner.querySelector('h2')?.textContent, error: banner.classList.contains('startup-status-error'), at: Date.now(), lastTickAt: probe.lastTickAt })
      previous = banner
    }).observe(document, { subtree: true, childList: true })
  })
}
const startupStatusRead = response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/process/startup-status'
async function verifyStartupPollsWithoutClockFlash(page) {
  await page.evaluate(() => { const probe = window.__startupProofClockProbe; if (!probe?.registered) throw new Error('App freshness timers were not observed'); probe.mounts = []; probe.holdBefore = probe.registered; probe.hold = true })
  for (let cycle = 0; cycle < 2; cycle++) {
    const response = await page.waitForResponse(startupStatusRead, { timeout: 15000 })
    assert.equal(response.status(), 200)
    await response.finished()
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const observed = await page.evaluate(() => ({ mounts: window.__startupProofClockProbe.mounts, queued: window.__startupProofClockProbe.pending.length }))
    assert.ok(observed.queued > 0, 'The real five-second poll must run while only the App freshness ticks are late')
    assert.deepEqual(observed.mounts, [], 'A fresh healthy or dismissed-history GET must never mount even a transient startup banner')
    assert.equal(await page.locator('[data-startup-status]').count(), 0)
  }
  await page.evaluate(() => window.__startupProofClockProbe.resume())
}
async function releaseStartupProofClockProbe(page) {
  if (page && !page.isClosed()) await page.evaluate(() => window.__startupProofClockProbe?.resume()).catch(() => {})
}

const open = async (type, origin, input, { expectBanner = true, lateProofClock = false } = {}) => {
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
    if (lateProofClock) await installStartupProofClockProbe(page)
    const readyRead = expectBanner ? null : page.waitForResponse(response => new URL(response.url()).pathname === '/api/process/startup-status')
    await page.goto(origin)
    if (readyRead) await readyRead
    if (expectBanner) await page.locator('[data-startup-status]').waitFor()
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
      ? scene.startsWith('recovered')
        ? { background: 'rgb(239, 246, 255)', color: 'rgb(23, 37, 84)' }
        : { background: 'rgb(255, 241, 242)', color: 'rgb(76, 5, 25)' }
      : !scene.startsWith('recovered')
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

const controlledStartup = (extra = {}) => startup(true, {
  startup_id: 'a'.repeat(64), startup_history_subject: 'b'.repeat(64), startup_history_dismissible: true,
  current_readiness: { protocol: 1, state: 'ready', fresh: true, checked_at: Date.now() / 1000 },
  recheck: { id: null, state: 'idle', started_at: null, completed_at: null, error: null }, ...extra,
})
for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': recovered dismissal persists on the server in fresh browser storage, restores, and never hides new or active failures', { timeout: 45000 }, async () => {
    const fixture = await createSetupRecoveryFixture()
    fixture.reset({ startupControls: true, startup: controlledStartup() })
    let browser
    try {
      const first = await open(type, fixture.origin); browser = first.browser
      const banner = first.page.locator('[data-startup-status]')
      await banner.getByRole('button', { name: 'Dismiss recovered notice' }).waitFor()
      await banner.getByRole('button', { name: 'Dismiss recovered notice' }).click()
      await banner.waitFor({ state: 'hidden' })
      assert.equal(fixture.state.historyRecords[0].kind, 'startup_history')
      assert.equal(fixture.state.historyRecords[0].dismissed, true)
      assert.equal(await banner.getByText('Earlier startup failures (history):', { exact: true }).count(), 0)
      const fresh = await browser.newPage()
      await fresh.goto(fixture.origin + '/?notice-settings=1')
      const freshBanner = fresh.locator('[data-startup-status]')
      await fresh.getByRole('button', { name: 'Show recovered startup history again', exact: true }).waitFor()
      await freshBanner.waitFor({ state: 'hidden' })
      assert.equal(await fresh.evaluate(() => Object.keys(localStorage).some(key => /startup/i.test(key))), false)
      await fresh.getByRole('button', { name: 'Show recovered startup history again', exact: true }).click()
      await freshBanner.getByText('Earlier startup failures (history):', { exact: true }).waitFor()
      assert.equal(fixture.state.historyRecords[0].dismissed, false)
      await freshBanner.getByRole('button', { name: 'Dismiss recovered notice' }).click()
      await fresh.getByRole('button', { name: 'Show recovered startup history again', exact: true }).click()
      await freshBanner.getByText('Earlier startup failures (history):', { exact: true }).waitFor()
      await freshBanner.getByRole('button', { name: 'Dismiss recovered notice' }).click()
      await freshBanner.waitFor({ state: 'hidden' })
      fixture.state.startup = controlledStartup({ startup_history_subject: 'c'.repeat(64) })
      await fresh.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await freshBanner.getByText('Earlier startup failures (history):', { exact: true }).waitFor()
      fixture.state.startup = controlledStartup({ ...startup(false), startup_history_dismissible: false, current_readiness: { protocol: 1, state: 'degraded', fresh: true } })
      await fresh.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await freshBanner.getByText('Startup failures:', { exact: true }).waitFor()
      assert.equal(await freshBanner.getByRole('button', { name: 'Dismiss recovered notice' }).count(), 0)
      assert.equal(await freshBanner.evaluate(element => element.classList.contains('startup-status-error')), true)
      assert.equal(fixture.calls.some(call => call.method !== 'GET' && call.path !== '/api/preferences/startup-history'), false)
      assert.deepEqual(first.errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })
  test(name + ': readiness recheck gives running and completion feedback without service operations, and failed saves/checks remain visible', { timeout: 45000 }, async () => {
    const fixture = await createSetupRecoveryFixture()
    fixture.reset({ startupControls: true, startup: controlledStartup() })
    let browser
    try {
      const opened = await open(type, fixture.origin); browser = opened.browser
      const { page, errors } = opened
      const banner = page.locator('[data-startup-status]')
      fixture.state.historyWriteStatus = 503
      await banner.getByRole('button', { name: 'Dismiss recovered notice' }).click()
      await banner.getByRole('alert').waitFor()
      assert.match(await banner.innerText(), /could not be confirmed/)
      assert.equal(await banner.getByText('Earlier startup failures (history):', { exact: true }).isVisible(), true)
      assert.equal(fixture.state.historyRecords.length, 0)
      fixture.state.historyWriteStatus = 200
      await banner.getByRole('button', { name: 'Retry startup history sync' }).click()
      await banner.getByRole('button', { name: 'Retry startup history sync' }).waitFor({ state: 'hidden' })
      await banner.getByRole('button', { name: 'Dismiss recovered notice' }).click()
      await banner.waitFor({ state: 'hidden' })
      const check = page.locator('[data-startup-recheck]')
      const accepted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/process/startup-status/recheck')
      await check.click()
      await accepted
      await banner.getByText('Checking current service readiness… No services are started or restarted.', { exact: true }).waitFor()
      assert.equal(await check.isDisabled(), true)
      await banner.getByText('Earlier startup failures (history):', { exact: true }).waitFor()
      assert.equal(fixture.calls.filter(call => call.path.endsWith('/recheck')).length, 1)
      assert.deepEqual(fixture.calls.find(call => call.path.endsWith('/recheck')).payload, { expected_startup_id: 'a'.repeat(64) })
      fixture.state.startup = controlledStartup({ recheck: { id: 'check_A', state: 'complete', started_at: 100, completed_at: 101, error: null } })
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await banner.waitFor({ state: 'hidden' })
      assert.equal(await check.isDisabled(), false)
      await banner.waitFor({ state: 'hidden' })
      assert.deepEqual(fixture.state.startup.failures, startup().failures)
      fixture.state.recheckStatus = 409
      await check.click()
      await banner.getByRole('alert').waitFor()
      assert.match(await banner.innerText(), /HTTP 409.*startup-status[/]recheck/)
      assert.equal(await banner.getByRole('button', { name: 'Dismiss recovered notice' }).count(), 0)
      assert.equal(fixture.calls.some(call => call.method !== 'GET' && !['/api/preferences/startup-history', '/api/process/startup-status/recheck'].includes(call.path)), false)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })
  test(name + ': unsupported backends expose no new operations, while account changes discard a held startup result', { timeout: 45000 }, async () => {
    const fixture = await createSetupRecoveryFixture()
    fixture.reset({ startup: startup() })
    let browser, release
    try {
      const opened = await open(type, fixture.origin); browser = opened.browser
      const { page, errors } = opened
      const banner = page.locator('[data-startup-status]')
      assert.equal(await banner.getByRole('button', { name: 'Recheck readiness', exact: true }).count(), 0)
      assert.equal(await banner.getByRole('button', { name: 'Dismiss recovered notice' }).count(), 0)
      assert.equal(fixture.requests.includes('/api/preferences/startup-history'), false)
      assert.equal(await page.locator('[data-startup-recheck]').count(), 0, 'Unsupported backends have no toolbar recheck')
      let holding = true
      await page.route('**/api/process/startup-status', async route => {
        if (holding) {
          holding = false
          const old = structuredClone(fixture.state.startup)
          await new Promise(resolve => { release = resolve })
          await route.fulfill({ json: old }).catch(() => {})
        } else await route.continue()
      })
      const started = page.waitForRequest(request => new URL(request.url()).pathname === '/api/process/startup-status')
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await started
      fixture.state.startupControls = true
      fixture.state.startup = controlledStartup({ failures: { AIOStreams: 'New account current startup history.' } })
      await page.evaluate(() => setupRecovery.auth({ isAuthEnabled: true, isAuthenticated: true, authMode: 'local', user: { username: 'new_operator' } }))
      await banner.getByText('New account current startup history.', { exact: false }).waitFor()
      release()
      await page.waitForTimeout(150)
      assert.match(await banner.innerText(), /New account current startup history/)
      assert.doesNotMatch(await banner.innerText(), /configured service failed to start/)
      await page.evaluate(() => setupRecovery.auth({ isAuthenticated: false, user: null }))
      await banner.waitFor({ state: 'hidden' })
      assert.equal(await page.locator('[data-startup-recheck]').count(), 0, 'Signing out hides the shared action immediately')
      assert.deepEqual(errors, [])
    } finally { release?.(); await browser?.close(); await fixture.close() }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': actual scoped startup controls remain legible in both mobile themes', { timeout: 30000 }, async () => {
    const { browser, page } = await open(type, component.origin, controlledStartup())
    try {
      await update(page, { canRecheck: true, canDismiss: true })
      await page.getByRole('button', { name: 'Dismiss recovered notice' }).waitFor()
      await capture(page, name, 'recovered-controls')
      assert.equal(await page.locator('html').evaluate(element => getComputedStyle(element).backgroundColor), 'rgba(0, 0, 0, 0)', 'Scoped ancestor rules must not color html')
    } finally { await browser.close() }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': a new-protocol ready boot keeps polling and surfaces a later application readiness failure', { timeout: 30000 }, async () => {
    const fixture = await createSetupRecoveryFixture()
    fixture.reset({ startupControls: true, startup: controlledStartup({ phase: 'ready', failures: {}, startup_history_dismissible: false }) })
    let browser
    try {
      const opened = await open(type, fixture.origin, undefined, { expectBanner: false }); browser = opened.browser
      const banner = opened.page.locator('[data-startup-status]')
      await opened.page.locator('[data-startup-recheck]').waitFor()
      assert.equal(await banner.count(), 0, 'A clean successful startup must not leave a banner')
      const before = fixture.requests.filter(path => path === '/api/process/startup-status').length
      fixture.state.startup = controlledStartup({ ...startup(false), phase: 'ready', failures: {}, startup_history_dismissible: false,
        current_readiness: { protocol: 1, fresh: true, checked_at: Date.now() / 1000, state: 'degraded' } })
      await banner.getByRole('heading', { name: 'Current service readiness needs attention' }).waitFor()
      assert.ok(fixture.requests.filter(path => path === '/api/process/startup-status').length > before)
      assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), true)
      assert.match(await banner.innerText(), /Current application health probe has not passed/)
      assert.equal(await banner.getByRole('button', { name: 'Dismiss recovered notice' }).count(), 0)
      assert.deepEqual(opened.errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })
  test(name + ': a dismissed proof expires locally during a held GET and cannot stay hidden until refresh completes', { timeout: 30000 }, async () => {
    const fixture = await createSetupRecoveryFixture()
    fixture.reset({ startupControls: true, startup: controlledStartup() })
    let browser, release
    try {
      const opened = await open(type, fixture.origin); browser = opened.browser
      const { page, errors } = opened
      const banner = page.locator('[data-startup-status]')
      await banner.getByRole('button', { name: 'Dismiss recovered notice' }).click()
      await banner.waitFor({ state: 'hidden' })
      fixture.state.startup = controlledStartup({ current_readiness: { protocol: 1, state: 'ready', fresh: true, checked_at: Date.now() / 1000 - 27 } })
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await page.waitForTimeout(250)
      let held = 0
      await page.route('**/api/process/startup-status', async route => {
        held++
        await new Promise(resolve => { release = resolve })
        await route.continue().catch(() => {})
      })
      const started = page.waitForRequest(request => new URL(request.url()).pathname === '/api/process/startup-status')
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await started
      await banner.getByRole('heading', { name: 'Startup completed with degraded services', exact: true }).waitFor()
      assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), true)
      assert.equal(await banner.getByRole('button', { name: 'Dismiss recovered notice' }).count(), 0)
      assert.match(await banner.innerText(), /Current readiness has not been verified/)
      assert.equal(held, 1)
      fixture.state.startup = controlledStartup()
      release()
      await banner.waitFor({ state: 'hidden' })
      assert.deepEqual(errors, [])
    } finally { release?.(); await browser?.close(); await fixture.close() }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': startup clears automatically and the hidden-banner toolbar recheck only displays active work or errors', { timeout: 45000 }, async () => {
    const fixture = await createSetupRecoveryFixture()
    const ready = extra => controlledStartup({ phase: 'ready', failures: {}, startup_history_dismissible: false, ...extra })
    fixture.reset({ startupControls: true, startup: ready({ phase: 'stabilizing', terminal: false }) })
    let browser
    try {
      const opened = await open(type, fixture.origin); browser = opened.browser
      const { page, errors } = opened
      const banner = page.locator('[data-startup-status]')
      await banner.getByRole('heading', { name: 'Waiting for service readiness', exact: true }).waitFor()
      fixture.state.startup = ready()
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await banner.waitFor({ state: 'hidden' })
      const toolbar = page.locator('[data-startup-recheck]')
      await toolbar.waitFor()
      assert.equal(await page.getByRole('button', { name: 'Recheck readiness', exact: true }).count(), 1)
      const accepted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/process/startup-status/recheck')
      await toolbar.click()
      await accepted
      await banner.getByText('Checking current service readiness… No services are started or restarted.', { exact: true }).waitFor()
      assert.equal(await toolbar.isDisabled(), true)
      fixture.state.startup = ready({ recheck: { id: 'check_A', state: 'complete', started_at: 100, completed_at: 101, error: null } })
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await banner.waitFor({ state: 'hidden' })
      assert.equal(await toolbar.isEnabled(), true)
      assert.equal(await page.getByRole('heading', { name: 'Services ready', exact: true }).count(), 0)
      assert.equal(fixture.calls.filter(call => call.path.endsWith('/recheck')).length, 1)
      fixture.state.recheckStatus = 409
      await toolbar.click()
      await banner.getByRole('alert').waitFor()
      assert.match(await banner.innerText(), /HTTP 409/)
      assert.equal(await banner.getByRole('button', { name: 'Dismiss recovered notice' }).count(), 0)
      fixture.state.recheckStatus = 200
      fixture.state.startup = ready()
      await banner.getByRole('button', { name: 'Retry startup status', exact: true }).click()
      await banner.waitFor({ state: 'hidden' })
      fixture.state.startupReadStatus = 503
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await banner.getByRole('alert').waitFor()
      assert.match(await banner.innerText(), /HTTP 503/)
      fixture.state.startupReadStatus = 200
      fixture.state.startup = ready({ recheck: { state: 'error', error: 'A readiness check failed.' } })
      await banner.getByRole('button', { name: 'Retry startup status', exact: true }).click()
      await banner.getByText('The readiness check could not be completed. Review DUMB logs, then retry.', { exact: true }).waitFor()
      fixture.state.startup = ready({ phase: 'recovery_required', failures: { 'Installation recovery': 'Resolve recovery before normal startup.' } })
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await banner.getByRole('heading', { name: 'Installation recovery requires attention' }).waitFor()
      assert.equal(fixture.calls.some(call => call.method !== 'GET' && call.path !== '/api/process/startup-status/recheck'), false)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': background readiness reads leave the action enabled and an explicit click queues exactly one check', { timeout: 45000 }, async () => {
    const fixture = await createSetupRecoveryFixture()
    const ready = extra => controlledStartup({ phase: 'ready', failures: {}, startup_history_dismissible: false, ...extra })
    fixture.reset({ startupControls: true, startup: ready() })
    let browser, release
    try {
      const opened = await open(type, fixture.origin, null, { expectBanner: false }); browser = opened.browser
      const { page, errors } = opened
      const action = page.locator('[data-startup-recheck]')
      await action.waitFor()
      let hold = true
      await page.route('**/api/process/startup-status', async route => {
        if (hold) { hold = false; await new Promise(resolve => { release = resolve }) }
        await route.continue().catch(() => {})
      })
      const polling = page.waitForRequest(request => new URL(request.url()).pathname === '/api/process/startup-status')
      await polling // Exercise the real five-second timer, not a simulated click.
      assert.equal(await action.isEnabled(), true)
      assert.equal(await action.getByText('Recheck readiness', { exact: true }).count(), 1)
      assert.equal(fixture.calls.filter(call => call.path.endsWith('/recheck')).length, 0)
      await action.click()
      await action.getByText('Readiness check queued…', { exact: true }).waitFor()
      assert.equal(await action.isDisabled(), true)
      await action.dispatchEvent('click')
      assert.equal(fixture.calls.filter(call => call.path.endsWith('/recheck')).length, 0, 'A queued click must wait for its in-flight GET')
      const accepted = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/startup-status/recheck'))
      release(); release = null
      await accepted
      await page.locator('[data-startup-status]').getByText('Checking current service readiness… No services are started or restarted.', { exact: true }).waitFor()
      const checks = fixture.calls.filter(call => call.path.endsWith('/recheck'))
      assert.equal(checks.length, 1)
      assert.deepEqual(checks[0].payload, { expected_startup_id: 'a'.repeat(64) })
      fixture.state.startup = ready({ recheck: { id: 'check_A', state: 'complete' } })
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await action.getByText('Recheck readiness', { exact: true }).waitFor()
      assert.equal(await action.isEnabled(), true)
      assert.equal(fixture.calls.some(call => call.method !== 'GET' && !call.path.endsWith('/recheck')), false)
      assert.deepEqual(errors, [])
    } finally { release?.(); await browser?.close(); await fixture.close() }
  })

  test(name + ': queued readiness intent is discarded on account change instead of leaking a POST', { timeout: 30000 }, async () => {
    const fixture = await createSetupRecoveryFixture()
    const ready = () => controlledStartup({ phase: 'ready', failures: {}, startup_history_dismissible: false })
    fixture.reset({ startupControls: true, startup: ready() })
    let browser, release
    try {
      const opened = await open(type, fixture.origin, null, { expectBanner: false }); browser = opened.browser
      const { page, errors } = opened
      const action = page.locator('[data-startup-recheck]')
      await action.waitFor()
      let hold = true
      await page.route('**/api/process/startup-status', async route => {
        if (hold) { hold = false; await new Promise(resolve => { release = resolve }) }
        await route.continue().catch(() => {})
      })
      const polling = page.waitForRequest(request => new URL(request.url()).pathname === '/api/process/startup-status')
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await polling
      await action.click()
      await action.getByText('Readiness check queued…', { exact: true }).waitFor()
      const nextRead = page.waitForResponse(response => new URL(response.url()).pathname === '/api/process/startup-status')
      await page.evaluate(() => setupRecovery.auth({ isAuthEnabled: true, isAuthenticated: true, authMode: 'local', user: { username: 'different_operator' } }))
      await nextRead
      release(); release = null
      await action.getByText('Recheck readiness', { exact: true }).waitFor()
      assert.equal(fixture.calls.filter(call => call.path.endsWith('/recheck')).length, 0)
      assert.equal(await action.isEnabled(), true)
      assert.deepEqual(errors, [])
    } finally { release?.(); await browser?.close(); await fixture.close() }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': queued readiness joins an observed check and still submits after a failed background read', { timeout: 30000 }, async () => {
    const fixture = await createSetupRecoveryFixture()
    const ready = extra => controlledStartup({ phase: 'ready', failures: {}, startup_history_dismissible: false, ...extra })
    fixture.reset({ startupControls: true, startup: ready() })
    let browser, release
    try {
      const opened = await open(type, fixture.origin, null, { expectBanner: false }); browser = opened.browser
      const { page, errors } = opened
      const action = page.locator('[data-startup-recheck]')
      await action.waitFor()
      for (const outcome of ['already-running', 'read-failed']) {
        let hold = true
        const handler = async route => {
          if (hold) {
            hold = false
            await new Promise(resolve => { release = resolve })
            if (outcome === 'read-failed') return route.fulfill({ status: 503, json: { detail: 'The background readiness refresh failed.' } })
          }
          await route.continue().catch(() => {})
        }
        await page.route('**/api/process/startup-status', handler)
        const polling = page.waitForRequest(request => new URL(request.url()).pathname === '/api/process/startup-status')
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
        await polling
        await action.click()
        await action.getByText('Readiness check queued…', { exact: true }).waitFor()
        if (outcome === 'already-running') fixture.state.startup = ready({ recheck: { id: 'other_operator_check', state: 'running' } })
        const accepted = outcome === 'read-failed' ? page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/startup-status/recheck')) : null
        release(); release = null
        if (accepted) await accepted
        await action.getByText('Checking readiness…', { exact: true }).waitFor()
        assert.equal(fixture.calls.filter(call => call.path.endsWith('/recheck')).length, outcome === 'read-failed' ? 1 : 0)
        await page.unroute('**/api/process/startup-status', handler)
        fixture.state.startup = ready({ recheck: { id: 'finished_check', state: 'complete' } })
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
        await action.getByText('Recheck readiness', { exact: true }).waitFor()
      }
      assert.deepEqual(errors, [])
    } finally { release?.(); await browser?.close(); await fixture.close() }
  })
}


for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': healthy and dismissed startup results never flash during delayed App freshness ticks', { timeout: 90000 }, async () => {
    for (const dismissed of [false, true]) {
      const fixture = await createSetupRecoveryFixture(); let browser, page, mode = 'ready'
      const status = () => {
        const checked_at = (Date.now() + 200) / 1000
        const current_readiness = { protocol: 1, state: 'ready', fresh: true, checked_at }
        const value = controlledStartup({ phase: dismissed ? 'degraded' : 'ready', failures: dismissed ? startup().failures : {}, startup_history_dismissible: dismissed, current_readiness })
        if (mode === 'degraded') return { ...value, phase: 'degraded', startup_history_dismissible: false, services: startup(false).services, current_readiness: { ...current_readiness, state: 'degraded' } }
        if (mode === 'new-boot') return { ...value, phase: 'initializing', terminal: false, startup_id: 'c'.repeat(64), failures: {}, startup_history_dismissible: false, current_readiness: { protocol: 1, state: 'starting', fresh: false, checked_at: null } }
        if (mode === 'stale') return { ...value, current_readiness: { ...current_readiness, fresh: false, checked_at: Date.now() / 1000 - 31 } }
        if (mode === 'recovery') return { ...value, phase: 'recovery_required', failures: { 'Installation recovery': 'Retained recovery must be completed.' }, startup_history_dismissible: false }
        return value
      }
      fixture.reset({ startupControls: true })
      Object.defineProperty(fixture.state, 'startup', { configurable: true, enumerable: true, get: status })
      if (dismissed) fixture.state.historyRecords = [{ kind: 'startup_history', subject: 'b'.repeat(64), dismissed: true, snoozed_until: 0, seen_at: 0, updated_at: 100 }]
      try {
        const opened = await open(type, fixture.origin, null, { expectBanner: false, lateProofClock: true }); browser = opened.browser; page = opened.page
        const banner = page.locator('[data-startup-status]')
        await page.locator('[data-startup-recheck]').waitFor()
        if (dismissed) await page.waitForFunction(() => { const root = document.querySelector('#__nuxt') || document.querySelector('#app'); const state = root?.__vue_app__?.config.globalProperties.$pinia?.state.value.startupHistoryPreferences; return state?.loaded && state.snapshot?.records.some(record => record.kind === 'startup_history' && record.dismissed) })
        await banner.waitFor({ state: 'hidden' })
        const before = fixture.calls.filter(call => call.path === '/api/process/startup-status').length
        await verifyStartupPollsWithoutClockFlash(page)
        assert.ok(fixture.calls.filter(call => call.path === '/api/process/startup-status').length >= before + 2)
        if (!dismissed) {
          for (const [next, heading] of [['degraded', 'Startup completed with degraded services'], ['new-boot', 'Initializing DUMB'], ['stale', 'Current service readiness needs attention'], ['recovery', 'Installation recovery requires attention']]) {
            mode = next
            const observed = page.waitForResponse(startupStatusRead)
            await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await observed
            await banner.getByRole('heading', { name: heading, exact: true }).waitFor()
            assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), next !== 'new-boot')
            if (next !== 'recovery') {
              mode = 'ready'
              const restored = page.waitForResponse(startupStatusRead)
              await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await restored
              await banner.waitFor({ state: 'hidden' })
            }
          }
        }
        assert.equal(fixture.calls.some(call => call.method !== 'GET'), false)
        assert.deepEqual(opened.errors, [])
      } finally { await releaseStartupProofClockProbe(page); await browser?.close(); await fixture.close() }
    }
  })
}

const rosterSnapshot = (history, selection) => {
  const phase = history ? 'degraded' : 'ready'
  const required = selection === 'source' ? ['Source'] : ['empty', 'legacy-empty'].includes(selection) ? [] : ['Replacement']
  const state = history && selection === 'source' ? 'degraded' : 'ready'
  const result = { phase, terminal: true, startup_id: 'a'.repeat(64), expected_services: required, boot_expected_services: ['Source'], roster_verified: true, roster_sha256: 'c'.repeat(64),
    services: Object.fromEntries(required.map(name => [name, { state: state === 'ready' ? 'ready' : 'failed', reason: 'Current required service has not passed native readiness.' }])),
    inactive_services: selection === 'source' ? {} : { Source: { state: 'disabled', reason: 'Disabled after the verified replacement handover.' } },
    failures: history ? { Source: 'The original source failed during boot; its history remains retained.' } : {}, startup_history_subject: 'b'.repeat(64), startup_history_dismissible: history,
    current_readiness: { protocol: 1, state, fresh: true, checked_at: Date.now() / 1000, startup_id: 'a'.repeat(64), phase, expected_services: [...required], boot_expected_services: ['Source'], roster_verified: true, roster_sha256: 'c'.repeat(64),
      services: Object.fromEntries(required.map((name, index) => [name, { state: state === 'ready' ? 'ready' : 'failed', pid: index + 100, process_created_at: 1000 }])) }, recheck: { state: 'idle' } }
  if (selection === 'mismatch') result.current_readiness.roster_sha256 = 'd'.repeat(64)
  if (selection === 'new-boot-proof') result.startup_id = 'e'.repeat(64)
  if (selection === 'legacy-empty') for (const key of ['boot_expected_services', 'roster_verified', 'roster_sha256']) { delete result[key]; delete result.current_readiness[key] }
  return result
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': actual App follows verified current required rosters without discarding retired boot history', { timeout: 60000 }, async () => {
    for (const history of [false, true]) {
      const fixture = await createSetupRecoveryFixture(); let browser, selection = 'source'
      fixture.reset({ startupControls: true })
      Object.defineProperty(fixture.state, 'startup', { configurable: true, enumerable: true, get: () => rosterSnapshot(history, selection) })
      try {
        const opened = await open(type, fixture.origin, null, { expectBanner: history }); browser = opened.browser
        const { page, errors } = opened, banner = page.locator('[data-startup-status]')
        await page.locator('[data-startup-recheck]').waitFor()
        if (history) await banner.getByRole('heading', { name: 'Startup completed with degraded services', exact: true }).waitFor()
        else await banner.waitFor({ state: 'hidden' })
        for (const next of ['replacement', 'empty']) {
          selection = next
          const observed = page.waitForResponse(startupStatusRead)
          await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
          const body = await (await observed).json()
          assert.deepEqual(body.boot_expected_services, ['Source'])
          assert.equal(body.phase, history ? 'degraded' : 'ready')
          assert.deepEqual(body.failures, history ? { Source: 'The original source failed during boot; its history remains retained.' } : {})
          if (history) {
            await banner.getByRole('heading', { name: 'Services recovered after startup', exact: true }).waitFor()
            assert.equal(await banner.evaluate(element => element.classList.contains('startup-status-error')), false)
            assert.match(await banner.innerText(), next === 'empty' ? /No services are currently required/ : /All 1 expected services now report ready/)
            assert.doesNotMatch(await banner.innerText(), /Waiting for the services listed below/)
            const inactive = banner.locator('[data-startup-inactive]')
            if (!await inactive.evaluate(element => element.open)) await inactive.locator('summary').click()
            await inactive.getByText('Disabled after the verified replacement handover.', { exact: false }).waitFor()
            assert.match(await banner.innerText(), /Earlier startup failures \(history\)/)
          } else await banner.waitFor({ state: 'hidden' })
        }
        for (const next of ['legacy-empty', 'mismatch', 'new-boot-proof']) {
          selection = next
          const observed = page.waitForResponse(startupStatusRead)
          await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await observed
          await banner.waitFor()
          await page.waitForFunction(() => document.querySelector('[data-startup-status]')?.classList.contains('startup-status-error'))
          assert.equal(await banner.getByRole('button', { name: 'Dismiss recovered notice', exact: true }).count(), 0)
        }
        assert.equal(fixture.calls.some(call => call.method !== 'GET'), false)
        assert.deepEqual(errors, [])
      } finally { await browser?.close(); await fixture.close() }
    }
  })
}
