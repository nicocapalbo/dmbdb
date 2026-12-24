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
const fixture = async ({ supported = true, startupControls = false, serviceCount = 1, disabledServiceIndices = [], longServiceName = false } = {}) => {
  const state = { supported, startupControls, startup: null, recheckStatus: 200, historyRecords: [], historyRevision: 0, run: setupRun(), calls: [], failure: '', setupRechecks: 0, unexpectedMutations: [] }
  const services = Array.from({ length: serviceCount }, (_, index) => {
    const processName = index === 0 ? 'Plex'
      : longServiceName && index === 1 ? 'FixtureServiceNameWithAnExtremelyLongUnbrokenIdentifierToExerciseOverflow'
        : `Fixture Service ${String(index).padStart(2, '0')}`
    const configKey = index === 0 ? 'plex' : `fixture_${String(index).padStart(2, '0')}`
    return {
      process_name: processName, config_key: configKey, version: '1.0.0',
      config: { enabled: !disabledServiceIndices.includes(index), process_name: processName },
    }
  })
  state.services = services
  const backend = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://fixture.invalid')
      const path = /^\/(process|auth|config|logs|metrics|health|preferences)(?:\/|$)/.test(url.pathname)
        ? '/api' + url.pathname : url.pathname
      const call = { path, method: request.method }
      state.calls.push(call)
      let readinessBody = ''
      for await (const chunk of request) { if (['/api/process/startup-status/recheck', '/api/preferences/startup-history', '/api/config/', '/api/config/process-config/schema', '/api/config/service-config'].includes(path)) readinessBody += chunk }
      // Authentication bodies are drained. Config input is classified below, never retained or logged.
      response.setHeader('content-type', 'application/json')
      const send = (value, status = 200) => {
        response.statusCode = status
        response.end(JSON.stringify(value))
      }
      const metadataField = path === '/api/config/process-config/schema' ? 'process_name'
        : path === '/api/config/service-config' ? 'service_name' : null
      let metadataRead = false
      if (metadataField && request.method === 'POST') {
        const payload = JSON.parse(readinessBody || '{}')
        metadataRead = payload && typeof payload === 'object' && !Array.isArray(payload)
          && Object.keys(payload).length === 1 && typeof payload[metadataField] === 'string'
          && ['DUMB API', ...services.map(service => service.process_name)].includes(payload[metadataField])
        call.readOnlyMetadata = metadataRead
      }
      const setupRecheckPath = `/api/process/setup/runs/${state.run.run_id}/recheck`
      const permittedNonGet = (request.method === 'POST' && (['/api/auth/verify', '/api/config/', '/api/process/startup-status/recheck'].includes(path) || path === setupRecheckPath))
        || (request.method === 'PATCH' && path === '/api/preferences/startup-history') || metadataRead
      if (request.method !== 'GET' && !permittedNonGet) {
        state.unexpectedMutations.push(path)
        return send({ detail: 'The fixture refuses unrelated API mutations.' }, 409)
      }
      if (path === '/api/auth/status') return send({ enabled: true, has_users: true, mode: 'local' })
      if (path === '/api/auth/verify') return send({ valid: true, username: 'fixture_operator' })
      if (path === '/api/auth/users') return send({ users: [] })
      if (path === '/api/health') return send({ status: 'healthy' })
      if (path === '/api/config/onboarding-status') return send({ needs_onboarding: false, completed: true, onboarding_completed: true })
      if (path === '/api/config/' && request.method === 'POST') {
        const payload = JSON.parse(readinessBody || '{}')
        const only = (value, key) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1 && Object.hasOwn(value, key)
        const sidebar = payload?.updates?.dumb?.ui?.sidebar
        const keys = ['show_all_services', 'compact_mode', 'tools_open', 'auto_hide_on_navigation', 'quick_filter', 'service_search', 'service_order', 'saved_views', 'active_saved_view_id', 'service_shortcuts', 'geek_mode']
        call.presentationOnly = !!(only(payload, 'updates') && only(payload.updates, 'dumb') && only(payload.updates.dumb, 'ui') && only(payload.updates.dumb.ui, 'sidebar')
          && sidebar && typeof sidebar === 'object' && !Array.isArray(sidebar) && Object.keys(sidebar).every(key => keys.includes(key)))
        if (!call.presentationOnly) { state.unexpectedMutations.push(path); return send({ detail: 'The fixture rejects non-presentation config writes.' }, 409) }
        return send({})
      }
      if (path === '/api/config/') return send({ dumb: { onboarding_completed: true, ui: { sidebar: {}, log_timestamp: {} } }, plex: services[0].config })
      if (metadataRead && path === '/api/config/process-config/schema') return send({ type: 'object', properties: {} })
      if (metadataRead && path === '/api/config/service-config') return send({ config: {}, config_format: 'json' })
      if (path === '/api/process/capabilities') return send(state.supported ? { api_version: '2.25.0', setup_arrangements: true, ...(state.startupControls ? { startup_lifecycle: true, startup_readiness_recheck: true, startup_readiness_recheck_protocol: 1, startup_history_preferences: true, startup_history_preferences_protocol: 1 } : {}) } : { startup_lifecycle: true })
      if (path === '/api/preferences/startup-history') {
        const snapshot = () => ({ schema_version: 1, installation_id: 'fixture_installation', principal_scope: 'account', principal_id: 'fixture_principal', server_time: Math.floor(Date.now() / 1000), revision: state.historyRevision, records: state.historyRecords })
        if (request.method === 'GET') return send(snapshot())
        if (request.method !== 'PATCH') return send({}, 405)
        const payload = JSON.parse(readinessBody || '{}')
        if (payload.expected_installation_id !== 'fixture_installation' || payload.expected_principal_id !== 'fixture_principal') return send({ detail: 'Preference binding changed.' }, 409)
        for (const update of payload.updates || []) {
          if (update.kind !== 'startup_history' || update.subject !== state.startup?.startup_history_subject || (update.action === 'dismiss' && state.startup?.startup_history_dismissible !== true)) return send({ detail: 'History changed.' }, 409)
          state.historyRecords = update.action === 'forget' ? [] : [{ kind: 'startup_history', subject: update.subject, dismissed: update.action === 'dismiss', snoozed_until: 0, seen_at: 0, updated_at: Math.floor(Date.now() / 1000) }]
        }
        state.historyRevision++
        return send(snapshot())
      }
      if (path === '/api/process/startup-status/recheck') {
        if (request.method !== 'POST') return send({}, 405)
        if (state.recheckStatus !== 200) return send({ detail: 'Startup readiness recheck is unavailable.' }, state.recheckStatus)
        if (JSON.parse(readinessBody || '{}').expected_startup_id !== state.startup?.startup_id) return send({ detail: 'Startup changed.' }, 409)
        state.startup = { ...state.startup, startup_history_dismissible: false, recheck: { state: 'running', id: 'check_A', started_at: Date.now() / 1000 } }
        return send(state.startup)
      }
      if (path === '/api/process/startup-status') return send(state.startup || { phase: 'ready', terminal: true, expected_services: [], services: {} })
      if (path === '/api/process/processes') return send({ processes: [
        { process_name: 'DUMB API', config_key: 'dumb', version: '2.25.0', config: { enabled: true, onboarding_completed: true } },
        ...services,
      ] })
      if (path === '/api/process/') return send(services.find(service => service.process_name === url.searchParams.get('process_name')) || {})
      if (path === '/api/process/dependency-graph') return send({ edges: [{ source: 'DUMB API', target: 'Plex', classification: 'hard', strength: 'hard_runtime', signals: ['configured'] }] })
      if (path === '/api/process/service-status') return send({ process_name: url.searchParams.get('process_name'), status: 'running', healthy: true, health_status: 'healthy' })
      if (path === '/api/process/core-services') return send({ core_services: [] })
      if (path === '/api/process/optional-services') return send({ optional_services: [] })
      if (request.method === 'POST' && path === `/api/process/setup/runs/${state.run.run_id}/recheck`) {
        state.setupRechecks += 1
        return send(state.run)
      }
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

const openBrowser = async (type, origin, { minimalMode = false, theme = null, reducedMotion = 'no-preference' } = {}) => {
  const browser = await type.launch({ headless: true })
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 }, reducedMotion })
    await context.addInitScript(({ minimalMode: startMinimal, appearanceTheme }) => {
      localStorage.setItem('dumb_access_token', location.search === '?otherSession=1' ? 'fixture-other-session' : 'fixture-dashboard-token')
      localStorage.setItem('dumb_remember_me', 'true')
      if (startMinimal) localStorage.setItem('dumb.minimalMode', 'true')
      if (appearanceTheme) localStorage.setItem('dmbdb.appearance.theme', appearanceTheme)
    }, { minimalMode, appearanceTheme: theme })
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
  const modes = (['ambient-header', 'settings-reopen', 'restored-collapsed'].includes(scene) || scene.startsWith('startup-')) ? ['light', 'dark'] : ['light']
  for (const mode of modes) {
    await page.emulateMedia({ colorScheme: mode })
    await page.waitForFunction(expected => document.documentElement.dataset.appearanceMode === expected, mode)
    for (const width of [1100, 430]) {
      await page.setViewportSize({ width, height: 900 })
      const toggle = page.locator('button.navigation-toggle')
      await toggle.waitFor({ state: 'visible' })
      if (width === 430) {
        await page.waitForFunction(() => matchMedia('(max-width: 767px)').matches
          && document.querySelector('button.navigation-toggle')?.getAttribute('aria-expanded') === 'false')
      }
      await page.screenshot({ path: join(process.env.DUMB_TEST_SCREENSHOT_DIR, `${browserName}-${scene.startsWith('startup-') ? scene : 'checklist-' + scene}-${mode}-${width}.png`), fullPage: true, animations: 'disabled' })
      if (width === 430) {
        await page.setViewportSize({ width: 1100, height: 900 })
        await toggle.waitFor({ state: 'visible' })
        await page.waitForFunction(() => !matchMedia('(max-width: 767px)').matches
          && document.querySelector('button.navigation-toggle')?.getAttribute('aria-expanded') === 'true')
      }
    }
  }
  await page.setViewportSize({ width: 1100, height: 900 })
  await page.emulateMedia({ colorScheme: null })
}
const assertNoMutations = state => {
  assert.deepEqual(state.unexpectedMutations, [], 'Viewing, dismissing and restoring must not start, abandon or reset setup; only read-only checklist rechecks are allowed')
  assert.equal(state.run.actions[0].execution, 'waiting_input', 'Visibility never completes an unfinished action')
}

