import assert from 'node:assert/strict'
import test from 'node:test'
import http from 'node:http'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, firefox } from 'playwright'

// These cases exercise packaged Nuxt pages, middleware, stores and navigation.
// DUMB uses a loopback backend; the two public contributor lists are empty fixtures.
const builtOnly = { skip: process.env.DUMB_TEST_BUILT !== '1', timeout: 90000 }
const root = fileURLToPath(new URL('../../', import.meta.url))
const preferenceKey = 'dumb.setup.checklist.visibility.v1'
const setupRun = (runId = 'saved-checklist-run') => ({
  run_id: runId, status: 'waiting_input', values: {}, checks: [],
  services: [{ id: 'plex', service_key: 'plex', process_name: 'Plex', status: 'running' }],
  arrangement_schema: { fields: [] },
  actions: [{
    id: 'plex::account', service_key: 'plex', source: 'plex', label: 'Connect your Plex account',
    automation: 'manual', required: true, execution: 'waiting_input', verification: 'not_checked',
    ui_url: '/services/Plex', reason: 'Finish your account setup in Plex.',
    instructions: ['Open Plex to finish your account setup.'],
  }],
})
const closeServer = server => new Promise(resolve => {
  if (!server?.listening) return resolve()
  server.close(resolve)
  server.closeAllConnections()
})
const listen = async server => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}
const fixture = async ({ supported = true, startupControls = false } = {}) => {
  const state = { supported, startupControls, startup: null, run: setupRun(), calls: [], failure: '', unexpectedMutations: [] }
  const services = [{
    process_name: 'Plex', config_key: 'plex', version: '1.0.0',
    config: { enabled: true, process_name: 'Plex' },
  }]
  const backend = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://fixture.invalid')
      const path = /^\/(process|auth|config|logs|metrics|health)(?:\/|$)/.test(url.pathname)
        ? '/api' + url.pathname : url.pathname
      state.calls.push({ path, method: request.method })
      for await (const _chunk of request) { /* Drain bodies without retaining credentials. */ }
      response.setHeader('content-type', 'application/json')
      const send = (value, status = 200) => {
        response.statusCode = status
        response.end(JSON.stringify(value))
      }
      if (path === '/api/auth/status') return send({ enabled: true, has_users: true, mode: 'local' })
      if (path === '/api/auth/verify') return send({ valid: true, username: 'fixture_operator' })
      if (path === '/api/auth/users') return send({ users: [] })
      if (path === '/api/health') return send({ status: 'healthy' })
      if (path === '/api/config/onboarding-status') return send({ needs_onboarding: false, completed: true, onboarding_completed: true })
      if (path === '/api/config/') return send({ dumb: { onboarding_completed: true, ui: { sidebar: {}, log_timestamp: {} } }, plex: services[0].config })
      if (path === '/api/process/capabilities') return send(state.supported ? { api_version: '2.25.0', setup_arrangements: true, ...(state.startupControls ? { startup_lifecycle: true, startup_readiness_recheck: true, startup_readiness_recheck_protocol: 1 } : {}) } : { startup_lifecycle: true })
      if (path === '/api/process/startup-status') return send(state.startup || { phase: 'ready', terminal: true, expected_services: [], services: {} })
      if (path === '/api/process/processes') return send({ processes: [
        { process_name: 'DUMB API', config_key: 'dumb', version: '2.25.0', config: { enabled: true, onboarding_completed: true } },
        ...services,
      ] })
      if (path === '/api/process/') return send(services.find(service => service.process_name === url.searchParams.get('process_name')) || {})
      if (path === '/api/process/service-status') return send({ process_name: url.searchParams.get('process_name'), status: 'running', healthy: true, health_status: 'healthy' })
      if (path === '/api/process/core-services') return send({ core_services: [] })
      if (path === '/api/process/optional-services') return send({ optional_services: [] })
      if (path.startsWith('/api/process/setup/')) {
        if (request.method !== 'GET') {
          state.unexpectedMutations.push(path)
          return send({ detail: 'The saved checklist must not mutate setup.' }, 409)
        }
        if (!state.supported) return send({ detail: 'This backend does not provide setup arrangements.' }, 404)
        if (state.failure === 'unavailable') return send({ detail: 'Fixture setup status is unavailable.' }, 503)
        if (state.failure === 'recovery') return send({ detail: 'Installation recovery owns persistence; use its status and recovery controls.' }, 409)
        const suffix = path.slice('/api/process/setup/runs/'.length)
        if (suffix === 'latest' || suffix === state.run.run_id) return send(state.run)
        return send({ detail: 'The requested setup record was not found.' }, 404)
      }
      if (request.method !== 'GET' && (/reset-onboarding|onboarding-completed|start-core-service/.test(path) || path.endsWith('/start'))) {
        state.unexpectedMutations.push(path)
        return send({ detail: 'The fixture rejects service and onboarding mutations.' }, 409)
      }
      return send(path.includes('/logs') ? { logs: [] } : {})
    } catch {
      response.writeHead(500).end('{"detail":"Invalid fixture request"}')
    }
  })
  backend.on('upgrade', (_request, socket) => socket.destroy())
  let child
  try {
    const backendOrigin = await listen(backend)
    const reservation = http.createServer()
    const origin = await listen(reservation)
    await closeServer(reservation)
    let output = ''
    child = spawn(process.execPath, ['.output/server/index.mjs'], {
      cwd: root,
      env: {
        PATH: process.env.PATH, NODE_ENV: 'production', NITRO_HOST: '127.0.0.1',
        NITRO_PORT: new URL(origin).port, DUMB_API_URL: backendOrigin,
        DMB_API_URL: backendOrigin, DUMB_TRAEFIK_URL: backendOrigin,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-4000) })
    let ready = false
    const deadline = Date.now() + 12000
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error('Built frontend exited: ' + output)
      try {
        if ((await fetch(origin + '/api/health', { signal: AbortSignal.timeout(500) })).ok) { ready = true; break }
      } catch { /* Retry only the fixture's startup readiness. */ }
      await delay(75)
    }
    assert.equal(ready, true, 'Packaged Nitro must become ready: ' + output)
    return { state, origin, close: async () => { await stopPreview(child); await closeServer(backend) } }
  } catch (error) {
    await stopPreview(child)
    await closeServer(backend)
    throw error
  }
}
const stopPreview = async child => {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
  const exited = once(child, 'exit')
  const force = setTimeout(() => child.kill('SIGKILL'), 4000)
  force.unref()
  try {
    child.kill('SIGTERM')
    await exited
    assert.ok(child.exitCode !== null || child.signalCode !== null, 'The exact preview child must terminate')
  } finally { clearTimeout(force) }
}
const openBrowser = async (type, origin) => {
  const browser = await type.launch({ headless: true })
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })
    await context.addInitScript(() => {
      localStorage.setItem('dumb_access_token', 'fixture-dashboard-token')
      localStorage.setItem('dumb_remember_me', 'true')
    })
    await context.route('**/*', route => {
      const url = route.request().url()
      if (new URL(url).origin === origin) return route.continue()
      if (['https://api.github.com/repos/I-am-PUID-0/DUMB/contributors', 'https://api.github.com/repos/nicocapalbo/dmbdb/contributors'].includes(url)) {
        return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
      }
      return route.abort()
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(12000)
    return { browser, page, errors }
  } catch (error) { await browser.close(); throw error }
}
const savedRead = response => response.request().method() === 'GET'
  && /\/api\/process\/setup\/runs\//.test(new URL(response.url()).pathname)
