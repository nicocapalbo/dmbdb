import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { chromium, firefox } from 'playwright'
import { protectionSetupInput, protectionEvidence, protectionId, consentKeys, consentLabels } from '../support/siloProtectionInput.mjs'

for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: packaged native-setting consent stays separate from policy enablement and a later idle restart`, { skip: process.env.DUMB_TEST_BUILT !== '1', timeout: 90000 }, async () => {
    const input = protectionSetupInput(), run = input.run
    run.values = { 'silo::api_key': '[configured]' }
    const autoscanOnly = name === 'firefox'
    const state = { trash: !autoscanOnly, autoscan: true, boot: 1, writtenBoot: null, nativeRestartRequired: false, policyEnabled: false, writes: [] }
    const calls = []
    const update = (states = ['not_requested', 'not_requested'], checkRuntime = false) => {
      const restart = state.writtenBoot !== null && state.boot === state.writtenBoot
      const verified = checkRuntime && !restart && !state.trash && !state.autoscan
      Object.assign(run.actions[0], { execution: verified ? 'applied' : 'waiting_input', verification: verified ? 'passed' : 'not_checked',
        reason: verified ? 'Native prerequisites were checked for this runtime. Protection policy enablement is separate.' : restart ? 'Settings saved. Restart Silo while idle, then recheck.' : 'Review and agree only to the settings you want DUMB to disable.',
        evidence: protectionEvidence({ trash: state.trash, autoscan: state.autoscan, states, restart, verified }) })
    }
    update()
    const api = http.createServer(async (request, response) => {
      const url = new URL(request.url, 'http://fixture.invalid')
      const pathname = url.pathname.startsWith('/api/') ? url.pathname.slice(4) : url.pathname
      response.setHeader('content-type', 'application/json')
      const send = value => response.end(JSON.stringify(value))
      let raw = ''; for await (const chunk of request) raw += chunk
      const body = raw ? JSON.parse(raw) : {}
      calls.push({ method: request.method, path: pathname, operation: body.operation, values: body.values })
      if (pathname === '/auth/status') return send({ enabled: false, has_users: true })
      if (pathname === '/health') return send({ status: 'healthy' })
      if (pathname === '/process/processes') return send({ processes: [{ process_name: 'DUMB API', config_key: 'dumb', version: 'v2.26.0', repo_url: 'https://github.com/I-am-PUID-0/DUMB', config: { enabled: true, onboarding_completed: true } }, { process_name: 'Silo Server', config_key: 'silo', config: { enabled: true } }] })
      if (pathname === '/process/startup-status') return send({ phase: 'ready', terminal: true, expected_services: [], services: {} })
      if (pathname === '/config/onboarding-status') return send({ needs_onboarding: false, completed: true, onboarding_completed: true })
      if (pathname === '/process/capabilities') return send({ api_version: '2.26.0', setup_arrangements: true })
      if (pathname.startsWith('/process/setup/runs/')) {
        if (request.method === 'POST' && pathname.includes('/actions/')) {
          if (body.operation === 'apply') {
            const states = ['not_requested', 'not_requested']
            for (const [index, key] of consentKeys.entries()) if (body.values?.[key] === true) {
              const setting = index ? 'autoscan' : 'trash'
              states[index] = state[setting] ? 'changed' : 'unchanged'
              if (state[setting]) {
                state[setting] = false
                state.writtenBoot = state.boot
                if (!index) state.nativeRestartRequired = true
                state.writes.push(setting)
              }
            }
            await delay(350)
            update(states)
          } else update([state.trash ? 'not_requested' : 'unchanged', state.autoscan ? 'not_requested' : 'unchanged'], body.operation === 'recheck')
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
    const capture = async (page, label) => {
      if (!process.env.DUMB_PROTECTION_SCREENSHOT_DIR) return
      await mkdir(process.env.DUMB_PROTECTION_SCREENSHOT_DIR, { recursive: true })
      await page.screenshot({ path: path.join(process.env.DUMB_PROTECTION_SCREENSHOT_DIR, name + '-' + label + '.png') })
    }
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
      await page.addInitScript(theme => localStorage.setItem('dmbdb.appearance.theme', theme), autoscanOnly ? 'dark' : 'light')
      await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
      await page.goto(origin + '/setup-connections')
      let current = page.locator('[data-setup-walkthrough-action]')
      await current.getByRole('heading', { name: 'Prepare Silo for library protection', exact: true }).waitFor()
      await page.waitForFunction(() => !document.querySelector('[data-setup-apply]')?.disabled)
      for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
      if (!autoscanOnly) await current.getByRole('checkbox', { name: consentLabels[0], exact: true }).check()
      await current.getByRole('checkbox', { name: consentLabels[1], exact: true }).check()
      await current.getByRole('button', { name: 'Preview changes', exact: true }).click()
      await page.waitForFunction(() => !document.querySelector('[data-setup-apply]')?.disabled)
      assert.equal(await current.getByRole('checkbox', { name: consentLabels[1], exact: true }).isChecked(), true)
      assert.equal(state.writes.length, 0)
      await current.locator('[data-setup-transient-consents]').scrollIntoViewIfNeeded()
      await capture(page, 'desktop-agreement')
      await current.locator('[data-setup-apply]').click()
      await current.locator('[data-setup-apply-result="restart"]').waitFor()
      assert.deepEqual(state.writes, autoscanOnly ? ['autoscan'] : ['trash', 'autoscan'])
      if (autoscanOnly) assert.equal(state.nativeRestartRequired, false, 'DUMB still requires a new runtime after an Autoscan-only write')
      for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
      await current.getByRole('button', { name: 'Recheck this step', exact: true }).click()
      await page.waitForFunction(() => !document.querySelector('[data-setup-apply]')?.disabled)
      assert.match(await current.locator('[data-setup-settings-restart]').innerText(), /playback has finished.*restart.*Recheck this step/s)
      assert.match(await page.locator('[data-setup-walkthrough-count]').innerText(), /0 checked.*1 still need attention/)
      await page.reload()
      current = page.locator('[data-setup-walkthrough-action]')
      await current.locator('[data-setup-settings-restart]').waitFor()
      for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
      assert.equal(state.writes.length, autoscanOnly ? 1 : 2)
      await page.setViewportSize({ width: 430, height: 900 })
      const hide = page.getByRole('button', { name: 'Hide sidebar', exact: true }); if (await hide.count()) await hide.click()
      await page.getByRole('button', { name: 'Show sidebar', exact: true }).waitFor()
      const beforeJump = calls.filter(call => call.operation === 'apply').length
      await current.locator('[data-setup-apply-jump]').click()
      await page.waitForFunction(() => { const button = document.querySelector('[data-setup-apply]'); if (!button) return false; const rect = button.getBoundingClientRect(); return document.activeElement === button && rect.top >= 0 && rect.bottom <= innerHeight })
      assert.equal(calls.filter(call => call.operation === 'apply').length, beforeJump)
      await capture(page, 'mobile-apply-visible')
      await current.locator('[data-setup-setting-changes]').scrollIntoViewIfNeeded()
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await capture(page, 'mobile-saved-restart-pending')
      await current.locator('[data-setup-transient-consents]').scrollIntoViewIfNeeded()
      await capture(page, 'mobile-agreements-cleared')
      // The test harness represents an independently completed operator restart.
      // The browser never requests a restart or enables the policy.
      state.boot += 1; state.nativeRestartRequired = false
      await current.getByRole('button', { name: 'Recheck this step', exact: true }).click()
      await current.getByText('Checked successfully', { exact: true }).waitFor()
      assert.match(await current.locator('[data-setup-settings-status]').innerText(), /Settings checked for the active runtime/)
      assert.equal(state.policyEnabled, false)
      const applications = calls.filter(call => call.operation === 'apply')
      assert.equal(applications.length, 1)
      assert.equal(applications[0].values[consentKeys[0]], !autoscanOnly)
      assert.equal(applications[0].values[consentKeys[1]], true)
      assert.equal(calls.some(call => /restart|stop|start-core|onboarding-completed/.test(call.path)), false)
      assert.equal(calls.filter(call => ['preview', 'recheck'].includes(call.operation)).every(call => consentKeys.every(key => call.values?.[key] !== true)), true)
      assert.doesNotMatch(await page.evaluate(() => JSON.stringify({ ...localStorage })), /disable_empty_trash|disable_autoscan/)
      assert.equal(new URL(page.url()).pathname, '/setup-connections')
      await current.locator('[data-setup-setting-changes]').scrollIntoViewIfNeeded()
      await capture(page, 'mobile-runtime-verified')
      assert.deepEqual(errors, [])
    } finally {
      await browser?.close()
      if (child && child.exitCode === null) { child.kill('SIGTERM'); await once(child, 'exit') }
      await new Promise(resolve => { api.close(resolve); api.closeAllConnections() })
    }
  })
}
