import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium, firefox } from 'playwright'
import { createCleanuparrMigrationPageFixture } from '../support/cleanuparrMigrationPageFixture.mjs'

const built = { skip: process.env.DUMB_TEST_BUILT !== '1', timeout: 120000 }
const preferencePath = '/preferences/cleanuparr-native-signin'
const nativePath = '/process/cleanuparr-native-credentials'
const card = page => page.locator('[data-cleanuparr-credentials-card]')
const secret = page => page.getByText('native-fixture-password', { exact: true })
const nativeReads = fixture => fixture.state.calls.filter(call => call.path === nativePath)
const writes = fixture => fixture.state.calls.filter(call => call.path === preferencePath && call.method === 'PATCH')
const route = instance => '/services/' + encodeURIComponent('Cleanuparr ' + instance)
const record = (fixture, instance) => ({ kind: 'cleanuparr_native_signin', subject: fixture.nativeSignInSubject(instance), dismissed: true, snoozed_until: 0, seen_at: 0, updated_at: fixture.state.time })
const seed = fixture => { for (const instance of ['InfiniDysk', 'Second']) fixture.state.targets[instance] = { enabled: true, process_name: 'Cleanuparr ' + instance, port: instance === 'InfiniDysk' ? 11012 : 11013 } }
const settled = page => page.waitForFunction(() => { const state = document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia?.state.value.cleanuparrNativeSignInPreferences; return state && !state.loading && !state.saving && (state.loaded || state.error) })
async function open(browser, fixture, actor = 'a', { instance = 'InfiniDysk', trackHidden = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })
  await context.addInitScript(input => {
    localStorage.setItem('dumb_access_token', 'fixture-' + input.actor); localStorage.setItem('dumb_remember_me', 'true')
    window.__nativeCardFlashed = false
    if (input.trackHidden) new MutationObserver(() => { if (document.querySelector('[data-cleanuparr-credentials-card]')) window.__nativeCardFlashed = true }).observe(document, { subtree: true, childList: true })
  }, { actor, trackHidden })
  await context.route('**/*', request => {
    const address = request.request().url()
    if (new URL(address).origin === fixture.origin) return request.continue()
    if (['https://api.github.com/repos/I-am-PUID-0/DUMB/contributors', 'https://api.github.com/repos/nicocapalbo/dmbdb/contributors'].includes(address)) return request.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    return request.abort()
  })
  const page = await context.newPage(), errors = []
  page.setDefaultTimeout(12000); page.on('pageerror', error => errors.push(error.message))
  await page.goto(fixture.origin + route(instance))
  await page.getByRole('button', { name: 'Service tools', exact: true }).waitFor()
  return { page, context, errors }
}
async function tool(page) {
  await page.getByRole('button', { name: 'Service tools', exact: true }).click()
  await page.getByRole('menuitem').filter({ has: page.getByText('Native Cleanuparr sign-in', { exact: true }) }).click()
  await page.locator('[data-cleanuparr-credentials][open]').waitFor()
}
async function noBrowserSecrets(page) {
  assert.equal(await page.evaluate(() => [localStorage, sessionStorage].some(storage => Object.values(storage).some(value => String(value).includes('native-fixture-password')))), false)
  assert.equal(await page.evaluate(() => [localStorage, sessionStorage].some(storage => Object.keys(storage).some(key => /cleanuparr.*signin|signin.*cleanuparr|native.*credentials/i.test(key)))), false)
}

