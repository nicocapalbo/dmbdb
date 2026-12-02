import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium, firefox } from 'playwright'
import { startSiloProxyFixture } from '../support/siloProxyFixture.mjs'

for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: renamed Silo cold worker and iframe use public routing proof without dashboard credentials`, { timeout: 60000 }, async () => {
    const app = await startSiloProxyFixture({ dashboardAuthEnabled: true })
    let browser
    try {
      browser = await browserType.launch({ headless: true })
      const context = await browser.newContext()
      const worker = await context.request.get(app.origin + '/ui/cinema_server/sw.js', { headers: { 'Service-Worker': 'script', 'Sec-Fetch-Dest': 'serviceworker' } })
      assert.equal(worker.status(), 200)
      assert.match(await worker.text(), /isolateClients/)
      const page = await context.newPage()
      await page.goto(app.origin + '/api/health')
      await page.evaluate(() => localStorage.setItem('dumb_access_token', 'dashboard-storage-only'))
      await page.setContent('<iframe src="/ui/cinema_server/" referrerpolicy="same-origin"></iframe>')
      const frame = page.frames().find(frame => frame !== page.mainFrame())
      await frame.getByRole('button', { name: 'Sign in' }).click()
      await frame.getByRole('heading', { name: 'Library' }).waitFor()
      assert.equal(await frame.evaluate(() => window.initialRouterPath), '/')
      assert.equal(await frame.evaluate(() => localStorage.getItem('dumb_access_token')), null)
      assert.equal(await page.evaluate(() => localStorage.getItem('access_token')), null)
      await context.addCookies([{ name: 'dumb_access_token', value: 'cold-worker-dashboard-cookie', url: app.origin }])
      const socket = await frame.evaluate(() => window.openSocket())
      assert.match(socket.path, /^\/service\/ui\/cinema_server\/api\/v2\/events\/ws$/)
      assert.ok(app.metadataRequests.some(row => row.path.endsWith('/cinema_server')))
      assert.ok(app.metadataRequests.every(row => !row.headers.authorization && !row.headers.cookie))
      assert.ok(app.requests.every(row => !String(row.headers.cookie || '').includes('dashboard-storage-only')))
      assert.ok(app.requests.every(row => !String(row.headers.cookie || '').includes('cold-worker-dashboard-cookie')))
    } finally { await browser?.close(); await app.close() }
  })

  test(`${name}: unavailable routing proof never falls back to a generic renamed Silo document`, { timeout: 60000 }, async () => {
    const app = await startSiloProxyFixture({ dashboardAuthEnabled: true, proofUnavailable: true })
    let browser
    try {
      browser = await browserType.launch({ headless: true })
      const page = await browser.newPage()
      await page.goto(app.origin + '/api/health')
      const loaded = page.waitForResponse(response => response.url() === app.origin + '/ui/cinema_server/')
      await page.setContent('<iframe src="/ui/cinema_server/" referrerpolicy="same-origin"></iframe>')
      const response = await loaded
      assert.equal(response.status(), 503)
      const frame = page.frames().find(frame => frame !== page.mainFrame())
      assert.match(await frame.locator('body').innerText(), /routing cannot be confirmed/)
      assert.equal(app.requests.length, 0)
    } finally { await browser?.close(); await app.close() }
  })

  test(`${name}: native Silo login, storage, CSP, ranges and ticket WebSockets retain their service identity`, { timeout: 90000 }, async () => {
    const app = await startSiloProxyFixture()
    let browser
    try {
      browser = await browserType.launch({ headless: true })
      const context = await browser.newContext()
      await context.addCookies([{ name: 'dumb_access_token', value: 'dashboard-cookie', url: app.origin }])
      const page = await context.newPage()
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(app.origin + '/api/health')
      await page.evaluate(() => { localStorage.setItem('dumb_access_token', 'dashboard-storage'); localStorage.setItem('access_token', 'another-app-token') })
      await page.setContent('<iframe src="/ui/silo_server/" referrerpolicy="same-origin"></iframe>')
      const frame = page.frames().find(frame => frame !== page.mainFrame())
      await frame.getByRole('heading', { name: 'Sign in' }).waitFor()
      assert.equal(await frame.evaluate(() => localStorage.getItem('access_token')), null)
      await frame.getByRole('button', { name: 'Sign in' }).click()
      await frame.getByRole('heading', { name: 'Library' }).waitFor()
      assert.equal(await frame.evaluate(() => window.initialRouterPath), '/')
      assert.equal(await frame.evaluate(() => window.fixtureEntryLoads), 1)
      assert.equal(await frame.evaluate(() => window.checkModuleIdentity()), true)
      assert.equal(await frame.evaluate(() => window.untrustedInlineRan), undefined)
      assert.equal(await frame.evaluate(() => getComputedStyle(document.body).color), 'rgb(1, 2, 3)')
      assert.deepEqual(await frame.evaluate(() => window.loadLibrary()), { service: 'silo_server', libraries: ['Movies'] })
      await frame.getByRole('link', { name: 'Home', exact: true }).click()
      assert.equal(new URL(frame.url()).pathname, '/home')
      await frame.goto(frame.url())
      await frame.getByRole('heading', { name: 'Library' }).waitFor()
      const result = await frame.evaluate(async () => {
        const response = await fetch('/api/v2/playback/file?signature=fixture%2Bbytes', { headers: { Range: 'bytes=2-4' } })
        return { status: response.status, range: response.headers.get('content-range'), body: await response.text(), socket: await window.openSocket() }
      })
      assert.equal(result.status, 206)
      assert.equal(result.range, 'bytes 2-4/10')
      assert.equal(result.body, '234')
      assert.match(result.socket.path, /^\/service\/ui\/silo_server\/api\/v2\/events\/ws$/)
      assert.deepEqual(result.socket.protocol.split(',').map(value => value.trim()), ['silo.events.v2', 'silo.ticket.fixture'])
      const oauth = await context.request.get(app.origin + '/ui/silo_server/api/v2/auth/oauth/3/start', { maxRedirects: 0 })
      assert.equal(oauth.headers().location, 'https://identity.example/authorize?state=fixture%2Bstate')
      const formOAuth = await context.request.post(app.origin + '/ui/silo_server/api/v2/auth/oauth/3/init', { data: 'next=%2Fhome', maxRedirects: 0 })
      assert.equal(formOAuth.headers().location, 'https://identity.example/authorize?state=fixture%2Bstate')
      assert.deepEqual(await frame.evaluate(() => fetch('/api/v2/auth/oauth/complete', { method: 'POST', body: '{}' }).then(r => r.json())), { cookie: 'silo_oauth_1234567890abcdef=binder' })
      assert.equal((await context.cookies()).find(cookie => cookie.name === 'dumb_silo_silo_server_silo_oauth_1234567890abcdef').httpOnly, true)
      const otherPage = await context.newPage()
      await otherPage.goto(app.origin + '/api/health')
      await otherPage.setContent('<iframe src="/ui/cinema_server/" referrerpolicy="same-origin"></iframe>')
      const otherFrame = otherPage.frames().find(frame => frame !== otherPage.mainFrame())
      await otherFrame.getByRole('heading', { name: 'Sign in' }).waitFor()
      assert.equal(await otherFrame.evaluate(() => localStorage.getItem('access_token')), null)
      const worker = await frame.evaluate(async () => {
        await navigator.serviceWorker.register('/sw.js')
        await navigator.serviceWorker.ready
        const registration = await navigator.serviceWorker.getRegistration('/sw.js')
        const urls = await new Promise(resolve => {
          const channel = new MessageChannel()
          channel.port1.onmessage = event => resolve(event.data)
          registration.active.postMessage('clients', [channel.port2])
        })
        return { scope: registration.scope, urls }
      })
      assert.equal(worker.scope, app.origin + '/ui/silo_server/')
      assert.equal(worker.urls.length, 1)
      const workerClient = new URL(worker.urls[0])
      assert.ok(workerClient.pathname.startsWith('/ui/silo_server/') || workerClient.searchParams.get('__dumb_ui') === 'silo_server')
      await page.evaluate(() => { localStorage.setItem('dumb_silo_silo_server:probe', 'updated'); localStorage.setItem('unrelated-probe', 'ignored') })
      await frame.waitForFunction(() => window.storageEvents.includes('probe'))
      assert.equal((await frame.evaluate(() => window.storageEvents)).includes('unrelated-probe'), false)
      assert.equal((await otherFrame.evaluate(() => window.storageEvents)).includes('probe'), false)
      await frame.evaluate(() => localStorage.clear())
      assert.equal(await frame.evaluate(() => localStorage.length), 0)
      assert.equal(await page.evaluate(() => localStorage.getItem('dumb_access_token')), 'dashboard-storage')
      assert.equal(await page.evaluate(() => localStorage.getItem('access_token')), 'another-app-token')
      const dashboard = await page.evaluate(() => fetch('/api/health').then(r => r.json()))
      assert.equal(dashboard.service, 'dumb')
      assert.equal(dashboard.cookie, 'dumb_access_token=dashboard-cookie')
      assert.ok(app.requests.every(row => !String(row.headers.cookie || '').includes('dashboard-cookie') && row.headers['x-dumb-ui-service'] === undefined))
      const ranged = app.requests.find(row => row.path?.startsWith('/api/v2/playback/file'))
      assert.equal(ranged.path, '/api/v2/playback/file?signature=fixture%2Bbytes')
      assert.deepEqual(errors, [])
      assert.deepEqual(app.errors, [])
    } finally { await browser?.close(); await app.close() }
  })
}
