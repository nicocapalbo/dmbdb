import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { mkdir } from 'node:fs/promises'
import { chromium, firefox } from 'playwright'
import { createServicePoliciesFixture, servicePolicySnapshot } from '../support/servicePoliciesFixture.mjs'

let fixture
before(async () => { fixture = await createServicePoliciesFixture() })
after(async () => { await fixture?.close() })
const panel = page => page.getByTestId('service-policies')
const editor = page => page.getByTestId('service-policy-editor')
const defaults = page => page.getByTestId('service-policy-defaults')
const getRequests = () => fixture.state.requests.filter(row => row.path === '/api/config/service-policies' && row.method === 'GET')
const noLifecycle = () => assert.deepEqual(fixture.state.requests.filter(row => row.method !== 'GET' && !(row.method === 'PATCH' && row.path === '/api/config/service-policies')), [])
async function open(type, { hash = true, changes = {} } = {}) {
  fixture.reset(changes)
  const browser = await type.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1180, height: 950 } })
    page.setDefaultTimeout(10000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error' && /^(?:TypeError|ReferenceError|SyntaxError):/.test(message.text())) errors.push(message.text()) })
    await page.route('**/*', route => new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
    await page.goto(fixture.origin + '/settings' + (hash ? '#service-policies' : ''))
    await page.waitForFunction(() => window.servicePoliciesFixture?.ready)
    return { browser, page, errors }
  } catch (error) { await browser.close(); throw error }
}
async function select(page, name) {
  await panel(page).getByRole('button', { name: 'Edit policies for ' + name, exact: true }).click()
  await editor(page).getByRole('heading', { name: 'Policies for ' + name, exact: true }).waitFor()
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': actual Settings loads policies lazily and retries fresh capability failures without writes', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type, { hash: false })
    try {
      await page.getByTestId('settings-section-about').waitFor()
      assert.equal(getRequests().length, 0)
      assert.equal(await panel(page).count(), 0)
      fixture.state.capStatus = 503
      await page.getByTestId('settings-section-service-policies').getByRole('button').first().click()
      await panel(page).getByRole('alert').filter({ hasText: 'support could not be confirmed' }).waitFor()
      assert.equal(getRequests().length, 0)
      assert.equal(await panel(page).getByTestId('service-policies-unsupported').count(), 0)
      fixture.state.capStatus = 200
      fixture.state.capabilities = { service_policies: false }
      await panel(page).getByRole('button', { name: 'Retry loading policies' }).click()
      await page.getByTestId('service-policies-unsupported').waitFor()
      await panel(page).getByLabel('Service or instance', { exact: true }).selectOption('Sonarr Kids')
      assert.equal(await panel(page).getByRole('link', { name: 'Open selected service page' }).getAttribute('href'), '/services/Sonarr%20Kids')
      fixture.state.capabilities = { service_policies: true, service_policies_protocol: '1' }
      await panel(page).getByRole('button', { name: 'Retry loading policies' }).click()
      await panel(page).getByRole('alert').filter({ hasText: 'support could not be confirmed' }).waitFor()
      assert.equal(getRequests().length, 0)
      fixture.state.capabilities = { service_policies: true, service_policies_protocol: 1 }
      await panel(page).getByRole('button', { name: 'Retry loading policies' }).click()
      await editor(page).waitFor()
      assert.equal(fixture.state.patches.length, 0)
      assert.deepEqual(await panel(page).locator('[data-policy-process]').evaluateAll(rows => rows.map(row => row.dataset.policyProcess)), ['Plex', 'Sonarr Kids', 'Sonarr Series'])
      noLifecycle(); assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': disabled exact instance saves changed policies only and never opts in the global restart switch', { timeout: 60000 }, async () => {
    const before = servicePolicySnapshot()
    const { browser, page, errors } = await open(type)
    try {
      await editor(page).waitFor()
      await panel(page).getByLabel('Search services or instances').fill('kids')
      assert.equal(await panel(page).locator('[data-policy-process]').count(), 1)
      await select(page, 'Sonarr Kids')
      assert.match(await editor(page).innerText(), /Saving its policies will not enable or start it/)
      await editor(page).getByLabel('Enable automatic update checks for this service', { exact: true }).check()
      await editor(page).getByLabel('Update action', { exact: true }).selectOption('check_only')
      await editor(page).getByLabel('Check interval (hours)', { exact: true }).fill('0.5')
      await editor(page).getByLabel('Daily start time', { exact: true }).fill('05:45')
      await editor(page).getByLabel('Allow automatic restart for this service', { exact: true }).check()
      await editor(page).getByLabel('Log level', { exact: true }).selectOption('WARNING')
      await editor(page).getByLabel('Suppress this service in the main log', { exact: true }).check()
      await editor(page).getByRole('button', { name: 'Save selected service policies' }).click()
      await page.getByTestId('service-policies-result').filter({ hasText: 'Policies saved for Sonarr Kids' }).waitFor()
      const expected = before.services.find(row => row.process_name === 'Sonarr Kids')
      assert.deepEqual(fixture.state.patches, [{ process_name: 'Sonarr Kids', expected_revision: expected.revision, persist: true, changes: {
        auto_update: { enabled: true, mode: 'check_only', interval_hours: 0.5, start_time: '05:45' },
        auto_restart: { enabled: true }, logging: { log_level: 'WARNING', suppress_logging: true },
      } }])
      assert.deepEqual(fixture.state.snapshot.defaults, before.defaults)
      assert.deepEqual(fixture.state.snapshot.services.filter(row => row.process_name !== 'Sonarr Kids'), before.services.filter(row => row.process_name !== 'Sonarr Kids'))
      assert.equal(fixture.state.snapshot.services.find(row => row.process_name === 'Sonarr Kids').enabled, false)
      assert.match(await panel(page).locator('[data-policy-process="Sonarr Kids"]').innerText(), /Off — global switch disabled/)
      noLifecycle(); assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': dirty selection is retained and per-field inheritance sends null without changing global defaults', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await editor(page).waitFor()
      await editor(page).getByLabel('Log level', { exact: true }).selectOption('DEBUG')
      await panel(page).getByRole('button', { name: 'Edit policies for Plex', exact: true }).click()
      await page.getByTestId('service-policies-error').filter({ hasText: 'before choosing another service' }).waitFor()
      assert.equal(await editor(page).getByLabel('Log level', { exact: true }).inputValue(), 'DEBUG')
      assert.equal(fixture.state.patches.length, 0)
      await defaults(page).locator('summary').click()
      assert.equal(await defaults(page).getByLabel('Enable global automatic restart', { exact: true }).isDisabled(), true)
      await editor(page).getByRole('button', { name: 'Discard service draft' }).click()
      await editor(page).locator('summary').click()
      const maximumOverride = editor(page).getByLabel('Override Maximum restarts per window', { exact: true })
      assert.equal(await maximumOverride.isChecked(), true)
      assert.equal(await editor(page).getByLabel('Maximum restarts per window', { exact: true }).inputValue(), '5')
      await editor(page).getByRole('button', { name: 'Use global defaults for this service' }).click()
      const maximumField = maximumOverride.locator('..').locator('..')
      assert.equal(await maximumOverride.isChecked(), false)
      await maximumField.getByText('Override removal pending; the inherited value will be confirmed after saving.', { exact: true }).waitFor()
      assert.equal(await maximumField.getByText('Inherited: 5', { exact: true }).count(), 0)
      await editor(page).getByLabel('Override Health-check interval (seconds)', { exact: true }).check()
      await editor(page).getByLabel('Health-check interval (seconds)', { exact: true }).fill('0.5')
      await editor(page).getByRole('button', { name: 'Save selected service policies' }).click()
      await page.getByTestId('service-policies-result').waitFor()
      assert.deepEqual(fixture.state.patches[0].changes, { auto_restart: { overrides: { healthcheck_interval: 0.5, max_restarts: null } } })
      await maximumField.getByText('Inherited: 3', { exact: true }).waitFor()
      assert.equal(await maximumField.getByText(/Override removal pending/).count(), 0)
      assert.equal(fixture.state.snapshot.defaults.values.healthcheck_interval, 30)
      assert.equal(fixture.state.snapshot.defaults.values.enabled, false)
      noLifecycle(); assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': Silo engine-specific grace is displayed and seeded without rewriting global defaults', { timeout: 60000 }, async () => {
    const snapshot = servicePolicySnapshot({ silo: true })
    // Effective protocol values may also be false/zero; neither means missing.
    const inherited = snapshot.services.find(row => row.process_name === 'Silo API').policies.auto_restart.effective
    inherited.restart_on_unhealthy = false
    inherited.max_restarts = 0
    const originalDefaults = JSON.parse(JSON.stringify(snapshot.defaults))
    const { browser, page, errors } = await open(type, { changes: { snapshot } })
    try {
      await editor(page).waitFor()
      await select(page, 'Silo API')
      await editor(page).locator('summary').click()
      const override = editor(page).getByLabel('Override Startup grace period (seconds)', { exact: true })
      assert.equal(await override.isChecked(), false)
      await editor(page).getByText('Inherited: 600', { exact: true }).waitFor()
      await editor(page).getByText('Inherited: Off', { exact: true }).waitFor()
      await editor(page).getByText('Inherited: 0', { exact: true }).waitFor()
      assert.equal(await editor(page).getByLabel('Startup grace period (seconds)', { exact: true }).count(), 0)
      assert.equal(fixture.state.patches.length, 0)
      await override.check()
      assert.equal(await editor(page).getByLabel('Startup grace period (seconds)', { exact: true }).inputValue(), '600')
      await editor(page).getByLabel('Override Restart on unhealthy checks', { exact: true }).check()
      assert.equal(await editor(page).getByLabel('Restart on unhealthy checks', { exact: true }).isChecked(), false)
      await editor(page).getByLabel('Override Maximum restarts per window', { exact: true }).check()
      assert.equal(await editor(page).getByLabel('Maximum restarts per window', { exact: true }).inputValue(), '0')
      await defaults(page).locator('summary').click()
      assert.equal(await defaults(page).getByLabel('Global Startup grace period (seconds)', { exact: true }).inputValue(), '30')
      assert.equal(await defaults(page).getByLabel('Global Restart on unhealthy checks', { exact: true }).isChecked(), true)
      assert.equal(await defaults(page).getByLabel('Global Maximum restarts per window', { exact: true }).inputValue(), '3')
      assert.deepEqual(fixture.state.snapshot.defaults, originalDefaults)
      assert.deepEqual(fixture.state.snapshot.services.find(row => row.process_name === 'Silo API').policies.auto_restart.overrides, {})
      assert.equal(fixture.state.patches.length, 0)
      noLifecycle(); assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': defaults draft stays separate across selection and an empty restart allowlist never means all services', { timeout: 60000 }, async () => {
    const snapshot = servicePolicySnapshot()
    for (const row of snapshot.services) { row.policies.auto_restart.enabled = false; row.policies.auto_restart.configured = false; row.policies.auto_restart.overrides = {}; row.policies.auto_restart.effective = { ...snapshot.defaults.values, enabled: false } }
    const { browser, page, errors } = await open(type, { changes: { snapshot } })
    try {
      await editor(page).waitFor()
      await defaults(page).locator('summary').click()
      await defaults(page).getByLabel('Enable global automatic restart', { exact: true }).check()
      await defaults(page).getByLabel('Global Health-check interval (seconds)', { exact: true }).fill('0.75')
      assert.equal(await editor(page).getByLabel('Enable automatic update checks for this service').isDisabled(), true)
      await select(page, 'Plex')
      assert.equal(await defaults(page).getByLabel('Global Health-check interval (seconds)', { exact: true }).inputValue(), '0.75')
      assert.equal(await editor(page).getByLabel('Log level', { exact: true }).count(), 0)
      assert.equal(await editor(page).getByLabel('Update action', { exact: true }).count(), 0)
      await defaults(page).getByRole('button', { name: 'Save global restart defaults' }).click()
      await page.getByTestId('service-policies-result').filter({ hasText: 'Global auto-restart defaults saved' }).waitFor()
      assert.deepEqual(fixture.state.patches, [{ expected_defaults_revision: snapshot.defaults.revision, defaults: { enabled: true, healthcheck_interval: 0.75 }, persist: true }])
      assert.equal(fixture.state.snapshot.services.some(row => row.policies.auto_restart.enabled || row.policies.auto_restart.effective.enabled), false)
      assert.match(await defaults(page).innerText(), /No services are opted in/)
      noLifecycle(); assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': validation and revision conflicts retain drafts without retries or replacing other rows and defaults', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await editor(page).waitFor()
      await editor(page).getByLabel('Check interval (hours)', { exact: true }).fill('0')
      await editor(page).getByRole('button', { name: 'Save selected service policies' }).click()
      await page.getByTestId('service-policies-error').filter({ hasText: /interval/i }).waitFor()
      assert.equal(fixture.state.patches.length, 0)
      await editor(page).getByRole('button', { name: 'Discard service draft' }).click()
      await editor(page).getByLabel('Log level', { exact: true }).selectOption('ERROR')
      fixture.state.snapshot.defaults.values.enabled = true
      fixture.state.snapshot.defaults.revision = '8'.repeat(64)
      fixture.state.snapshot.services.find(row => row.process_name === 'Plex').policies.logging.suppress_logging = true
      fixture.state.patchStatus = 409
      const saved = JSON.stringify(fixture.state.snapshot)
      await editor(page).getByRole('button', { name: 'Save selected service policies' }).click()
      await page.getByTestId('service-policies-conflict').waitFor()
      assert.equal(await editor(page).getByLabel('Log level', { exact: true }).inputValue(), 'ERROR')
      assert.equal(await page.getByTestId('service-policies-result').count(), 0)
      assert.equal(JSON.stringify(fixture.state.snapshot), saved)
      assert.equal(fixture.state.patches.length, 1)
      fixture.state.patchStatus = 200
      await panel(page).getByRole('button', { name: 'Reload latest policies and discard this draft' }).click()
      await page.waitForFunction(() => !document.querySelector('[data-testid="service-policies-conflict"]'))
      await page.waitForFunction(() => document.querySelector('[data-testid="service-policy-editor"] select[aria-label="Log level"]')?.value === 'INFO')
      assert.equal(await editor(page).getByLabel('Log level', { exact: true }).inputValue(), 'INFO')
      assert.equal(await editor(page).getByRole('button', { name: 'Save selected service policies' }).isDisabled(), true)
      noLifecycle(); assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': malformed supported projections show a retriable error without an invented editable policy', { timeout: 60000 }, async () => {
    const snapshot = servicePolicySnapshot()
    snapshot.services[0].support.logging.log_level = 'true'
    const { browser, page, errors } = await open(type, { changes: { snapshot } })
    try {
      await page.getByTestId('service-policies-error').filter({ hasText: 'malformed policy' }).waitFor()
      assert.equal(await editor(page).count(), 0)
      assert.equal(fixture.state.patches.length, 0)
      fixture.state.snapshot = servicePolicySnapshot()
      await panel(page).getByRole('button', { name: 'Retry loading policies' }).click()
      await editor(page).waitFor()
      noLifecycle(); assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': auth/context replacement drops a late old inventory and never writes on account changes', { timeout: 60000 }, async () => {
    const release = fixture.deferGet
    const { browser, page, errors } = await open(type, { hash: false })
    const finishOld = release()
    try {
      await page.getByTestId('settings-section-service-policies').getByRole('button').first().click()
      await page.waitForFunction(() => document.querySelector('[data-testid="service-policies"]')?.textContent.includes('Loading service policies'))
      const deadline = Date.now() + 5000
      while (!getRequests().length) {
        if (Date.now() > deadline) throw new Error('The initial policy inventory request did not arrive')
        await new Promise(resolve => setTimeout(resolve, 10))
      }
      await page.evaluate(() => servicePoliciesFixture.setAuth({ isAuthenticated: false, user: null }))
      await panel(page).getByRole('status').filter({ hasText: 'Sign in' }).waitFor()
      assert.equal(await editor(page).count(), 0)
      const next = servicePolicySnapshot()
      next.context_id = '9'.repeat(64)
      next.services = [{ ...next.services[0], process_name: 'New Sonarr', label: 'New Sonarr' }]
      fixture.state.snapshot = next
      fixture.state.getGate = null
      await page.evaluate(() => servicePoliciesFixture.setAuth({ isAuthenticated: true, authMode: 'oidc', user: { username: 'operator-b' } }))
      await editor(page).getByRole('heading', { name: 'Policies for New Sonarr', exact: true }).waitFor()
      finishOld()
      await page.waitForTimeout(100)
      assert.equal(await panel(page).locator('[data-policy-process="Sonarr Series"]').count(), 0)
      assert.equal(await page.getByTestId('service-policies-result').count(), 0)
      assert.equal(fixture.state.patches.length, 0)
      noLifecycle(); assert.deepEqual(errors, [])
    } finally { finishOld(); await browser.close() }
  })

  test(name + ': saved scheduling warnings offer only a clean revision-bound retry for the same service', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await editor(page).waitFor()
      fixture.state.effects = { update_schedule: 'retry_required' }
      fixture.state.warnings = ['Policies were saved, but the update schedule needs another attempt.']
      await editor(page).getByLabel('Enable automatic update checks for this service', { exact: true }).check()
      await editor(page).getByRole('button', { name: 'Save selected service policies' }).click()
      const retry = panel(page).getByRole('button', { name: 'Retry applying saved update schedule', exact: true })
      await retry.waitFor()
      await panel(page).getByRole('list', { name: 'Policy save notes' }).filter({ hasText: 'schedule needs another attempt' }).waitFor()
      await editor(page).getByLabel('Log level', { exact: true }).selectOption('DEBUG')
      assert.equal(await retry.isDisabled(), true)
      await editor(page).getByRole('button', { name: 'Discard service draft' }).click()
      await select(page, 'Plex')
      assert.equal(await retry.count(), 0)
      await select(page, 'Sonarr Series')
      await retry.waitFor()
      const expected = fixture.state.snapshot.services.find(row => row.process_name === 'Sonarr Series').revision
      fixture.state.effects = { update_schedule: 'applied' }
      fixture.state.warnings = []
      await retry.click()
      await page.waitForFunction(() => !Array.from(document.querySelectorAll('[data-testid="service-policies"] button')).some(button => button.textContent === 'Retry applying saved update schedule'))
      assert.deepEqual(fixture.state.patches[1], { process_name: 'Sonarr Series', expected_revision: expected, changes: { auto_update: { enabled: true } }, persist: true })
      assert.equal(fixture.state.snapshot.defaults.values.enabled, false)
      noLifecycle(); assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': light and retro phone layouts keep labels, inherited values and separate globals readable', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await editor(page).waitFor()
      await select(page, 'Sonarr Kids')
      await editor(page).getByLabel('Allow automatic restart for this service', { exact: true }).check()
      await editor(page).locator('summary').click()
      await editor(page).getByLabel('Override Health-check interval (seconds)', { exact: true }).check()
      await editor(page).getByLabel('Health-check interval (seconds)', { exact: true }).fill('0.5')
      await editor(page).getByRole('button', { name: 'Save selected service policies' }).click()
      await page.getByTestId('service-policies-result').waitFor()
      await defaults(page).locator('summary').click()
      for (const theme of ['light', 'retro']) {
        await page.evaluate(value => servicePoliciesFixture.setTheme(value), theme)
        for (const width of [1180, 430]) {
          await page.setViewportSize({ width, height: 950 })
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
          assert.equal(await editor(page).getByLabel('Health-check interval (seconds)', { exact: true }).isVisible(), true)
          assert.match(await editor(page).innerText(), /Inherited: 3/)
          assert.equal(await defaults(page).getByLabel('Enable global automatic restart', { exact: true }).isVisible(), true)
          assert.equal(await defaults(page).getByLabel('Enable global automatic restart', { exact: true }).isChecked(), false)
          if (name === 'chromium' && process.env.DUMB_SERVICE_POLICIES_SCREENSHOTS) {
            await mkdir(process.env.DUMB_SERVICE_POLICIES_SCREENSHOTS, { recursive: true })
            await page.getByTestId('settings-section-service-policies').screenshot({ path: process.env.DUMB_SERVICE_POLICIES_SCREENSHOTS + '/' + theme + '-' + width + '.png' })
          }
        }
      }
      assert.equal(await panel(page).getByRole('button', { name: /^(Start|Stop|Restart|Update now|Install update)$/i }).count(), 0)
      noLifecycle(); assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })
}
