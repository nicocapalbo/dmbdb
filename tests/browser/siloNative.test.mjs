import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import test from 'node:test'
import { chromium, firefox } from 'playwright'
import { startSiloProxyFixture } from '../support/siloProxyFixture.mjs'

// Run only against an explicitly supplied disposable instance whose account and
// media were prepared separately. Credentials stay in a private file/memory.
const nativeUrl = process.env.DUMB_TEST_SILO_URL
const credentialFile = process.env.DUMB_TEST_SILO_CREDENTIAL_FILE
const enabled = process.env.DUMB_TEST_SILO_DISPOSABLE === '1' && nativeUrl && credentialFile

for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: disposable native Silo signs in, restores its profile after reload, and receives ticket WebSocket events`, { timeout: 90000, skip: !enabled }, async () => {
    const info = await stat(credentialFile)
    assert.equal(info.mode & 0o077, 0, 'Native credentials must remain private')
    const credentials = JSON.parse(await readFile(credentialFile, 'utf8'))
    const redact = value => Object.values(credentials).reduce((text, secret) =>
      typeof secret === 'string' && secret ? text.replaceAll(secret, '[private]') : text, String(value))
      .replace(/https?:\/\/[^\s"')]+/g, value => { try { const url = new URL(value); return url.origin + url.pathname } catch { return '[url]' } })
    const app = await startSiloProxyFixture({ nativeUrl })
    let browser
    try {
      browser = await browserType.launch({ headless: true })
      const context = await browser.newContext()
      const page = await context.newPage({ viewport: { width: 1280, height: 900 } })
      const errors = []
      const sockets = []
      page.on('pageerror', error => errors.push(redact(error.message)))
      page.on('websocket', socket => {
        const entry = { path: new URL(socket.url()).pathname, frames: 0 }
        sockets.push(entry)
        socket.on('framereceived', () => { entry.frames++ })
      })
      await page.goto(app.origin + '/api/health')
      await page.evaluate(() => localStorage.setItem('dumb_access_token', 'disposable-dashboard-marker'))
      await page.setContent('<iframe src="/ui/silo_server/" referrerpolicy="same-origin" style="position:fixed;inset:0;width:100vw;height:100vh;border:0"></iframe>')
      const frame = page.frames().find(frame => frame !== page.mainFrame())
      await frame.getByLabel('Username', { exact: true }).fill(credentials['silo::admin_username'])
      await frame.getByLabel('Password', { exact: true }).fill(credentials['silo::admin_password'])
      await frame.getByRole('button', { name: 'Sign in', exact: true }).click()
      let homeReady = false
      for (let attempt = 0; attempt < 20; attempt++) {
        const path = new URL(frame.url()).pathname
        if (path === '/profiles' && await frame.getByRole('heading', { name: "Who's watching?", exact: true }).isVisible()) await frame.locator('button').first().click()
        const skipTaste = frame.getByRole('button', { name: 'Skip', exact: true })
        if (path === '/taste-seed' && await skipTaste.isVisible()) await skipTaste.click()
        const tour = frame.getByRole('button', { name: 'Skip tour', exact: true })
        if (await tour.isVisible()) await tour.click()
        if (new URL(frame.url()).pathname === '/' && await frame.getByRole('heading', { name: 'Home', exact: true }).isVisible()) {
          await frame.waitForTimeout(1000)
          if (new URL(frame.url()).pathname === '/') { homeReady = true; break }
        }
        await frame.waitForTimeout(500)
      }
      assert.equal(homeReady, true, 'Native first-login/profile choices must reach Home')
      assert.equal(new URL(frame.url()).pathname, '/')
      assert.equal(await frame.evaluate(() => localStorage.getItem('dumb_access_token')), null)
      assert.equal(await page.evaluate(() => localStorage.getItem('access_token')), null)
      await frame.goto(frame.url())
      await frame.getByRole('heading', { name: 'Home', exact: true }).waitFor()
      await frame.locator('a[href="/notifications"]').first().click()
      await frame.waitForFunction(() => location.pathname === '/notifications')
      await frame.getByRole('heading', { name: 'Notifications', exact: true }).waitFor()
      await frame.waitForFunction(() => new URL(location.href).searchParams.get('__dumb_ui') === 'silo_server')
      await frame.goto(frame.url())
      await frame.getByRole('heading', { name: 'Notifications', exact: true }).waitFor()
      assert.ok(sockets.some(socket => socket.path === '/ui/silo_server/api/v2/events/ws' && socket.frames > 0), 'Native ticket WebSocket must receive an application event')
      assert.equal(errors.length, 0, 'Native application must not raise browser exceptions')
      assert.equal(app.errors.length, 0, 'Native proxy must not raise errors')
    } catch (error) {
      throw new Error(redact(error.message))
    } finally { await browser?.close(); await app.close() }
  })
}