test('packaged fixture permits exact metadata reads but still rejects updates and unknown-service probes', builtOnly, async () => {
  const app = await fixture()
  const request = (path, body, method = 'POST') => fetch(app.origin + '/api/config/' + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  try {
    assert.equal((await request('process-config/schema', { process_name: 'Plex' })).status, 200)
    assert.equal((await request('service-config', { service_name: 'Plex' })).status, 200)
    assert.deepEqual(app.state.unexpectedMutations, [])
    assert.equal((await request('process-config/schema', { process_name: 'Plex', updates: { enabled: false } })).status, 409)
    assert.equal((await request('service-config', { service_name: 'Plex', updates: { enabled: false }, config_format: 'json' })).status, 409)
    assert.equal((await request('service-config', { service_name: 'Unknown service' })).status, 409)
    assert.equal((await request('service-config', { service_name: 'Plex' }, 'PATCH')).status, 409)
    assert.equal(app.state.unexpectedMutations.length, 4)
    assert.equal(app.state.run.status, 'waiting_input')
  } finally { await app.close() }
})

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: packaged realtime logs stay readable on a narrow cover screen`, builtOnly, async () => {
    const app = await fixture({ supported: false, serviceCount: 2, longServiceName: true })
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page } = opened
      await page.setViewportSize({ width: 320, height: 720 })
      await page.routeWebSocket('**/ws/logs*', ws => {
        ws.onMessage(() => {})
        setTimeout(() => ws.send('2026-01-01 10:00:00 - WARNING - ' + 'LongService'.repeat(10) + ' subprocess: ' + 'x'.repeat(220)), 500)
      })
      await page.goto(app.origin + '/rtl')
      await page.locator('.rtl-log-message').first().waitFor()
      for (const width of [320, 344, 375, 430]) {
        await page.setViewportSize({ width, height: 720 })
        const filters = page.getByRole('button', { name: 'Filters', exact: true })
        await filters.click()
        await page.getByPlaceholder('Filter by message...').fill('xxx')
        await page.locator('.rtl-filter select').last().selectOption({ index: 1 })
        await page.locator('.rtl-filter select').last().selectOption({ index: 0 })
        assert.ok(await page.evaluate(() => ['html', '.rtl-page', '.rtl-toolbar', '.rtl-log-panel', '.rtl-log-message', '.rtl-log-process'].every(selector => {
          const el = document.querySelector(selector)
          return el && el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1
        })))
        await filters.click()
        await page.getByLabel('Pause logs', { exact: true }).click()
        await page.getByLabel('Resume logs', { exact: true }).click()
        assert.ok(await page.locator('.rtl-log-panel').evaluate(el => el.clientHeight >= 300 && el.getBoundingClientRect().bottom <= innerHeight + 1))
      }
    } finally { await browser?.close(); await app.close() }
  })
  test(`${name}: sidebar and Appearance share a bounded browser-local workspace`, builtOnly, async () => {
    const app = await fixture({ supported: false, serviceCount: 46, disabledServiceIndices: [14, 15, 16] })
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page } = opened
      await page.goto(app.origin + '/settings#appearance')
      const nav = page.getByRole('navigation', { name: 'Main' })
      const tools = nav.getByRole('button', { name: 'Sidebar tools' })
      // Hydration applies tools_open from the backend, overriding an early click.
      await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia?.state.value.ui?.sidebarPreferencesLoaded)
      await tools.click()
      await nav.getByLabel('Show disabled services in sidebar').check()
      await tools.click()
      const scroll = nav.locator('.service-scroll')
      await page.waitForFunction(() => document.querySelectorAll('.service-scroll a').length === 47)
      assert.ok(await scroll.evaluate(el => el.clientHeight > 0 && el.scrollHeight > el.clientHeight))
      assert.equal(await nav.getByRole('searchbox').count(), 1)
      await nav.getByRole('button', { name: 'Workspace' }).click()
      assert.equal(await nav.locator('.sidebar-primary-nav').count(), 0)
      const mode = page.getByRole('checkbox', { name: /Minimal mode/ })
      await mode.check()
      await page.reload()
      await mode.waitFor()
      assert.equal(await mode.isChecked(), true)
      assert.equal(await tools.count(), 0)
      await mode.uncheck()
      await tools.waitFor()
    } finally { await browser?.close(); await app.close() }
  })

  test(`${name}: packaged minimal list handles 0/1/43/80 configured services with DUMB API counted separately`, builtOnly, async () => {
    for (const appServiceCount of [0, 1, 43, 80]) {
      // The DUMB API is always one additional visible process. These counts describe
      // configured app services, so the list must contain appServiceCount + 1 rows.
      const app = await fixture({
        supported: false,
        serviceCount: appServiceCount,
        disabledServiceIndices: appServiceCount ? [appServiceCount - 1] : [],
      })
      let browser
      try {
        const opened = await openBrowser(type, app.origin, { minimalMode: true, theme: 'dark', reducedMotion: 'reduce' })
        browser = opened.browser
        const { page, errors } = opened
        await page.setViewportSize({ width: 1440, height: 1000 })
        await page.goto(app.origin + '/process-map')
        const list = page.locator('.mobile-service-list')
        const total = appServiceCount + 1
        const toggle = page.getByLabel('Show disabled', { exact: true })
        assert.equal(await toggle.isChecked(), false)
        await page.waitForFunction(expected => document.querySelectorAll('.mobile-service-list button').length === expected, total - (appServiceCount ? 1 : 0))
        await toggle.check()
        await page.waitForFunction(expected => document.querySelectorAll('.mobile-service-list button').length === expected, total)
        assert.equal(await list.isVisible(), true)
        assert.equal(await page.getByText(`${total} visible nodes`, { exact: false }).count(), 1)
        assert.equal(await list.locator('button.node-disabled').count(), appServiceCount ? 1 : 0, 'disabled services appear on request')
        assert.equal(await page.locator('.process-map-svg').count(), 0)
        assert.equal(await page.locator('.map-heading-bridge').isVisible(), false)
        assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, 0)

        const search = page.getByRole('searchbox', { name: 'Filter services' })
        await search.fill('Plex')
        await page.waitForFunction(expected => document.querySelectorAll('.mobile-service-list button').length === expected, appServiceCount ? 1 : 0)
        assert.equal(await list.getByRole('button', { name: /Plex/ }).count(), appServiceCount ? 1 : 0)
        await search.fill('no matching fixture service')
        await page.getByText('No services match the current filters.', { exact: true }).waitFor()
        assert.equal(await list.locator('button').count(), 0)

        await search.clear()
        const showDisabled = page.getByLabel('Show disabled', { exact: true })
        await showDisabled.uncheck()
        await page.waitForFunction(expected => document.querySelectorAll('.mobile-service-list button').length === expected, total - (appServiceCount ? 1 : 0))
        await showDisabled.check()
        await page.waitForFunction(expected => document.querySelectorAll('.mobile-service-list button').length === expected, total)
        assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, 0)
        assert.deepEqual(errors, [])
      } finally {
        await browser?.close()
        await app.close()
      }
    }
  })

  test(`${name}: packaged 43-node minimal case stays usable across themes, widths, navigation and manual link loading`, builtOnly, async () => {
    // 42 configured services plus DUMB API reproduces the supplied 43-node failure.
    const app = await fixture({
      supported: false,
      serviceCount: 42,
      disabledServiceIndices: [41],
      longServiceName: true,
    })
    let browser
    try {
      for (const theme of ['light', 'dark']) {
        const opened = await openBrowser(type, app.origin, { minimalMode: true, theme, reducedMotion: 'reduce' })
        browser = opened.browser
        const { page, errors } = opened
        await page.setViewportSize({ width: 1440, height: 1100 })
        await page.routeWebSocket('**/ws/status**', socket => {
          const processes = [
            { process_name: 'DUMB API', status: 'running' },
            ...app.state.services.map((service, index) => ({
              process_name: service.process_name,
              status: index < 14 ? 'running' : 'stopped',
            })),
          ]
          socket.send(JSON.stringify({ type: 'status', processes }))
        })
        await page.goto(app.origin + '/process-map')
        await page.getByRole('heading', { name: 'Light service list', exact: true }).waitFor()
        const list = page.locator('.mobile-service-list')
        const inspector = page.getByRole('complementary', { name: 'Selected service details' })
        await page.getByLabel('Show disabled', { exact: true }).check()
          await page.waitForFunction(() => document.querySelectorAll('.mobile-service-list button').length === 43)
        await page.waitForFunction(() => document.querySelectorAll('.mobile-service-list button.node-running').length === 15)
        await page.waitForFunction(expected => document.documentElement.dataset.appearanceMode === expected, theme)
        await page.locator('.map-live-state.connection-connected').waitFor()
        assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true)
        assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.eyebrow-beacon')).animationName), 'none', 'the visible live beacon respects reduced motion')
        assert.equal(await page.getByText('43 visible nodes', { exact: false }).count(), 1)
        assert.equal(await page.getByText('Paused relationship requests', { exact: false }).count(), 1)
        assert.equal(await list.locator('button').count(), 43)
        assert.equal(await list.locator('button.node-disabled').count(), 1, 'Show disabled includes the disabled configured service')
        assert.equal(await list.locator('button.node-running').count(), 15)
        assert.equal(await page.locator('.process-map-svg').count(), 0)
        assert.equal(await page.locator('.map-heading-bridge').isVisible(), false)
        assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, 0)

        const longServiceName = 'FixtureServiceNameWithAnExtremelyLongUnbrokenIdentifierToExerciseOverflow'
        const sidebarService = page.locator(`[data-service-name="${longServiceName}"]`)
        await sidebarService.waitFor({ state: 'visible' })
        assert.equal(await sidebarService.getAttribute('title'), longServiceName)
        assert.equal(await sidebarService.getAttribute('aria-label'), `${longServiceName}, Running`)
        const sidebarNameStyle = await sidebarService.locator('.sidebar-service-link__name').evaluate(element => ({
          minWidth: getComputedStyle(element).minWidth,
          textOverflow: getComputedStyle(element).textOverflow,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        }))
        assert.equal(sidebarNameStyle.minWidth, '0px')
        assert.equal(sidebarNameStyle.textOverflow, 'ellipsis')
        assert.ok(sidebarNameStyle.scrollWidth > sidebarNameStyle.clientWidth, 'The fixture name is constrained and visually ellipsized in the sidebar')

        const inspectBounds = async () => page.evaluate(() => {
          const rect = selector => {
            const element = document.querySelector(selector)
            if (!element) return null
            const box = element.getBoundingClientRect()
            return { left: box.left, right: box.right, width: box.width }
          }
          return {
            pageWidth: document.documentElement.scrollWidth,
            viewportWidth: document.documentElement.clientWidth,
            inspector: rect('.service-inspector'),
            description: rect('.inspector-description'),
            footnote: rect('.inspector-footnote'),
            descriptionWhiteSpace: getComputedStyle(document.querySelector('.inspector-description')).whiteSpace,
            nodeTitleWhiteSpace: getComputedStyle(document.querySelector('.mobile-node-copy strong')).whiteSpace,
            rows: [...document.querySelectorAll('.mobile-service-list button')].map(button => {
              const buttonRect = button.getBoundingClientRect()
              const titleRect = button.querySelector('.mobile-node-copy strong').getBoundingClientRect()
              return { buttonLeft: buttonRect.left, buttonRight: buttonRect.right, titleLeft: titleRect.left, titleRight: titleRect.right }
            }),
          }
        })

        // Check the initially selected service and the original desktop overflow case.
        await list.getByRole('button', { name: /Plex/ }).click()
        await inspector.getByRole('heading', { name: 'Plex', exact: true }).waitFor()
        await inspector.getByRole('button', { name: 'Open service controls', exact: true }).waitFor()

        for (const width of [320, 375, 768, 1024, 1440, 1920]) {
          await page.setViewportSize({ width, height: 1000 })
          await page.getByRole('button', { name: width <= 767 ? 'Show sidebar' : 'Hide sidebar', exact: true }).waitFor()
          const measurements = await inspectBounds()
          assert.ok(measurements.pageWidth <= measurements.viewportWidth + 1, `${theme} ${width}px must not create page-level horizontal overflow: ${JSON.stringify(measurements)}`)
          assert.ok(measurements.inspector, `${theme} ${width}px inspector remains present`)
          assert.ok(measurements.description.right <= measurements.inspector.right + 1, `${theme} ${width}px description stays within inspector`)
          assert.ok(measurements.footnote.right <= measurements.inspector.right + 1, `${theme} ${width}px footnote stays within inspector`)
          assert.equal(measurements.descriptionWhiteSpace, 'normal')
          assert.equal(measurements.nodeTitleWhiteSpace, 'normal')
          assert.equal(await list.isVisible(), true, `${theme} ${width}px light service list remains visible after resize`)
          assert.equal(await list.locator('button').count(), 43)
          for (const row of measurements.rows) {
            assert.ok(row.titleLeft >= row.buttonLeft - 1, `${theme} ${width}px service title starts within its row`)
            assert.ok(row.titleRight <= row.buttonRight + 1, `${theme} ${width}px service title stays within its row`)
          }
          assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, 0, `${theme} ${width}px resize does not load relationships`)
        }

        if (theme === 'dark') {
          // Filter and disabled visibility are list operations; neither may trigger a graph sweep.
          const search = page.getByRole('searchbox', { name: 'Filter services' })
          await search.fill('Fixture Service 02')
          await page.waitForFunction(() => document.querySelectorAll('.mobile-service-list button').length === 1)
          assert.match(await list.locator('button').first().innerText(), /Fixture Service 02/)
          await search.fill('FixtureServiceNameWithAnExtremelyLongUnbrokenIdentifierToExerciseOverflow')
          await page.waitForFunction(() => document.querySelectorAll('.mobile-service-list button').length === 1)
          assert.match(await list.locator('button').first().innerText(), /FixtureServiceNameWithAnExtremelyLongUnbrokenIdentifierToExerciseOverflow/)
          const longTitle = list.locator('button').first().locator('.mobile-node-copy strong')
          const titleOverflow = await longTitle.evaluate(element => ({
            clientWidth: element.clientWidth,
            scrollWidth: element.scrollWidth,
            overflowWrap: getComputedStyle(element).overflowWrap,
          }))
          assert.ok(titleOverflow.clientWidth > 0, 'long service title has a constrained layout width')
          assert.ok(titleOverflow.scrollWidth <= titleOverflow.clientWidth + 1, `long service title wraps without horizontal text overflow: ${JSON.stringify(titleOverflow)}`)
          assert.ok(['anywhere', 'break-word'].includes(titleOverflow.overflowWrap), `long service title permits an unbroken identifier to wrap: ${JSON.stringify(titleOverflow)}`)
          await search.clear()

          const showDisabled = page.getByLabel('Show disabled', { exact: true })
          await showDisabled.uncheck()
          await page.waitForFunction(() => document.querySelectorAll('.mobile-service-list button').length === 42)
          await search.fill('Fixture Service 41')
          await page.getByText('No services match the current filters.', { exact: true }).waitFor()
          await search.clear()
          await showDisabled.check()
          await page.waitForFunction(() => document.querySelectorAll('.mobile-service-list button').length === 43)

          // Both sidebar states work without hiding the list; the service list scrolls independently.
          await page.setViewportSize({ width: 1440, height: 1100 })
          await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click()
          await page.getByRole('button', { name: 'Show sidebar', exact: true }).waitFor()
          assert.equal(await list.isVisible(), true)
          await page.getByRole('button', { name: 'Show sidebar', exact: true }).click()
          await page.getByRole('button', { name: 'Hide sidebar', exact: true }).waitFor()
          assert.equal(await page.locator('.sidebar-bottom-menu').count(), 0)
          assert.ok(await page.locator('.service-scroll').evaluate(el => el.scrollHeight > el.clientHeight && el.clientHeight > 0))
          // Open the service page via the real inspector control and return by direct route.
          await inspector.getByRole('button', { name: 'Open service controls', exact: true }).click()
          await page.waitForURL(url => url.pathname.startsWith('/services/'))
          await page.goto(app.origin + '/process-map')
          await page.getByRole('heading', { name: 'Light service list', exact: true }).waitFor()
          await page.getByLabel('Show disabled', { exact: true }).check()
          await page.waitForFunction(() => document.querySelectorAll('.mobile-service-list button').length === 43)
          await page.reload()
          await page.getByRole('heading', { name: 'Light service list', exact: true }).waitFor()
          await page.getByLabel('Show disabled', { exact: true }).check()
          await page.waitForFunction(() => document.querySelectorAll('.mobile-service-list button').length === 43)
          assert.equal(await page.evaluate(() => localStorage.getItem('dumb.minimalMode')), 'true')
          assert.equal(await page.evaluate(() => localStorage.getItem('dumb.minimalMode')), 'true')
          assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, 0, 'minimal mode stays quiet through service navigation, return and reload')

          // The explicit action is the only relationship request while this session remains minimal.
          await list.getByRole('button', { name: /Plex/ }).click()
          await page.getByRole('button', { name: 'Load real links', exact: true }).click()
          await page.getByText(/^Links checked at /).waitFor()
          const graphCallsAfterManualLoad = app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length
          assert.equal(graphCallsAfterManualLoad, 43, 'one explicit load requests the 43-process inventory once')

          const beforeToggle = graphCallsAfterManualLoad
          await toggleMinimalPreference(page)
          await page.locator('.process-map-svg').waitFor({ state: 'attached' })
          assert.equal(await page.evaluate(() => localStorage.getItem('dumb.minimalMode')), 'false')
          assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, beforeToggle, 'fresh explicitly loaded relationships are reused when leaving minimal mode')
          await toggleMinimalPreference(page)
          await page.getByRole('heading', { name: 'Light service list', exact: true }).waitFor()
          assert.equal(await page.evaluate(() => localStorage.getItem('dumb.minimalMode')), 'true')
          assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, beforeToggle, 'returning to minimal mode makes no automatic relationship requests')
          await toggleMinimalPreference(page)
          await page.locator('.process-map-svg').waitFor({ state: 'attached' })
          assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, beforeToggle, 'a second full-mode toggle reuses the same graph cache')
          await toggleMinimalPreference(page)
          await page.getByRole('heading', { name: 'Light service list', exact: true }).waitFor()

          // At mobile widths the shell starts collapsed; the navigation drawer can still open and close.
          await page.setViewportSize({ width: 320, height: 900 })
          const showSidebar = page.getByRole('button', { name: 'Show sidebar', exact: true })
          await showSidebar.waitFor()
          await showSidebar.click()
          await page.getByRole('dialog', { name: 'Navigation menu' }).waitFor()
          await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click()
          await page.getByRole('button', { name: 'Show sidebar', exact: true }).waitFor()
          assert.equal(await list.isVisible(), true)

        }
        if (process.env.DUMB_TEST_SCREENSHOT_DIR) {
          await mkdir(process.env.DUMB_TEST_SCREENSHOT_DIR, { recursive: true })
          await page.setViewportSize({ width: 1440, height: 1100 })
          await page.screenshot({
            path: join(process.env.DUMB_TEST_SCREENSHOT_DIR, `after-built-minimal-map-${name}-${theme}.png`),
            fullPage: true,
            animations: 'disabled',
          })
        }
        assert.deepEqual(errors, [])
        await browser.close()
        browser = null
      }
    } finally {
      await browser?.close()
      await app.close()
    }
  })

  test(`${name}: packaged 43-service topology fits each measured viewport without refetching links`, builtOnly, async () => {
    const app = await fixture({ supported: false, serviceCount: 42 })
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page, errors } = opened
      await page.setViewportSize({ width: 1440, height: 1100 })
      await page.routeWebSocket('**/ws/status**', socket => {
        const processes = [
          { process_name: 'DUMB API', status: 'running' },
          ...app.state.services.map((service, index) => ({
            process_name: service.process_name,
            status: index < 14 ? 'running' : 'stopped',
          })),
        ]
        socket.send(JSON.stringify({ type: 'status', processes }))
      })
      await page.goto(app.origin + '/process-map')
      await page.waitForFunction(() => {
        const panel = document.querySelector('.map-panel')
        const svg = document.querySelector('.process-map-svg')
        return panel && svg && document.querySelectorAll('.service-node').length === 43
          && document.querySelectorAll('.service-node.node-running').length === 15
          && document.querySelectorAll('.service-node.node-stopped').length === 28
      })
      await page.getByText('43 visible nodes', { exact: false }).waitFor()
      await page.locator('.map-details summary').click()
      await page.getByText('44 map API calls', { exact: false }).waitFor()
      await page.locator(".map-diagnostics").getByText("43/43 services checked", { exact: false }).waitFor()
      assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, 43)
      const initialCalls = app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length
      const map = page.locator('.process-map-svg')
      await page.getByLabel('All paths', { exact: true }).check()
      const originalPath = await map.locator('.dependency-edge').getAttribute('d')

      for (const width of [320, 375, 768, 1024, 1440, 1920]) {
        await page.setViewportSize({ width, height: 1000 })
        await page.waitForFunction(() => {
          const panel = document.querySelector('.map-panel')
          const canvas = document.querySelector('.map-canvas-scroll')
          const svg = document.querySelector('.process-map-svg')
          const viewWidth = Math.max(320, Math.round((panel?.clientWidth || 32) - 32))
          return panel && canvas && svg && svg.clientWidth > 0
            && svg.viewBox.baseVal.width === viewWidth
            && canvas.scrollWidth <= canvas.clientWidth + 2
        })
        const geometry = await page.evaluate(() => {
          const svg = document.querySelector('.process-map-svg')
          const viewBox = svg.viewBox.baseVal
          const bounds = [...svg.querySelectorAll('.workflow-zone-shell, .service-node-shell')].map(shape => ({
            x: Number(shape.getAttribute('x')),
            y: Number(shape.getAttribute('y')),
            width: Number(shape.getAttribute('width')),
            height: Number(shape.getAttribute('height')),
          }))
          return {
            viewport: innerWidth,
            pageWidth: document.documentElement.scrollWidth,
            viewWidth: viewBox.width,
            viewHeight: viewBox.height,
            bounds,
          }
        })
        assert.ok(geometry.pageWidth <= geometry.viewport + 1, `${width}px has no page-level horizontal overflow`)
        assert.ok(geometry.bounds.every(rect => rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= geometry.viewWidth && rect.y + rect.height <= geometry.viewHeight), `${width}px service and family bounds remain in the viewBox`)
        assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, initialCalls, `${width}px resize does not refetch relationships`)
      }

      await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click()
      await page.getByRole('button', { name: 'Show sidebar', exact: true }).waitFor()
      await page.setViewportSize({ width: 1440, height: 1000 })
      await page.waitForFunction(() => {
        const panel = document.querySelector('.map-panel')
        const svg = document.querySelector('.process-map-svg')
        return panel && svg && svg.viewBox.baseVal.width === Math.max(320, Math.round(panel.clientWidth - 32))
      })
      await page.evaluate(() => { document.documentElement.style.zoom = '2' })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '200% zoom does not create page-level overflow')
      assert.equal(app.state.calls.filter(call => call.path === '/api/process/dependency-graph').length, initialCalls)
      assert.notEqual(await map.locator('.dependency-edge').getAttribute('d'), originalPath)
      if (process.env.DUMB_TEST_SCREENSHOT_DIR) {
        await mkdir(process.env.DUMB_TEST_SCREENSHOT_DIR, { recursive: true })
        await page.evaluate(() => { document.documentElement.style.zoom = '1' })
        await page.setViewportSize({ width: 1440, height: 1100 })
        await page.screenshot({
          path: join(process.env.DUMB_TEST_SCREENSHOT_DIR, `after-built-topology-${name}.png`),
          fullPage: true,
          animations: 'disabled',
        })
      }
      assert.deepEqual(errors, [])
    } finally {
      await browser?.close()
      await app.close()
    }
  })

  test(`${name}: process-map visibility pauses Minimal requests and resumes stale full-mode links once`, builtOnly, async () => {
    const app = await fixture({ supported: false, serviceCount: 2 })
    let browser
    let graphRequests = 0
    try {
      const opened = await openBrowser(type, app.origin, { minimalMode: true })
      browser = opened.browser
      const { page, errors } = opened
      await page.addInitScript(() => {
        let visible = true
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visible ? 'visible' : 'hidden' })
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => !visible })
        window.setTestVisibility = value => {
          visible = value
          document.dispatchEvent(new Event('visibilitychange'))
        }
      })
      await page.routeWebSocket('**/ws/status**', socket => {
        socket.send(JSON.stringify({ type: 'status', processes: [
          { process_name: 'DUMB API', status: 'running' },
          ...app.state.services.map(service => ({ process_name: service.process_name, status: 'running' })),
        ] }))
      })
      await page.route('**/api/process/dependency-graph*', async route => {
        // Keep a refresh pending long enough to submit the same action twice in one browser turn.
        await delay(60)
        try { await route.continue() } catch { /* An intentionally superseded request may already be aborted. */ }
      })
      page.on('request', request => {
        try {
          if (new URL(request.url()).pathname === '/api/process/dependency-graph') graphRequests++
        } catch { /* Ignore non-URL internal requests. */ }
      })

      await page.setViewportSize({ width: 1440, height: 1000 })
      await page.goto(app.origin + '/process-map')
      const list = page.locator('.mobile-service-list')
      const inspector = page.getByRole('complementary', { name: 'Selected service details' })
      await page.getByRole('heading', { name: 'Light service list', exact: true }).waitFor()
      await page.waitForFunction(() => document.querySelectorAll('.mobile-service-list button').length === 3)
      await list.getByRole('button', { name: /Plex/ }).click()
      await inspector.getByRole('heading', { name: 'Plex', exact: true }).waitFor()
      assert.equal(await page.evaluate(() => localStorage.getItem('dumb.minimalMode')), 'true')
      assert.equal(graphRequests, 0)

      await page.evaluate(() => window.setTestVisibility(false))
      assert.equal(await page.evaluate(() => document.hidden), true)
      await page.evaluate(() => window.setTestVisibility(true))
      assert.equal(await page.evaluate(() => document.hidden), false)
      assert.equal(graphRequests, 0, 'hiding and resuming a Minimal page does not load relationships')
      await inspector.getByRole('heading', { name: 'Plex', exact: true }).waitFor()
      assert.equal(await list.locator('button').count(), 3, 'Minimal inventory and selected-service state survive visibility changes')

      const waitForGraphRequests = async expected => {
        const deadline = Date.now() + 10000
        while (graphRequests < expected && Date.now() < deadline) await delay(25)
        assert.equal(graphRequests, expected, `expected exactly ${expected} browser graph requests`)
      }
      const waitForRefresh = async expectedApiCalls => {
        await page.waitForFunction(expected => {
          const text = document.querySelector('.map-panel-readout')?.textContent || ''
          return text.includes('3/3 services checked') && text.includes(`${expected} map API calls`)
            && !document.querySelector('.map-refresh')?.disabled
        }, expectedApiCalls)
      }

      await toggleMinimalPreference(page)
      await page.locator('.process-map-svg').waitFor({ state: 'attached' })
      await waitForGraphRequests(3)
      await waitForRefresh(4)
      await inspector.getByText('1 visible links', { exact: false }).waitFor()

      // Vue disables Refresh while loading. Two same-turn clicks model an already queued
      // duplicate UI action and must share one in-flight sweep rather than abort/restart it.
      await page.evaluate(() => {
        const button = document.querySelector('.map-refresh')
        button.disabled = false
        button.click()
        button.disabled = false
        button.click()
      })
      await waitForGraphRequests(6)
      await waitForRefresh(8)
      await delay(100)
      assert.equal(graphRequests, 6, 'duplicate refresh clicks share the same in-flight dependency sweep')
      await inspector.getByRole('heading', { name: 'Plex', exact: true }).waitFor()
      await inspector.getByText('1 visible links', { exact: false }).waitFor()

      await page.evaluate(() => {
        const realNow = Date.now.bind(Date)
        window.__mapTestClock = { origin: realNow(), offset: 6 * 60 * 1000 }
        Date.now = () => window.__mapTestClock.origin + window.__mapTestClock.offset
      })
      await page.evaluate(() => window.setTestVisibility(false))
      await delay(100)
      assert.equal(graphRequests, 6, 'full mode does not refresh stale graph data while the tab is hidden')
      await inspector.getByText('1 visible links', { exact: false }).waitFor()
      await page.evaluate(() => window.setTestVisibility(true))
      await waitForGraphRequests(9)
      await waitForRefresh(12)
      await inspector.getByRole('heading', { name: 'Plex', exact: true }).waitFor()
      await inspector.getByText('1 visible links', { exact: false }).waitFor()

      await page.evaluate(() => { window.__mapTestClock.offset = 12 * 60 * 1000 })
      await toggleMinimalPreference(page)
      await page.getByRole('heading', { name: 'Light service list', exact: true }).waitFor()
      await page.evaluate(() => window.setTestVisibility(false))
      await page.evaluate(() => window.setTestVisibility(true))
      assert.equal(graphRequests, 9, 'a stale graph remains paused through hide and resume in Minimal mode')
      assert.equal(await page.evaluate(() => localStorage.getItem('dumb.minimalMode')), 'true')
      await inspector.getByRole('heading', { name: 'Plex', exact: true }).waitFor()
      await inspector.getByText('1 visible links', { exact: false }).waitFor()
      assert.deepEqual(errors, [])
    } finally {
      await browser?.close()
      await app.close()
    }
  })

  test(`${name}: visible tabs share authenticated status, fail over and isolate other credentials`, builtOnly, async () => {
    const app = await fixture({ supported: false })
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page, errors } = opened
      const context = page.context()
      const connections = []
      await context.routeWebSocket('**/ws/status**', socket => {
        connections.push(socket)
        socket.send(JSON.stringify({ type: 'status', processes: [] }))
      })
      const snapshot = () => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia?.state.value.status?.lastSnapshot
      await page.goto(app.origin + '/')
      await page.waitForFunction(snapshot)
      const follower = await context.newPage()
      await follower.goto(app.origin + '/')
      await follower.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia?.state.value.status?.status === 'connecting')
      const timer = setInterval(() => connections[0].send(JSON.stringify({ type: 'status', processes: [] })), 100)
      try { await follower.waitForFunction(snapshot, null, { timeout: 6000 }) } finally { clearInterval(timer) }
      assert.equal(connections.length, 1)
      await page.close()
      await follower.waitForFunction(async () => (await navigator.locks.query()).held.some(lock => lock.name.startsWith('dumb-feed:')))
      for (let n = 0; n < 80 && connections.length < 2; n++) await delay(50)
      assert.equal(connections.length, 2)
      const other = await context.newPage()
      await other.goto(app.origin + '/?otherSession=1')
      await other.waitForFunction(snapshot, null, { timeout: 6000 })
      assert.equal(connections.length, 3)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })

  test(`${name}: metrics polling pauses in hidden tabs and the socket belongs to the visible Metrics page`, builtOnly, async () => {
    const app = await fixture({ supported: false })
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page, errors } = opened
      await page.addInitScript(() => {
        let visible = true
        Object.defineProperty(document, 'visibilityState', { get: () => visible ? 'visible' : 'hidden' })
        window.setVisible = value => {
          visible = value
          document.dispatchEvent(new Event('visibilitychange'))
        }
        const interval = window.setInterval.bind(window)
        window.setInterval = (fn, ms, ...args) => {
          if (ms === 15000) window.pollMetrics = fn
          return interval(fn, ms, ...args)
        }
      })
      let polls = 0
      let connections = 0
      let closed = 0
      let historyReads = 0
      await page.route('**/api/metrics/history_series?**', route => {
        historyReads++
        return route.fulfill({ json: { items: [{ timestamp: 1 }], timestamps: [1], series: { cpu: [0] } } })
      })
      await page.route('**/api/metrics', route => {
        polls++
        return route.fulfill({ json: { timestamp: Date.now() / 1000, system: {} } })
      })
      await page.routeWebSocket('**/ws/metrics**', socket => {
        assert.equal(new URL(socket.url()).searchParams.get('bootstrap'), 'false')
        connections++
        socket.onClose(() => { closed++ })
        socket.send(JSON.stringify({ type: 'bootstrap', snapshot: { timestamp: Date.now() / 1000, system: {} }, items: [] }))
      })
      const waitUntil = async predicate => {
        for (let count = 0; count < 120 && !predicate(); count++) await delay(50)
        assert.ok(predicate(), JSON.stringify({ polls, connections, closed }))
      }
      await page.goto(app.origin + '/')
      await waitUntil(() => polls === 1)
      await page.waitForFunction(() => !!window.pollMetrics)
      assert.equal(app.state.calls.filter(call => call.path.startsWith('/api/logs')).length, 0)
      await page.evaluate(() => { window.setVisible(false); window.pollMetrics() })
      await delay(200)
      assert.equal(polls, 1)
      await page.evaluate(() => { window.setVisible(true); window.pollMetrics() })
      await waitUntil(() => polls === 2)
      const navigate = path => page.evaluate(path => document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$router.push(path), path)
      await navigate('/metrics')
      await waitUntil(() => connections === 1)
      await page.evaluate(() => window.pollMetrics())
      await delay(200)
      assert.equal(polls, 2)
      await page.evaluate(() => window.setVisible(false))
      await waitUntil(() => closed === 1)
      await page.evaluate(() => window.setVisible(true))
      await waitUntil(() => connections === 2)
      await navigate('/')
      await waitUntil(() => closed === 2)
      assert.equal(historyReads, 1)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })

  test(name + ': expanded cards show policies alongside shared Geek Mode metrics without extra probes', builtOnly, async () => {
    const app = await fixture({ supported: false })
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page, errors } = opened
      const plex = app.state.services[0]
      Object.assign(plex.config, { port: 32400, auto_update: true, auto_update_mode: 'check_only', auto_update_interval: 24 })
      plex.update_status = { next_check_at: Math.floor(Date.now()/1000) + 86400 }
      await page.route('**/api/config/', route => route.fulfill({ json: { dumb: {
        onboarding_completed: true, ui: { sidebar: { geek_mode: true } },
        media_protection: { enabled: true, services: [] },
      } } }))
      await page.route('**/api/process/capabilities', route => route.fulfill({ json: {
        startup_lifecycle: true, media_library_protection: true,
      } }))
      await page.route('**/api/metrics', route => route.fulfill({ json: {
        dumb_managed: [{ name: 'Plex', cpu_percent: 2.35, rss: 67108864, threads: 12 }],
        database_health: { services: [{ process_name: 'Plex', monitoring_enabled: true, pressure: 'healthy', score: 96 }] },
      } }))
      await page.goto(app.origin + '/')
      const card = page.locator('[data-service-name="Plex"] .service-tile')
      await card.getByText('64 MB memory').waitFor({ timeout: 8000 })
      assert.equal(await card.locator('.service-tile__details').count(), 0)
      await page.getByRole('button', { name: 'Expand cards' }).click()
      await card.getByText('Media protection · Enabled').waitFor({ timeout: 5000 })
      const details = await card.innerText()
      for (const text of ['Notify only · 24h', 'Next check', '2.4% CPU', '12 threads', 'DB Healthy 96']) assert.ok(details.includes(text), details)
      await page.setViewportSize({ width: 390, height: 844 })
      // Decorative motion extends past the clip; check rendered content, not the pseudo-element.
      assert.ok(await card.evaluate(el => {
        const bounds = el.getBoundingClientRect()
        return bounds.left >= 0 && bounds.right <= innerWidth &&
          [...el.querySelectorAll('.service-tile__details span, .service-tile__badge, button')].every(item => {
            const rect = item.getBoundingClientRect()
            return !rect.width || (rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1)
          })
      }))
      await page.getByRole('button', { name: 'Compact cards' }).click()
      assert.equal(await card.locator('.service-tile__details').count(), 0)
      assert.equal(app.state.calls.filter(call => call.path.includes('media-protection')).length, 0)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })

  test(`${name}: dashboard retries failed inventory and uses live status before per-card requests`, builtOnly, async () => {
    const app = await fixture({ supported: false })
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page, errors } = opened
      let attempts = 0
      await page.route('**/api/process/processes', route => {
        attempts++
        if (attempts === 1) return route.fulfill({ status: 503, json: {} })
        return route.continue()
      })
      await page.routeWebSocket('**/ws/status**', socket => {
        socket.send(JSON.stringify({ type: 'status', processes: [{ process_name: 'Plex', status: 'stopped' }] }))
      })
      await page.goto(app.origin + '/')
      const alert = page.getByRole('alert', { name: 'Services could not be loaded', exact: true })
      await alert.waitFor()
      await page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia?.state.value.status?.statusByName?.get('Plex')?.status === 'stopped')
      await alert.getByRole('button', { name: 'Retry' }).press('Enter')
      await page.locator('[data-service-name="Plex"] .service-tile[data-service-status="stopped"]').waitFor()
      await page.locator('[data-service-name="DUMB API"] .service-tile[data-service-status="running"]').waitFor()
      assert.equal(attempts, 2)
      assert.equal(app.state.calls.filter(call => call.path === '/api/process/service-status').length, 1)
      const plexCard = page.locator('[data-service-name="Plex"] .service-tile')
      const compactHeight = (await plexCard.boundingBox()).height
      assert.equal(await plexCard.locator('.service-tile__details').count(), 0)
      await page.getByRole('button', { name: 'Expand cards' }).click()
      assert.match(await plexCard.locator('.service-tile__details').innerText(), /1\.0\.0/)
      assert.ok((await plexCard.boundingBox()).height > compactHeight + 40)
      await page.getByRole('button', { name: 'Compact cards' }).waitFor()
      await page.getByRole('button', { name: /Find service/ }).click()
      const input = page.getByRole('searchbox', { name: 'Find service', exact: true })
      await input.fill('Plex')
      await page.getByRole('dialog', { name: 'Command palette' }).getByText('Plex', { exact: true }).first().waitFor()
      await input.press('Escape')
      await page.getByRole('link', { name: /Open live map/ }).click()
      const graph = page.getByRole('region', { name: 'Interactive map of all DUMB services' })
      const connector = graph.locator('svg path[marker-end]')
      await connector.waitFor({ state: 'attached' })
      assert.ok(await connector.evaluate(path => path.getTotalLength() > 0))
      await graph.getByRole('button', { name: /DUMB API:.*Select to inspect relationships/ }).click()
      const inspector = page.getByRole('complementary', { name: 'Selected service details' })
      await inspector.getByRole('heading', { name: 'DUMB API', exact: true }).waitFor()
      await inspector.getByRole('list', { name: 'Visible relationships' }).getByText('Plex', { exact: true }).waitFor()
      await page.getByText(/API fallback/).first().waitFor({ timeout: 20000 })
      const listView = page.getByRole('button', { name: 'List', exact: true })
      await listView.click()
      assert.equal(await listView.getAttribute('aria-pressed'), 'true')
      await page.goto(app.origin + '/settings#dashboard')
      const settings = page.getByTestId('settings-section-dashboard')
      await settings.getByLabel('Show stack health').uncheck()
      await settings.getByLabel('Default service map view').selectOption('list')
      await settings.getByLabel('Show service map').uncheck()
      await page.waitForFunction(() => localStorage.getItem('dashboard.showMap') === 'false')
      await settings.getByLabel('Service cards').selectOption({ label: 'Compact' })
      await page.goto(app.origin + '/')
      await page.locator('div[data-service-name="Plex"]').waitFor()
      assert.equal(await page.locator('[aria-label="Stack health"], a[href="/process-map"]').count(), 0)
      await page.goto(app.origin + '/process-map')
      await page.getByText(/service map is hidden/i).waitFor()
      await page.getByText('Settings → Dashboard').click()
      await settings.getByLabel('Show service map').check()
      await page.waitForFunction(() => localStorage.getItem('dashboard.showMap') === 'true')
      await page.goto(app.origin + '/process-map')
      await page.locator('.mobile-service-list').waitFor({ state: 'visible' })
      await page.waitForFunction(() => [...document.querySelectorAll('.mobile-service-list button')].some(button => button.textContent.includes('Plex')))
      assert.equal(await page.locator('.mobile-service-list').getByRole('button', { name: /Plex/ }).count(), 1, 'The saved list view remains the selected map view after restoring the service map')
      assert.equal(await graph.count(), 0)
      assert.deepEqual(errors, [])
    } finally {
      await browser?.close()
      await app.close()
    }
  })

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
      assert.equal(app.state.setupRechecks, 1, 'Only the deliberate full-checklist entry may send a read-only task recheck')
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
      await page.locator('[data-startup-recheck]').waitFor()
      assert.equal(await banner.count(), 0, 'A clean successful startup must not leave a banner')
      const before = app.state.calls.filter(call => call.path === '/api/process/startup-status').length
      app.state.startup = { ...ready(Date.now() / 1000), services: { Plex: { state: 'failed', reason: 'Current application readiness failed.' } }, current_readiness: { protocol: 1, state: 'degraded', fresh: true, checked_at: Date.now() / 1000 } }
      await banner.getByRole('heading', { name: 'Current service readiness needs attention' }).waitFor()
      assert.ok(app.state.calls.filter(call => call.path === '/api/process/startup-status').length > before)
      assert.match(await banner.innerText(), /Current application readiness failed/)
      app.state.startup = ready(Date.now() / 1000)
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await banner.waitFor({ state: 'hidden' })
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

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': packaged startup and toolbar recheck return to a banner-free dashboard on success', builtOnly, async () => {
    const app = await fixture({ startupControls: true })
    const ready = extra => ({ phase: 'ready', terminal: true, startup_id: 'a'.repeat(64), expected_services: ['Plex'],
      services: { Plex: { state: 'ready' } }, failures: {}, current_readiness: { protocol: 1, state: 'ready', fresh: true, checked_at: Date.now() / 1000 },
      recheck: { state: 'idle' }, startup_history_dismissible: false, ...extra })
    let browser
    try {
      const opened = await openBrowser(type, app.origin); browser = opened.browser
      const { page, errors } = opened
      app.state.startup = ready({ phase: 'stabilizing', terminal: false })
      await page.goto(app.origin + '/')
      const banner = page.locator('[data-startup-status]')
      await banner.getByRole('heading', { name: 'Waiting for service readiness', exact: true }).waitFor()
      app.state.startup = ready()
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await banner.waitFor({ state: 'hidden' })
      const toolbar = page.locator('[data-startup-recheck]')
      await toolbar.waitFor()
      assert.equal(await page.getByRole('button', { name: 'Recheck readiness', exact: true }).count(), 1)
      await capture(page, name, 'startup-clean-ready')
      const accepted = page.waitForResponse(response => new URL(response.url()).pathname === '/api/process/startup-status/recheck')
      await toolbar.click()
      await accepted
      await banner.getByText('Checking current service readiness… No services are started or restarted.', { exact: true }).waitFor()
      assert.equal(await toolbar.isDisabled(), true)
      app.state.startup = ready({ recheck: { state: 'complete', id: 'check_A', completed_at: Date.now() / 1000 } })
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await banner.waitFor({ state: 'hidden' })
      assert.equal(await toolbar.isEnabled(), true)
      assert.equal(await page.getByRole('heading', { name: 'Services ready', exact: true }).count(), 0)
      assert.equal(app.state.calls.filter(call => call.path === '/api/process/startup-status/recheck').length, 1)
      app.state.recheckStatus = 409
      await toolbar.click()
      await banner.getByRole('alert').waitFor()
      assert.match(await banner.innerText(), /HTTP 409/)
      app.state.recheckStatus = 200
      app.state.startup = ready({ phase: 'degraded', failures: { Plex: 'Earlier startup failure; current service is ready.' }, startup_history_subject: 'b'.repeat(64), startup_history_dismissible: true })
      await banner.getByRole('button', { name: 'Retry startup status', exact: true }).click()
      await banner.getByRole('heading', { name: 'Services recovered after startup', exact: true }).waitFor()
      await banner.getByRole('button', { name: 'Dismiss recovered notice', exact: true }).waitFor()
      await capture(page, name, 'startup-recovered-with-dismiss')
      await banner.getByRole('button', { name: 'Dismiss recovered notice', exact: true }).click()
      await banner.waitFor({ state: 'hidden' })
      assert.equal(app.state.historyRecords[0].dismissed, true)
      await capture(page, name, 'startup-dismissed-recovered')
      await page.goto(app.origin + '/settings#notifications')
      await page.getByRole('button', { name: 'Show recovered startup history again', exact: true }).click()
      await banner.getByRole('heading', { name: 'Services recovered after startup', exact: true }).waitFor()
      assert.equal(app.state.historyRecords[0].dismissed, false)
      const expectedMutation = call => (call.method === 'POST' && ['/api/process/startup-status/recheck', '/api/auth/verify'].includes(call.path))
        || (call.method === 'PATCH' && call.path === '/api/preferences/startup-history')
        || (call.method === 'POST' && call.path === '/api/config/' && call.presentationOnly === true)
      assert.deepEqual(app.state.calls.filter(call => call.method !== 'GET' && !expectedMutation(call)), [], 'Only readiness, notice, auth verification and verified sidebar-presentation calls are permitted')
      assertNoMutations(app.state)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': packaged readiness polling never dims the action and queued clicks respect startup identity', builtOnly, async () => {
    const app = await fixture({ startupControls: true })
    const ready = extra => ({ phase: 'ready', terminal: true, startup_id: 'a'.repeat(64), expected_services: ['Plex'],
      services: { Plex: { state: 'ready' } }, failures: {}, current_readiness: { protocol: 1, state: 'ready', fresh: true, checked_at: Date.now() / 1000 },
      recheck: { state: 'idle' }, startup_history_dismissible: false, ...extra })
    let browser, release
    try {
      const opened = await openBrowser(type, app.origin); browser = opened.browser
      const { page, errors } = opened
      app.state.startup = ready()
      await page.goto(app.origin + '/')
      const action = page.locator('[data-startup-recheck]')
      await action.waitFor()
      let hold = true
      await page.route('**/api/process/startup-status', async route => {
        if (hold) { hold = false; await new Promise(resolve => { release = resolve }) }
        await route.continue().catch(() => {})
      })
      const polling = page.waitForRequest(request => new URL(request.url()).pathname === '/api/process/startup-status')
      await polling
      assert.equal(await action.isEnabled(), true, 'The actual five-second GET must not dim the toolbar action')
      assert.equal(app.state.calls.filter(call => call.path.endsWith('/recheck')).length, 0)
      await action.click()
      await action.getByText('Readiness check queued…', { exact: true }).waitFor()
      assert.equal(await action.isDisabled(), true)
      await action.dispatchEvent('click')
      assert.equal(app.state.calls.filter(call => call.path.endsWith('/recheck')).length, 0)
      const accepted = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/startup-status/recheck'))
      release(); release = null
      await accepted
      await action.getByText('Checking readiness…', { exact: true }).waitFor()
      assert.equal(app.state.calls.filter(call => call.path.endsWith('/recheck')).length, 1)
      app.state.startup = ready({ recheck: { id: 'check_A', state: 'complete' } })
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await action.getByText('Recheck readiness', { exact: true }).waitFor()
      hold = true
      const secondRead = page.waitForRequest(request => new URL(request.url()).pathname === '/api/process/startup-status')
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await secondRead
      await action.click()
      await action.getByText('Readiness check queued…', { exact: true }).waitFor()
      app.state.startup = ready({ startup_id: 'c'.repeat(64) })
      release(); release = null
      await page.locator('[data-startup-status]').getByRole('alert').filter({ hasText: 'startup state changed' }).waitFor()
      assert.equal(app.state.calls.filter(call => call.path.endsWith('/recheck')).length, 1, 'A new startup identity requires a new explicit review/click')
      assert.equal(await action.isEnabled(), true)
      assertNoMutations(app.state)
      assert.deepEqual(errors, [])
    } finally { release?.(); await browser?.close(); await app.close() }
  })
}


for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': packaged healthy and dismissed startup results never flash during delayed App freshness ticks', builtOnly, async () => {
    for (const dismissed of [false, true]) {
      const app = await fixture({ startupControls: true }); let browser, page
      Object.defineProperty(app.state, 'startup', { configurable: true, enumerable: true, get: () => ({ phase: dismissed ? 'degraded' : 'ready', terminal: true, startup_id: 'a'.repeat(64), expected_services: ['Plex'], services: { Plex: { state: 'ready' } },
        failures: dismissed ? { Plex: 'Earlier startup failure remains retained as history.' } : {}, startup_history_subject: 'b'.repeat(64), startup_history_dismissible: dismissed,
        current_readiness: { protocol: 1, state: 'ready', fresh: true, checked_at: (Date.now() + 200) / 1000 }, recheck: { state: 'idle' } }) })
      if (dismissed) app.state.historyRecords = [{ kind: 'startup_history', subject: 'b'.repeat(64), dismissed: true, snoozed_until: 0, seen_at: 0, updated_at: Math.floor(Date.now() / 1000) }]
      try {
        const opened = await openBrowser(type, app.origin); browser = opened.browser; page = opened.page
        await installStartupProofClockProbe(page)
        const initial = page.waitForResponse(startupStatusRead)
        await page.goto(app.origin + '/'); await initial
        await page.locator('[data-startup-recheck]').waitFor()
        if (dismissed) await page.waitForFunction(() => { const root = document.querySelector('#__nuxt') || document.querySelector('#app'); const state = root?.__vue_app__?.config.globalProperties.$pinia?.state.value.startupHistoryPreferences; return state?.loaded && state.snapshot?.records.some(record => record.kind === 'startup_history' && record.dismissed) })
        await page.locator('[data-startup-status]').waitFor({ state: 'hidden' })
        const before = app.state.calls.filter(call => call.path === '/api/process/startup-status').length
        await verifyStartupPollsWithoutClockFlash(page)
        assert.ok(app.state.calls.filter(call => call.path === '/api/process/startup-status').length >= before + 2)
        const posts = app.state.calls.filter(call => call.method === 'POST')
        assert.equal(posts.some(call => call.path.startsWith('/api/process/')), false, 'Readiness polling must never submit automatic rechecks or service operations')
        assert.ok(posts.every(call => call.path === '/api/auth/verify' || call.readOnlyMetadata === true || call.presentationOnly === true), 'Only the existing auth handshake and classified dashboard metadata/presentation requests are allowed')
        assert.deepEqual(app.state.unexpectedMutations, [])
        assert.deepEqual(opened.errors, [])
      } finally { await releaseStartupProofClockProbe(page); await browser?.close(); await app.close() }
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
  test(name + ': packaged App binds current required rosters while preserving immutable boot history', builtOnly, async () => {
    for (const history of [false, true]) {
      const app = await fixture({ startupControls: true }); let browser, selection = 'source'
      Object.defineProperty(app.state, 'startup', { configurable: true, enumerable: true, get: () => rosterSnapshot(history, selection) })
      try {
        const opened = await openBrowser(type, app.origin); browser = opened.browser
        const { page, errors } = opened, banner = page.locator('[data-startup-status]')
        const first = page.waitForResponse(startupStatusRead)
        await page.goto(app.origin + '/'); await first; await page.locator('[data-startup-recheck]').waitFor()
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
          await page.waitForFunction(() => document.querySelector('[data-startup-status]')?.classList.contains('startup-status-error'))
          assert.equal(await banner.getByRole('button', { name: 'Dismiss recovered notice', exact: true }).count(), 0)
        }
        assert.equal(app.state.calls.some(call => call.method === 'POST' && call.path.startsWith('/api/process/')), false)
        assert.deepEqual(app.state.unexpectedMutations, [])
        assert.deepEqual(errors, [])
      } finally { await browser?.close(); await app.close() }
    }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': shared appearance follows status and respects a browser override', builtOnly, async () => {
    const app = await fixture({ supported: false })
    let browser
    try {
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page, errors } = opened
      let socket
      let theme = 'forest'
      const send = () => socket.send(JSON.stringify({ type: 'status', processes: [], appearance_theme: theme }))
      await page.context().routeWebSocket('**/ws/status**', ws => { socket = ws; send() })
      const writes = []
      await page.route('**/api/config/', route => {
        if (route.request().method() !== 'POST') return route.fallback()
        const payload = route.request().postDataJSON()
        if (!payload.updates?.dumb?.ui?.appearance_theme) return route.fallback()
        writes.push(payload)
        return route.fulfill({ status: writes.length === 3 ? 409 : 200, json: {} })
      })
      const choice = value => page.waitForFunction(id => document.documentElement.dataset.appearanceChoice === id, value, {timeout: 6000})
      await page.goto(app.origin + '/settings#appearance')
      await choice('forest')
      const scope = page.getByLabel('Apply theme to')
      assert.equal(await scope.inputValue(), 'shared')
      const palette = label => page.locator('.appearance-theme-card').filter({hasText: label}).first().click()
      await palette('Dracula')
      await choice('dracula')
      assert.deepEqual(writes, [{updates:{dumb:{ui:{appearance_theme:'dracula'}}}}])
      await scope.selectOption('browser')
      await palette('Night')
      await choice('night')
      theme = 'retro'
      send()
      await page.waitForFunction(() => localStorage.getItem('dmbdb.appearance.shared') === 'retro')
      await page.reload()
      await choice('night')
      assert.equal(await scope.inputValue(), 'browser')
      assert.equal(writes.length, 1)
      await scope.selectOption('shared')
      await choice('retro')
      theme = 'light'
      send()
      await choice('light')
      await scope.selectOption('browser')
      await palette('Dim')
      await page.getByRole('button', {name:'Use this theme for all browsers'}).click()
      await page.waitForFunction(() => localStorage.getItem('dmbdb.appearance.theme') === null)
      assert.equal(writes[1].updates.dumb.ui.appearance_theme, 'dim')
      await palette('Night')
      await page.getByText('Could not save the shared theme. Try again.').waitFor()
      await choice('dim')
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': packaged service artwork decodes locally and About serves the notices', builtOnly, async () => {
    const brands = ['Plex', 'Silo', 'Authelia', 'Jellyfin', 'Deluge', 'qBittorrent', 'Sonarr', 'Radarr', 'Bazarr', 'Lidarr', 'Readarr', 'Whisparr']
    const app = await fixture({ supported: false, serviceCount: brands.length })
    let browser
    try {
      app.state.services.forEach((service, i) => {
        service.process_name = service.config.process_name = brands[i]
        service.config_key = brands[i].toLowerCase()
      })
      const opened = await openBrowser(type, app.origin)
      browser = opened.browser
      const { page, errors } = opened
      await page.goto(app.origin + '/')
      await page.waitForFunction(() => {
        const logos = [...document.images].filter(img => img.getAttribute('src')?.startsWith('/images/service-logos/') && img.naturalWidth)
        const apiLogo = document.querySelector('.service-tile__identity img[src="/images/dumb-logo.png"]')
        return apiLogo?.naturalWidth > 0 && new Set(logos.map(img => img.src)).size === 12
      })
      await page.goto(app.origin + '/settings#about')
      const nav = page.getByRole('navigation', { name: 'Settings categories' })
      await nav.getByRole('button', { name: 'Display' }).waitFor()
      await page.evaluate(() => document.fonts.ready)
      const offsets = await nav.getByRole('button').evaluateAll(buttons => buttons.map(button => {
        const label = document.createRange()
        label.selectNodeContents(button.lastChild)
        return label.getBoundingClientRect().left - button.getBoundingClientRect().left
      }))
      assert.equal(offsets.length, 6)
      assert.ok(Math.max(...offsets) - Math.min(...offsets) < 1, offsets.join(', '))
      const notices = page.locator('[data-in-app-notices]:visible')
      for (const button of await nav.getByRole('button').all()) {
        await button.click()
        await page.waitForFunction(() => document.activeElement?.matches('.settings-section-toggle'))
        assert.equal(await notices.count(), /Notifications/.test(await button.innerText()) ? 1 : 0)
      }
      await page.getByLabel('Find a setting').fill('icon attribution')
      await nav.getByRole('button', { name: 'Service artwork and licenses' }).click()
      const panel = page.getByTestId('settings-section-service-artwork')
      await panel.getByText('Artwork sources and notices').waitFor()
      const credits = await panel.innerText()
      for (const brand of brands) assert.ok(credits.includes(brand), brand)
      const links = await panel.locator('a[href^="/"]').evaluateAll(items => items.map(item => item.href))
      assert.ok(links.length >= 4)
      for (const url of links) {
        assert.equal(new URL(url).origin, app.origin)
        const response = await page.request.get(url)
        assert.equal(response.status(), 200)
        assert.match(response.headers()['content-type'], /^text\/(plain|markdown)/)
      }
      assert.deepEqual(errors, [])
      assertNoMutations(app.state)
    } finally { await browser?.close(); await app.close() }
  })
}

// Simulate the browser-local preference changing in a second Settings tab.
async function toggleMinimalPreference(page) {
  await page.evaluate(() => {
    const key = 'dumb.minimalMode'
    const oldValue = localStorage.getItem(key)
    const newValue = oldValue === 'true' ? 'false' : 'true'
    localStorage.setItem(key, newValue)
    dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }))
  })
}