for (const [engine, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(engine + ': saved native sign-in card hide survives fresh storage, stays instance/account scoped and restores without revealing', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser, finishHydration
    seed(fixture)
    try {
      browser = await type.launch({ headless: true }); const first = await open(browser, fixture)
      await settled(first.page)
      assert.equal(await first.page.locator('[data-cleanuparr-credentials]').evaluate(element => element.open), false)
      await card(first.page).getByRole('button', { name: 'Hide sign-in card', exact: true }).click()
      await card(first.page).waitFor({ state: 'detached' })
      assert.equal(nativeReads(fixture).length, 0, 'Hiding the collapsed card must never read credentials')
      assert.equal(writes(fixture).length, 1)
      assert.deepEqual(writes(fixture)[0].updates, [{ kind: 'cleanuparr_native_signin', subject: fixture.nativeSignInSubject('InfiniDysk'), action: 'dismiss' }])
      const delayed = new Promise(resolve => { finishHydration = resolve }); fixture.state.signinGetGate = delayed
      const fresh = await open(browser, fixture, 'a', { trackHidden: true })
      await fresh.page.locator('[data-cleanuparr-signin-preference-loading]').waitFor()
      assert.equal(await card(fresh.page).count(), 0)
      fixture.state.signinGetGate = null; finishHydration(); await settled(fresh.page)
      assert.equal(await card(fresh.page).count(), 0)
      assert.equal(await fresh.page.evaluate(() => window.__nativeCardFlashed), false)
      const secondInstance = await open(browser, fixture, 'a', { instance: 'Second' }); await settled(secondInstance.page); await card(secondInstance.page).waitFor()
      const otherAccount = await open(browser, fixture, 'b'); await settled(otherAccount.page); await card(otherAccount.page).waitFor()
      assert.equal(fixture.state.signinRecords.b.length, 0)
      await tool(fresh.page); await settled(fresh.page)
      assert.equal(nativeReads(fixture).length, 0)
      assert.equal(writes(fixture).length, 1, 'Tools must not restore the saved visibility choice')
      await card(fresh.page).getByText('They do not update automatically:', { exact: false }).waitFor()
      await card(fresh.page).getByRole('button', { name: 'Show card automatically', exact: true }).click(); await settled(fresh.page)
      assert.equal(fixture.state.signinRecords.a[0].dismissed, false)
      await fresh.page.reload(); await settled(fresh.page); await card(fresh.page).waitFor()
      await card(fresh.page).getByRole('button', { name: 'Hide sign-in card', exact: true }).click(); await card(fresh.page).waitFor({ state: 'detached' })
      await fresh.page.goto(fixture.origin + '/settings#notifications')
      const settings = fresh.page.locator('[data-cleanuparr-signin-preferences]')
      await settings.getByRole('button', { name: 'Show sign-in cards again', exact: true }).click(); await settled(fresh.page)
      assert.equal(fixture.state.signinRecords.a[0].dismissed, false)
      fresh.page.once('dialog', dialog => dialog.accept())
      await settings.getByRole('button', { name: 'Remove saved sign-in card choices', exact: true }).click(); await settled(fresh.page)
      assert.deepEqual(fixture.state.signinRecords.a, [])
      assert.equal(nativeReads(fixture).length, 0)
      assert.equal(fixture.state.calls.some(call => call.method === 'PATCH' && ['/preferences/notices', '/preferences/cleanuparr-migration'].includes(call.path)), false)
      await noBrowserSecrets(fresh.page)
      assert.deepEqual(fixture.state.unexpected, [])
      assert.deepEqual([...first.errors, ...fresh.errors, ...secondInstance.errors, ...otherAccount.errors], [])
    } finally { finishHydration?.(); await browser?.close(); await fixture.close() }
  })

  test(engine + ': delayed native hide and visibility refresh clear secrets and reject late reveals without replay', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser, finishCredentials, finishHide
    seed(fixture)
    try {
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture); await settled(page); await tool(page)
      fixture.state.nativeCredentialsGate = new Promise(resolve => { finishCredentials = resolve })
      const pending = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/cleanuparr-native-credentials'))
      await card(page).getByRole('button', { name: 'Reveal native sign-in', exact: true }).click(); await pending
      fixture.state.signinPatchGate = new Promise(resolve => { finishHide = resolve })
      const hidePending = page.waitForRequest(request => request.method() === 'PATCH' && new URL(request.url()).pathname.endsWith('/preferences/cleanuparr-native-signin'))
      await card(page).getByRole('button', { name: 'Hide sign-in card', exact: true }).click(); await hidePending
      assert.equal(await card(page).count(), 1, 'Unacknowledged hide must not discard the confirmed visible card')
      await tool(page)
      assert.equal(await card(page).getByRole('button', { name: 'Reveal native sign-in', exact: true }).isDisabled(), true)
      const stale = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/cleanuparr-native-credentials'))
      fixture.state.nativeCredentialsGate = null; finishCredentials(); await stale
      assert.equal(await secret(page).count(), 0)
      fixture.state.signinPatchGate = null; finishHide(); await card(page).waitFor({ state: 'detached' })
      await tool(page); await settled(page)
      assert.equal(nativeReads(fixture).length, 1)
      assert.equal(await secret(page).count(), 0)
      await card(page).getByRole('button', { name: 'Show card automatically', exact: true }).click(); await settled(page)
      await page.locator('[data-cleanuparr-credentials] > summary').click()
      await card(page).getByRole('button', { name: 'Reveal native sign-in', exact: true }).click(); await secret(page).waitFor()
      const before = nativeReads(fixture).length
      fixture.state.signinRecords.a = [record(fixture, 'InfiniDysk')]; fixture.state.signinRevisions.a++
      const refreshed = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname.endsWith('/preferences/cleanuparr-native-signin'))
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await refreshed; await settled(page)
      await card(page).waitFor({ state: 'detached' })
      await tool(page); assert.equal(await secret(page).count(), 0)
      assert.equal(nativeReads(fixture).length, before)
      await noBrowserSecrets(page)
      assert.deepEqual(fixture.state.unexpected, []); assert.deepEqual(errors, [])
    } finally { finishCredentials?.(); finishHide?.(); await browser?.close(); await fixture.close() }
  })

  test(engine + ': native card clears late credentials on account or instance changes and preserves saved choices on API failure', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser, finishCredentials
    seed(fixture)
    try {
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture); await settled(page); await tool(page)
      fixture.state.nativeCredentialsGate = new Promise(resolve => { finishCredentials = resolve })
      const pending = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/cleanuparr-native-credentials'))
      await card(page).getByRole('button', { name: 'Reveal native sign-in', exact: true }).click(); await pending
      await page.evaluate(() => { localStorage.setItem('dumb_access_token', 'fixture-b'); const auth = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s.get('auth'); auth.user = { username: 'fixture_operator_b' } })
      await page.waitForFunction(expected => document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties.$pinia?.state.value.cleanuparrNativeSignInPreferences?.snapshot?.principal_id === expected, fixture.state.principalIds.b)
      const stale = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/cleanuparr-native-credentials'))
      fixture.state.nativeCredentialsGate = null; finishCredentials(); await stale
      assert.equal(await secret(page).count(), 0)
      await tool(page); await settled(page)
      fixture.state.signinPatchStatus = 503
      await card(page).getByRole('button', { name: 'Hide sign-in card', exact: true }).click()
      await page.locator('[data-cleanuparr-signin-preference-error]').waitFor()
      assert.equal(await card(page).count(), 1)
      assert.deepEqual(fixture.state.signinRecords.b, [])
      assert.equal(nativeReads(fixture).length, 1)
      fixture.state.signinPatchStatus = 200
      await page.getByRole('button', { name: 'Retry card visibility sync', exact: true }).click(); await settled(page)
      await card(page).getByRole('button', { name: 'Hide sign-in card', exact: true }).click(); await card(page).waitFor({ state: 'detached' })
      assert.equal(fixture.state.signinRecords.b[0].dismissed, true)
      await page.goto(fixture.origin + route('Second')); await settled(page); await card(page).waitFor()
      assert.equal(await secret(page).count(), 0)
      fixture.state.signinGetStatus = 503
      const failed = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/preferences/cleanuparr-native-signin'))
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await failed
      await page.locator('[data-cleanuparr-signin-preference-error]').waitFor()
      assert.equal(await card(page).count(), 1, 'Refresh failure must retain the last confirmed visibility')
      await noBrowserSecrets(page)
      assert.deepEqual(fixture.state.unexpected, []); assert.deepEqual(errors, [])
    } finally { finishCredentials?.(); await browser?.close(); await fixture.close() }
  })

  test(engine + ': old backends hide the native card only for this visit without pretending a saved preference', built, async () => {
    const fixture = await createCleanuparrMigrationPageFixture(); let browser
    seed(fixture); fixture.state.nativeSignInPreferences = false
    try {
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture); await settled(page)
      await card(page).getByRole('button', { name: 'Hide for this visit', exact: true }).click(); await card(page).waitFor({ state: 'detached' })
      await tool(page)
      await card(page).getByText('Hide for this visit lasts until reload', { exact: false }).waitFor()
      assert.equal(nativeReads(fixture).length, 0)
      await card(page).getByRole('button', { name: 'Hide for this visit', exact: true }).click(); await card(page).waitFor({ state: 'detached' })
      await page.reload(); await settled(page); await card(page).getByRole('button', { name: 'Hide for this visit', exact: true }).waitFor()
      assert.equal(fixture.state.calls.some(call => call.path === preferencePath), false)
      await noBrowserSecrets(page); assert.deepEqual(errors, []); assert.deepEqual(fixture.state.unexpected, [])
    } finally { await browser?.close(); await fixture.close() }
  })
}
