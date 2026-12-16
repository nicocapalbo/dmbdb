import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, firefox } from 'playwright'
import { createCleanuparrMigrationPageFixture } from '../support/cleanuparrMigrationPageFixture.mjs'

const built = { skip: process.env.DUMB_TEST_BUILT !== '1', timeout: 120000 }
const servicePath = '/services/' + encodeURIComponent('NeutArr InfiniDysk')
const panel = page => page.locator('[data-cleanuparr-transition]')
const migrationPosts = fixture => fixture.state.calls.filter(call => call.method === 'POST' && call.path.startsWith('/process/cleanuparr-transition/'))
async function open(browser, fixture, actor = 'a', { serviceName = 'NeutArr InfiniDysk', expectHidden = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })
  await context.addInitScript(input => { localStorage.setItem('dumb_access_token', input.token); localStorage.setItem('dumb_remember_me', 'true'); window.__migrationCardFlashed = false; if (input.expectHidden) new MutationObserver(() => { if (document.querySelector('[data-cleanuparr-transition]')) window.__migrationCardFlashed = true }).observe(document, { subtree: true, childList: true }) }, { token: 'fixture-' + actor, expectHidden })
  await context.route('**/*', route => {
    const address = route.request().url()
    if (new URL(address).origin === fixture.origin) return route.continue()
    if (['https://api.github.com/repos/I-am-PUID-0/DUMB/contributors', 'https://api.github.com/repos/nicocapalbo/dmbdb/contributors'].includes(address)) return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    return route.abort()
  })
  const page = await context.newPage()
  const errors = []; page.on('pageerror', error => errors.push(error.message)); page.setDefaultTimeout(18000)
  const statusRead = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/cleanuparr-transition/status'))
  await page.goto(fixture.origin + '/services/' + encodeURIComponent(serviceName))
  await page.getByRole('button', { name: 'Service tools', exact: true }).waitFor()
  await statusRead
  await page.waitForFunction(() => { const state = document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia?.state.value.cleanuparrMigrationPreferences; return state?.loaded || state?.error })
  return { context, page, errors }
}
async function openTool(page) {
  await page.getByRole('button', { name: 'Service tools', exact: true }).click()
  await page.getByRole('menuitem', { name: /Migration to Cleanuparr/ }).click()
  await panel(page).getByRole('combobox', { name: 'Source NeutArr instance', exact: true }).waitFor()
  await page.waitForFunction(() => !document.querySelector('[data-cleanuparr-transition]')?.textContent.includes('Refreshing migration status…'))
}
async function prepare(page) {
  await panel(page).getByRole('button', { name: 'Preview migration', exact: true }).click()
  await panel(page).getByText('A new paused replacement will be created.', { exact: true }).waitFor()
  await panel(page).getByRole('button', { name: 'Create and prepare paused Cleanuparr', exact: true }).click()
  await panel(page).getByText('Preparation continues in the backend.', { exact: false }).waitFor()
}
const confirmSwitch = page => panel(page).getByRole('checkbox', { name: /I have reviewed Cleanuparr/ }).check()
const sourceValue = page => panel(page).getByRole('combobox', { name: 'Source NeutArr instance', exact: true }).inputValue()
async function capture(page, browserName, scene) {
  if (!process.env.DUMB_CLEANUPARR_SCREENSHOT_DIR) return
  await mkdir(process.env.DUMB_CLEANUPARR_SCREENSHOT_DIR, { recursive: true })
  for (const width of [1100, 430]) {
    await page.setViewportSize({ width, height: 900 })
    const hide = page.getByRole('button', { name: 'Hide sidebar', exact: true })
    if (width === 430 && await hide.isVisible()) await hide.click()
    await page.screenshot({ path: join(process.env.DUMB_CLEANUPARR_SCREENSHOT_DIR, browserName + '-' + scene + '-' + width + '.png'), fullPage: true, animations: 'disabled' })
  }
  await page.setViewportSize({ width: 1100, height: 900 })
}

