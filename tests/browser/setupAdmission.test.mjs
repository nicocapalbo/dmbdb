import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium, firefox } from 'playwright'
import { createSetupWizardFixture } from '../support/setupWizardFixture.mjs'

let fixture
before(async () => { fixture = await createSetupWizardFixture() })
after(async () => { await fixture?.close() })

const reason = 'Setup is blocked because PostgreSQL migration metadata cannot be read safely. Review its ownership and permissions before retrying.'
const inputFor = status => {
  const services = [{ id: 'silo', service_key: 'silo', process_name: 'Silo Server', name: 'Silo Server', selected: true }]
  return {
    capabilities: { setup_arrangements: true, optional_only_onboarding: true },
    coreCatalog: [{ key: 'silo', name: 'Silo Server', supports_instances: false, dependencies: ['postgres'], service_options: { silo: { process_name: 'Silo Server' } }, debrid_providers: [] }],
    coreServices: [{ name: 'silo', instance_name: '' }],
    plan: { plan_id: 'plan-silo-admission', services, actions: [], arrangement_schema: { fields: [] }, checks: [] },
    // Admission returns before installing or enabling Silo. The saved selection
    // remains authoritative even when no visible configuration action ran.
    run: { run_id: 'run-silo-admission', plan_id: 'plan-silo-admission', status, services, actions: [], arrangement_schema: { fields: [] }, errors: [{ code: 'setup_blocked', message: reason, reason_code: 'migration_metadata_unreadable' }] },
  }
}

for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: unsafe setup admission is visible before starting Silo and retains its reviewed selection`, { timeout: 60000 }, async () => {
    const browser = await browserType.launch({ headless: true })
    try {
      const page = await browser.newPage()
      const input = inputFor('waiting_input')
      input.plan.checks = [{ key: 'setup_admission', label: 'Controller setup admission', critical: true, ok: false, detail: reason, reason_code: 'migration_metadata_unreadable' }]
      await page.addInitScript(input => { window.__setupWizardInput = input }, input)
      await page.goto(fixture.origin)
      await page.waitForFunction(() => window.setupWizard)
      await page.evaluate(() => setupWizard.jump('review'))
      const blocker = page.locator('[data-setup-start-blockers]')
      await blocker.waitFor()
      assert.equal(await blocker.getByText(reason, { exact: true }).first().isVisible(), true)
      assert.equal(await page.getByRole('button', { name: 'Start services', exact: true }).isDisabled(), true)
      assert.match(await page.locator('[data-setup-selected-apps]').innerText(), /Silo Server/)
      const state = await page.evaluate(() => setupWizard.snapshot())
      assert.equal(state.payload.core_services[0].name, 'silo')
      assert.equal(state.requests.some(request => ['start', 'legacy-start', 'complete'].includes(request.method)), false)
      assert.equal(state.navigation, undefined)
    } finally { await browser.close() }
  })

  for (const status of ['interrupted', 'waiting_input']) {
    test(`${name}: reopening a saved Silo ${status} admission shows its retry instead of an empty walkthrough`, { timeout: 60000 }, async () => {
      const browser = await browserType.launch({ headless: true })
      try {
        const page = await browser.newPage()
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        await page.addInitScript(input => { window.__setupWizardInput = input }, inputFor(status))
        await page.goto(fixture.origin + '/#walkthrough')
        const failure = page.locator('[data-setup-run-error]')
        await failure.waitFor()
        assert.match(await failure.innerText(), /Saved selections: Silo Server/)
        assert.equal(await failure.getByText(reason, { exact: true }).isVisible(), true)
        assert.equal(await page.locator('[data-setup-walkthrough]').count(), 0)
        assert.equal(await page.getByRole('button', { name: 'Walk me through setup', exact: true }).count(), 0)
        assert.equal(/No unfinished tasks|No setup tasks are recorded|Setup actions completed|Finish connecting your apps/.test(await page.locator('[data-setup-status]').innerText()), false)
        const before = await page.evaluate(() => setupWizard.snapshot())
        assert.equal(before.run.status, status)
        assert.equal(before.run.services[0].service_key, 'silo')
        assert.equal(before.navigation, undefined)
        assert.equal(before.requests.some(request => ['start', 'legacy-start', 'complete', 'action', 'retry'].includes(request.method)), false)
        await failure.getByRole('button', { name: 'Retry saved setup', exact: true }).click()
        await page.waitForFunction(() => setupWizard.snapshot().requests.some(request => request.method === 'retry'))
        const retried = await page.evaluate(() => setupWizard.snapshot())
        assert.deepEqual(retried.requests.filter(request => request.method === 'retry').map(request => request.payload), ['run-silo-admission'])
        assert.equal(retried.navigation, undefined)
        assert.equal(retried.requests.some(request => ['start', 'legacy-start', 'complete'].includes(request.method)), false)
        assert.deepEqual(errors, [])
      } finally { await browser.close() }
    })

    test(`${name}: modern Silo ${status} admission preserves its selection and explicit same-run retry`, { timeout: 60000 }, async () => {
      const browser = await browserType.launch({ headless: true })
      try {
        const page = await browser.newPage()
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        await page.addInitScript(input => { window.__setupWizardInput = input }, inputFor(status))
        await page.goto(fixture.origin)
        await page.waitForFunction(() => window.setupWizard)
        await page.evaluate(() => setupWizard.jump('review'))
        await page.getByRole('button', { name: 'Start services', exact: true }).waitFor()
        await page.waitForFunction(() => !document.querySelector('button.bg-green-700')?.disabled)
        await page.getByRole('button', { name: 'Start services', exact: true }).click()
        const failure = page.locator('[data-setup-run-error]')
        await failure.waitFor()
        assert.match(await failure.innerText(), /PostgreSQL migration metadata cannot be read safely/)
        assert.match(await failure.innerText(), /Saved selections: Silo Server/)
        assert.equal(await failure.getByRole('button', { name: 'Retry saved setup', exact: true }).isEnabled(), true)
        const snapshot = () => page.evaluate(() => setupWizard.snapshot())
        const before = await snapshot()
        assert.equal(before.step.id, 'progress')
        assert.equal(before.run.status, status)
        assert.equal(before.payload.core_services[0].name, 'silo')
        assert.equal(before.run.services[0].service_key, 'silo')
        assert.equal(before.storage['dumb.setup.run'], 'run-silo-admission')
        assert.equal(before.navigation, undefined)
        assert.equal(before.requests.some(request => ['complete', 'legacy-start', 'action', 'retry'].includes(request.method)), false)
        assert.deepEqual(before.requests.find(request => request.method === 'start').payload.plan_id, 'plan-silo-admission')
        const text = await page.locator('[data-setup-status]').innerText()
        assert.equal(/No unfinished tasks|No setup tasks are recorded|Setup actions completed|Finish connecting your apps/.test(text), false)
        await failure.getByRole('button', { name: 'Retry saved setup', exact: true }).click()
        await page.waitForFunction(() => setupWizard.snapshot().requests.some(request => request.method === 'retry'))
        const retried = await snapshot()
        assert.deepEqual(retried.requests.filter(request => request.method === 'retry').map(request => request.payload), ['run-silo-admission'])
        assert.equal(retried.step.id, 'progress')
        assert.equal(retried.payload.core_services[0].name, 'silo')
        assert.equal(retried.navigation, undefined)
        assert.equal(retried.requests.some(request => request.method === 'complete'), false)
        assert.deepEqual(errors, [])
      } finally { await browser.close() }
    })
  }
}
