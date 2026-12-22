import assert from 'node:assert/strict'
import { before, after, test } from 'node:test'
import { chromium, firefox } from 'playwright'
import { readFile, readdir } from 'node:fs/promises'
import { createDashboardUpdatesFixture } from '../support/dashboardUpdatesFixture.mjs'

let fixture
let styledFixture
before(async () => {
  fixture = await createDashboardUpdatesFixture()
  if (process.env.DUMB_TEST_BUILT === '1') {
    const root = new URL('../../.output/public/_nuxt/', import.meta.url)
    const files = await readdir(root)
    const css = (await Promise.all(files.filter(name => name.endsWith('.css')).map(name => readFile(new URL(name, root), 'utf8')))).join('\n')
    const assets = {}
    for (const name of files.filter(name => /\.woff2?$/.test(name))) {
      const data = await readFile(new URL(name, root))
      assets['/_nuxt/' + name] = data
      assets['/' + name] = data
    }
    styledFixture = await createDashboardUpdatesFixture({ css, assets })
  }
})
after(async () => { await fixture?.close(); await styledFixture?.close() })
const snapshot = page => page.evaluate(() => dashboardProtectionFixture.snapshot())
const open = async type => {
  const browser = await type.launch({ headless: true })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('dialog', dialog => dialog.accept())
    page.setDefaultTimeout(10000)
    await page.goto(fixture.origin)
    await page.waitForFunction(() => window.dashboardProtectionFixture?.ready)
    await page.getByRole('button', { name: /Updates/ }).first().click()
    await page.getByRole('heading', { name: 'Service updates', exact: true }).waitFor()
    return { browser, page, errors }
  } catch (error) { await browser.close(); throw error }
}
const row = (page, name) => page.locator('[data-update-process]').filter({ has: page.getByText(name, { exact: true }) })
const review = (page, name) => page.getByRole('dialog', { name: 'Media protection for ' + name, exact: true })
const installs = async page => (await snapshot(page)).calls.filter(call => call.kind === 'install')
const contrast = (foreground, background) => {
  const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(Number)
    .map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
  const a = luminance(foreground)
  const b = luminance(background)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}