test('packaged fixture never treats inherited hostile keys as owned preparation records', built, async () => {
  const fixture = await createCleanuparrMigrationPageFixture()
  const prototypeStatus = Object.getOwnPropertyDescriptor(Object.prototype, 'status')
  const constructorStatus = Object.getOwnPropertyDescriptor(Object, 'status')
  try {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const status = await fetch(fixture.origin + '/api/process/cleanuparr-transition/status?prepared_id=' + encodeURIComponent(key))
      assert.equal(status.status, 404)
      for (const operation of ['cutover', 'rollback']) {
        const response = await fetch(fixture.origin + '/api/process/cleanuparr-transition/' + operation, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prepared_id: key, confirm_policy_review: true }),
        })
        assert.equal(response.status, 404)
      }
    }
    assert.equal(Object.keys(fixture.state.jobs).length, 0)
    assert.equal(Object.keys(fixture.state.targets).length, 0)
    assert.deepEqual(Object.getOwnPropertyDescriptor(Object.prototype, 'status'), prototypeStatus)
    assert.deepEqual(Object.getOwnPropertyDescriptor(Object, 'status'), constructorStatus)
  } finally {
    if (prototypeStatus) Object.defineProperty(Object.prototype, 'status', prototypeStatus)
    else delete Object.prototype.status
    if (constructorStatus) Object.defineProperty(Object, 'status', constructorStatus)
    else delete Object.status
    await fixture.close()
  }
})

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': packaged service page resolves missing instance_name, creates a replacement and resumes its one background preparation', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    try {
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      assert.deepEqual(Object.keys(fixture.state.targets), [])
      await openTool(page)
      assert.equal(await sourceValue(page), 'InfiniDysk')
      assert.match(await panel(page).locator('[data-cleanuparr-new-target]').innerText(), /named InfiniDysk/)
      assert.match(await panel(page).innerText(), /No separate installation or onboarding is needed/)
      await page.waitForFunction(() => { const button = document.querySelector('[data-cleanuparr-preview]'); return button && !button.disabled })
      await capture(page, name, 'replacement-default')
      assert.equal(await panel(page).getByRole('textbox', { name: 'Source NeutArr instance', exact: true }).count(), 0, 'Source identity is selected from backend metadata, never entered as free text')
      assert.equal(fixture.state.calls.find(call => call.path.endsWith('/options')).source_process_name, 'NeutArr InfiniDysk')
      await panel(page).locator('[data-cleanuparr-target-options] > summary').click()
      await panel(page).getByRole('textbox', { name: 'Replacement name', exact: true }).fill('Renamed automation')
      await panel(page).getByRole('button', { name: 'Preview migration', exact: true }).click()
      await panel(page).getByText('Preview ready', { exact: true }).waitFor()
      let posts = migrationPosts(fixture)
      assert.equal(posts.at(-1).payload.target_instance, 'Renamed automation')
      await panel(page).getByRole('combobox', { name: 'Source NeutArr instance', exact: true }).selectOption('Debrid')
      await page.waitForFunction(() => document.querySelector('[data-cleanuparr-new-target]')?.textContent.includes('named Debrid'))
      assert.equal(await panel(page).getByText('Preview ready', { exact: true }).count(), 0)
      assert.equal(await panel(page).getByRole('textbox', { name: 'Replacement name', exact: true }).inputValue(), 'Debrid')
      await panel(page).getByRole('combobox', { name: 'Source NeutArr instance', exact: true }).selectOption('InfiniDysk')
      await page.waitForFunction(() => !document.querySelector('[data-cleanuparr-transition]')?.textContent.includes('Reading configured instances…'))
      await prepare(page)
      assert.equal(fixture.state.preparePosts, 1)
      assert.equal(await panel(page).getByRole('button', { name: 'Switch to Cleanuparr', exact: true }).isDisabled(), true)
      assert.equal(await panel(page).getByRole('button', { name: 'Restore NeutArr automation', exact: true }).isDisabled(), true)
      assert.equal(await panel(page).getByRole('link', { name: 'Open prepared Cleanuparr in a new tab', exact: true }).count(), 0)
      await page.reload()
      await panel(page).locator('[data-cleanuparr-migration-status]').filter({ hasText: /Installing|preparation/ }).waitFor()
      await openTool(page)
      await panel(page).getByText('Prepared · paused', { exact: true }).waitFor()
      assert.equal(fixture.state.preparePosts, 1)
      assert.equal(Object.keys(fixture.state.targets).join(), 'InfiniDysk')
      assert.equal(fixture.state.targets.InfiniDysk.core_service, 'infinidysk')
      assert.equal(fixture.state.targets.InfiniDysk.arr_instance_name, 'InfiniDysk')
      const preparePost = migrationPosts(fixture).find(call => call.operation === 'prepare')
      assert.equal(preparePost.payload.target_instance, 'InfiniDysk'); assert.equal(preparePost.payload.target_mode, 'create')
      assert.equal(preparePost.payload.target_fingerprint, 'target-InfiniDysk')
      const popup = page.waitForEvent('popup')
      await panel(page).getByRole('link', { name: 'Open prepared Cleanuparr in a new tab', exact: true }).click()
      const native = await popup
      await native.getByText('Native Cleanuparr sign-in', { exact: true }).click()
      await native.getByRole('button', { name: 'Reveal native sign-in', exact: true }).click()
      await native.getByText('native-fixture-password', { exact: true }).waitFor()
      assert.equal(new URL(native.url()).pathname, '/services/Cleanuparr%20InfiniDysk')
      await native.close()
      await confirmSwitch(page); await panel(page).getByRole('button', { name: 'Switch to Cleanuparr', exact: true }).click()
      await panel(page).getByText('Switched to Cleanuparr', { exact: true }).waitFor()
      await panel(page).getByRole('checkbox', { name: /Restore the saved NeutArr automation/ }).check()
      await panel(page).getByRole('button', { name: 'Restore NeutArr automation', exact: true }).click()
      await panel(page).getByText('NeutArr restored', { exact: true }).waitFor()
      assert.deepEqual(migrationPosts(fixture).filter(call => call.operation !== 'preview').map(call => call.operation), ['prepare', 'cutover', 'rollback'])
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': existing-name collision requires an explicit rename or reviewed reuse, never default pausing', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    try {
      fixture.state.targets.InfiniDysk = { process_name: 'Configured cleaner', enabled: true, core_service: 'operator-owned' }
      const original = structuredClone(fixture.state.targets.InfiniDysk)
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      await panel(page).getByText('That Cleanuparr name already exists.', { exact: false }).waitFor()
      assert.equal(await panel(page).getByRole('button', { name: 'Preview migration', exact: true }).isDisabled(), true)
      await panel(page).locator('[data-cleanuparr-target-options] > summary').click()
      await panel(page).getByRole('combobox', { name: 'Replacement choice', exact: true }).selectOption('existing')
      await panel(page).getByRole('combobox', { name: 'Existing Cleanuparr instance', exact: true }).selectOption('InfiniDysk')
      await panel(page).getByText('Preparing this reviewed existing instance may pause its jobs.', { exact: false }).waitFor()
      await panel(page).getByRole('button', { name: 'Preview migration', exact: true }).click()
      await panel(page).getByText('Preview ready', { exact: true }).waitFor()
      assert.equal(migrationPosts(fixture).at(-1).payload.target_mode, 'existing')
      assert.deepEqual(fixture.state.targets.InfiniDysk, original)
      assert.equal(fixture.state.preparePosts, 0)
      await panel(page).getByRole('combobox', { name: 'Replacement choice', exact: true }).selectOption('create')
      await panel(page).getByRole('textbox', { name: 'Replacement name', exact: true }).fill('New replacement')
      await panel(page).getByRole('button', { name: 'Preview migration', exact: true }).click()
      await panel(page).getByText('Preview ready', { exact: true }).waitFor()
      assert.equal(migrationPosts(fixture).at(-1).payload.target_mode, 'create')
      assert.equal(migrationPosts(fixture).at(-1).payload.target_instance, 'New replacement')
      assert.deepEqual(fixture.state.targets.InfiniDysk, original)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': interrupted preparation retains its error and retries only after an explicit server-proved request', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    const retryPayload = { source_instance: 'InfiniDysk', target_instance: 'InfiniDysk', target_mode: 'create', source_fingerprint: 'source-InfiniDysk', target_fingerprint: 'target-InfiniDysk' }
    try {
      fixture.state.jobs['prepared-InfiniDysk'] = { protocol_version: 1, status: 'prepare_failed', prepared_id: 'prepared-InfiniDysk', source_instance: 'InfiniDysk', target_instance: 'InfiniDysk',
        source_fingerprint: retryPayload.source_fingerprint, target_fingerprint: retryPayload.target_fingerprint, target_process_name: 'Cleanuparr InfiniDysk', source_preserved: true,
        error: 'Fixture installer failed; original source is unchanged.', can_retry: true, retryable: true, retry_payload: retryPayload }
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      await panel(page).getByText('Fixture installer failed; original source is unchanged.', { exact: true }).waitFor()
      assert.equal(fixture.state.preparePosts, 0)
      assert.equal(await panel(page).getByRole('link', { name: 'Open prepared Cleanuparr in a new tab', exact: true }).count(), 0)
      await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).click()
      await panel(page).getByText('Prepared · paused', { exact: true }).waitFor()
      const post = migrationPosts(fixture).find(call => call.operation === 'prepare')
      assert.deepEqual(post.payload, retryPayload)
      assert.equal(fixture.state.preparePosts, 1)
      assert.equal(Object.keys(fixture.state.jobs).join(), 'prepared-InfiniDysk')
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': a failed retry request stays distinct from its saved failure after successful status refresh', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    const retryPayload = { source_instance: 'InfiniDysk', target_instance: 'InfiniDysk', target_mode: 'create', source_fingerprint: 'source-InfiniDysk', target_fingerprint: 'target-InfiniDysk' }
    try {
      fixture.state.jobs['prepared-InfiniDysk'] = { protocol_version: 1, status: 'prepare_failed', prepared_id: 'prepared-InfiniDysk', source_instance: 'InfiniDysk', target_instance: 'InfiniDysk',
        source_fingerprint: retryPayload.source_fingerprint, target_fingerprint: retryPayload.target_fingerprint, source_preserved: true,
        error: 'Earlier preparation failed; source files were retained.', can_retry: true, retryable: true, retry_payload: retryPayload }
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      const requests = []
      page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/process/cleanuparr-transition/prepare') requests.push(request.postDataJSON()) })
      let intercepted = 0
      await page.route('**/api/process/cleanuparr-transition/prepare', route => ++intercepted === 1
        ? route.fulfill({ status: 504, contentType: 'text/plain', body: 'Fixture gateway could not confirm the request.' }) : route.continue())
      await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).click()
      const failure = panel(page).locator('[data-cleanuparr-request-error]')
      await failure.waitFor()
      assert.match(await failure.innerText(), /Retry preparation request failed \(HTTP 504\): Request failed with status code 504/)
      assert.match(await panel(page).locator('[data-cleanuparr-received-status]').innerText(), /^Last received migration status: prepare_failed$/)
      assert.equal(await panel(page).locator('[data-cleanuparr-saved-error]').innerText(), 'Saved migration error: Earlier preparation failed; source files were retained.')
      assert.deepEqual(requests, [retryPayload])
      const refreshed = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/cleanuparr-transition/status'))
      await panel(page).getByRole('button', { name: 'Refresh saved migration status', exact: true }).click()
      assert.equal((await refreshed).status(), 200)
      await page.waitForFunction(() => !document.querySelector('[data-cleanuparr-transition]')?.textContent.includes('Refreshing migration status…'))
      assert.match(await failure.innerText(), /Retry preparation request failed \(HTTP 504\): Request failed with status code 504/)
      assert.equal(await panel(page).locator('[data-cleanuparr-saved-error]').innerText(), 'Saved migration error: Earlier preparation failed; source files were retained.')
      // Cross one normal polling interval: a status refresh must never replay the failed mutation.
      await page.waitForTimeout(3200)
      assert.equal(requests.length, 1)
      assert.equal(fixture.state.preparePosts, 0)
      await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).click()
      await panel(page).getByText('Preparation continues in the backend.', { exact: false }).waitFor()
      assert.equal(await failure.count(), 0, 'Only a successful explicit new operation clears the preceding failed request')
      assert.deepEqual(requests, [retryPayload, retryPayload])
      assert.equal(fixture.state.preparePosts, 1)
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': reviewing retained choices preserves a failed request until the replacement selection changes', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    const retryPayload = { source_instance: 'InfiniDysk', target_instance: 'InfiniDysk', target_mode: 'create', source_fingerprint: 'source-InfiniDysk', target_fingerprint: 'target-InfiniDysk' }
    try {
      fixture.state.jobs['prepared-InfiniDysk'] = { protocol_version: 1, status: 'prepare_failed', prepared_id: 'prepared-InfiniDysk', source_instance: 'InfiniDysk', target_instance: 'InfiniDysk',
        target_mode: 'create', target_creation: { target_mode: 'create', would_create: true }, source_fingerprint: retryPayload.source_fingerprint, target_fingerprint: retryPayload.target_fingerprint,
        source_preserved: true, error: 'Earlier preparation needs review.', can_retry: true, retryable: true, retry_payload: retryPayload }
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      let requests = 0
      await page.route('**/api/process/cleanuparr-transition/prepare', route => { requests++; return route.fulfill({ status: 504, contentType: 'application/json', body: JSON.stringify({ detail: 'The retry request was not confirmed.' }) }) })
      await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).click()
      const failure = panel(page).locator('[data-cleanuparr-request-error]')
      await failure.waitFor()
      assert.match(await failure.innerText(), /Retry preparation request failed \(HTTP 504\): The retry request was not confirmed\./)
      fixture.state.jobs['prepared-InfiniDysk'].can_retry = false
      fixture.state.jobs['prepared-InfiniDysk'].fresh_preview_required = true
      await panel(page).getByRole('button', { name: 'Refresh saved migration status', exact: true }).click()
      await panel(page).getByRole('button', { name: 'Review this retained replacement again', exact: true }).click()
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      assert.match(await failure.innerText(), /The retry request was not confirmed\./, 'GET choices and its internal plan reset must preserve the failed request')
      await panel(page).getByRole('button', { name: 'Open the retained preparation record', exact: true }).click()
      await panel(page).locator('[data-cleanuparr-saved-error]').waitFor()
      assert.match(await failure.innerText(), /The retry request was not confirmed\./)
      await panel(page).getByRole('button', { name: 'Review this retained replacement again', exact: true }).click()
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      await panel(page).locator('[data-cleanuparr-target-options] > summary').click()
      await panel(page).getByRole('textbox', { name: 'Replacement name', exact: true }).fill('Different replacement')
      assert.equal(await failure.count(), 0, 'Changing the replacement creates a new selection context')
      assert.equal(requests, 1)
      assert.equal(fixture.state.preparePosts, 0)
      assert.equal(fixture.state.jobs['prepared-InfiniDysk'].status, 'prepare_failed')
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': a changed owned-created target gets a fresh create-mode preview without losing the retained record', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    try {
      fixture.state.targets.InfiniDysk = { process_name: 'Cleanuparr InfiniDysk', enabled: true, core_service: 'infinidysk' }
      fixture.state.jobs['prepared-InfiniDysk'] = { protocol_version: 1, status: 'prepare_failed', prepared_id: 'prepared-InfiniDysk', source_instance: 'InfiniDysk', target_instance: 'InfiniDysk',
        target_mode: 'create', target_creation: { target_mode: 'create', would_create: true }, target_fingerprint: 'earlier-target-proof', source_fingerprint: 'earlier-source-proof',
        source_preserved: true, error: 'Owned preparation changed; obtain a fresh preview.', can_retry: false, retryable: false, fresh_preview_required: true }
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).count(), 0)
      await panel(page).getByRole('button', { name: 'Review this retained replacement again', exact: true }).click()
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      await panel(page).getByRole('button', { name: 'Preview migration', exact: true }).click()
      await panel(page).getByText('Preview ready', { exact: true }).waitFor()
      assert.equal(migrationPosts(fixture).at(-1).payload.target_mode, 'create')
      assert.equal(migrationPosts(fixture).at(-1).payload.target_instance, 'InfiniDysk')
      assert.equal(fixture.state.preparePosts, 0)
      assert.equal(fixture.state.jobs['prepared-InfiniDysk'].target_fingerprint, 'earlier-target-proof')
      await panel(page).getByRole('button', { name: 'Open the retained preparation record', exact: true }).click()
      await panel(page).getByText('Owned preparation changed; obtain a fresh preview.', { exact: true }).waitFor()
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': account-scoped snooze and forever hiding retain manual paused migration and Settings restoration', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    try {
      browser = await type.launch({ headless: true }); const first = await open(browser, fixture)
      assert.deepEqual(await panel(first.page).getByRole('combobox', { name: 'Hide migration tool', exact: true }).locator('option').allTextContents(), ['For 1 day', 'For 7 days', 'For 30 days', 'Forever'])
      await panel(first.page).getByRole('combobox', { name: 'Hide migration tool', exact: true }).selectOption('604800')
      await panel(first.page).getByRole('button', { name: 'Hide migration tool', exact: true }).click()
      await panel(first.page).waitFor({ state: 'detached' })
      assert.equal(fixture.snapshot('a').records[0].snoozed_until, fixture.state.time + 604800)
      assert.equal(fixture.snapshot('a').records[0].subject, fixture.subject('InfiniDysk'))
      assert.equal(migrationPosts(fixture).length, 0)
      const fresh = await open(browser, fixture, 'a', { expectHidden: true })
      await panel(fresh.page).waitFor({ state: 'detached' })
      assert.equal(await panel(fresh.page).locator('[data-cleanuparr-migration-details]').count(), 0)
      assert.equal(await fresh.page.evaluate(() => window.__migrationCardFlashed), false)
      const sameAccountOtherSource = await open(browser, fixture, 'a', { serviceName: 'NeutArr Debrid' })
      await panel(sameAccountOtherSource.page).locator('[data-cleanuparr-migration-details]').waitFor()
      const other = await open(browser, fixture, 'b')
      await panel(other.page).locator('[data-cleanuparr-migration-details]').waitFor()
      assert.equal(fixture.snapshot('b').records.length, 0)
      await openTool(fresh.page)
      assert.equal(fixture.snapshot('a').records[0].snoozed_until, fixture.state.time + 604800, 'Manual open must not restore the saved preference')
      await prepare(fresh.page)
      await panel(fresh.page).getByText('Prepared · paused', { exact: true }).waitFor()
      await panel(fresh.page).getByRole('combobox', { name: 'Hide migration tool', exact: true }).selectOption('forever')
      await panel(fresh.page).getByRole('button', { name: 'Hide migration tool', exact: true }).click()
      await panel(fresh.page).waitFor({ state: 'detached' })
      assert.equal(await panel(fresh.page).locator('[data-cleanuparr-migration-details]').count(), 0)
      await fresh.page.getByRole('button', { name: 'Service tools', exact: true }).click()
      assert.match(await fresh.page.getByRole('menuitem', { name: /Migration to Cleanuparr/ }).innerText(), /Prepared · paused/i)
      await fresh.page.keyboard.press('Escape')
      assert.equal(fixture.snapshot('a').records[0].dismissed, true)
      assert.equal(fixture.state.jobs['prepared-InfiniDysk'].status, 'prepared')
      await capture(fresh.page, name, 'prepared-hidden')
      const resumedStatus = fresh.page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/cleanuparr-transition/status'))
      await fresh.page.reload(); await resumedStatus
      await fresh.page.waitForFunction(() => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia?.state.value.cleanuparrMigrationPreferences?.loaded)
      await panel(fresh.page).waitFor({ state: 'detached' })
      assert.equal(await panel(fresh.page).locator('[data-cleanuparr-migration-details]').count(), 0)
      await openTool(fresh.page)
      assert.equal(await panel(fresh.page).getByRole('link', { name: 'Open prepared Cleanuparr in a new tab', exact: true }).count(), 1)
      assert.equal(fixture.snapshot('a').records[0].dismissed, true)
      await fresh.page.goto(fixture.origin + '/settings#notifications')
      const settings = fresh.page.locator('[data-cleanuparr-migration-preferences]')
      await settings.getByRole('button', { name: 'Show Cleanuparr migration invitations again', exact: true }).click()
      await fresh.page.waitForFunction(() => document.querySelector('[data-cleanuparr-migration-preferences]')?.textContent.includes('0 hidden or snoozed'))
      assert.equal(fixture.snapshot('a').records[0].dismissed, false)
      await fresh.page.goto(fixture.origin + servicePath)
      await panel(fresh.page).locator('[data-cleanuparr-migration-details]').waitFor()
      assert.equal(fixture.state.preparePosts, 1)
      assert.equal(migrationPosts(fixture).some(call => ['cutover', 'rollback'].includes(call.operation)), false)
      assert.equal(fixture.state.calls.some(call => call.method === 'PATCH' && call.path === '/preferences/notices'), false)
      assert.equal(await fresh.page.evaluate(() => Object.keys(localStorage).some(key => /cleanuparr.*migration|migration.*cleanuparr/i.test(key))), false)
      await fresh.page.goto(fixture.origin + '/settings#notifications')
      fresh.page.once('dialog', dialog => dialog.accept())
      await fresh.page.locator('[data-cleanuparr-migration-preferences]').getByRole('button', { name: 'Remove saved migration invitation choices', exact: true }).click()
      await fresh.page.waitForFunction(() => document.querySelector('[data-cleanuparr-migration-preferences] button:last-child')?.disabled)
      assert.equal(fixture.snapshot('a').records.length, 0)
      assert.equal(fixture.state.jobs['prepared-InfiniDysk'].status, 'prepared')
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual([...first.errors, ...fresh.errors, ...other.errors, ...sameAccountOtherSource.errors], [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': hidden invitation never cancels active preparation, and preference failure has no browser fallback', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    try {
      fixture.state.autoComplete = false
      fixture.state.records.a = [{ kind: 'cleanuparr_migration', subject: fixture.subject('InfiniDysk'), dismissed: true, snoozed_until: 0, seen_at: 0, updated_at: fixture.state.time }]
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await panel(page).waitFor({ state: 'detached' })
      await openTool(page); await prepare(page)
      await panel(page).getByRole('button', { name: 'Hide migration tool', exact: true }).click()
      await panel(page).locator('[data-cleanuparr-migration-details]').waitFor({ state: 'detached' })
      await panel(page).locator('[data-cleanuparr-migration-attention]').waitFor()
      assert.equal(await panel(page).locator('[data-cleanuparr-migration-details]').count(), 0)
      assert.equal(fixture.state.jobs['prepared-InfiniDysk'].status, 'preparing')
      const creates = fixture.state.preparePosts
      fixture.state.failPreferences = true
      await page.reload()
      await panel(page).locator('[data-cleanuparr-migration-preference-error]').waitFor()
      await panel(page).locator('[data-cleanuparr-migration-attention]').waitFor()
      await openTool(page)
      assert.equal(await panel(page).getByRole('button', { name: 'Switch to Cleanuparr', exact: true }).isDisabled(), true)
      assert.equal(await panel(page).getByRole('button', { name: 'Restore NeutArr automation', exact: true }).isDisabled(), true)
      assert.equal(await panel(page).getByRole('button', { name: 'Hide migration tool', exact: true }).isDisabled(), true)
      assert.equal(fixture.state.preparePosts, creates)
      assert.equal(await page.evaluate(() => Object.keys(localStorage).some(key => /cleanuparr.*migration|migration.*cleanuparr/i.test(key))), false)
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })
}
