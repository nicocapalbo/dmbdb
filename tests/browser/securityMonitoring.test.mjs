import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import http from 'node:http'
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { chromium, firefox } from 'playwright'
import { loadProxyHarness } from '../support/proxyHarness.mjs'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

const built = process.env.DUMB_TEST_BUILT === '1'
const disabled = {
  profile: 'disabled', processes_sec: 0, network_sec: 0, accounts_sec: 0, posture_sec: 0,
  integrity_sec: 0, files_sec: 0, expanded: false, baseline: false, sensors: false, audit: false,
  notify: 'off', sensitivity: 'balanced', integrity_hour: -1, history_days: 0, audit_days: 90,
  findings_days: 90, cooldown_min: 30, max_mb: 150,
}
const presets = {
  disabled, standard: { ...disabled, profile: 'standard', network_sec: 10, processes_sec: 5, history_days: 7 },
  minimal: { ...disabled, profile: 'minimal', processes_sec: 30 },
}
const finding = {
  id: 7, section: 'findings', severity: 'high', service: 'Media', rule: 'unexpected-listener',
  summary: 'Unexpected TCP listener', status: 'open', pid: 13, remediation: 'Check expected ports.',
  last_seen: 1767225600, first_seen: 1767225540, count: 2,
}
const socket = { key: 'socket', service: 'Media', severity: 'info', scope: 'private', summary: 'TCP peer 192.0.2.4', direction: 'unknown' }
let api, frontend, child, origin, state, traefik
const unexpected = []
const listen = async server => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}
const close = server => new Promise(resolve => {
  if (!server?.listening) return resolve()
  server.close(resolve)
  server.closeAllConnections()
})

