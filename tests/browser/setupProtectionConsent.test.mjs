import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium, firefox } from 'playwright'
import { createSetupWizardFixture } from '../support/setupWizardFixture.mjs'
import { protectionSetupInput, protectionEvidence, protectionId, consentKeys, consentLabels } from '../support/siloProtectionInput.mjs'
let fixture
before(async () => { fixture = await createSetupWizardFixture() })
after(async () => { await fixture?.close() })
const applies = state => state.requests.filter(request => request.method === 'action' && request.payload.values.operation === 'apply')
for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: native-setting agreements are visible, one-use and separate from restart/runtime verification`, { timeout: 90000 }, async () => {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1100, height: 900 } })
      const errors = []; page.on('pageerror', error => errors.push(error.message))
      const input = protectionSetupInput()
      // Initial auto-recheck is read-only and must not fabricate a completed restart.
      delete input.actionResults[protectionId].recheck
      await page.addInitScript(input => { window.__setupWizardInput = input }, input)
      await page.goto(fixture.origin + '/#walkthrough')
      const current = page.locator('[data-setup-walkthrough-action]')
      await current.getByRole('heading', { name: 'Prepare Silo for library protection', exact: true }).waitFor()
      await page.waitForFunction(() => !document.querySelector('[data-setup-apply]')?.disabled)
      assert.equal(await page.getByRole('checkbox', { name: 'Include optional workflow checks', exact: true }).count(), 0)
      assert.match(await current.locator('[data-setup-setting="scanner.empty_trash_after_scan"]').innerText(), /Current: On.*Target: Off/s)
      assert.match(await current.locator('[data-setup-setting-changes]').innerText(), /DUMB can apply the API-only settings/)
      assert.match(await current.locator('[data-setup-consent-scope]').innerText(), /does not restart Silo, cancel scans or enable/)
      for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
      assert.equal(applies(await page.evaluate(() => setupWizard.snapshot())).length, 0)
      await current.getByRole('checkbox', { name: consentLabels[0], exact: true }).check()
      await current.getByRole('button', { name: 'Preview changes', exact: true }).click()
      await page.waitForFunction(() => !document.querySelector('[data-setup-apply]')?.disabled)
      assert.equal(await current.getByRole('checkbox', { name: consentLabels[0], exact: true }).isChecked(), true)
      const preview = (await page.evaluate(() => setupWizard.snapshot())).requests.find(request => request.method === 'action' && request.payload.values.operation === 'preview')
      assert.equal(preview.payload.values.values[consentKeys[0]], false)
      assert.equal(preview.payload.values.values[consentKeys[1]], false)
      await current.locator('[data-setup-apply]').click()
      await current.locator('[data-setup-apply-result="restart"]').waitFor()
      const first = await page.evaluate(() => setupWizard.snapshot())
      assert.equal(applies(first).length, 1)
      assert.equal(applies(first)[0].payload.values.values[consentKeys[0]], true)
      assert.equal(applies(first)[0].payload.values.values[consentKeys[1]], false)
      for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
      assert.match(await current.locator('[data-setup-settings-restart]').innerText(), /Wait until playback has finished.*restart.*Recheck this step/s)
      assert.equal(await current.getByText('Checked successfully', { exact: true }).count(), 0)
      assert.match(await page.locator('[data-setup-walkthrough-count]').innerText(), /0 checked[\s\S]*1 still need attention/)
      assert.doesNotMatch(JSON.stringify(first.storage), /disable_empty_trash|disable_autoscan/)
      // A returned partial/unconfirmed write must also consume both agreements.
      await page.evaluate(({ id, evidence }) => {
        window.__setupWizardInput.actionResults[id].apply.action = { execution: 'partial', verification: 'not_checked', evidence }
      }, { id: protectionId, evidence: protectionEvidence({ trash: false, autoscan: null, states: ['changed', 'unconfirmed'], restart: true }) })
      await current.getByRole('checkbox', { name: consentLabels[1], exact: true }).check()
      await current.locator('[data-setup-apply]').click()
      await current.locator('[data-setup-apply-result="partial"]').waitFor()
      assert.match(await current.locator('[data-setup-setting="autoscan.enabled"]').innerText(), /Current: Unconfirmed.*Unconfirmed/s)
      for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
      const second = await page.evaluate(() => setupWizard.snapshot())
      assert.equal(applies(second).length, 2)
      assert.equal(applies(second)[1].payload.values.values[consentKeys[0]], false)
      assert.equal(applies(second)[1].payload.values.values[consentKeys[1]], true)
      // Simulate the operator's separately completed idle restart; only recheck verifies it.
      await page.evaluate(({ id, evidence }) => {
        window.__setupWizardInput.actionResults[id].recheck = { action: { execution: 'applied', verification: 'passed', evidence } }
      }, { id: protectionId, evidence: protectionEvidence({ trash: false, autoscan: false, states: ['unchanged', 'unchanged'], restart: false, verified: true }) })
      await current.getByRole('button', { name: 'Recheck this step', exact: true }).click()
      await current.getByText('Checked successfully', { exact: true }).waitFor()
      assert.match(await current.locator('[data-setup-settings-status]').innerText(), /Settings checked for the active runtime/)
      const final = await page.evaluate(() => setupWizard.snapshot())
      const recheck = final.requests.filter(request => request.method === 'action' && request.payload.values.operation === 'recheck').at(-1)
      assert.deepEqual(recheck.payload.values.values, {})
      assert.equal(applies(final).length, 2)
      assert.equal(final.navigation, undefined)
      assert.equal(final.requests.some(request => ['start', 'complete', 'legacy-start'].includes(request.method)), false)
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(`${name}: transport errors, run changes and direct retries never reuse cached native-setting consent`, { timeout: 90000 }, async () => {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage()
      const input = protectionSetupInput(); delete input.actionResults[protectionId].recheck
      // Retained metadata can expose a direct retry without a preview control.
      input.run.actions[0].previewable = false
      input.run.actions.push({ id: 'manual-review', source: 'silo', service_key: 'silo', label: 'Review native playback permissions', automation: 'manual', required: true, execution: 'waiting_input', verification: 'not_checked' })
      input.actionErrors = { [protectionId]: { apply: true } }
      await page.addInitScript(input => { window.__setupWizardInput = input }, input)
      await page.goto(fixture.origin + '/#walkthrough')
      let current = page.locator('[data-setup-walkthrough-action]')
      await current.waitFor()
      await page.waitForFunction(() => !document.querySelector('[data-setup-apply]')?.disabled)
      await current.getByRole('checkbox', { name: consentLabels[0], exact: true }).check()
      await current.locator('[data-setup-apply]').click()
      await current.getByText('DUMB could not confirm this request', { exact: true }).waitFor()
      assert.equal(await current.getByRole('checkbox', { name: consentLabels[0], exact: true }).isChecked(), false)
      assert.equal(applies(await page.evaluate(() => setupWizard.snapshot())).length, 1)
      for (const failure of [{ status: 412 }, { status: 400, detail: 'This native setting is managed by the environment. Ask the operator to update it before retrying.' }, { code: 'ECONNABORTED' }]) {
        await page.evaluate(({ id, failure }) => { window.__setupWizardInput.actionErrors[id].apply = failure }, { id: protectionId, failure })
        await current.getByRole('checkbox', { name: consentLabels[1], exact: true }).check()
        await current.locator('[data-setup-apply]').click()
        await page.waitForFunction(() => !document.querySelector('[data-setup-apply]')?.disabled)
        for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
        if (failure.status === 400) assert.match(await current.innerText(), /managed by the environment/)
      }
      assert.equal(applies(await page.evaluate(() => setupWizard.snapshot())).length, 4)
      await current.getByRole('checkbox', { name: consentLabels[1], exact: true }).check()
      await current.getByLabel('Native Silo application key', { exact: true }).fill('replacement-test-key')
      assert.equal(await current.getByRole('checkbox', { name: consentLabels[1], exact: true }).isChecked(), false)
      await current.getByRole('checkbox', { name: consentLabels[0], exact: true }).check()
      await page.getByRole('button', { name: 'See another task', exact: true }).click()
      await page.getByRole('heading', { name: 'Review native playback permissions', exact: true }).waitFor()
      assert.equal(await page.locator('[data-setup-transient-consents]').count(), 0)
      await page.getByRole('button', { name: 'Previous step', exact: true }).click()
      current = page.locator('[data-setup-walkthrough-action]')
      for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
      await current.getByRole('checkbox', { name: consentLabels[1], exact: true }).check()
      await page.evaluate(async () => { window.__setupWizardInput.run.run_id = 'different-silo-run'; await setupWizard.refreshSetup() })
      await page.getByRole('button', { name: 'Walk me through setup', exact: true }).click()
      current = page.locator('[data-setup-walkthrough-action]')
      await current.waitFor()
      for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
      await page.goto(fixture.origin + '/?view=checklist#walkthrough')
      await page.locator('[data-setup-group="silo"] > summary').click()
      await page.locator('[data-setup-action="silo::protection"] > summary').click()
      await page.getByRole('button', { name: 'Retry this action', exact: true }).click()
      await page.waitForFunction(() => setupWizard.snapshot().requests.some(request => request.method === 'action' && request.payload.values.operation === 'apply'))
      const direct = applies(await page.evaluate(() => setupWizard.snapshot()))[0].payload.values.values
      assert.equal(Object.hasOwn(direct, consentKeys[0]), false)
      assert.equal(Object.hasOwn(direct, consentKeys[1]), false)
    } finally { await browser.close() }
  })

  test(`${name}: older protection metadata keeps its manual instructions without unsupported consent controls`, { timeout: 60000 }, async () => {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage()
      const input = protectionSetupInput()
      input.run.arrangement_schema.fields = input.run.arrangement_schema.fields.filter(field => !field.transient_consent)
      input.run.actions[0].input_fields = input.run.arrangement_schema.fields.map(field => field.key)
      delete input.run.actions[0].evidence
      delete input.run.actions[0].requires_runtime_verification
      delete input.actionResults[protectionId].recheck
      await page.addInitScript(input => { window.__setupWizardInput = input }, input)
      await page.goto(fixture.origin + '/#walkthrough')
      await page.locator('[data-setup-walkthrough-action]').waitFor()
      assert.equal(await page.locator('[data-setup-transient-consents]').count(), 0)
      assert.equal(await page.locator('[data-setup-setting-changes]').count(), 0)
      assert.equal(applies(await page.evaluate(() => setupWizard.snapshot())).length, 0)
    } finally { await browser.close() }
  })
  test(`${name}: a retained run gains consent metadata without new onboarding or fabricated runtime proof`, { timeout: 60000 }, async () => {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage()
      const enriched = protectionSetupInput()
      enriched.run.run_id = 'retained-production-shaped-run'
      enriched.run.values = { 'silo::api_key': '[configured]', 'silo::libraries': [{ name: 'Movies', paths: ['/mnt/media/Movies'] }] }
      delete enriched.actionResults[protectionId].recheck
      const legacy = structuredClone(enriched)
      legacy.run.arrangement_schema.fields = legacy.run.arrangement_schema.fields.filter(field => !field.transient_consent)
      Object.assign(legacy.run.actions[0], { automation: 'manual', previewable: false, input_fields: legacy.run.arrangement_schema.fields.map(field => field.key), instructions: ['Review Silo native settings manually, then recheck this step.'] })
      delete legacy.run.actions[0].explicit_consent
      delete legacy.run.actions[0].requires_runtime_verification
      delete legacy.run.actions[0].evidence
      await page.addInitScript(input => { window.__setupWizardInput = input }, legacy)
      await page.goto(fixture.origin + '/#walkthrough')
      const current = page.locator('[data-setup-walkthrough-action]')
      await current.waitFor()
      assert.equal(await page.locator('[data-setup-transient-consents]').count(), 0)
      // A canonical metadata refresh must not borrow an old aggregate passed
      // status as proof of a restarted, quiet native runtime.
      const noProof = structuredClone(enriched.run)
      noProof.status = 'complete'
      noProof.actions[0].execution = 'applied'; noProof.actions[0].verification = 'passed'
      delete noProof.actions[0].evidence
      await page.evaluate(async run => { window.__setupWizardInput.run = run; await setupWizard.refreshSetup() }, noProof)
      await current.locator('[data-setup-transient-consents]').waitFor()
      assert.match(await current.locator('[data-setup-setting-changes]').innerText(), /Current setting values are unavailable/)
      assert.equal(await page.locator('[data-setup-status]').getByText('Setup actions completed', { exact: true }).count(), 0)
      assert.equal(await page.locator('[data-setup-status]').getByText('Setup needs attention', { exact: true }).isVisible(), true)
      assert.equal(await current.getByText('Checked successfully', { exact: true }).count(), 0)
      assert.match(await page.locator('[data-setup-walkthrough-count]').innerText(), /0 checked[\s\S]*1 still need attention/)
      for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
      await page.evaluate(({ id, evidence }) => { window.__setupWizardInput.actionResults[id].recheck = { action: { execution: 'waiting_input', verification: 'not_checked', evidence } } }, { id: protectionId, evidence: protectionEvidence() })
      await current.getByRole('button', { name: 'Recheck this step', exact: true }).click()
      await current.locator('[data-setup-setting="autoscan.enabled"]').waitFor()
      assert.match(await current.locator('[data-setup-setting="autoscan.enabled"]').innerText(), /Current: On/)
      const state = await page.evaluate(() => setupWizard.snapshot())
      assert.equal(state.run.run_id, 'retained-production-shaped-run')
      assert.deepEqual(state.run.values['silo::libraries'], [{ name: 'Movies', paths: ['/mnt/media/Movies'] }])
      assert.equal(await current.locator('[data-setup-field="silo::libraries"]').count(), 0)
      assert.equal(state.requests.some(request => ['start', 'complete', 'legacy-start', 'plan'].includes(request.method)), false)
      assert.equal(applies(state).length, 0)
      assert.equal(state.navigation, undefined)
      await page.evaluate(id => { window.__setupWizardInput.actionErrors = { [id]: { preview: true } } }, protectionId)
      await current.getByRole('checkbox', { name: consentLabels[0], exact: true }).check()
      await current.getByRole('button', { name: 'Preview changes', exact: true }).click()
      await page.waitForFunction(() => !document.querySelector('[data-setup-apply]')?.disabled)
      for (const label of consentLabels) assert.equal(await current.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
      assert.doesNotMatch(await page.locator('body').innerText(), /private-action-exception-fixture/)
      assert.equal(applies(await page.evaluate(() => setupWizard.snapshot())).length, 0)
    } finally { await browser.close() }
  })

  test(`${name}: pre-startup raw connection fields hide one-request agreements and preserve normal drafts`, { timeout: 60000 }, async () => {
    const browser = await browserType.launch()
    try {
      const page = await browser.newPage()
      const input = protectionSetupInput()
      input.coreServices = [{ name: 'silo' }]
      input.coreCatalog = [{ key: 'silo', name: 'Silo Server', supports_instances: false, dependencies: [], service_options: {}, debrid_providers: [] }]
      input.plan = { plan_id: 'global-consent-plan', services: input.run.services, actions: structuredClone(input.run.actions), arrangement_schema: input.run.arrangement_schema, checks: [] }
      Object.assign(input.plan.actions[0], { execution: 'planned', missing_inputs: [] })
      input.arrangementValues = { 'silo::api_key': 'ordinary-session-draft-key', 'silo::save_protection_key': false }
      delete input.actionResults[protectionId].recheck
      await page.addInitScript(input => { window.__setupWizardInput = input }, input)
      await page.goto(fixture.origin)
      await page.waitForFunction(() => window.setupWizard)
      await page.evaluate(() => setupWizard.jump('arrangement'))
      await page.getByRole('heading', { name: 'Installation choices', exact: true }).waitFor()
      await page.getByRole('button', { name: 'Show connection settings before startup', exact: true }).click()
      const group = page.locator('[data-setup-expert-group="silo"]')
      await group.locator('summary').click()
      for (const key of consentKeys) assert.equal(await group.locator('[data-setup-field="' + key + '"]').count(), 0)
      for (const label of consentLabels) assert.equal(await group.getByRole('checkbox', { name: label, exact: true }).count(), 0)
      const before = await page.evaluate(() => setupWizard.snapshot())
      assert.deepEqual(before.choices, { 'silo::api_key': 'ordinary-session-draft-key', 'silo::save_protection_key': false })
      await group.getByRole('checkbox', { name: 'Save this key for the protection policy', exact: true }).check()
      const after = await page.evaluate(() => setupWizard.snapshot())
      assert.deepEqual(after.choices, { 'silo::api_key': 'ordinary-session-draft-key', 'silo::save_protection_key': true })
      assert.equal(consentKeys.some(key => Object.hasOwn(after.choices, key)), false)
      assert.equal(after.requests.some(request => ['start', 'complete', 'legacy-start', 'action'].includes(request.method)), false)
      assert.equal(after.requests.filter(request => request.method === 'plan').every(request => consentKeys.every(key => !Object.hasOwn(request.payload.arrangement?.values || {}, key))), true)
      assert.doesNotMatch(JSON.stringify(after.storage), /disable_empty_trash|disable_autoscan|ordinary-session-draft-key/)
      await page.evaluate(() => setupWizard.jump('review'))
      const later = page.locator('[data-setup-finish-later]')
      await later.waitFor()
      await later.locator('summary').click()
      assert.match(await later.innerText(), /Prepare Silo for library protection/)
      assert.equal(await page.locator('[data-setup-transient-consents]').count(), 0)
      const savedChoices = page.locator('[data-setup-review-choices]')
      await savedChoices.locator('summary').click()
      for (const label of consentLabels) assert.equal(await savedChoices.getByText(label, { exact: true }).count(), 0)
      assert.match(await savedChoices.innerText(), /Save this key for the protection policy/)
      await page.goto(fixture.origin + '/?action_view=1#walkthrough')
      const action = page.locator('[data-setup-walkthrough-action]')
      await action.locator('[data-setup-transient-consents]').waitFor()
      for (const label of consentLabels) assert.equal(await action.getByRole('checkbox', { name: label, exact: true }).isChecked(), false)
    } finally { await browser.close() }
  })

}
