import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { chromium, firefox } from 'playwright'
import { createSetupWizardFixture } from '../support/setupWizardFixture.mjs'

let fixture
before(async () => { fixture = await createSetupWizardFixture() })
after(async () => { await fixture?.close() })
const libraries = () => ['Movies', 'TV'].map((name, index) => ({ name, media_type: index ? 'show' : 'movie', paths: [index ? '/mnt/media/TV' : '/mnt/media/Movies'], create_if_missing: true, scan_on_create: false }))
const inputFor = () => {
  const field = (name, type, label, extra = {}) => ({ key: 'silo::' + name, resource_id: 'silo', service_key: 'silo', type, label, ...extra })
  const fields = [field('admin_username', 'string', 'Administrator username'), field('admin_email', 'string', 'Administrator email'), field('admin_password', 'password', 'Administrator password'), field('api_key', 'password', 'Silo application key'), field('libraries', 'libraries', 'Silo movie and TV libraries', { supports_scan_on_create: true, requires_scan_on_create: true, path_browser: true, media_types: ['movie', 'show'] })]
  const action = (name, label, keys, extra = {}) => ({ id: 'silo::' + name, source: 'silo', service_key: 'silo', action: name, label, input_fields: keys.map(key => 'silo::' + key), automation: 'after_input', execution: 'waiting_input', verification: 'not_checked', required: true, ...extra })
  return {
    capabilities: { setup_arrangements: true }, coreServices: [], coreCatalog: [], plan: { actions: [], services: [], checks: [] }, actionDelay: 500,
    run: { run_id: 'silo-action-run', status: 'waiting_input', values: { 'silo::libraries': libraries() }, services: [{ id: 'silo', service_key: 'silo', name: 'Silo Server', selected: true }], arrangement_schema: { fields }, actions: [action('account', 'Create Silo administrator', ['admin_username', 'admin_email', 'admin_password', 'api_key']), action('libraries', 'Create Silo media libraries', ['libraries', 'api_key'], { prerequisites: ['silo::account'] })] },
    actionResults: {
      'silo::account': { apply: { action: { execution: 'applied', verification: 'passed', reason: 'Administrator created and checked. Apply libraries in the separate library step.' }, run: { values: { 'silo::api_key': '[configured]', 'silo::libraries': libraries() } } } },
      'silo::libraries': { apply: { action: { execution: 'waiting_input', verification: 'not_checked', reason: 'Both library creation and initial scan approval are required. No libraries were created.' } } },
    },
  }
}
const capture = async (page, name) => {
  if (!process.env.DUMB_ACTION_SCREENSHOT_DIR) return
  await mkdir(process.env.DUMB_ACTION_SCREENSHOT_DIR, { recursive: true })
  await page.screenshot({ path: path.join(process.env.DUMB_ACTION_SCREENSHOT_DIR, name + '.png'), fullPage: true })
}