before(async () => {
  api = http.createServer(async (req, res) => {
    const path = req.url.split('?')[0]
    res.setHeader('Content-Type', 'application/json')
    const send = (value, status = 200) => { res.statusCode = status; res.end(JSON.stringify(value)) }
    let raw = ''
    for await (const chunk of req) raw += chunk
    if (path === '/health') return send({ status: 'healthy' })
    if (path === '/auth/status') return send({ enabled: true, has_users: true, mode: 'local' })
    if (path === '/auth/verify') return send({ valid: true, username: 'fixture_operator' })
    if (path === '/config/onboarding-status') return send({ needs_onboarding: false, completed: true, onboarding_completed: true })
    if (path === '/config/') return send({ dumb: { onboarding_completed: true, ui: { sidebar: {} } } })
    if (path === '/process/processes') return send({ processes: [{ process_name: 'DUMB API', config_key: 'dumb', config: { enabled: true, onboarding_completed: true } }] })
    if (path === '/process/startup-status') return send({ phase: 'ready', terminal: true, expected_services: [], services: {} })
    if (path === '/process/capabilities') return send({ security_monitoring_protocol: 1, security_monitoring: state.supported })
    if (!path.startsWith('/security/')) return send({})
    if (req.headers.cookie || req.headers['x-dumb-ui-service'] || req.headers.authorization !== 'Bearer fixture-dashboard') return send({}, 403)
    const payload = raw ? JSON.parse(raw) : null
    state.calls.push({ method: req.method, path: req.url, payload })
    if (path === '/security/status') return send({ version: 1, available: state.available })
    if (state.denied) return send({}, 403)
    if (path === '/security/overview' && state.holdRefresh) await state.holdRefresh
    if (path === '/security/overview') return send({
      lxc_guest_available: state.lxcAvailable,
      installation_id: state.installation, revision: state.revision, settings: state.settings, presets, health: { state: 'monitoring', last_scan: 1767225600 },
      coverage: { network: 'Shared namespace' }, counts: { high: 1 }, findings: [finding],
      inventory: { network: [socket], processes: [] },
    })
    if (path === '/security/history' && req.method === 'POST') return send({ items: [finding], total: 1 })
    if (path === '/security/settings' && req.method === 'PUT') {
      if (payload.expected_revision !== state.revision || payload.expected_installation_id !== state.installation) return send({}, 409)
      if (state.lxcAvailable === undefined && 'lxc_guest' in payload.settings) return send({}, 422)
      if (!state.lxcAvailable && payload.settings.lxc_guest) return send({}, 422)
      state.settings = { ...presets[payload.settings.profile], ...payload.settings }
      state.revision += 'x'
      return send(state.settings)
    }
    if (path === '/security/action' && req.method === 'POST') return send({ ok: true, network: [socket] })
    return send({}, 404)
  })
  api.on('upgrade', (_request, socket) => socket.destroy())
  const apiUrl = await listen(api)
  traefik = http.createServer((req, res) => {
    if (req.headers.authorization || req.url.includes('security')) unexpected.push('Security request or bearer on service upstream')
    res.writeHead(404).end()
  })
  const traefikUrl = await listen(traefik)
  if (built) {
    child = spawn(process.execPath, ['.output/server/index.mjs'], {
      env: { PATH: process.env.PATH, NODE_ENV: 'production', NITRO_HOST: '127.0.0.1', NITRO_PORT: '0',
        DUMB_API_URL: apiUrl, DMB_API_URL: apiUrl, DUMB_TRAEFIK_URL: traefikUrl },
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    let output = ''
    child.stdout.on('data', data => { output = (output + data).slice(-4096) })
    for (let attempt = 0; attempt < 120 && !origin; attempt++) {
      await delay(100)
      origin = output.match(/Listening on (http:\/\/127\.0\.0\.1:\d+)(?=\/|\s)/)?.[1]
    }
    assert.ok(origin, 'Packaged dashboard did not start')
  } else {
    const harness = await loadProxyHarness({ apiUrl, traefikUrl })
    const bundle = await buildVueComponentHarness(`
      import { createApp } from 'vue'
      import Security from '~/pages/dumb-security.vue'
      import axios from 'axios'
      axios.defaults.headers.common.Authorization = 'Bearer fixture-dashboard'
      createApp(Security).mount('#app')
    `, { modules: {
      '~/services/useService.js': "export default () => ({processService: {getCapabilities: async () => (await fetch('/api/process/capabilities')).json()}})",
    } })
    frontend = http.createServer((req, res) => {
      if (req.url === '/fixture.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(bundle)
      if (req.url === '/dumb-security') return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<div id="app"></div><script type="module" src="/fixture.js"></script>')
      harness.handler({ node: { req, res } }).then(() => { if (!res.headersSent) res.writeHead(404).end() })
    })
    origin = await listen(frontend)
  }
})

after(async () => {
  if (child && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, 'exit')
    const force = setTimeout(() => child.kill('SIGKILL'), 4000)
    try { child.kill('SIGTERM'); await exited } finally { clearTimeout(force) }
  }
  await close(frontend)
  await close(api)
  await close(traefik)
})

for (const [name, engine] of [['Chromium', chromium], ['Firefox', firefox]]) {
  test(name + ': gated Security views, investigations, privacy and settings', { timeout: 90000 }, async t => {
    state = { supported: false, available: false, calls: [], settings: disabled, installation: 'fixture-monitor', revision: 'a' }
    const browser = await engine.launch()
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width: 1190, height: 880 } })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.fulfill({ status: 200, json: [] }))
    await page.addInitScript(() => {
      localStorage.setItem('dumb_access_token', 'fixture-dashboard')
      localStorage.setItem('dumb_remember_me', 'true')
    })
    const routed = await fetch(origin + '/api/dumb-security/status', {
      headers: { authorization: 'Bearer fixture-dashboard', cookie: 'dumb_ui_service=traefik_proxy_admin; tpa-admin-session=fixture',
        'x-dumb-ui-service': 'traefik_proxy_admin', referer: origin + '/ui/traefik_proxy_admin/' },
    })
    assert.equal(routed.status, 200)
    assert.match(routed.headers.get('cache-control'), /no-store/)
    assert.equal(state.calls.pop().path, '/security/status')
    await page.goto(origin + '/dumb-security')
    const main = page.locator('main.security')
    const click = label => main.getByRole('button', { name: label, exact: true }).click()
    await main.getByText(/does not advertise/).waitFor()
    assert.deepEqual(state.calls, [])
    state.supported = true
    await click('Retry')
    await main.getByText(/Enable DUMB authentication/).waitFor()
    assert.deepEqual(state.calls.map(call => call.path), ['/security/status'])
    state.available = true
    await click('Retry')
    await click('Configure monitoring')
    await click('Custom')
    assert.equal(await main.getByLabel('Include this dedicated LXC').count(), 0)
    await main.getByLabel('Accept external sensor events').check()
    await main.getByText(/External sensors require process attribution/).waitFor()
    assert.equal(await main.getByRole('button', { name: 'Save settings' }).isDisabled(), true)
    await click('Standard')
    await main.getByLabel('Network (0 or').fill('1')
    assert.equal(await main.getByRole('button', { name: 'Save settings' }).isDisabled(), true)
    await main.getByLabel('Network (0 or').fill('12')
    let release
    state.holdRefresh = new Promise(resolve => { release = resolve })
    try {
      await click('Save settings')
      await main.getByText('Settings saved.').waitFor()
      assert.equal(await main.getByLabel('Network (0 or').isDisabled(), true)
    } finally { release() }
    await main.getByLabel('Network (0 or').fill('14')
    assert.equal(await main.getByLabel('Network (0 or').inputValue(), '14')
    await click('Discard changes')
    assert.equal(await main.getByLabel('Network (0 or').inputValue(), '12')
    assert.deepEqual(state.settings, { ...presets.standard, profile: 'custom', network_sec: 12 })
    await click('Overview')
    await main.locator('summary').first().click()
    await click('Add exception')
    await main.getByLabel('Reason').fill('Approved local helper')
    await click('Confirm add exception')
    await main.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.deepEqual(state.calls.find(call => call.path === '/security/action').payload,
      { action: 'suppress', expected_installation_id: 'fixture-monitor', reason: 'Approved local helper', id: 7, hours: 24 })
    await click('Related activity')
    await main.getByText('1 matching record', { exact: true }).waitFor()
    assert.equal(state.calls.filter(call => call.path === '/security/history').at(-1).payload.service, 'Media')
    await main.getByLabel('Search records').fill('fixture name')
    await click('Search history')
    await main.getByText('1 matching record', { exact: true }).waitFor()
    assert.equal(state.calls.filter(call => call.path === '/security/history').at(-1).payload.q, 'fixture name')
    assert.equal(page.url(), origin + '/dumb-security')
    await click('Network')
    await main.getByText('TCP peer 192.0.2.4').waitFor()
    await click('Activity')
    await click('Settings')
    await click('Purge history')
    await click('Cancel')
    assert.ok(!state.calls.some(call => call.payload?.action === 'purge'))
    await click('Minimal')
    await main.getByText(/Minimal checks listeners/).waitFor()
    await click('Custom')
    await main.getByText(/All scheduled listener and connection checks are off/).waitFor()
    await click('Minimal')
    await click('Save settings')
    await main.getByText('Settings saved.').waitFor()
    await click('Network')
    await click('Scan now')
    assert.equal(await main.getByRole('button', { name: 'Scan now' }).isDisabled(), true)
    await main.getByText(/Snapshot taken/).waitFor()
    assert.ok(state.calls.some(call => call.payload?.action === 'scan_network'))
    if (built) {
      await page.setViewportSize({ width: 360, height: 760 })
      for (const view of ['Network', 'Activity', 'Settings', 'Overview']) {
        await click(view)
        assert.ok(await main.evaluate(el => el.scrollWidth <= el.clientWidth + 1), view + ' fits a narrow screen')
      }
    }
    await click('Settings')
    await click('Purge history')
    state.installation = 'replacement'
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await main.getByText(/DUMB installation changed/).waitFor()
    assert.equal(await main.getByRole('dialog').count(), 0)
    assert.ok(!state.calls.some(call => call.payload?.action === 'purge'))
    await click('Retry')
    await click('Settings')
    await click('Standard')
    state.revision = 'another-policy'
    await click('Save settings')
    await main.getByText(/Installation or policy changed/).waitFor()
    assert.equal(state.settings.profile, 'minimal')
    await click('Retry')
    await main.getByText('Unresolved findings').waitFor()
    await page.evaluate(() => window.dispatchEvent(new StorageEvent('storage', { key: 'dumb_access_token' })))
    await main.getByText(/session changed/).waitFor()
    assert.equal(await main.locator('summary').count(), 0)
    await click('Retry')
    await main.getByText('Unresolved findings').waitFor()
    state.denied = true
    await click('Refresh snapshot')
    await main.getByText(/requires a signed-in/).waitFor()
    assert.equal(await main.locator('summary').count(), 0)
    for (const call of state.calls.filter(call => call.method === 'PUT')) {
      assert.equal('lxc_guest' in call.payload.settings, false)
    }
    assert.deepEqual(unexpected, [])
    assert.deepEqual(errors, [])
  })

  test(name + ': LXC monitoring needs consent, preserves it across active profiles and permits fallback opt-out', { timeout: 90000 }, async t => {
    state = {
      supported: true, available: true, calls: [], installation: 'fixture-monitor', revision: 'a',
      lxcAvailable: true, settings: { ...disabled, lxc_guest: false },
    }
    const browser = await engine.launch()
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width: 390, height: 780 } })
    page.setDefaultTimeout(12000)
    await page.route('**/*', route => new URL(route.request().url()).origin === origin
      ? route.continue() : route.fulfill({ status: 200, json: [] }))
    await page.addInitScript(() => {
      localStorage.setItem('dumb_access_token', 'fixture-dashboard')
      localStorage.setItem('dumb_remember_me', 'true')
    })
    await page.goto(origin + '/dumb-security')
    const main = page.locator('main.security')
    const option = main.getByRole('checkbox', { name: 'Include this dedicated LXC' })
    const button = name => main.getByRole('button', { name, exact: true })
    const save = async () => {
      const previous = state.revision
      await button('Save settings').click()
      await main.getByText('Unsaved changes').waitFor({ state: 'hidden' })
      const { payload } = state.calls.filter(call => call.method === 'PUT').at(-1)
      assert.equal(payload.expected_revision, previous)
      assert.equal(payload.expected_installation_id, state.installation)
      return payload.settings
    }
    await button('Configure monitoring').click()
    assert.equal(await option.count(), 0)
    await button('Standard').click()
    assert.equal(await option.isChecked(), false)
    await main.getByText(/including unrelated services/).waitFor()
    await option.check()
    await button('Minimal').click()
    assert.equal(await option.isChecked(), true)
    assert.deepEqual(await save(), { profile: 'minimal', lxc_guest: true })
    await button('Standard').click()
    await main.getByLabel('Network (0 or').fill('12')
    assert.equal(await option.isChecked(), true)
    assert.deepEqual(await save(), { ...presets.standard, profile: 'custom', network_sec: 12, lxc_guest: true })

    state.lxcAvailable = false
    await button('Refresh snapshot').click()
    await main.getByText(/Guest-wide monitoring is unavailable/).waitFor()
    assert.equal(await option.isChecked(), true)
    await button('Minimal').click()
    assert.equal(await button('Save settings').isDisabled(), true)
    await option.uncheck()
    assert.equal(await option.isDisabled(), true)
    assert.deepEqual(await save(), { profile: 'minimal', lxc_guest: false })
    await option.waitFor({ state: 'hidden' })

    state.lxcAvailable = true
    await button('Refresh snapshot').click()
    await option.check()
    assert.deepEqual(await save(), { profile: 'minimal', lxc_guest: true })
    await button('Disabled').click()
    assert.equal(await option.count(), 0)
    assert.deepEqual(await save(), { profile: 'disabled', lxc_guest: false })
    await button('Standard').click()
    assert.equal(await option.isChecked(), false)
    assert.deepEqual(unexpected, [])
  })
}
