import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, firefox } from 'playwright'
import { createSetupNoticePreferencesFixture } from '../support/setupNoticePreferencesFixture.mjs'

const updateSubject = 'update:v1:' + 'a'.repeat(64)
const updateNotice = { id: 'available-api-release', preference_key: updateSubject, type: 'available', process_name: 'DUMB API', current_version: '2.25.0', available_version: '2.26.0' }
const nativeCapabilities = { api_version: '2.26.0', infinidysk_v2: true, infinidysk_v2_migration: true, infinidysk_v2_postgres: true, infinidysk_v2_migration_protocol: 1 }
const completedMajor = { job_id: 'major-completed', mode: 'cutover', status: 'completed', stage: 'completed', can_rollback: true, result: { validated: true } }
const completedPostgres = { job_id: 'postgres-completed', status: 'completed', can_rollback: true }
const completionState = () => ({ capabilities: nativeCapabilities, resolved: true, major: { runtime_generation: '2' }, majorJob: completedMajor, postgresJob: completedPostgres, majorStatusConfirmed: true, postgresStatusConfirmed: true })
const invitationState = () => ({ capabilities: nativeCapabilities, resolved: true, major: { runtime_generation: '1', mode: 'migrate', eligibility: { ready: true } }, majorStatusConfirmed: true })
const pointer = { runId: 'saved-setup-run', activeActionId: 'library', includeOptionalChecks: true, paused: true }
const writes = fixture => fixture.state.calls.filter(call => call.method === 'PATCH')
const open = async (type, fixture, { browser: existing, view = 'updates', legacy = {} } = {}) => {
  const browser = existing || await type.launch({ headless: true })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort())
    await page.addInitScript(input => {
      window.__setupNoticeRun = input.run
      window.__setupNoticeView = input.view
      window.__setupNoticeNative = input.native
      for (const [key, value] of Object.entries(input.legacy)) localStorage.setItem(key, JSON.stringify(value))
      window.__softNoticeFlashed = false
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="v2-upgrade-invitation"], [data-testid="v2-dismiss-major-completed"], [data-testid="v2-dismiss-postgres-completed"]')
          || [...document.querySelectorAll('button')].some(button => button.textContent.trim() === 'Dismiss')) window.__softNoticeFlashed = true
      }).observe(document, { subtree: true, childList: true })
    }, { run: fixture.state.run, native: fixture.state.native, view, legacy })
    await page.goto(fixture.origin)
    await page.waitForFunction(() => !!window.setupNoticeFixture)
    return { browser, page, errors }
  } catch (error) { if (!existing) await browser.close(); throw error }
}
const settled = page => page.waitForFunction(() => setupNoticeFixture.snapshot().ready || setupNoticeFixture.snapshot().error)
const updatesSettled = page => page.waitForFunction(() => setupNoticeFixture.snapshot().updateCount === 1 && !setupNoticeFixture.snapshot().updatesLoading)
const assertReadOnlyOutsidePreferences = fixture => assert.equal(fixture.state.calls.some(call => call.path !== '/api/preferences/notices' && call.method !== 'GET'), false)
const capture = async (page, name, scene, locator) => {
  if (!process.env.DUMB_NOTICE_SCREENSHOT_DIR) return
  await mkdir(process.env.DUMB_NOTICE_SCREENSHOT_DIR, { recursive: true })
  await page.setViewportSize({ width: 430, height: 850 })
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await locator.screenshot({ path: join(process.env.DUMB_NOTICE_SCREENSHOT_DIR, `${name}-${scene}-430.png`) })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': update dismissal follows the account into fresh storage and another browser can restore it without clearing walkthrough position', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    fixture.state.notices.available = [updateNotice]
    fixture.setRecord('setup_walkthrough', pointer.runId, { value: pointer })
    let browser
    try {
      const first = await open(type, fixture, { legacy: { 'dumb.updateNotices.dismissed': [updateNotice.id] } })
      browser = first.browser
      await first.page.getByText('1 update available', { exact: true }).waitFor()
      await first.page.getByRole('button', { name: 'Dismiss', exact: true }).click()
      await first.page.getByText('1 update available', { exact: true }).waitFor({ state: 'hidden' })
      assert.equal(fixture.snapshot('primary').records.find(record => record.kind === 'project_update').subject, updateSubject)
      fixture.state.readDelay = 200
      const fresh = await open(type, fixture, { browser })
      await updatesSettled(fresh.page)
      assert.equal(await fresh.page.getByText('1 update available', { exact: true }).count(), 0)
      assert.equal(await fresh.page.evaluate(() => window.__softNoticeFlashed), false)
      assert.equal((await fresh.page.evaluate(() => setupNoticeFixture.snapshot())).storage['dumb.updateNotices.dismissed'], undefined)
      await fresh.page.evaluate(() => setupNoticeFixture.navigate('notice-settings'))
      await fresh.page.getByRole('button', { name: 'Show DUMB release and update notices again', exact: true }).click()
      await fresh.page.getByRole('button', { name: 'Show DUMB release and update notices again', exact: true }).waitFor({ state: 'visible' })
      await fresh.page.waitForFunction(() => !setupNoticeFixture.snapshot().saving)
      assert.deepEqual(fixture.snapshot('primary').records.find(record => record.kind === 'setup_walkthrough').value, pointer)
      await first.page.evaluate(() => setupNoticeFixture.refresh())
      await first.page.getByText('1 update available', { exact: true }).waitFor()
      assert.equal(writes(fixture).length, 2)
      assertReadOnlyOutsidePreferences(fixture)
      assert.deepEqual([...first.errors, ...fresh.errors], [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': failed or context-conflicted update dismissal never falsely hides or writes browser fallback', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    fixture.state.notices.available = [updateNotice]
    let browser
    try {
      const opened = await open(type, fixture)
      browser = opened.browser
      const { page, errors } = opened
      await page.getByText('1 update available', { exact: true }).waitFor()
      for (const status of [503, 409]) {
        fixture.state.failWrite = true
        fixture.state.failWriteCode = status
        await page.getByRole('button', { name: 'Dismiss', exact: true }).click()
        const alert = page.locator('[data-notice-preferences-error]')
        await alert.waitFor()
        assert.match(await alert.innerText(), status === 409 ? /context changed|temporarily held/ : /could not be confirmed/)
        assert.equal(await page.getByText('1 update available', { exact: true }).isVisible(), true)
        assert.equal((await page.evaluate(() => setupNoticeFixture.snapshot())).storage['dumb.updateNotices.dismissed'], undefined)
        assert.equal(fixture.snapshot('primary').records.length, 0)
        fixture.state.failWrite = false
        await alert.getByRole('button', { name: 'Retry notice sync' }).click()
        await alert.waitFor({ state: 'hidden' })
      }
      assert.equal(writes(fixture).length, 2)
      assertReadOnlyOutsidePreferences(fixture)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': completed native job choices never hide recovery, restart, unknown observations or another job', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    fixture.state.native = completionState()
    fixture.state.readDelay = 200
    fixture.setRecord('infinidysk_major_completion', completedMajor.job_id, { dismissed: true })
    fixture.setRecord('infinidysk_postgres_completion', completedPostgres.job_id, { dismissed: true })
    let browser
    try {
      const opened = await open(type, fixture, { view: 'infini' })
      browser = opened.browser
      const { page, errors } = opened
      await settled(page)
      assert.equal(await page.getByTestId('v2-open-major').count(), 0)
      assert.equal(await page.getByTestId('v2-open-postgres').count(), 0)
      assert.equal(await page.evaluate(() => window.__softNoticeFlashed), false)
      for (const changes of [
        { majorJob: { ...completedMajor, recovery_required: true } },
        { majorJob: { ...completedMajor, restart_required: true } },
        { majorJob: completedMajor, majorStatusConfirmed: false },
        { majorJob: completedMajor, majorStatusConfirmed: true, majorMutation: { status: 'uncertain' } },
      ]) {
        await page.evaluate(changes => setupNoticeFixture.setNative(changes), changes)
        await page.getByTestId('v2-open-major').waitFor()
        assert.equal(await page.getByTestId('v2-dismiss-major-completed').count(), 0)
      }
      await page.evaluate(value => setupNoticeFixture.setNative({ majorJob: value, majorStatusConfirmed: true, majorMutation: null }), completedMajor)
      await page.getByTestId('v2-open-major').waitFor({ state: 'hidden' })
      for (const changes of [
        { postgresJob: { ...completedPostgres, recovery_required: true } },
        { postgresJob: { ...completedPostgres, restart_required: true } },
        { postgresJob: completedPostgres, postgresStatusConfirmed: false },
      ]) {
        await page.evaluate(changes => setupNoticeFixture.setNative(changes), changes)
        await page.getByTestId('v2-open-postgres').waitFor()
        assert.equal(await page.getByTestId('v2-dismiss-postgres-completed').count(), 0)
      }
      await page.evaluate(value => setupNoticeFixture.setNative({ postgresJob: { ...value, job_id: 'another-completed-postgres' }, postgresStatusConfirmed: true }), completedPostgres)
      await page.getByTestId('v2-dismiss-postgres-completed').waitFor()
      await page.getByTestId('v2-dismiss-postgres-completed').click()
      await page.getByTestId('v2-open-postgres').waitFor({ state: 'hidden' })
      assert.equal(fixture.snapshot('primary').records.some(record => record.subject === 'another-completed-postgres' && record.dismissed), true)
      assertReadOnlyOutsidePreferences(fixture)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': invitation snooze survives fresh storage and uncertain migration controls remain available during preference failure', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    fixture.state.native = invitationState()
    let browser
    try {
      const first = await open(type, fixture, { view: 'infini', legacy: { 'dumb.infinidyskV2.upgradeInvitation.v1': { dismissed: true, snoozedUntil: 0 } } })
      browser = first.browser
      await first.page.getByTestId('v2-upgrade-invitation').waitFor()
      await first.page.getByTestId('v2-remind-tomorrow').click()
      await first.page.getByTestId('v2-upgrade-invitation').waitFor({ state: 'hidden' })
      assert.equal(fixture.snapshot('primary').records.find(record => record.kind === 'infinidysk_invitation').snoozed_until, fixture.state.time + 86400)
      const fresh = await open(type, fixture, { browser, view: 'infini' })
      await settled(fresh.page)
      assert.equal(await fresh.page.getByTestId('v2-upgrade-invitation').count(), 0)
      const storage = (await fresh.page.evaluate(() => setupNoticeFixture.snapshot())).storage
      assert.equal(storage['dumb.infinidyskV2.upgradeInvitation.v1'], undefined)
      assert.equal(storage['dumb.infinidyskV2.completedNotices.v1'], undefined)
      fixture.state.failRead = true
      fixture.state.native = { ...completionState(), majorJob: { ...completedMajor, status: 'recovery_required', recovery_required: true }, majorStatusConfirmed: false, postgresJob: { ...completedPostgres, restart_required: true }, postgresStatusConfirmed: false }
      const uncertain = await open(type, fixture, { browser, view: 'infini' })
      await uncertain.page.getByTestId('v2-open-major').waitFor()
      await uncertain.page.getByTestId('v2-open-postgres').waitFor()
      await uncertain.page.locator('[data-notice-preferences-error]').waitFor()
      assert.equal(await uncertain.page.getByTestId('v2-dismiss-major-completed').count(), 0)
      assert.equal(await uncertain.page.getByTestId('v2-dismiss-postgres-completed').count(), 0)
      await capture(uncertain.page, name, 'protected-recovery', uncertain.page.getByTestId('v2-open-major').locator('..').locator('..'))
      assertReadOnlyOutsidePreferences(fixture)
      assert.deepEqual([...first.errors, ...fresh.errors, ...uncertain.errors], [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': reviewed Settings navigation removal is separate from restoring notices and never resets setup', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    fixture.setRecord('setup_walkthrough', pointer.runId, { value: pointer })
    fixture.setRecord('project_update', updateSubject, { dismissed: true })
    const originalRun = structuredClone(fixture.state.run)
    let browser
    try {
      const opened = await open(type, fixture, { view: 'notice-settings' })
      browser = opened.browser
      const { page, errors } = opened
      await settled(page)
      await capture(page, name, 'in-app-notice-settings', page.locator('[data-in-app-notices]'))
      await page.getByRole('button', { name: 'Show DUMB release and update notices again', exact: true }).click()
      await page.waitForFunction(() => !setupNoticeFixture.snapshot().saving)
      assert.deepEqual(fixture.snapshot('primary').records.find(record => record.kind === 'setup_walkthrough').value, pointer)
      page.once('dialog', dialog => dialog.accept())
      await page.getByRole('button', { name: 'Clear saved Guided walkthrough navigation records', exact: true }).click()
      await page.getByText('0 saved navigation positions', { exact: true }).waitFor()
      assert.equal(fixture.snapshot('primary').records.some(record => record.kind === 'setup_walkthrough'), false)
      assert.deepEqual(fixture.state.run, originalRun)
      assertReadOnlyOutsidePreferences(fixture)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': unsupported backends retain explicit browser-only notice choices and restore controls', { timeout: 45000 }, async () => {
    const fixture = await createSetupNoticePreferencesFixture()
    fixture.state.supported = false
    fixture.state.native = invitationState()
    fixture.state.notices.available = [updateNotice]
    let browser
    try {
      const opened = await open(type, fixture, { view: 'infini' })
      browser = opened.browser
      const { page, errors } = opened
      await page.getByTestId('v2-upgrade-invitation').waitFor()
      assert.match(await page.getByTestId('v2-upgrade-invitation').innerText(), /only in this browser/)
      await page.getByTestId('v2-dismiss-upgrade').click()
      await page.getByTestId('v2-upgrade-invitation').waitFor({ state: 'hidden' })
      await page.evaluate(() => setupNoticeFixture.navigate('updates'))
      await page.getByText('1 update available', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Dismiss', exact: true }).click()
      await page.getByText('1 update available', { exact: true }).waitFor({ state: 'hidden' })
      assert.deepEqual(JSON.parse((await page.evaluate(() => setupNoticeFixture.snapshot())).storage['dumb.updateNotices.dismissed']), [updateNotice.id])
      await page.evaluate(() => setupNoticeFixture.navigate('notice-settings'))
      await page.getByText('This backend does not support synced notice preferences. Choices are saved only in this browser.', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Show DUMB release and update notices again', exact: true }).click()
      await page.evaluate(() => setupNoticeFixture.navigate('updates'))
      await page.getByText('1 update available', { exact: true }).waitFor()
      assert.equal(writes(fixture).length, 0)
      assert.equal(fixture.state.calls.some(call => call.path === '/api/preferences/notices'), false)
      assertReadOnlyOutsidePreferences(fixture)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })
}
