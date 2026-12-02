import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium, firefox } from 'playwright'
import { createSetupWizardFixture } from '../support/setupWizardFixture.mjs'

let fixture
before(async () => { fixture = await createSetupWizardFixture() })
after(async () => { await fixture?.close() })
const key = 'dumb.setup.checklist.visibility.v1'
const input = () => ({
  capabilities: { setup_arrangements: true }, coreServices: [], coreCatalog: [], plan: { actions: [], services: [], checks: [] },
  run: { run_id: 'dismissible-setup', status: 'waiting_input', values: {}, services: [{ id: 'plex', service_key: 'plex', process_name: 'Plex' }],
    arrangement_schema: { fields: [] }, actions: [{ id: 'account', label: 'Sign in to Plex', service_key: 'plex', source: 'plex', required: true, automation: 'manual', execution: 'waiting_input', verification: 'not_checked' }] },
})
const mutations = snapshot => snapshot.requests.filter(request => ['action', 'start', 'legacy-start', 'retry', 'recheck', 'complete', 'reset'].includes(request.method))
const ready = page => page.waitForFunction(() => globalThis.setupWizard?.snapshot().run?.run_id)
const open = async (type, { storage, denied = false } = {}) => {
  const browser = await type.launch()
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(value => { window.__setupWizardInput = value }, input())
    if (storage !== undefined) await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key, value: storage })
    if (denied) await page.addInitScript(key => {
      // Deny only checklist persistence; the shared onboarding fixture also
      // mounts unrelated native/metrics components with their own storage.
      for (const method of ['getItem', 'setItem', 'removeItem']) {
        const original = Storage.prototype[method]
        Storage.prototype[method] = function (name, ...values) {
          if (name === key) throw new DOMException('Storage denied', 'SecurityError')
          return original.call(this, name, ...values)
        }
      }
    }, key)
    await page.goto(fixture.origin + '/#status')
    await ready(page)
    return { browser, page, errors }
  } catch (error) { await browser.close(); throw error }
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': dismissal survives reload/service browsing, keeps explicit review usable and restores without setup writes', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      const before = await page.evaluate(() => setupWizard.snapshot().run)
      assert.equal(await page.locator('[data-setup-toggle]').getAttribute('aria-expanded'), 'false')
      const dismiss = page.getByRole('button', { name: "Don't show again on this browser", exact: true })
      assert.equal(await dismiss.locator('xpath=ancestor::button').count(), 0, 'Dismiss must be separate from the collapse button')
      await dismiss.click()
      await page.locator('[data-setup-status]').waitFor({ state: 'hidden' })
      const preference = await page.evaluate(key => localStorage.getItem(key), key)
      assert.equal(JSON.parse(preference).runId, before.run_id)
      await page.reload(); await ready(page)
      assert.equal(await page.locator('[data-setup-status]').count(), 0)
      await page.goto(fixture.origin + '/?fixture=service#service:Plex'); await ready(page)
      assert.equal(await page.locator('[data-setup-status]').count(), 0)
      await page.goto(fixture.origin + '/?view=checklist#walkthrough'); await ready(page)
      await page.locator('[data-setup-full-checklist]').waitFor()
      assert.equal(await page.locator('[data-setup-toggle]').getAttribute('aria-expanded'), 'true')
      assert.equal(await page.locator('[data-setup-dismiss]').count(), 0)
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), preference, 'Explicit review must not silently clear dismissal')
      await page.goto(fixture.origin + '/#preferences')
      await page.locator('[data-setup-checklist-restore]').click()
      assert.equal(await page.locator('[data-setup-checklist-open]').getAttribute('href'), '/setup-connections?view=checklist')
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null)
      await page.goto(fixture.origin + '/?fixture=restored#status'); await ready(page)
      await page.locator('[data-setup-dismiss]').waitFor()
      const after = await page.evaluate(() => setupWizard.snapshot())
      assert.deepEqual(after.run, before)
      assert.deepEqual(mutations(after), [])
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': new runs, active work, installation holds and fresh errors cannot be hidden by an older choice', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await page.locator('[data-setup-dismiss]').click()
      await page.locator('[data-setup-status]').waitFor({ state: 'hidden' })
      await page.evaluate(() => {
        window.__setupWizardInput.setupReadDelay = 150
        window.__checklistFlashed = false
        window.__checklistObserver = new MutationObserver(() => { if (document.querySelector('[data-setup-status]')) window.__checklistFlashed = true })
        window.__checklistObserver.observe(document.body, { childList: true, subtree: true })
      })
      const ordinaryRefresh = page.evaluate(() => setupWizard.refreshSetup())
      await page.waitForFunction(() => setupWizard.snapshot().loading)
      assert.equal(await page.locator('[data-setup-status]').count(), 0, 'Ordinary polling must not reveal a dismissed checklist while loading')
      await ordinaryRefresh
      assert.equal(await page.evaluate(() => { window.__checklistObserver.disconnect(); return window.__checklistFlashed }), false)
      assert.equal(await page.locator('[data-setup-status]').count(), 0)
      await page.evaluate(async () => { window.__setupWizardInput.run.status = 'running'; await setupWizard.refreshSetup() })
      await page.locator('[data-setup-status]').waitFor()
      assert.equal(await page.locator('[data-setup-dismiss]').count(), 0)
      await page.evaluate(async () => { window.__setupWizardInput.run.status = 'waiting_input'; await setupWizard.refreshSetup() })
      await page.locator('[data-setup-status]').waitFor({ state: 'hidden' })
      for (const [method, value] of [['setSetupBusy', 'checking'], ['setSetupHold', 'backup'], ['setSetupError', 'Could not refresh setup results.']]) {
        await page.evaluate(({ method, value }) => setupWizard[method](value), { method, value })
        await page.locator('[data-setup-status]').waitFor()
        assert.equal(await page.locator('[data-setup-dismiss]').count(), 0)
        await page.evaluate(method => setupWizard[method](''), method)
        await page.locator('[data-setup-status]').waitFor({ state: 'hidden' })
      }
      await page.evaluate(async () => { window.__setupWizardInput.run.run_id = 'another-installation-run'; await setupWizard.refreshSetup() })
      await page.locator('[data-setup-dismiss]').waitFor()
      assert.equal(await page.locator('[data-setup-toggle]').getAttribute('aria-expanded'), 'false')
      assert.deepEqual(mutations(await page.evaluate(() => setupWizard.snapshot())), [])
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': corrupt preferences and denied storage fail open with an honest save error', { timeout: 60000 }, async () => {
    for (const options of [{ storage: '{not-json' }, { denied: true }]) {
      const { browser, page, errors } = await open(type, options)
      try {
        await page.locator('[data-setup-dismiss]').waitFor()
        if (options.denied) {
          await page.locator('[data-setup-dismiss]').click()
          await page.getByRole('alert').filter({ hasText: 'This browser could not save the choice. The checklist has not been hidden.' }).waitFor()
          assert.equal(await page.locator('[data-setup-status]').isVisible(), true)
        }
        assert.deepEqual(errors, [])
      } finally { await browser.close() }
    }
  })
}
