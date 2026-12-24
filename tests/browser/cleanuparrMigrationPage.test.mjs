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
const savedFailure = () => ({ protocol_version: 1, status: 'prepare_failed', prepared_id: 'prepared-InfiniDysk', source_instance: 'InfiniDysk', target_instance: 'InfiniDysk',
  target_mode: 'create', source_fingerprint: 'source-InfiniDysk', target_fingerprint: 'target-InfiniDysk', source_preserved: true,
  error: 'Earlier preparation retained for exact-source recovery.', can_retry: true, retryable: true,
  retry_payload: { source_instance: 'InfiniDysk', target_instance: 'InfiniDysk', target_mode: 'create', source_fingerprint: 'source-InfiniDysk', target_fingerprint: 'target-InfiniDysk' } })
const choiceRefresh = page => panel(page).locator('[data-cleanuparr-refresh-choices]')
const waitForChoicesIdle = page => page.waitForFunction(() => { const button = document.querySelector('[data-cleanuparr-refresh-choices]'); return button && !button.disabled })
async function open(browser, fixture, actor = 'a', { serviceName = 'NeutArr InfiniDysk', expectHidden = false, migrationStatus = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })
  await context.addInitScript(input => { localStorage.setItem('dumb_access_token', input.token); localStorage.setItem('dumb_remember_me', 'true'); window.__migrationCardFlashed = false; if (input.expectHidden) new MutationObserver(() => { if (document.querySelector('[data-cleanuparr-transition]')) window.__migrationCardFlashed = true }).observe(document, { subtree: true, childList: true }) }, { token: 'fixture-' + actor, expectHidden })
  await context.route('**/*', route => {
    const address = route.request().url()
    if (new URL(address).origin === fixture.origin) return route.continue()
    if (['https://api.github.com/repos/I-am-PUID-0/DUMB/contributors', 'https://api.github.com/repos/I-am-PUID-0/dmbdb/contributors'].includes(address)) return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    return route.abort()
  })
  const page = await context.newPage()
  const errors = []; page.on('pageerror', error => errors.push(error.message)); page.setDefaultTimeout(18000)
  const statusRead = migrationStatus ? page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/cleanuparr-transition/status')) : null
  await page.goto(fixture.origin + '/services/' + encodeURIComponent(serviceName))
  await page.getByRole('button', { name: 'Service tools', exact: true }).waitFor()
  if (statusRead) {
    await statusRead
    await page.waitForFunction(() => { const state = document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia?.state.value.cleanuparrMigrationPreferences; return state?.loaded || state?.error })
  }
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
  await panel(page).getByText('Replacement choice: a new Cleanuparr instance.', { exact: true }).waitFor()
  await panel(page).getByRole('button', { name: 'Create and prepare paused Cleanuparr', exact: true }).click()
  await panel(page).getByText('Preparation continues in the backend.', { exact: false }).waitFor()
}
const confirmSwitch = page => panel(page).getByRole('checkbox', { name: /I have reviewed Cleanuparr/ }).check()
const sourceValue = page => panel(page).getByRole('combobox', { name: 'Source NeutArr instance', exact: true }).inputValue()
async function measuredContrast(locator) {
  return locator.evaluate(element => {
    const parse = value => {
      const match = /^rgba?\(([^)]+)\)$/.exec(value)
      if (!match) throw new Error('Unsupported computed color for contrast measurement: ' + value)
      const channels = match[1].split(/[,\s/]+/).filter(Boolean).map(Number)
      if (channels.length < 3 || channels.some(value => !Number.isFinite(value))) throw new Error('Invalid computed color channels')
      return [channels[0], channels[1], channels[2], channels[3] ?? 1]
    }
    const blend = (foreground, background) => foreground.slice(0, 3).map((value, index) => value * foreground[3] + background[index] * (1 - foreground[3]))
    const luminance = color => color.map(value => { const channel = value / 255; return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4 }).reduce((total, value, index) => total + value * [0.2126, 0.7152, 0.0722][index], 0)
    const ancestors = []
    for (let node = element; node; node = node.parentElement) ancestors.unshift(node)
    let background = [255, 255, 255]
    for (const node of ancestors) {
      const style = getComputedStyle(node)
      if (Number(style.opacity) !== 1 || style.backgroundImage !== 'none') throw new Error('Contrast sample needs an opaque, non-image ancestor stack')
      background = blend(parse(style.backgroundColor), background)
    }
    const color = getComputedStyle(element).color
    const foreground = blend(parse(color), background)
    const first = luminance(foreground), second = luminance(background)
    return { foreground: color, background, ratio: (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05) }
  })
}
async function capture(page, browserName, scene) {
  if (!process.env.DUMB_CLEANUPARR_SCREENSHOT_DIR) return
  await mkdir(process.env.DUMB_CLEANUPARR_SCREENSHOT_DIR, { recursive: true })
  for (const width of [1100, 430]) {
    await page.setViewportSize({ width, height: 900 })
    const hide = page.getByRole('button', { name: 'Hide sidebar', exact: true })
    if (width === 430 && await hide.isVisible()) await hide.click()
    if (scene === 'fresh-replacement-unchecked') await page.locator('[data-cleanuparr-recovery-ack]').scrollIntoViewIfNeeded()
    if (scene === 'fresh-replacement-prepared') await page.locator('[data-cleanuparr-target-history]').scrollIntoViewIfNeeded()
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

  test(name + ': blocked source choices retain the only NeutArr and recovery while an explicit renamed replacement gets fresh proof', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    try {
      fixture.state.sourceInstances = ['InfiniDysk']; fixture.state.targetBlocked = true
      fixture.state.targets.InfiniDysk = { process_name: 'Cleanuparr InfiniDysk', enabled: true, core_service: 'infinidysk' }
      fixture.state.jobs['prepared-InfiniDysk'] = { ...savedFailure(), can_retry: false, retryable: false, fresh_preview_required: true }
      const originalReceipt = structuredClone(fixture.state.jobs['prepared-InfiniDysk'])
      const originalTarget = structuredClone(fixture.state.targets.InfiniDysk)
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      assert.equal(await sourceValue(page), 'InfiniDysk')
      assert.equal(await panel(page).getByRole('combobox', { name: 'Source NeutArr instance', exact: true }).locator('option[value="InfiniDysk"]').count(), 1)
      await panel(page).locator('[data-cleanuparr-target-blocked]').waitFor()
      assert.match(await panel(page).locator('[data-cleanuparr-target-blocked]').innerText(), /proposed replacement needs review/i)
      assert.equal(await panel(page).getByText('Earlier preparation retained for exact-source recovery.', { exact: true }).count(), 1)
      assert.equal(fixture.state.calls.some(call => call.method === 'GET' && call.path.endsWith('/cleanuparr-transition/status') && call.source_instance === 'InfiniDysk' && !call.prepared_id), true)
      assert.doesNotMatch(await panel(page).innerText(), /No configured NeutArr instances/)
      await panel(page).getByRole('button', { name: 'Refresh saved migration status', exact: true }).click()
      await panel(page).getByRole('button', { name: 'Review this retained replacement again', exact: true }).click()
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      assert.equal(await panel(page).getByRole('button', { name: 'Preview migration', exact: true }).isDisabled(), true)
      assert.equal(migrationPosts(fixture).length, 0, 'A blocked proposal and recovery reads must not send any transition POST')
      await panel(page).locator('[data-cleanuparr-target-options] > summary').click()
      await panel(page).getByRole('textbox', { name: 'Replacement name', exact: true }).fill('Reviewed replacement')
      await panel(page).getByRole('button', { name: 'Preview migration', exact: true }).click()
      await panel(page).getByText('Preview ready', { exact: true }).waitFor()
      assert.equal(migrationPosts(fixture).length, 1)
      assert.deepEqual(migrationPosts(fixture)[0].payload, { source_instance: 'InfiniDysk', target_instance: 'Reviewed replacement', target_mode: 'create' })
      assert.equal(fixture.state.preparePosts, 0)
      await panel(page).getByRole('button', { name: 'Create and prepare paused Cleanuparr', exact: true }).click()
      await panel(page).getByText('Preparation continues in the backend.', { exact: false }).waitFor()
      assert.deepEqual(migrationPosts(fixture).map(call => call.operation), ['preview', 'prepare'])
      assert.equal(migrationPosts(fixture)[1].payload.target_instance, 'Reviewed replacement')
      assert.equal(migrationPosts(fixture)[1].payload.target_fingerprint, 'target-Reviewed replacement')
      assert.equal(fixture.state.preparePosts, 1)
      assert.deepEqual(fixture.state.jobs['prepared-InfiniDysk'], originalReceipt, 'A new target must not overwrite the earlier transition receipt')
      assert.deepEqual(fixture.state.targets.InfiniDysk, originalTarget, 'The blocked existing application must remain unchanged')
      assert.equal(Object.keys(fixture.state.jobs).length, 2)
      assert.equal(Object.hasOwn(fixture.state.targets, 'Reviewed replacement'), true)
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': default system light and dark themes keep migration warnings, saved errors and enabled Preview readable', built, async () => {
    for (const colorScheme of ['light', 'dark']) {
      const fixture = await createCleanuparrMigrationPageFixture(); let browser
      const oldId = '3'.repeat(32)
      try {
        fixture.state.sourceInstances = ['InfiniDysk']; fixture.state.targetBlocked = true; fixture.state.removedTargetRecoveryEligible = true
        fixture.state.jobs[oldId] = { ...savedFailure(), prepared_id: oldId, can_retry: false, retryable: false, fresh_preview_required: true }
        browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
        await openTool(page)
        await page.emulateMedia({ colorScheme })
        await page.waitForFunction(mode => document.documentElement.dataset.appearanceChoice === 'system' && document.documentElement.dataset.appearanceMode === mode, colorScheme)
        const warning = await measuredContrast(panel(page).locator('[data-cleanuparr-target-blocked] > p').first())
        const savedError = await measuredContrast(panel(page).locator('[data-cleanuparr-saved-error] > span'))
        assert.ok(warning.ratio >= 4.5, colorScheme + ' blocked warning contrast: ' + JSON.stringify(warning))
        assert.ok(savedError.ratio >= 4.5, colorScheme + ' saved error contrast: ' + JSON.stringify(savedError))
        await panel(page).locator('[data-cleanuparr-fresh-replacement]').click()
        const preview = panel(page).getByRole('button', { name: 'Preview fresh replacement', exact: true })
        assert.equal(await preview.isDisabled(), false)
        const action = await measuredContrast(preview)
        assert.ok(action.ratio >= 4.5, colorScheme + ' enabled Preview contrast: ' + JSON.stringify(action))
        console.log(JSON.stringify({ browser: name, colorScheme, contrast: { warning: warning.ratio, savedError: savedError.ratio, enabledPreview: action.ratio } }))
        assert.equal(migrationPosts(fixture).length, 0)
        assert.deepEqual(fixture.state.unexpected, [])
        assert.deepEqual(errors, [])
      } finally { await browser?.close(); await fixture.close() }
    }
  })

  test(name + ': same-name removed-target recovery needs explicit selection, preview and a separate confirmation without replacing old evidence', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    const oldId = 'd'.repeat(32)
    try {
      fixture.state.sourceInstances = ['InfiniDysk']; fixture.state.targetBlocked = true; fixture.state.removedTargetRecoveryEligible = true
      fixture.state.jobs[oldId] = { ...savedFailure(), prepared_id: oldId, can_retry: false, retryable: false, fresh_preview_required: true }
      const original = structuredClone(fixture.state.jobs[oldId])
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      if (name === 'chromium') await capture(page, name, 'removed-target-blocked')
      const fresh = panel(page).locator('[data-cleanuparr-fresh-replacement]')
      await fresh.click()
      assert.equal(await sourceValue(page), 'InfiniDysk')
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      assert.equal(migrationPosts(fixture).length, 0, 'Selecting fresh same-name recovery must not preview, prepare or alter anything')
      assert.deepEqual(fixture.state.jobs[oldId], original)
      const resumed = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/cleanuparr-transition/status'))
      await page.reload()
      await resumed
      // The response can arrive before the reloaded panel has applied the receipt.
      await panel(page).locator('[data-cleanuparr-migration-status]').filter({ hasText: 'Preparation failed' }).waitFor()
      await openTool(page)
      await waitForChoicesIdle(page)
      assert.equal(migrationPosts(fixture).length, 0, 'Reload must not automatically resume recovery or issue a POST')
      await fresh.click()
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      assert.equal(migrationPosts(fixture).length, 0, 'Reselecting recovery must not issue a POST')
      await panel(page).getByRole('button', { name: 'Preview fresh replacement', exact: true }).click()
      await panel(page).getByText('Preview ready', { exact: true }).waitFor()
      assert.deepEqual(migrationPosts(fixture).map(call => call.operation), ['preview'])
      assert.deepEqual(migrationPosts(fixture)[0].payload, { source_instance: 'InfiniDysk', target_instance: 'InfiniDysk', target_mode: 'create', recover_removed_target: true })
      const acknowledge = panel(page).locator('input[data-cleanuparr-recovery-ack], [data-cleanuparr-recovery-ack] input[type="checkbox"]')
      const prepareButton = panel(page).getByRole('button', { name: 'Prepare confirmed fresh replacement', exact: true })
      assert.equal(await acknowledge.isChecked(), false)
      assert.equal(await prepareButton.isDisabled(), true, 'Preview is not the separate removed-target recreation acknowledgement')
      assert.equal(fixture.state.preparePosts, 0)
      if (name === 'chromium') await capture(page, name, 'fresh-replacement-unchecked')
      await acknowledge.check(); await prepareButton.click()
      await panel(page).getByText('Preparation continues in the backend.', { exact: false }).waitFor()
      const posts = migrationPosts(fixture)
      assert.deepEqual(posts.map(call => call.operation), ['preview', 'prepare'])
      assert.deepEqual(posts[1].payload, { source_instance: 'InfiniDysk', target_instance: 'InfiniDysk', target_mode: 'create', source_fingerprint: 'source-InfiniDysk', target_fingerprint: 'target-InfiniDysk',
        recover_removed_target: true, recovery_fingerprint: fixture.state.recoveryFingerprint, confirm_removed_target_recreation: true })
      assert.equal(fixture.state.preparePosts, 1)
      assert.deepEqual(fixture.state.jobs[oldId], original)
      assert.equal(Object.keys(fixture.state.jobs).length, 2)
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      assert.equal(Object.hasOwn(fixture.state.targets, 'InfiniDysk'), true)
      const active = Object.values(fixture.state.jobs).find(job => job.prepared_id !== oldId)
      active.status = 'prepared'; active.phase = 'prepared'
      await panel(page).getByRole('button', { name: 'Refresh saved migration status', exact: true }).click()
      await panel(page).getByText('Prepared · paused', { exact: true }).waitFor()
      const previousCheck = panel(page).locator('[data-cleanuparr-target-history]')
      await previousCheck.waitFor()
      assert.equal(await previousCheck.getAttribute('role'), 'status')
      assert.match(await previousCheck.innerText(), /Previous replacement check/)
      assert.equal(await panel(page).locator('[data-cleanuparr-current-target-blocked]').count(), 0, 'The old removed-target check must not look current after the new receipt is verified prepared')
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      const switchButton = panel(page).getByRole('button', { name: 'Switch to Cleanuparr', exact: true })
      assert.equal(await switchButton.isDisabled(), true, 'Fresh preparation alone must not approve source cutover')
      assert.deepEqual(migrationPosts(fixture).map(call => call.operation), ['preview', 'prepare'])
      await confirmSwitch(page)
      assert.equal(await switchButton.isDisabled(), false, 'A fresh verified prepared receipt must permit reviewed cutover despite cached blocked metadata for the removed target')
      if (name === 'chromium') await capture(page, name, 'fresh-replacement-prepared')
      await switchButton.click()
      await panel(page).getByText('Switched to Cleanuparr', { exact: true }).waitFor()
      assert.deepEqual(migrationPosts(fixture).map(call => call.operation), ['preview', 'prepare', 'cutover'])
      assert.deepEqual(migrationPosts(fixture).at(-1).payload, { prepared_id: active.prepared_id, source_fingerprint: 'source-InfiniDysk', confirm_policy_review: true })
      assert.equal(active.status, 'cutover_complete')
      assert.deepEqual(fixture.state.jobs[oldId], original)
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': cached removed-target metadata does not veto a newer server-verified retryable receipt', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    const oldId = 'a'.repeat(32), currentId = 'b'.repeat(32)
    try {
      fixture.state.sourceInstances = ['InfiniDysk']; fixture.state.targetBlocked = true; fixture.state.removedTargetRecoveryEligible = true
      fixture.state.recoveryPreviousPreparedIds = [oldId]
      fixture.state.jobs[oldId] = { ...savedFailure(), prepared_id: oldId, can_retry: false, retryable: false, fresh_preview_required: true, error: 'The earlier failed replacement receipt remains preserved.' }
      const original = structuredClone(fixture.state.jobs[oldId])
      fixture.state.jobs[currentId] = { ...savedFailure(), prepared_id: currentId, error: 'The current owned preparation has fresh server-verified retry proofs.' }
      fixture.state.targets.InfiniDysk = { process_name: 'Cleanuparr InfiniDysk', enabled: true, core_service: 'infinidysk' }
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      await panel(page).getByText('The current owned preparation has fresh server-verified retry proofs.', { exact: true }).waitFor()
      assert.equal(fixture.state.calls.some(call => call.path.endsWith('/cleanuparr-transition/status') && call.prepared_id === currentId), true)
      assert.deepEqual(fixture.state.recoveryPreviousPreparedIds, [oldId], 'The cached blocked proposal refers only to the previous removed target receipt')
      assert.deepEqual(fixture.state.jobs[oldId], original)
      assert.equal(migrationPosts(fixture).length, 0, 'Fresh status verification must not automatically retry preparation')
      const retry = panel(page).getByRole('button', { name: 'Retry preparation', exact: true })
      assert.equal(await retry.count(), 1)
      assert.equal(await retry.isDisabled(), false, 'Fresh server can_retry and exact retry_payload must govern the newer owned receipt, not stale blocked metadata for its predecessor')
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': removed-target recovery selection is absent without both capability and server eligibility', built, async () => {
    for (const permissions of [{ capability: false, eligible: true }, { capability: true, eligible: false }]) {
      const fixture = await createCleanuparrMigrationPageFixture(); let browser
      const oldId = 'e'.repeat(32)
      try {
        fixture.state.sourceInstances = ['InfiniDysk']; fixture.state.targetBlocked = true
        fixture.state.removedTargetRecoveryCapability = permissions.capability; fixture.state.removedTargetRecoveryEligible = permissions.eligible
        fixture.state.jobs[oldId] = { ...savedFailure(), prepared_id: oldId, can_retry: false, retryable: false, fresh_preview_required: true }
        const original = structuredClone(fixture.state.jobs[oldId])
        browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
        await openTool(page)
        await panel(page).locator('[data-cleanuparr-target-blocked]').waitFor()
        assert.equal(await panel(page).locator('[data-cleanuparr-fresh-replacement]').count(), 0)
        assert.equal(await panel(page).getByText(original.error, { exact: true }).count(), 1)
        assert.equal(fixture.state.calls.some(call => call.path.endsWith('/cleanuparr-transition/status') && call.source_instance === 'InfiniDysk'), true)
        assert.equal(migrationPosts(fixture).length, 0)
        assert.deepEqual(fixture.state.jobs[oldId], original)
        assert.deepEqual(fixture.state.unexpected, [])
        assert.deepEqual(errors, [])
      } finally { await browser?.close(); await fixture.close() }
    }
  })

  test(name + ': an accepted replacement after a 504 becomes the active saved job instead of replacing old recovery history', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser, finishPrepareResponse
    const oldId = 'f'.repeat(32)
    try {
      fixture.state.targetBlocked = true
      fixture.state.jobs[oldId] = { ...savedFailure(), prepared_id: oldId, can_retry: false, retryable: false, fresh_preview_required: true }
      const original = structuredClone(fixture.state.jobs[oldId])
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      await panel(page).getByRole('button', { name: 'Review this retained replacement again', exact: true }).click()
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      await panel(page).locator('[data-cleanuparr-target-options] > summary').click()
      await panel(page).getByRole('textbox', { name: 'Replacement name', exact: true }).fill('Accepted replacement')
      await panel(page).getByRole('button', { name: 'Preview migration', exact: true }).click()
      await panel(page).getByText('Preview ready', { exact: true }).waitFor()
      fixture.state.prepareResponseStatus = 504
      fixture.state.prepareResponseGate = new Promise(resolve => { finishPrepareResponse = resolve })
      await panel(page).getByRole('button', { name: 'Create and prepare paused Cleanuparr', exact: true }).click()
      let admissionTimer
      const admitted = await Promise.race([fixture.prepareAdmitted, new Promise((_, reject) => { admissionTimer = setTimeout(() => reject(new Error('The fixture did not admit the clicked preparation request.')), 10000) })]).finally(() => clearTimeout(admissionTimer))
      assert.equal(admitted.status, 'preparing')
      await panel(page).getByRole('button', { name: 'Open the retained preparation record', exact: true }).click()
      await panel(page).locator('[data-cleanuparr-retained-detail]').waitFor()
      assert.match(await panel(page).locator('[data-cleanuparr-received-status]').innerText(), /preview$/, 'Opening old history during the busy POST must not replace the current draft')
      assert.deepEqual(migrationPosts(fixture).map(call => call.operation), ['preview', 'prepare'])
      finishPrepareResponse()
      const failure = panel(page).locator('[data-cleanuparr-request-error]')
      await failure.waitFor()
      assert.match(await failure.innerText(), /Prepare request failed \(HTTP 504\): Fixture gateway lost the accepted preparation response\./)
      await panel(page).getByRole('button', { name: 'Open the retained preparation record', exact: true }).click()
      assert.match(await panel(page).locator('[data-cleanuparr-received-status]').innerText(), /preview$/, 'Opening old history after an uncertain response must not route future status checks to the old receipt')
      const accepted = Object.values(fixture.state.jobs).find(job => job.prepared_id !== oldId)
      assert.equal(accepted.status, 'preparing')
      assert.equal(accepted.target_instance, 'Accepted replacement')
      assert.equal(fixture.state.preparePosts, 1)
      const beforeDiscovery = fixture.state.calls.length
      await panel(page).getByRole('button', { name: 'Refresh saved migration status', exact: true }).click()
      await panel(page).locator('[data-cleanuparr-received-status]').filter({ hasText: 'preparing' }).waitFor()
      await panel(page).getByText('Preparation continues in the backend.', { exact: false }).waitFor()
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      const discovery = fixture.state.calls.slice(beforeDiscovery).find(call => call.path.endsWith('/cleanuparr-transition/status'))
      assert.equal(discovery.source_instance, 'InfiniDysk')
      assert.equal(discovery.prepared_id, null, 'Uncertain admission must discover the new job by source, not query the earlier receipt ID')
      assert.match(await failure.innerText(), /Fixture gateway lost the accepted preparation response\./, 'A successful GET must retain the failed request context')
      await panel(page).getByRole('button', { name: 'Open the retained preparation record', exact: true }).click()
      assert.match(await panel(page).locator('[data-cleanuparr-received-status]').innerText(), /preparing$/, 'Reading the earlier receipt must not replace the newly active job')
      if (!await panel(page).locator('[data-cleanuparr-retained-detail]').isVisible()) await panel(page).getByRole('button', { name: 'Open the retained preparation record', exact: true }).click()
      await panel(page).locator('[data-cleanuparr-retained-detail]').waitFor()
      assert.equal(accepted.status, 'preparing')
      await panel(page).getByText('Prepared · paused', { exact: true }).waitFor()
      assert.equal(fixture.state.calls.some(call => call.path.endsWith('/cleanuparr-transition/status') && call.prepared_id === accepted.prepared_id), true, 'Polling must follow the newly accepted receipt')
      assert.equal(accepted.status, 'prepared')
      assert.deepEqual(migrationPosts(fixture).map(call => call.operation), ['preview', 'prepare'])
      assert.equal(fixture.state.preparePosts, 1, 'Status recovery must never replay the admitted prepare POST')
      assert.deepEqual(fixture.state.jobs[oldId], original)
      await panel(page).locator('[data-cleanuparr-retained-record]').waitFor()
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { finishPrepareResponse?.(); await browser?.close(); await fixture.close() }
  })

  test(name + ': same-context choice failures preserve identity while independent fresh status governs existing receipt actions', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser, finishStatus
    try {
      fixture.state.jobs['prepared-InfiniDysk'] = savedFailure()
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      const source = panel(page).getByRole('combobox', { name: 'Source NeutArr instance', exact: true })
      const originalOptions = await source.locator('option').allTextContents()
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).isDisabled(), false)
      fixture.state.optionsStatus = 409
      const rejected = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/cleanuparr-transition/options'))
      await choiceRefresh(page).click(); assert.equal((await rejected).status(), 409)
      await waitForChoicesIdle(page)
      await panel(page).locator('[data-cleanuparr-choices-error]').waitFor()
      assert.equal(await sourceValue(page), 'InfiniDysk')
      assert.deepEqual(await source.locator('option').allTextContents(), originalOptions)
      assert.equal(await panel(page).getByText('Earlier preparation retained for exact-source recovery.', { exact: true }).count(), 1)
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).isDisabled(), false)
      const reads = fixture.state.calls.filter(call => call.path.endsWith('/cleanuparr-transition/status')).length
      fixture.state.statusStatus = 503
      fixture.state.statusGate = new Promise(resolve => { finishStatus = resolve })
      const pending = page.waitForRequest(request => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/cleanuparr-transition/status'))
      await panel(page).getByRole('button', { name: 'Refresh saved migration status', exact: true }).click(); await pending
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).isDisabled(), true, 'An in-flight status request cannot authorize an existing-record mutation')
      finishStatus(); fixture.state.statusGate = null
      await panel(page).getByText('Could not read the saved migration. Backend work has not been cancelled. Refresh its status before another operation.', { exact: true }).waitFor()
      assert.ok(fixture.state.calls.filter(call => call.path.endsWith('/cleanuparr-transition/status')).length > reads)
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).isDisabled(), true, 'A failed status read must invalidate the earlier retry authority')
      fixture.state.statusStatus = 200
      await panel(page).getByRole('button', { name: 'Refresh saved migration status', exact: true }).click()
      await page.waitForFunction(() => !document.querySelector('[data-cleanuparr-transition]')?.textContent.includes('Refreshing migration status…'))
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).isDisabled(), false, 'Independent fresh server retry proofs remain authoritative despite an options failure')
      fixture.state.optionsStatus = 200
      await page.route('**/api/process/cleanuparr-transition/options*', route => route.abort('failed'), { times: 1 })
      const disconnected = page.waitForEvent('requestfailed', request => new URL(request.url()).pathname.endsWith('/cleanuparr-transition/options'))
      await choiceRefresh(page).click(); await disconnected; await waitForChoicesIdle(page)
      assert.equal(await sourceValue(page), 'InfiniDysk')
      assert.deepEqual(await source.locator('option').allTextContents(), originalOptions)
      assert.equal(await panel(page).getByText('Earlier preparation retained for exact-source recovery.', { exact: true }).count(), 1)
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).isDisabled(), false)
      await choiceRefresh(page).click(); await waitForChoicesIdle(page)
      await panel(page).locator('[data-cleanuparr-choices-error]').waitFor({ state: 'detached' })
      assert.equal(await sourceValue(page), 'InfiniDysk')
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).isDisabled(), false)
      assert.equal(migrationPosts(fixture).length, 0)
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { finishStatus?.(); await browser?.close(); await fixture.close() }
  })

  test(name + ': first-load choice refusal uses exact read-only metadata for recovery without granting draft authority', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    try {
      fixture.state.sourceInstances = ['InfiniDysk']; fixture.state.optionsStatus = 409; fixture.state.targetBlocked = true
      fixture.state.jobs['prepared-InfiniDysk'] = { ...savedFailure(), can_retry: false, retryable: false, fresh_preview_required: true }
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      assert.equal(await sourceValue(page), 'InfiniDysk')
      await panel(page).locator('[data-cleanuparr-choices-error]').waitFor()
      assert.equal(await panel(page).getByText('Earlier preparation retained for exact-source recovery.', { exact: true }).count(), 1)
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).count(), 0)
      assert.equal(await panel(page).getByRole('button', { name: 'Preview migration', exact: true }).count(), 0)
      assert.equal(await panel(page).getByRole('button', { name: 'Create and prepare paused Cleanuparr', exact: true }).count(), 0)
      assert.equal(fixture.state.calls.some(call => call.path === '/config/' && call.method === 'GET'), true)
      assert.equal(fixture.state.calls.some(call => call.path.endsWith('/cleanuparr-transition/status') && call.source_instance === 'InfiniDysk'), true)
      assert.equal(migrationPosts(fixture).length, 0)
      fixture.state.optionsStatus = 200; fixture.state.targetBlocked = false
      await choiceRefresh(page).click(); await waitForChoicesIdle(page)
      assert.equal(await sourceValue(page), 'InfiniDysk')
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).count(), 0, 'Healthy options alone cannot authorize a previously refused receipt')
      Object.assign(fixture.state.jobs['prepared-InfiniDysk'], { can_retry: true, retryable: true, fresh_preview_required: false })
      await panel(page).getByRole('button', { name: 'Refresh saved migration status', exact: true }).click()
      await page.waitForFunction(() => !document.querySelector('[data-cleanuparr-transition]')?.textContent.includes('Refreshing migration status…'))
      assert.equal(await panel(page).getByRole('button', { name: 'Retry preparation', exact: true }).isDisabled(), false, 'Only a fresh explicit server retry payload authorizes the existing receipt')
      assert.equal(migrationPosts(fixture).length, 0)
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': new replacement drafts need fresh choices and another matching preview after options failure', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    try {
      fixture.state.sourceInstances = ['InfiniDysk']
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      const preview = panel(page).getByRole('button', { name: 'Preview migration', exact: true })
      await preview.click(); await panel(page).getByText('Preview ready', { exact: true }).waitFor()
      const prepareButton = panel(page).getByRole('button', { name: 'Create and prepare paused Cleanuparr', exact: true })
      assert.equal(await prepareButton.isDisabled(), false)
      fixture.state.optionsStatus = 409
      await choiceRefresh(page).click(); await waitForChoicesIdle(page)
      await panel(page).locator('[data-cleanuparr-choices-error]').waitFor()
      assert.equal(await sourceValue(page), 'InfiniDysk')
      assert.equal(await preview.isDisabled(), true)
      assert.equal(await prepareButton.isDisabled(), true, 'A retained draft cannot reuse preparation authority after choices fail to refresh')
      assert.deepEqual(migrationPosts(fixture).map(call => call.operation), ['preview'])
      fixture.state.optionsStatus = 200
      await choiceRefresh(page).click(); await waitForChoicesIdle(page)
      assert.equal(await preview.isDisabled(), false)
      assert.equal(await prepareButton.isDisabled(), true, 'Fresh catalog metadata does not replace the required new matching preview')
      const renewed = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/cleanuparr-transition/preview'))
      await preview.click(); assert.equal((await renewed).status(), 200); await waitForChoicesIdle(page)
      assert.equal(await prepareButton.isDisabled(), false)
      assert.deepEqual(migrationPosts(fixture).map(call => call.operation), ['preview', 'preview'])
      assert.equal(fixture.state.preparePosts, 0)
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })

  test(name + ': account and installation rebinding discard old identity and ignore late previous-context status', built, async () => {
    for (const change of ['account', 'installation']) {
      const fixture = await createCleanuparrMigrationPageFixture(); let browser, finishOldStatus, finishNewOptions
      try {
        const oldReceipt = savedFailure(); fixture.state.jobs['prepared-InfiniDysk'] = oldReceipt
        browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
        await openTool(page)
        await panel(page).getByText(oldReceipt.error, { exact: true }).waitFor()
        const oldStatus = new Promise(resolve => { finishOldStatus = resolve })
        fixture.state.statusGate = oldStatus
        const pendingStatus = page.waitForRequest(request => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/cleanuparr-transition/status'))
        await panel(page).getByRole('button', { name: 'Refresh saved migration status', exact: true }).click(); await pendingStatus
        fixture.state.sourceInstances = ['Debrid']
        if (change === 'account') fixture.state.principalIds.a = 'migration_principal_a_rebound'
        else fixture.state.installationId = 'migration_fixture_replacement_installation'
        const newOptions = new Promise(resolve => { finishNewOptions = resolve })
        fixture.state.optionsGate = newOptions
        const pendingOptions = page.waitForRequest(request => request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/cleanuparr-transition/options'))
        await page.getByRole('button', { name: 'Service tools', exact: true }).click()
        await page.getByRole('menuitem', { name: /Migration to Cleanuparr/ }).click(); await pendingOptions
        await page.waitForFunction(text => !document.querySelector('[data-cleanuparr-transition]')?.textContent.includes(text), oldReceipt.error)
        assert.equal(await panel(page).locator('option[value="InfiniDysk"]').count(), 0, change + ' must clear the previous verified roster while new requests are pending')
        const staleResponse = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/cleanuparr-transition/status'))
        finishOldStatus(); await staleResponse
        assert.equal(await panel(page).getByText(oldReceipt.error, { exact: true }).count(), 0, 'A late old-context response must not restore the previous receipt')
        const freshMetadata = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/config/') && response.request().method() === 'GET')
        finishNewOptions()
        await freshMetadata
        await openTool(page)
        assert.equal(await sourceValue(page), '', 'The old process does not identify the new backend source and must not be guessed')
        assert.equal(await panel(page).locator('option[value="InfiniDysk"]').count(), 0)
        assert.equal(await panel(page).locator('option[value="Debrid"]').count(), 1, 'Fresh metadata may supply the new catalog, but not the old identity')
        assert.equal(await panel(page).getByText(oldReceipt.error, { exact: true }).count(), 0)
        assert.equal(migrationPosts(fixture).length, 0)
        assert.deepEqual(fixture.state.jobs['prepared-InfiniDysk'], oldReceipt)
        assert.deepEqual(fixture.state.unexpected, [])
        assert.deepEqual(errors, [])
      } finally { finishOldStatus?.(); finishNewOptions?.(); await browser?.close(); await fixture.close() }
    }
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
      const forgetResponse = fresh.page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname.endsWith('/preferences/cleanuparr-migration'))
      await fresh.page.locator('[data-cleanuparr-migration-preferences]').getByRole('button', { name: 'Remove saved migration invitation choices', exact: true }).click()
      await forgetResponse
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


for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': provisioned and selected replacements describe immutable public mode without claiming paused automation', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    try {
      fixture.state.jobs['prepared-InfiniDysk'] = { protocol_version: 1, status: 'prepared', prepared_id: 'prepared-InfiniDysk', source_instance: 'InfiniDysk', target_instance: 'InfiniDysk', source_fingerprint: 'source-InfiniDysk', target_mode: 'create', target_creation: { target_mode: 'create', exists: true, would_create: false } }
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture)
      await openTool(page)
      const description = panel(page).locator('[data-cleanuparr-target-proposal]')
      assert.equal(await description.innerText(), 'Replacement choice: a new Cleanuparr instance.')
      for (const [mode, expected] of [['existing', 'Replacement choice: an existing Cleanuparr instance.'], ['create', 'Replacement choice: a new Cleanuparr instance.'], ['unknown', 'Review the selected Cleanuparr replacement and its saved migration status.']]) {
        Object.assign(fixture.state.jobs['prepared-InfiniDysk'], { status: 'cutover_complete', target_mode: mode, target_creation: { target_mode: mode, exists: true, would_create: false } })
        const received = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/cleanuparr-transition/status'))
        await panel(page).getByRole('button', { name: 'Refresh saved migration status', exact: true }).click(); await received
        await page.waitForFunction(() => !document.querySelector('[data-cleanuparr-refresh-choices]')?.disabled)
        assert.equal(await description.innerText(), expected)
        assert.doesNotMatch(await description.innerText(), /paused|will be created/i)
      }
      assert.equal(migrationPosts(fixture).length, 0)
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': native sign-in remains rediscoverable after hide, reload and exact-instance navigation without storing secrets', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    const reads = () => fixture.state.calls.filter(call => call.path === '/process/cleanuparr-native-credentials')
    try {
      for (const instance of ['InfiniDysk', 'Second']) fixture.state.targets[instance] = { enabled: true, process_name: 'Cleanuparr ' + instance, port: instance === 'InfiniDysk' ? 11012 : 11013 }
      browser = await type.launch({ headless: true })
      const { page, errors } = await open(browser, fixture, 'a', { serviceName: 'Cleanuparr InfiniDysk', migrationStatus: false })
      const disclosure = page.locator('[data-cleanuparr-credentials]')
      const password = page.getByText('native-fixture-password', { exact: true })
      const openSignIn = async () => {
        // This fresh, unhidden fixture inserts its automatic card above the toolbar.
        await page.locator('[data-cleanuparr-credentials-card]').waitFor()
        await page.getByRole('button', { name: 'Service tools', exact: true }).click()
        await page.getByRole('menuitem').filter({ has: page.getByText('Native Cleanuparr sign-in', { exact: true }) }).click()
        await page.locator('[data-cleanuparr-credentials][open]').waitFor()
        await disclosure.getByText('They do not update automatically:', { exact: false }).waitFor()
      }
      const noStoredPassword = async () => {
        assert.equal(await page.evaluate(() => [localStorage, sessionStorage].some(storage => Object.values(storage).some(value => String(value).includes('native-fixture-password')))), false)
      }
      assert.equal(reads().length, 0)
      await openSignIn()
      assert.equal(reads().length, 0, 'Opening the permanent shortcut must not fetch a secret')
      await disclosure.getByRole('button', { name: 'Reveal native sign-in', exact: true }).click()
      await password.waitFor()
      assert.deepEqual(reads().map(call => [call.method, call.instance]), [['GET', 'InfiniDysk']])
      await noStoredPassword()
      await disclosure.getByRole('button', { name: 'Hide native sign-in', exact: true }).click()
      await disclosure.getByRole('button', { name: 'Reveal native sign-in', exact: true }).waitFor()
      assert.equal(await password.count(), 0)
      await page.reload()
      await page.getByRole('button', { name: 'Service tools', exact: true }).waitFor()
      assert.equal(reads().length, 1)
      assert.equal(await password.count(), 0)
      await openSignIn()
      assert.equal(reads().length, 1)
      await disclosure.getByRole('button', { name: 'Reveal native sign-in', exact: true }).click()
      await password.waitFor()
      assert.deepEqual(reads().map(call => call.instance), ['InfiniDysk', 'InfiniDysk'])
      await page.goto(fixture.origin + '/services/' + encodeURIComponent('Cleanuparr Second'))
      await page.getByRole('button', { name: 'Service tools', exact: true }).waitFor()
      assert.equal(await password.count(), 0)
      await openSignIn()
      assert.equal(reads().length, 2)
      await disclosure.getByRole('button', { name: 'Reveal native sign-in', exact: true }).click()
      await password.waitFor()
      assert.deepEqual(reads().map(call => call.instance), ['InfiniDysk', 'InfiniDysk', 'Second'])
      await page.goto(fixture.origin + '/services/' + encodeURIComponent('Cleanuparr InfiniDysk'))
      await page.getByRole('button', { name: 'Service tools', exact: true }).waitFor()
      assert.equal(await password.count(), 0)
      await openSignIn()
      assert.equal(reads().length, 3)
      await disclosure.getByRole('button', { name: 'Reveal native sign-in', exact: true }).click()
      await password.waitFor()
      assert.deepEqual(reads().map(call => call.instance), ['InfiniDysk', 'InfiniDysk', 'Second', 'InfiniDysk'])
      await noStoredPassword()
      assert.equal(migrationPosts(fixture).length, 0)
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await fixture.close() }
  })
}
