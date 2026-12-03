import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { chromium, firefox } from 'playwright'

const folder = '/mnt/media/Movies'
const fields = [
  ...['admin_username', 'admin_email', 'admin_password', 'api_key'].map(name => ({ key: 'silo::' + name, resource_id: 'silo', service_key: 'silo', type: ['admin_password', 'api_key'].includes(name) ? 'password' : 'string', label: name })),
  { key: 'silo::libraries', resource_id: 'silo', service_key: 'silo', type: 'libraries', label: 'Silo movie and TV libraries', optional: true, configured: true, path_browser: true, supports_language: false, supports_scan_on_create: true, requires_scan_on_create: true, media_types: ['movie', 'show'] },
]
const action = (name, keys, extra = {}) => ({ id: 'silo::' + name, source: 'silo', service_key: 'silo', action: name, label: name === 'account' ? 'Create Silo administrator' : 'Create Silo media libraries', input_fields: keys.map(key => 'silo::' + key), required: true, automation: 'after_input', execution: 'waiting_input', verification: 'not_checked', ...extra })

for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: packaged Silo setup keeps account, folder draft and explicit library creation separate`, { skip: process.env.DUMB_TEST_BUILT !== '1', timeout: 90000 }, async () => {
    const run = { run_id: 'packaged-silo-run', status: 'waiting_input', values: { 'silo::libraries': [{ name: 'Movies', media_type: 'movie', paths: [folder], create_if_missing: true, scan_on_create: false }] }, checks: [], services: [{ id: 'silo', service_key: 'silo', process_name: 'Silo Server', name: 'Silo Server', selected: true }], arrangement_schema: { fields }, actions: [action('account', ['admin_username', 'admin_email', 'admin_password', 'api_key']), action('libraries', ['libraries', 'api_key'], { prerequisites: ['silo::account'], missing_inputs: ['silo::libraries'] })] }
    const calls = []
    const api = http.createServer(async (request, response) => {
      const url = new URL(request.url, 'http://fixture.invalid')
      const pathname = url.pathname.startsWith('/api/') ? url.pathname.slice(4) : url.pathname
      response.setHeader('content-type', 'application/json')
      const send = value => response.end(JSON.stringify(value))
      let raw = ''; for await (const chunk of request) raw += chunk
      const body = raw ? JSON.parse(raw) : {}
      calls.push({ method: request.method, path: pathname, operation: body.operation, keys: Object.keys(body.values || {}) })
      if (pathname === '/auth/status') return send({ enabled: false, has_users: true })
      if (pathname === '/health') return send({ status: 'healthy' })
      if (pathname === '/process/processes') return send({ processes: [{ process_name: 'DUMB API', config_key: 'dumb', version: 'v2.24.0', repo_url: 'https://github.com/I-am-PUID-0/DUMB', config: { enabled: true, onboarding_completed: true } }, { process_name: 'Silo Server', config_key: 'silo', config: { enabled: true } }] })
      if (pathname === '/process/startup-status') return send({ phase: 'ready', terminal: true, expected_services: [], services: {} })
      if (pathname === '/config/onboarding-status') return send({ needs_onboarding: false, completed: true, onboarding_completed: true })
      if (pathname === '/process/capabilities') return send({ api_version: '2.24.0', setup_arrangements: true })
      if (pathname === '/process/setup/library-paths') {
        const current = url.searchParams.get('path') || '/mnt/media'
        return send({ resource_id: 'silo', path: current, parent_path: '/mnt/media', entries: current === folder ? [{ name: 'Kids', path: folder + '/Kids' }] : [], roots: [{ label: 'Media', path: '/mnt/media' }], truncated: false })
      }
      const prefix = '/process/setup/runs/'
      if (pathname.startsWith(prefix)) {
        if (request.method === 'POST' && pathname.includes('/actions/')) {
          const current = run.actions.find(item => item.id === decodeURIComponent(pathname.split('/actions/')[1]))
          if (body.operation === 'apply') {
            await delay(350)
            if (current.action === 'account') {
              Object.assign(current, { execution: 'applied', verification: 'passed', reason: 'Administrator created and checked. Libraries are a separate step.' })
              run.values['silo::api_key'] = '[configured]'
            } else {
              const selected = body.values['silo::libraries'] || []
              if (selected.length && selected.every(library => library.create_if_missing === true && library.scan_on_create === true)) {
                run.values['silo::libraries'] = selected
                Object.assign(current, { execution: 'applied', verification: 'passed', missing_inputs: [], reason: 'Selected libraries were created and confirmed by native readback.' })
              } else Object.assign(current, { execution: 'waiting_input', verification: 'not_checked', reason: 'Initial-scan approval is missing. No libraries were created.' })
            }
          }
        }
        return send(run)
      }
      return send({})
    })
    api.listen(0, '127.0.0.1'); await once(api, 'listening')
    const portServer = http.createServer(); portServer.listen(0, '127.0.0.1'); await once(portServer, 'listening')
    const port = portServer.address().port; await new Promise(resolve => portServer.close(resolve))
    const origin = `http://127.0.0.1:${port}`, apiOrigin = `http://127.0.0.1:${api.address().port}`
    let browser, child, output = ''
    try {
      child = spawn(process.execPath, ['.output/server/index.mjs'], { env: { PATH: process.env.PATH, NODE_ENV: 'production', NITRO_HOST: '127.0.0.1', NITRO_PORT: String(port), DUMB_API_URL: apiOrigin, DMB_API_URL: apiOrigin, DUMB_TRAEFIK_URL: apiOrigin }, stdio: ['ignore', 'pipe', 'pipe'] })
      for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-2000) })
      let ready = false
      for (let attempt = 0; attempt < 100; attempt++) {
        if (child.exitCode !== null) throw new Error('Built frontend exited: ' + output)
        try { if ((await fetch(origin + '/api/health')).ok) { ready = true; break } } catch {}
        await delay(100)
      }
      assert.equal(ready, true)
      browser = await browserType.launch()
      const page = await browser.newPage({ viewport: { width: 1100, height: 900 } })
      const errors = []; page.on('pageerror', error => errors.push(error.message))
      await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
      await page.goto(origin + '/setup-connections')
      const current = page.locator('[data-setup-walkthrough-action]')
      await current.getByRole('heading', { name: 'Create Silo administrator', exact: true }).waitFor()
      await current.getByLabel('admin_username', { exact: true }).fill('example-admin')
      await current.getByLabel('admin_email', { exact: true }).fill('admin@example.test')
      await current.getByLabel('admin_password', { exact: true }).fill('private-packaged-fixture-password')
      await current.locator('[data-setup-apply-jump]').click()
      await current.locator('[data-setup-apply]').click()
      await current.locator('[data-setup-apply-result="success"]').waitFor()
      assert.equal(calls.find(call => call.operation === 'apply').keys.includes('silo::libraries'), false)
      assert.equal(run.actions[1].verification, 'not_checked')
      await page.getByRole('button', { name: 'Next step', exact: true }).click()
      await current.getByRole('heading', { name: 'Create Silo media libraries', exact: true }).waitFor()
      assert.match(await current.locator('[data-setup-field="silo::libraries"]').innerText(), /Needed for this step/)
      await current.locator('[data-setup-browse-folders]').click()
      const picker = page.locator('[data-setup-directory-picker]')
      await picker.locator('[data-setup-directory-entry]').click()
      await picker.locator('[data-setup-directory-current]').getByText(folder + '/Kids', { exact: true }).waitFor()
      await picker.locator('[data-setup-directory-select]').click()
      assert.equal(run.values['silo::libraries'][0].paths.length, 1, 'Browsing must only update the local draft')
      await current.locator('[data-setup-apply-jump]').click()
      await current.locator('[data-setup-apply]').click()
      await current.locator('[data-setup-apply-result="input"]').waitFor()
      assert.match(await current.locator('[data-setup-apply-result]').innerText(), /No libraries were created/)
      await current.getByRole('checkbox', { name: 'Scan this new library after creation', exact: true }).check()
      await current.locator('[data-setup-apply]').click()
      await current.locator('[data-setup-apply-result="success"]').waitFor()
      assert.deepEqual(run.values['silo::libraries'][0].paths, [folder, folder + '/Kids'])
      assert.equal(run.values['silo::libraries'][0].scan_on_create, true)
      assert.equal(new URL(page.url()).pathname, '/setup-connections')
      assert.equal(calls.some(call => call.method === 'POST' && /setup\/plan|start-core|\/setup\/runs$/.test(call.path)), false)
      assert.doesNotMatch(await page.evaluate(() => JSON.stringify({ ...localStorage })), /private-packaged-fixture-password|\/mnt\/media/)
      await page.setViewportSize({ width: 430, height: 900 })
      const hideSidebar = page.getByRole('button', { name: 'Hide sidebar', exact: true })
      if (await hideSidebar.count()) await hideSidebar.click()
      await page.getByRole('button', { name: 'Show sidebar', exact: true }).waitFor()
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      if (process.env.DUMB_ACTION_SCREENSHOT_DIR) {
        await mkdir(process.env.DUMB_ACTION_SCREENSHOT_DIR, { recursive: true })
        await page.screenshot({ path: path.join(process.env.DUMB_ACTION_SCREENSHOT_DIR, name + '-packaged-library-success.png'), fullPage: true })
      }
      assert.deepEqual(errors, [])
    } finally {
      await browser?.close()
      if (child && child.exitCode === null) { child.kill('SIGTERM'); await once(child, 'exit') }
      await new Promise(resolve => { api.close(resolve); api.closeAllConnections() })
    }
  })
}
