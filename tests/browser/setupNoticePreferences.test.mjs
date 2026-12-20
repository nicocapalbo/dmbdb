import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { chromium, firefox } from 'playwright'
import { createSetupNoticePreferencesFixture, noticeSetupRun } from '../support/setupNoticePreferencesFixture.mjs'

const checklistKey = 'dumb.setup.checklist.visibility.v1'
const walkthroughKey = 'dumb.setup.walkthrough.v1'
const subject = 'saved-setup-run'
const position = (activeActionId, extra = {}) => ({ runId: subject, activeActionId, includeOptionalChecks: false, paused: false, ...extra })
const open = async (type, fixture, { browser: existing, view = 'dashboard', account = 'primary', legacy = {} } = {}) => {
  const browser = existing || await type.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 850 } })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort())
    await page.addInitScript(input => {
      window.__setupNoticeRun = input.run
      window.__setupNoticeView = input.view
      window.__setupNoticeAccount = input.account
      window.__setupNoticeShared = input.shared
      window.__setupNoticeNative = input.native
      for (const [key, value] of Object.entries(input.legacy)) localStorage.setItem(key, JSON.stringify(value))
      window.__setupNoticeFlashed = false
      new MutationObserver(() => { if (document.querySelector('[data-setup-status]')) window.__setupNoticeFlashed = true }).observe(document, { subtree: true, childList: true })
    }, { run: fixture.state.run, view, account, shared: fixture.state.shared, native: fixture.state.native, legacy })
    await page.goto(fixture.origin)
    await page.waitForFunction(() => !!window.setupNoticeFixture)
    return { browser, page, errors }
  } catch (error) { if (!existing) await browser.close(); throw error }
}
const settled = page => page.waitForFunction(() => setupNoticeFixture.snapshot().ready || setupNoticeFixture.snapshot().error)
const active = (page, id) => page.locator(`[data-setup-walkthrough-action="${id}"]`).waitFor()
const waitFor = async predicate => {
  for (let attempt = 0; attempt < 500; attempt++) { if (predicate()) return; await delay(10) }
  assert.fail('The bounded fixture observation did not complete')
}
const preferenceWrites = fixture => fixture.state.calls.filter(call => call.path === '/api/preferences/notices' && call.method === 'PATCH')
const assertNoSetupMutations = fixture => assert.equal(fixture.state.calls.some(call => call.path !== '/api/preferences/notices' && call.method !== 'GET'), false)
const assertNoPrivatePosition = fixture => assert.doesNotMatch(JSON.stringify(preferenceWrites(fixture)), /private-navigation-fixture-password|password|consents|completed|authorization/)

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': account checklist choices survive fresh browser storage and explicit Settings review never replays setup', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    let browser
    try {
      const first = await open(type, fixture, { legacy: { [checklistKey]: { schema_version: 1, user_applied: true, hidden: true, runId: subject } } })
      browser = first.browser
      await first.page.locator('[data-setup-dismiss]').waitFor()
      assert.equal((await first.page.evaluate(() => setupNoticeFixture.snapshot())).mode, 'server')
      await first.page.locator('[data-setup-dismiss]').click()
      await first.page.locator('[data-setup-status]').waitFor({ state: 'hidden' })
      assert.equal(fixture.snapshot('primary').records.find(record => record.kind === 'setup_checklist').dismissed, true)

      fixture.state.readDelay = 200
      const fresh = await open(type, fixture, { browser })
      await settled(fresh.page)
      assert.equal(await fresh.page.locator('[data-setup-status]').count(), 0)
      assert.equal(await fresh.page.evaluate(() => window.__setupNoticeFlashed), false, 'A confirmed hidden account choice must not flash on a fresh browser')
      assert.equal((await fresh.page.evaluate(() => setupNoticeFixture.snapshot())).storage[checklistKey], undefined)
      await fresh.page.evaluate(() => setupNoticeFixture.navigate('preferences'))
      await fresh.page.locator('[data-setup-checklist-restore]').waitFor()
      await fresh.page.locator('[data-setup-checklist-open]').click()
      await fresh.page.locator('[data-setup-status]').waitFor()
      assert.equal(await fresh.page.locator('[data-setup-dismiss]').count(), 0)
      assert.equal(fixture.snapshot('primary').records.find(record => record.kind === 'setup_checklist').dismissed, true)
      await fresh.page.evaluate(() => setupNoticeFixture.navigate('preferences'))
      await fresh.page.locator('[data-setup-checklist-restore]').click()
      await fresh.page.locator('[data-setup-checklist-restore]').waitFor({ state: 'hidden' })
      await fresh.page.evaluate(() => setupNoticeFixture.navigate('dashboard'))
      await fresh.page.locator('[data-setup-dismiss]').waitFor()
      assert.equal(preferenceWrites(fixture).length, 2)
      assertNoSetupMutations(fixture)
      assert.deepEqual([...first.errors, ...fresh.errors], [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': snooze expiry and protected operations override only the exact saved checklist run', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    let browser
    try {
      const opened = await open(type, fixture)
      browser = opened.browser
      const { page, errors } = opened
      await page.locator('[data-setup-snooze]').waitFor()
      await page.locator('[data-setup-snooze]').click()
      await page.locator('[data-setup-status]').waitFor({ state: 'hidden' })
      const snooze = fixture.snapshot('primary').records.find(record => record.kind === 'setup_checklist')
      assert.equal(snooze.snoozed_until, fixture.state.time + 86400)
      fixture.state.time += 86401
      await page.evaluate(() => setupNoticeFixture.refresh())
      await page.locator('[data-setup-snooze]').waitFor()
      await page.locator('[data-setup-dismiss]').click()
      await page.locator('[data-setup-status]').waitFor({ state: 'hidden' })
      for (const [method, value] of [['setBusy', 'checking'], ['setError', 'The current setup request needs review.'], ['setHold', 'installation']]) {
        await page.evaluate(({ method, value }) => setupNoticeFixture[method](value), { method, value })
        await page.locator('[data-setup-status]').waitFor()
        assert.equal(await page.locator('[data-setup-dismiss]').count(), 0)
        await page.evaluate(method => setupNoticeFixture[method](''), method)
        await page.locator('[data-setup-status]').waitFor({ state: 'hidden' })
      }
      await page.evaluate(run => setupNoticeFixture.setRun({ ...run, status: 'running' }), noticeSetupRun())
      await page.locator('[data-setup-status]').waitFor()
      assert.equal(await page.locator('[data-setup-dismiss]').count(), 0)
      await page.evaluate(run => setupNoticeFixture.setRun({ ...run, run_id: 'a-new-setup-run' }), noticeSetupRun())
      await page.locator('[data-setup-dismiss]').waitFor()
      assert.equal(fixture.snapshot('primary').records.some(record => record.subject === 'a-new-setup-run'), false)
      assertNoSetupMutations(fixture)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': unavailable supported persistence never falsely hides or restores a checklist or imports a browser position', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    let browser
    try {
      fixture.state.failWrite = true
      const opened = await open(type, fixture)
      browser = opened.browser
      const { page, errors } = opened
      await page.locator('[data-setup-dismiss]').waitFor()
      await page.locator('[data-setup-dismiss]').click()
      await page.getByRole('alert').filter({ hasText: 'Saving in-app notice preferences could not be confirmed' }).waitFor()
      assert.equal(await page.locator('[data-setup-status]').isVisible(), true)
      assert.equal((await page.evaluate(() => setupNoticeFixture.snapshot())).storage[checklistKey], undefined)
      assert.equal(fixture.snapshot('primary').records.length, 0)
      fixture.state.failWrite = false
      await page.getByRole('button', { name: 'Retry checklist preferences' }).click()
      await page.locator('[data-setup-dismiss]').waitFor()
      await page.locator('[data-setup-dismiss]').click()
      await page.locator('[data-setup-status]').waitFor({ state: 'hidden' })
      await page.evaluate(() => setupNoticeFixture.navigate('preferences'))
      await page.locator('[data-setup-checklist-restore]').waitFor()
      fixture.state.failWrite = true
      await page.locator('[data-setup-checklist-restore]').click()
      await page.getByRole('alert').waitFor()
      assert.equal(fixture.snapshot('primary').records.find(record => record.kind === 'setup_checklist').dismissed, true)

      fixture.state.failRead = true
      const remotePosition = position('extras', { includeOptionalChecks: true })
      fixture.setRecord('setup_walkthrough', subject, { value: remotePosition })
      const failed = await open(type, fixture, { browser, view: 'guide', legacy: { [walkthroughKey]: position('extras', { paused: true }) } })
      await active(failed.page, 'account')
      await failed.page.getByRole('alert').filter({ hasText: 'Walkthrough position could not be synchronized' }).waitFor()
      const current = await failed.page.evaluate(() => setupNoticeFixture.snapshot())
      assert.equal(current.mode, 'server')
      assert.equal(current.ready, false)
      assert.equal(current.snapshot, null)
      assert.deepEqual(fixture.snapshot('primary').records.find(record => record.kind === 'setup_walkthrough').value, remotePosition)
      await failed.page.locator('[data-setup-walkthrough-local]').getByText('Navigation on this page remains available; your position is not being saved.', { exact: true }).waitFor()
      assert.equal(await failed.page.getByRole('button', { name: 'Pause walkthrough', exact: true }).isEnabled(), true)
      assert.equal(await failed.page.getByRole('button', { name: 'Recheck this step', exact: true }).isEnabled(), true)
      await failed.page.locator('[data-setup-walkthrough-next]').click()
      await active(failed.page, 'library')
      await failed.page.getByRole('button', { name: 'Recheck this step', exact: true }).click()
      await waitFor(() => fixture.state.calls.some(call => call.method === 'POST' && call.body?.operation === 'recheck'))
      await failed.page.getByRole('button', { name: 'Pause walkthrough', exact: true }).click()
      await failed.page.locator('[data-setup-walkthrough]').waitFor({ state: 'hidden' })
      await failed.page.locator('[data-setup-status]').waitFor()
      await failed.page.evaluate(() => setupNoticeFixture.navigate('guide'))
      await active(failed.page, 'account')
      fixture.state.failRead = false
      fixture.state.failWrite = false
      await failed.page.evaluate(() => setupNoticeFixture.refresh())
      const recovered = await failed.page.evaluate(() => setupNoticeFixture.snapshot())
      assert.equal(recovered.ready, true)
      assert.equal(recovered.contextVersion, current.contextVersion, 'An ordinary first successful common GET must not masquerade as guide hydration')
      await failed.page.locator('[data-setup-walkthrough-local]').waitFor()
      await failed.page.locator('[data-setup-walkthrough-next]').click()
      await active(failed.page, 'library')
      assert.equal(preferenceWrites(fixture).some(call => call.body.updates.some(update => update.kind === 'setup_walkthrough')), false, 'A passive common refresh must not permit page-local defaults to overwrite the saved position')
      assert.deepEqual(fixture.snapshot('primary').records.find(record => record.kind === 'setup_walkthrough').value, remotePosition)
      await failed.page.getByRole('button', { name: 'Retry loading walkthrough position', exact: true }).click()
      await active(failed.page, 'extras')
      assert.equal(preferenceWrites(fixture).some(call => call.body.updates.some(update => update.kind === 'setup_walkthrough')), false, 'Explicit position reload must hydrate without an automatic position write')
      await failed.page.getByRole('button', { name: 'Previous step', exact: true }).click()
      await active(failed.page, 'library')
      await waitFor(() => fixture.snapshot('primary').records.find(record => record.kind === 'setup_walkthrough').value.activeActionId === 'library')
      assert.equal(preferenceWrites(fixture).filter(call => call.body.updates.some(update => update.kind === 'setup_walkthrough')).length, 1, 'Only explicit navigation after guide hydration may save a new position')
      const explicit = await open(type, fixture, { browser, view: 'explicit' })
      await explicit.page.locator('[data-setup-full-checklist]').waitFor()
      assert.equal(await explicit.page.getByRole('button', { name: 'Recheck connections', exact: true }).isEnabled(), true)
      assertNoPrivatePosition(fixture)
      assert.equal(fixture.state.calls.some(call => call.path !== '/api/preferences/notices' && call.method !== 'GET' && call.body?.operation !== 'recheck'), false)
      assert.deepEqual([...errors, ...failed.errors, ...explicit.errors], [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': fresh-device position hydration and pending navigation writes stay bound to the original account', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    fixture.setRecord('setup_walkthrough', subject, { value: position('library', { includeOptionalChecks: true }) })
    fixture.setRecord('setup_walkthrough', subject, { value: position('account') }, 'secondary')
    fixture.state.holdReads = true
    let browser
    try {
      const opened = await open(type, fixture, { view: 'guide', legacy: { [walkthroughKey]: position('extras', { paused: true, includeOptionalChecks: true }) } })
      browser = opened.browser
      const { page, errors } = opened
      assert.equal(await page.getByRole('button', { name: 'Pause walkthrough', exact: true }).isDisabled(), true)
      assert.equal(preferenceWrites(fixture).length, 0)
      fixture.releaseReads()
      await active(page, 'library')
      assert.equal(await page.getByRole('checkbox', { name: 'Include optional workflow checks' }).isChecked(), true)
      assert.equal(preferenceWrites(fixture).length, 0, 'Hydrating an existing saved pointer must not rewrite a default step')
      fixture.state.holdWrites = true
      await page.locator('[data-setup-walkthrough-next]').click()
      await active(page, 'extras')
      await waitFor(() => fixture.state.pending.length === 1)
      await page.getByRole('button', { name: 'Previous step', exact: true }).click()
      await active(page, 'library')
      await page.evaluate(() => setupNoticeFixture.switchAccount('secondary'))
      await active(page, 'account')
      fixture.release()
      await waitFor(() => fixture.snapshot('primary').records.find(record => record.kind === 'setup_walkthrough').value.activeActionId === 'extras')
      await page.waitForFunction(() => !setupNoticeFixture.snapshot().saving)
      assert.equal((await page.evaluate(() => setupNoticeFixture.snapshot())).positionError, '', 'An old-account response must not install an unsaved-position warning in the new account')
      assert.equal(preferenceWrites(fixture).filter(call => call.account === 'primary').length, 1)
      assert.equal(preferenceWrites(fixture).filter(call => call.account === 'secondary').length, 0, 'A queued old-account position must never be replayed after sign-in changes')
      assert.equal(fixture.snapshot('primary').records.find(record => record.kind === 'setup_walkthrough').value.includeOptionalChecks, true)
      assert.equal(fixture.snapshot('secondary').records.find(record => record.kind === 'setup_walkthrough').value.activeActionId, 'account')
      const fresh = await open(type, fixture, { browser, view: 'guide', account: 'secondary' })
      await active(fresh.page, 'account')
      assert.equal((await fresh.page.evaluate(() => setupNoticeFixture.snapshot())).storage[walkthroughKey], undefined)
      assertNoPrivatePosition(fixture)
      assertNoSetupMutations(fixture)
      assert.deepEqual([...errors, ...fresh.errors], [])
    } finally { fixture.release(); await browser?.close(); await fixture.close() }
  })

  test(name + ': authentication-disabled installations describe the shared profile without claiming an account', { timeout: 30000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    fixture.state.shared = true
    let browser
    try {
      const opened = await open(type, fixture, { view: 'preferences' })
      browser = opened.browser
      await settled(opened.page)
      assert.match(await opened.page.locator('[data-setup-checklist-preferences]').innerText(), /shared operator profile on this DUMB installation/)
      assert.doesNotMatch(await opened.page.locator('[data-setup-checklist-preferences]').innerText(), /your DUMB account/)
      assert.deepEqual(opened.errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': a paused walkthrough resumes its confirmed nonsecret server position on a fresh device only after explicit entry', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    fixture.setRecord('setup_walkthrough', subject, { value: position('library', { includeOptionalChecks: true }) })
    const originalRun = structuredClone(fixture.state.run)
    let browser
    try {
      const first = await open(type, fixture, { view: 'guide' })
      browser = first.browser
      await active(first.page, 'library')
      await first.page.getByRole('button', { name: 'Pause walkthrough', exact: true }).click()
      await waitFor(() => fixture.snapshot('primary').records.find(record => record.kind === 'setup_walkthrough').value.paused === true)
      const fresh = await open(type, fixture, { browser, view: 'guided-entry' })
      await fresh.page.getByRole('button', { name: 'Resume guided setup', exact: true }).waitFor()
      assert.equal(await fresh.page.locator('[data-setup-walkthrough]').count(), 0)
      assert.equal(preferenceWrites(fixture).length, 1, 'A paused saved position must not be automatically resumed or overwritten')
      await fresh.page.getByRole('button', { name: 'Resume guided setup', exact: true }).click()
      await active(fresh.page, 'library')
      await waitFor(() => fixture.snapshot('primary').records.find(record => record.kind === 'setup_walkthrough').value.paused === false)
      assert.equal(await fresh.page.getByRole('checkbox', { name: 'Include optional workflow checks' }).isChecked(), true)
      assert.equal(preferenceWrites(fixture).length, 2)
      assert.equal((await fresh.page.evaluate(() => setupNoticeFixture.snapshot())).storage[walkthroughKey], undefined)
      assert.deepEqual(fixture.state.run, originalRun)
      assert.equal(fixture.state.calls.some(call => call.path !== '/api/preferences/notices' && call.method !== 'GET' && call.body?.operation !== 'recheck'), false)
      assertNoPrivatePosition(fixture)
      assert.deepEqual([...first.errors, ...fresh.errors], [])
    } finally { await browser?.close(); await fixture.close() }
  })
}