const navigateWithRun = async (page, address) => {
  const read = page.waitForResponse(savedRead)
  await page.goto(address)
  await read
}
const settledHidden = async page => page.waitForFunction(() => {
  const app = document.querySelector('#__nuxt')?.__vue_app__
  const state = app?.config.globalProperties.$pinia?.state.value.setupArrangements
  return state?.run && !state.loading && !document.querySelector('[data-setup-status]')
})
const capture = async (page, browserName, scene) => {
  if (!process.env.DUMB_TEST_SCREENSHOT_DIR) return
  await mkdir(process.env.DUMB_TEST_SCREENSHOT_DIR, { recursive: true })
  const modes = ['ambient-header', 'settings-reopen', 'restored-collapsed'].includes(scene) ? ['light', 'dark'] : ['light']
  for (const mode of modes) {
    await page.emulateMedia({ colorScheme: mode })
    await page.waitForFunction(expected => document.documentElement.dataset.appearanceMode === expected, mode)
    for (const width of [1100, 430]) {
      await page.setViewportSize({ width, height: 900 })
      const hide = page.getByRole('button', { name: 'Hide sidebar', exact: true })
      const closeSidebar = width === 430 && await hide.isVisible()
      if (closeSidebar) {
        await hide.click()
        await page.getByRole('button', { name: 'Show sidebar', exact: true }).waitFor()
      }
      await page.screenshot({ path: join(process.env.DUMB_TEST_SCREENSHOT_DIR, `${browserName}-checklist-${scene}-${mode}-${width}.png`), fullPage: true, animations: 'disabled' })
      if (closeSidebar) {
        await page.setViewportSize({ width: 1100, height: 900 })
        await page.getByRole('button', { name: 'Show sidebar', exact: true }).click()
        await hide.waitFor()
      }
    }
  }
  await page.setViewportSize({ width: 1100, height: 900 })
  await page.emulateMedia({ colorScheme: null })
}
const assertNoMutations = state => {
  assert.deepEqual(state.unexpectedMutations, [], 'Viewing, dismissing and restoring must not start, abandon or reset setup')
  assert.equal(state.run.actions[0].execution, 'waiting_input', 'Visibility never completes an unfinished action')
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: packaged checklist dismissal survives routes/reload and Settings reopens or restores without onboarding`, builtOnly, async () => {
    const app = await fixture()
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page, errors } = opened
      await navigateWithRun(page, app.origin + '/')
      const panel = page.locator('[data-setup-status]')
      await panel.locator('[data-setup-dismiss]').waitFor()
      assert.equal(await panel.locator('[data-setup-toggle]').getAttribute('aria-expanded'), 'false')
      await capture(page, name, 'ambient-header')
      await panel.locator('[data-setup-dismiss]').click()
      await settledHidden(page)
      await capture(page, name, 'hidden-home')
      const preference = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), preferenceKey)
      assert.equal(preference.runId, app.state.run.run_id)
      await navigateWithRun(page, app.origin + '/')
      await settledHidden(page)
      await navigateWithRun(page, app.origin + '/services/Plex')
      await page.getByRole('button', { name: 'Service tools', exact: true }).waitFor()
      await settledHidden(page)
      await page.goto(app.origin + '/settings#onboarding')
      const open = page.locator('[data-setup-checklist-open]')
      await open.waitFor()
      assert.equal(await open.getAttribute('href'), '/setup-connections?view=checklist')
      await capture(page, name, 'settings-reopen')
      await open.click()
      await page.waitForURL(app.origin + '/setup-connections?view=checklist')
      await page.locator('[data-setup-full-checklist]').waitFor()
      assert.equal(await page.locator('[data-setup-dismiss]').count(), 0, 'An explicitly opened checklist is never hidden')
      assert.equal(await page.evaluate(key => localStorage.getItem(key), preferenceKey), JSON.stringify(preference), 'Opening the checklist does not erase the saved browser choice')
      await page.goto(app.origin + '/settings#onboarding')
      await page.locator('[data-setup-checklist-restore]').click()
      await page.locator('[data-setup-checklist-restore]').waitFor({ state: 'detached' })
      await capture(page, name, 'settings-restored')
      await navigateWithRun(page, app.origin + '/')
      await panel.locator('[data-setup-dismiss]').waitFor()
      assert.equal(await panel.locator('[data-setup-toggle]').getAttribute('aria-expanded'), 'false')
      await capture(page, name, 'restored-collapsed')
      assertNoMutations(app.state)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })

  test(`${name}: packaged dismissed checklist still exposes active work, unavailable status, recovery and a new run`, builtOnly, async () => {
    const app = await fixture()
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page, errors } = opened
      await navigateWithRun(page, app.origin + '/')
      await page.locator('[data-setup-dismiss]').click()
      await settledHidden(page)
      app.state.run.status = 'running'
      await navigateWithRun(page, app.origin + '/')
      await page.locator('[data-setup-status]').getByText('Applying setup', { exact: true }).waitFor()
      assert.equal(await page.locator('[data-setup-dismiss]').count(), 0)
      app.state.run.status = 'waiting_input'
      await navigateWithRun(page, app.origin + '/')
      await settledHidden(page)
      app.state.failure = 'unavailable'
      await navigateWithRun(page, app.origin + '/')
      await page.locator('[data-setup-status]').getByRole('alert').waitFor()
      await page.getByRole('button', { name: 'Retry loading checklist', exact: true }).waitFor()
      assert.equal(await page.locator('[data-setup-dismiss]').count(), 0)
      app.state.failure = 'recovery'
      await navigateWithRun(page, app.origin + '/')
      await page.locator('[data-setup-installation-hold]').waitFor()
      await page.getByRole('link', { name: 'Open Backup and restore for status', exact: true }).waitFor()
      assert.equal(await page.locator('[data-setup-dismiss]').count(), 0)
      app.state.failure = ''
      app.state.run = setupRun('a-new-setup-run')
      await navigateWithRun(page, app.origin + '/')
      await page.locator('[data-setup-dismiss]').waitFor()
      assertNoMutations(app.state)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })

  test(`${name}: packaged legacy backend hides checklist preferences and never calls unsupported setup APIs`, builtOnly, async () => {
    const app = await fixture({ supported: false })
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page, errors } = opened
      await page.goto(app.origin + '/settings#onboarding')
      await page.getByRole('button', { name: 'Launch Onboarding', exact: true }).waitFor()
      await page.getByText('Single sign-on is unavailable on this DUMB backend', { exact: true }).waitFor({ state: 'attached' })
      assert.equal(await page.locator('[data-setup-checklist-preferences]').count(), 0)
      assert.equal(await page.locator('[data-setup-checklist-open], [data-setup-checklist-restore]').count(), 0)
      await page.goto(app.origin + '/')
      await page.getByRole('heading', { name: 'Service Dashboard', exact: true }).waitFor()
      await page.goto(app.origin + '/setup-connections?view=checklist')
      await page.getByRole('heading', { name: 'Connect your apps', exact: true }).waitFor()
      await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia?.state.value.setupArrangements?.supported === false)
      assert.equal(await page.locator('[data-setup-status], [data-setup-dismiss]').count(), 0)
      assert.equal(app.state.calls.some(call => call.path.startsWith('/api/process/setup/')), false)
      assert.ok(app.state.calls.some(call => call.path === '/api/process/capabilities'))
      assertNoMutations(app.state)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': packaged current readiness polls after a healthy boot and expires even a server-marked fresh result', builtOnly, async () => {
    const app = await fixture({ startupControls: true })
    let browser
    const ready = checked_at => ({ phase: 'ready', terminal: true, startup_id: 'a'.repeat(64), expected_services: ['Plex'],
      services: { Plex: { state: 'ready' } }, failures: {}, current_readiness: { protocol: 1, state: 'ready', fresh: true, checked_at },
      recheck: { state: 'idle' }, startup_history_dismissible: false })
    try {
      const opened = await openBrowser(type, app.origin); browser = opened.browser
      const { page, errors } = opened
      app.state.startup = ready(Date.now() / 1000)
      await page.goto(app.origin + '/')
      const banner = page.locator('[data-startup-status]')
      await banner.getByRole('heading', { name: 'Services ready', exact: true }).waitFor()
      const before = app.state.calls.filter(call => call.path === '/api/process/startup-status').length
      app.state.startup = { ...ready(Date.now() / 1000), services: { Plex: { state: 'failed', reason: 'Current application readiness failed.' } }, current_readiness: { protocol: 1, state: 'degraded', fresh: true, checked_at: Date.now() / 1000 } }
      await banner.getByRole('heading', { name: 'Current service readiness needs attention' }).waitFor()
      assert.ok(app.state.calls.filter(call => call.path === '/api/process/startup-status').length > before)
      assert.match(await banner.innerText(), /Current application readiness failed/)
      app.state.startup = ready(Date.now() / 1000)
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await banner.getByRole('heading', { name: 'Services ready', exact: true }).waitFor()
      app.state.startup = ready(Date.now() / 1000 - 27)
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await banner.getByRole('heading', { name: 'Current service readiness needs attention' }).waitFor()
      assert.match(await banner.innerText(), /Current readiness has not been verified/)
      assert.equal(await banner.getByRole('button', { name: 'Dismiss recovered notice' }).count(), 0)
      assertNoMutations(app.state)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })
}