for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: Silo administrator applies only its own fields, retains libraries and explains pending, success and independent library approval`, { timeout: 90000 }, async () => {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1100, height: 900 } })
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.addInitScript(input => { window.__setupWizardInput = input }, inputFor())
      await page.goto(fixture.origin + '/#walkthrough')
      const current = page.locator('[data-setup-walkthrough-action]')
      await current.getByRole('heading', { name: 'Create Silo administrator', exact: true }).waitFor()
      await page.waitForFunction(() => !document.querySelector('[data-setup-apply]')?.disabled)
      assert.equal(await current.locator('[data-setup-field="silo::libraries"]').count(), 0)
      assert.match(await current.locator('[data-setup-apply-scope]').innerText(), /Apply only this step: Create Silo administrator/)
      await current.getByLabel('Administrator username', { exact: true }).fill('example-admin')
      await current.getByLabel('Administrator email', { exact: true }).fill('admin@example.test')
      await current.getByLabel('Administrator password', { exact: true }).fill('private-browser-fixture-password')
      await current.getByRole('button', { name: 'Apply configuration', exact: true }).click()
      await current.locator('[data-setup-apply-result="pending"]').waitFor()
      assert.equal(await current.getByRole('button', { name: 'Applying configuration…', exact: true }).isDisabled(), true)
      await capture(page, name + '-account-pending')
      await current.locator('[data-setup-apply-result="success"]').waitFor()
      assert.match(await current.locator('[data-setup-apply-result]').innerText(), /Administrator created and checked/)
      assert.match(await current.locator('[data-setup-next-step]').innerText(), /Next: Create Silo media libraries/)
      const state = await page.evaluate(() => setupWizard.snapshot())
      const operation = state.requests.find(request => request.method === 'action' && request.payload.values.operation === 'apply').payload
      assert.equal(operation.action, 'silo::account')
      assert.equal(Object.hasOwn(operation.values.values, 'silo::libraries'), false)
      assert.deepEqual(state.run.values['silo::libraries'], libraries())
      assert.equal(state.run.actions[1].verification, 'not_checked')
      assert.doesNotMatch(JSON.stringify(state.storage), /private-browser-fixture-password|example-admin|\/mnt\/media/)
      await capture(page, name + '-account-success')
      await page.getByRole('button', { name: 'Next step', exact: true }).click()
      await current.getByRole('heading', { name: 'Create Silo media libraries', exact: true }).waitFor()
      assert.equal(await current.getByLabel('Library name', { exact: true }).nth(0).inputValue(), 'Movies')
      assert.equal(await current.getByLabel('Library name', { exact: true }).nth(1).inputValue(), 'TV')
      assert.equal(await current.getByRole('checkbox', { name: 'Create this library only when missing', exact: true }).nth(0).isChecked(), true)
      assert.equal(await current.getByRole('checkbox', { name: 'Scan this new library after creation', exact: true }).nth(0).isChecked(), false)
      assert.match(await current.locator('[data-setup-library-consent]').innerText(), /check both.*starts its first scan immediately/s)
      assert.match(await current.locator('[data-setup-field="silo::libraries"]').innerText(), /Needed for this step/)
      assert.match(await current.locator('[data-setup-field="silo::api_key"]').innerText(), /Optional/)
      const beforeJump = await page.evaluate(() => setupWizard.snapshot().requests.filter(request => request.method === 'action' && request.payload.values.operation === 'apply').length)
      await current.locator('[data-setup-apply-jump]').click()
      assert.equal(await current.locator('[data-setup-apply]').evaluate(element => document.activeElement === element), true)
      assert.equal(await page.evaluate(() => setupWizard.snapshot().requests.filter(request => request.method === 'action' && request.payload.values.operation === 'apply').length), beforeJump)
      await current.getByRole('button', { name: 'Apply configuration', exact: true }).click()
      await current.locator('[data-setup-apply-result="input"]').waitFor()
      assert.match(await current.locator('[data-setup-apply-result]').innerText(), /No libraries were created/)
      assert.equal(await page.locator('[data-setup-walkthrough-summary]').count(), 0)
      await page.setViewportSize({ width: 430, height: 900 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await capture(page, name + '-library-approval-mobile')
      for (const checkbox of await current.getByRole('checkbox', { name: 'Scan this new library after creation', exact: true }).all()) await checkbox.check()
      await page.evaluate(() => { window.__setupWizardInput.actionResults['silo::libraries'].apply.action = { execution: 'applied', verification: 'passed', reason: 'Both selected libraries were created and confirmed by native readback.' } })
      await current.getByRole('button', { name: 'Apply configuration', exact: true }).click()
      await current.locator('[data-setup-apply-result="success"]').waitFor()
      assert.match(await current.locator('[data-setup-apply-result]').innerText(), /Both selected libraries were created and confirmed/)
      const completed = await page.evaluate(() => setupWizard.snapshot())
      const submitted = completed.requests.filter(request => request.method === 'action' && request.payload.values.operation === 'apply').at(-1).payload
      assert.equal(submitted.action, 'silo::libraries')
      assert.equal(submitted.values.values['silo::libraries'].every(library => library.create_if_missing === true && library.scan_on_create === true), true)
      assert.equal(completed.navigation, undefined)
      assert.equal(await page.locator('[data-setup-walkthrough-summary]').count(), 0)
      await capture(page, name + '-library-success-mobile')
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(`${name}: apply reports partial, failed, transport and un-applied edits without completing a library step`, { timeout: 90000 }, async () => {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1100, height: 900 } })
      const input = inputFor()
      input.run.actions.shift()
      input.run.actions[0].prerequisites = []
      input.actionResults['silo::libraries'].apply.action = { execution: 'partial', verification: 'passed', reason: 'One library exists; another still needs attention.' }
      await page.addInitScript(input => { window.__setupWizardInput = input }, input)
      await page.goto(fixture.origin + '/#walkthrough')
      const current = page.locator('[data-setup-walkthrough-action]')
      await current.waitFor()
      await page.waitForFunction(() => !document.querySelector('[data-setup-apply]')?.disabled)
      await current.getByRole('button', { name: 'Apply configuration', exact: true }).click()
      await current.locator('[data-setup-apply-result="partial"]').waitFor()
      assert.match(await current.locator('[data-setup-walkthrough-outcome]').innerText(), /Partly applied/)
      await capture(page, name + '-library-partial')
      await current.getByLabel('Library name', { exact: true }).first().fill('Edited Movies')
      await current.locator('[data-setup-apply-result="changed"]').waitFor()
      await page.evaluate(() => { window.__setupWizardInput.actionResults['silo::libraries'].apply.action = { execution: 'failed', verification: 'failed', reason: 'Library creation was not confirmed.' } })
      await current.getByRole('button', { name: 'Apply configuration', exact: true }).click()
      await current.locator('[data-setup-apply-result="failed"]').waitFor()
      assert.match(await current.locator('[data-setup-apply-result]').innerText(), /Library creation was not confirmed/)
      await page.evaluate(() => { window.__setupWizardInput.actionErrors = { 'silo::libraries': { apply: true } } })
      await current.getByRole('button', { name: 'Apply configuration', exact: true }).click()
      await current.getByText('DUMB could not confirm this request', { exact: true }).waitFor()
      assert.doesNotMatch(await page.locator('body').innerText(), /private-action-exception-fixture/)
      assert.equal(await page.locator('[data-setup-walkthrough-summary]').count(), 0)
      const state = await page.evaluate(() => setupWizard.snapshot())
      assert.equal(state.run.actions[0].execution, 'failed')
      assert.equal(state.navigation, undefined)
      assert.equal(state.requests.some(request => ['start', 'complete', 'legacy-start'].includes(request.method)), false)
    } finally { await browser.close() }
  })
  test(`${name}: folder navigation updates one library draft and cancellation never creates or scans`, { timeout: 60000 }, async () => {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1100, height: 900 } })
      const input = inputFor()
      input.run.actions.shift()
      input.run.actions[0].prerequisites = []
      await page.addInitScript(input => { window.__setupWizardInput = input }, input)
      await page.route('**/api/process/setup/library-paths?*', async route => {
        const current = new URL(route.request().url()).searchParams.get('path') || '/mnt/media'
        const nested = current === '/mnt/media/Movies' ? [{ name: 'Kids', path: current + '/Kids' }] : current === '/mnt/media' ? [{ name: 'Movies', path: current + '/Movies' }, { name: 'TV', path: current + '/TV' }] : []
        await route.fulfill({ json: { resource_id: 'silo', path: current, parent_path: current === '/mnt/media' ? '/mnt' : current.slice(0, current.lastIndexOf('/')), entries: nested, roots: [{ label: 'Media', path: '/mnt/media' }], truncated: false } })
      })
      await page.goto(fixture.origin + '/#walkthrough')
      const current = page.locator('[data-setup-walkthrough-action]')
      await current.locator('[data-setup-browse-folders]').first().click()
      const picker = page.locator('[data-setup-directory-picker]')
      await picker.locator('[data-setup-directory-entry="/mnt/media/Movies/Kids"]').click()
      await picker.locator('[data-setup-directory-current]').getByText('/mnt/media/Movies/Kids', { exact: true }).waitFor()
      await capture(page, name + '-folder-desktop')
      await picker.locator('[data-setup-directory-address]').fill('/mnt/unverified')
      assert.equal(await picker.locator('[data-setup-directory-select]').isDisabled(), true)
      await picker.locator('[data-setup-directory-address]').fill('/mnt/media/Movies/Kids')
      assert.equal(await picker.locator('[data-setup-directory-select]').isEnabled(), true)
      await picker.locator('[data-setup-directory-select]').click()
      await picker.waitFor({ state: 'detached' })
      const paths = current.getByLabel('Library paths, one per line', { exact: true })
      assert.equal(await paths.nth(0).inputValue(), '/mnt/media/Movies\n/mnt/media/Movies/Kids')
      assert.equal(await paths.nth(1).inputValue(), '/mnt/media/TV')
      assert.equal(await current.getByRole('checkbox', { name: 'Scan this new library after creation', exact: true }).first().isChecked(), false)
      await current.locator('[data-setup-browse-folders]').first().click()
      await picker.locator('[data-setup-directory-up]').click()
      await picker.locator('[data-setup-directory-current]').getByText('/mnt/media/Movies', { exact: true }).waitFor()
      await picker.locator('[data-setup-directory-cancel]').click()
      assert.equal(await paths.nth(0).inputValue(), '/mnt/media/Movies\n/mnt/media/Movies/Kids')
      const state = await page.evaluate(() => setupWizard.snapshot())
      assert.deepEqual(state.run.values['silo::libraries'], libraries())
      assert.equal(state.requests.some(request => request.method === 'action' && request.payload.values.operation === 'apply'), false)
      assert.equal(state.navigation, undefined)
    } finally { await browser.close() }
  })

  test(`${name}: folder errors, listing limits and canceled slow requests preserve manual library paths`, { timeout: 60000 }, async () => {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 430, height: 900 } })
      const input = inputFor()
      input.run.actions.shift()
      input.run.actions[0].prerequisites = []
      await page.addInitScript(input => { window.__setupWizardInput = input }, input)
      let requests = 0
      await page.route('**/api/process/setup/library-paths?*', async route => {
        const current = new URL(route.request().url()).searchParams.get('path') || '/mnt/media'
        requests++
        if (requests === 1) await new Promise(resolve => setTimeout(resolve, 300))
        const status = { '/denied': 403, '/missing': 404, '/timeout': 504 }[current]
        if (status) { await route.fulfill({ status, json: { detail: 'private-directory-error-fixture' } }); return }
        await route.fulfill({ json: { resource_id: 'silo', path: current, parent_path: '/mnt/media', entries: [], roots: [{ label: 'Media', path: '/mnt/media' }], truncated: current === '/many' } }).catch(() => {})
      })
      await page.goto(fixture.origin + '/#walkthrough')
      const current = page.locator('[data-setup-walkthrough-action]')
      await current.locator('[data-setup-browse-folders]').first().click()
      let picker = page.locator('[data-setup-directory-picker]')
      await picker.locator('[data-setup-directory-loading]').waitFor()
      await picker.locator('[data-setup-directory-cancel]').click()
      await current.locator('[data-setup-browse-folders]').first().click()
      picker = page.locator('[data-setup-directory-picker]')
      await picker.locator('[data-setup-directory-current]').waitFor()
      for (const [folder, message] of [['/denied', /cannot read this folder/], ['/missing', /enter a library path manually/], ['/timeout', /did not respond in time/]]) {
        await picker.locator('[data-setup-directory-address]').fill(folder)
        await picker.locator('[data-setup-directory-go]').click()
        await picker.locator('[data-setup-directory-error]').waitFor()
        assert.match(await picker.innerText(), message)
        assert.equal(await picker.locator('[data-setup-directory-select]').isDisabled(), true)
        assert.doesNotMatch(await picker.innerText(), /private-directory-error-fixture/)
      }
      await picker.locator('[data-setup-directory-address]').fill('/many')
      await picker.locator('[data-setup-directory-go]').click()
      await picker.getByText(/This listing reached its limit/).waitFor()
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      await capture(page, name + '-folder-mobile')
      await picker.locator('[data-setup-directory-cancel]').click()
      const paths = current.getByLabel('Library paths, one per line', { exact: true })
      assert.equal(await paths.first().inputValue(), '/mnt/media/Movies')
      await paths.first().fill('/mnt/manual-choice')
      assert.equal(await paths.first().inputValue(), '/mnt/manual-choice')
      const state = await page.evaluate(() => setupWizard.snapshot())
      assert.equal(state.requests.some(request => request.method === 'action' && request.payload.values.operation === 'apply'), false)
    } finally { await browser.close() }
  })

}