const installSelected = async (page, names) => {
  for (const name of names) await page.getByRole('checkbox', { name: 'Select update for ' + name, exact: true }).check()
  await page.getByRole('button', { name: /Install selected/ }).click()
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': updates open in the top layer and Escape returns focus without scrolling', async () => {
    const { browser, page, errors } = await open(type)
    try {
      const dialog = page.getByRole('dialog', { name: 'Service updates', exact: true })
      assert.ok(await dialog.evaluate(el => el.matches(':modal') && el.contains(document.activeElement)))
      const y = await page.evaluate(() => scrollY)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      assert.equal(await page.evaluate(() => scrollY), y)
      assert.ok(await page.locator('.dashboard-action--updates').evaluate(el => document.activeElement === el))
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })
  test(name + ': updates use the same decision modal separately for each exact queued target', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      assert.deepEqual(await installs(page), [])
      assert.equal((await snapshot(page)).calls.filter(call => call.kind === 'preflight').length, 0)
      await row(page, 'Provider A').getByRole('button', { name: 'Review protection for Provider A' }).click()
      await row(page, 'Provider A').getByText(/Plex A: idle/).waitFor()
      assert.deepEqual(await installs(page), [])
      await installSelected(page, ['Provider A', 'Provider B'])
      await review(page, 'Provider A').getByRole('button', { name: 'Protect & install update for Provider A', exact: true }).click()
      await review(page, 'Provider B').waitFor()
      assert.deepEqual(await installs(page), [{ kind: 'install', name: 'Provider A', allow: false, target: null, protectionOverride: 'safe' }])
      await review(page, 'Provider B').getByRole('button', { name: 'Keep server running', exact: true }).click()
      await page.waitForFunction(() => dashboardProtectionFixture.snapshot().calls.filter(call => call.kind === 'install').length === 2)
      assert.deepEqual(await installs(page), [
        { kind: 'install', name: 'Provider A', allow: false, target: null, protectionOverride: 'safe' },
        { kind: 'install', name: 'Provider B', allow: false, target: null, protectionOverride: 'keep_running' },
      ])
      assert.deepEqual((await snapshot(page)).calls.filter(call => call.kind === 'http-install'), [
        { kind: 'http-install', url: '/api/process/update-install', payload: { process_name: 'Provider A', allow_override: false, protection_override: 'safe' } },
        { kind: 'http-install', url: '/api/process/update-install', payload: { process_name: 'Provider B', allow_override: false, protection_override: 'keep_running' } },
      ])
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': busy and unknown playback requires deliberate override or per-row defer', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await page.evaluate(() => dashboardProtectionFixture.setMode('busy'))
      await installSelected(page, ['Provider A', 'Provider B'])
      const first = review(page, 'Provider A')
      await first.getByText('Plex A', { exact: true }).waitFor()
      assert.equal(await first.getByRole('button', { name: 'Protect & install update for Provider A', exact: true }).count(), 0)
      await first.getByRole('button', { name: 'Defer operation', exact: true }).click()
      const second = review(page, 'Provider B')
      await second.waitFor()
      assert.deepEqual(await installs(page), [])
      await second.getByRole('button', { name: 'Stop now & install update for Provider B', exact: true }).click()
      await page.waitForFunction(() => dashboardProtectionFixture.snapshot().calls.some(call => call.kind === 'install'))
      assert.deepEqual(await installs(page), [{ kind: 'install', name: 'Provider B', allow: false, target: null, protectionOverride: 'stop_now' }])
      await row(page, 'Provider A').getByText('Protected · deferred', { exact: true }).waitFor()
      assert.equal((await snapshot(page)).toasts.some(item => item.message?.includes('2 services updated')), false)
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': changed protection at install asks again and never reuses safe consent', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await page.evaluate(() => dashboardProtectionFixture.setLate())
      await installSelected(page, ['Provider A'])
      await review(page, 'Provider A').getByRole('button', { name: 'Protect & install update for Provider A', exact: true }).click()
      await review(page, 'Provider A').getByText('1 active stream', { exact: true }).waitFor()
      assert.equal(await review(page, 'Provider A').getByRole('button', { name: 'Protect & install update for Provider A', exact: true }).count(), 0)
      await review(page, 'Provider A').getByRole('button', { name: 'Defer operation', exact: true }).click()
      await row(page, 'Provider A').getByText('Protected · deferred', { exact: true }).waitFor()
      assert.equal((await installs(page)).length, 1)
      assert.equal((await installs(page))[0].protectionOverride, 'safe')
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': failed preflight does not dispatch and target/auth changes invalidate an open decision', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await page.evaluate(() => dashboardProtectionFixture.setMode('preflight-error'))
      await installSelected(page, ['Provider A'])
      await row(page, 'Provider A').getByText('Downstream activity could not be verified. No update was started.', { exact: true }).first().waitFor()
      assert.deepEqual(await installs(page), [])
      await page.evaluate(() => dashboardProtectionFixture.setMode('idle'))
      await installSelected(page, ['Provider A'])
      await review(page, 'Provider A').waitFor()
      await page.evaluate(() => dashboardProtectionFixture.setVersion('Provider A', '3.0'))
      await review(page, 'Provider A').waitFor({ state: 'detached' })
      assert.deepEqual(await installs(page), [])
      await installSelected(page, ['Provider A'])
      await review(page, 'Provider A').waitFor()
      await page.evaluate(() => dashboardProtectionFixture.setAuth())
      await review(page, 'Provider A').waitFor({ state: 'detached' })
      assert.deepEqual(await installs(page), [])
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': unknown activity can be deferred by keyboard without leaking focus or authorizing an update', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await page.evaluate(() => dashboardProtectionFixture.setMode('unknown'))
      await installSelected(page, ['Provider A'])
      const modal = review(page, 'Provider A')
      await modal.getByText('unknown', { exact: true }).waitFor()
      const cancel = modal.getByRole('button', { name: 'Defer operation', exact: true })
      await cancel.focus()
      await page.keyboard.press('Shift+Tab')
      assert.equal(await modal.getByRole('button', { name: 'Stop now & install update for Provider A', exact: true }).evaluate(element => element === document.activeElement), true)
      await page.keyboard.press('Tab')
      assert.equal(await cancel.evaluate(element => element === document.activeElement), true)
      await page.keyboard.press('Escape')
      await modal.waitFor({ state: 'detached' })
      await row(page, 'Provider A').getByText('Protected · deferred', { exact: true }).waitFor()
      assert.deepEqual(await installs(page), [])
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': late backend holds and installation failures are never counted as completed', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await page.evaluate(() => dashboardProtectionFixture.setLate('blocked'))
      await installSelected(page, ['Provider A'])
      await review(page, 'Provider A').getByRole('button', { name: 'Protect & install update for Provider A', exact: true }).click()
      await row(page, 'Provider A').getByText('Source selection requires review', { exact: true }).waitFor()
      assert.equal((await installs(page)).length, 1)
      assert.equal((await snapshot(page)).toasts.some(value => value.title === 'Updates complete'), false)
      await page.evaluate(() => dashboardProtectionFixture.setMode('install-error'))
      await installSelected(page, ['Provider B'])
      await review(page, 'Provider B').getByRole('button', { name: 'Protect & install update for Provider B', exact: true }).click()
      await row(page, 'Provider B').getByText('Fixture update failed', { exact: true }).waitFor()
      assert.equal((await snapshot(page)).toasts.some(value => value.title === 'Updates complete'), false)
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': changed source and removed queued instance do not inherit an earlier decision', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await installSelected(page, ['Provider A', 'Provider B'])
      await review(page, 'Provider A').waitFor()
      await page.evaluate(async () => { await dashboardProtectionFixture.removeTarget('Provider B'); await dashboardProtectionFixture.setSource('Provider A') })
      await review(page, 'Provider A').waitFor({ state: 'detached' })
      await page.waitForFunction(() => !dashboardProtectionFixture.snapshot().progress)
      assert.deepEqual(await installs(page), [])
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': frontend reconnect cannot apply a previous account result', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await page.evaluate(async () => {
        await dashboardProtectionFixture.setKey('Provider A', 'dumb_frontend')
        dashboardProtectionFixture.setMode('transport')
        dashboardProtectionFixture.setStatus({ status: 'updated' }, true)
      })
      await page.getByTitle('Close service updates.', { exact: true }).click()
      await page.getByRole('button', { name: /Updates/ }).first().click()
      await installSelected(page, ['Provider A'])
      await review(page, 'Provider A').getByRole('button', { name: 'Protect & install update for Provider A', exact: true }).click()
      await page.waitForFunction(() => dashboardProtectionFixture.snapshot().calls.some(call => call.kind === 'update-status'))
      await page.evaluate(async () => { await dashboardProtectionFixture.setAuth(); dashboardProtectionFixture.releaseStatus() })
      await page.waitForFunction(() => dashboardProtectionFixture.snapshot().rows.length === 2)
      assert.equal((await snapshot(page)).rows.some(value => value.update_status?.status === 'updated'), false)
      assert.equal((await snapshot(page)).toasts.some(value => value.title === 'Updates complete'), false)
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': a held frontend reconnect result stays pending and keeps its reviewed version', { timeout: 60000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      await page.evaluate(async () => {
        await dashboardProtectionFixture.setKey('Provider A', 'dumb_frontend')
        dashboardProtectionFixture.setMode('transport')
        dashboardProtectionFixture.setStatus({ status: 'protection_required', message: 'Protection changed during reconnect' })
      })
      await page.getByTitle('Close service updates.', { exact: true }).click()
      await page.getByRole('button', { name: /Updates/ }).first().click()
      await installSelected(page, ['Provider A'])
      await review(page, 'Provider A').getByRole('button', { name: 'Protect & install update for Provider A', exact: true }).click()
      await row(page, 'Provider A').getByText('Protected · deferred', { exact: true }).waitFor()
      assert.equal((await snapshot(page)).rows.find(value => value.process_name === 'Provider A').update_status.available_version, '2.0')
      assert.equal((await installs(page)).length, 1)
      assert.equal((await snapshot(page)).toasts.some(value => value.title === 'Updates complete'), false)
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': compiled themes keep the nested protection dialog visible above the global update queue', { skip: process.env.DUMB_TEST_BUILT !== '1', timeout: 60000 }, async () => {
    const browser = await type.launch({ headless: true })
    try {
      for (const theme of ['dark', 'light', 'retro']) for (const width of [430, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 932 } })
        page.on('dialog', dialog => dialog.accept())
        await page.goto(styledFixture.origin)
        await page.waitForFunction(() => window.dashboardProtectionFixture?.ready)
        await page.evaluate(theme => { document.documentElement.setAttribute('data-appearance-theme', theme); dashboardProtectionFixture.setMode(theme === 'retro' ? 'unknown' : 'busy') }, theme)
        await page.getByRole('button', { name: /Updates/ }).first().click()
        await installSelected(page, ['Provider A'])
        const modal = review(page, 'Provider A')
        await modal.waitFor()
        const box = await modal.boundingBox()
        assert.equal(box.width, width)
        assert.equal(box.height, 932)
        const legibility = await modal.evaluate(element => {
          const heading = element.querySelector('h2')
          const body = heading.parentElement.parentElement.querySelector('.space-y-3')
          const pair = (text, surface) => [getComputedStyle(text).color, getComputedStyle(surface).backgroundColor]
          const card = body.children[0]
          const warning = body.children[1]
          const row = document.querySelector('[data-update-process]')
          return [
            ['dialog heading', pair(heading, heading.parentElement)],
            ['protected server card', pair(card, card)],
            ['warning text', pair(warning, warning)],
            ['update queue row', pair(row, row)],
            ['update protection text', pair(row.querySelector('[data-update-protection]'), row)],
            ...(card.querySelector('p') ? [['server activity text', pair(card.querySelector('p'), card)]] : []),
          ]
        })
        for (const [label, colors] of legibility) assert.ok(contrast(...colors) >= 4.5, theme + ' ' + label + ' text contrast ' + JSON.stringify(colors))
        const button = modal.getByRole('button', { name: 'Defer operation', exact: true })
        const buttonBox = await button.boundingBox()
        assert.ok(buttonBox.x >= 0 && buttonBox.x + buttonBox.width <= width)
        assert.ok(buttonBox.y >= 0 && buttonBox.y + buttonBox.height <= 932)
        assert.equal(await button.evaluate(element => {
          const box = element.getBoundingClientRect()
          return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest('[role="dialog"]')?.getAttribute('aria-label')
        }), 'Media protection for Provider A')
        await button.click()
        assert.deepEqual(await installs(page), [])
        await page.close()
      }
    } finally { await browser.close() }
  })
}
