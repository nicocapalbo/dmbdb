import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { before, after, test } from 'node:test'
import { chromium, firefox } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

const entry = `
import { createApp, h, reactive, ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import Card from '~/components/ServiceCard.vue'
const state = reactive({ routes: [], lifecycle: [], updates: [], drags: 0, touches: 0, reads: [], uiLaunchUrl: location.origin + '/native-ui?instance=series' })
const response = name => ({ process_name: name, status: 'running', healthy: true, health_status: 'healthy' })
window.__cardApi = {
  async fetchProcessStatusDetails(name) { state.reads.push(name); return response(name) },
  async startProcess(name) { state.lifecycle.push({ name, action: 'start' }); return response(name) },
  async stopProcess(name) { state.lifecycle.push({ name, action: 'stop' }); return response(name) },
  async restartProcess(name) { state.lifecycle.push({ name, action: 'restart' }); return response(name) },
}
Object.assign(globalThis, { ref, computed, onMounted, onUnmounted, watch, useRouter: () => ({ push(target) { state.routes.push(target) } }), useToast: () => ({ success() {}, error() {} }) })
const process = { process_name: 'Sonarr Series', config_key: 'sonarr', instance_name: 'Series', config: { enabled: true, port: 9898 } }
const app = createApp({ setup: () => () => h('main', { style: 'padding: 12px' }, [
  h('div', { draggable: true, 'data-testid': 'draggable-tile', onDragstart: () => { state.drags++ }, onTouchstart: () => { state.touches++ } }, [
    h(Card, { process, uiLaunchUrl: state.uiLaunchUrl, showDragHandle: true, updateStatus: { status: 'update_available', available_version: 'fixture' }, 'onInstall-update': () => state.updates.push(process.process_name), 'data-testid': 'launch-card' }),
  ]),
  h(Card, { process: { process_name: 'No UI service', config_key: 'postgres', config: { enabled: true } }, 'data-testid': 'no-ui-card' }),
]) })
app.component('VTooltip', { setup: (_, { slots }) => () => h('span', { style: 'display: contents' }, slots.default?.()) })
app.mount('#app')
window.cardLaunchFixture = { snapshot() { return JSON.parse(JSON.stringify(state)) }, async setUrl(url) { state.uiLaunchUrl = url; await nextTick() } }
addEventListener('pagehide', () => app.unmount(), { once: true })
`
let fixture
before(async () => {
  const bundle = await buildVueComponentHarness(entry, { modules: {
    '~/services/useService.js': 'export default () => ({ processService: window.__cardApi })',
    '~/stores/status.js': "const entries = new Map([...(new URLSearchParams(location.search).has('missing-status') ? [] : [['Sonarr Series', { status: 'running', healthy: true, health_status: 'healthy' }]]), ['No UI service', { status: 'stopped', healthy: true, health_status: 'healthy' }]]); export const useStatusStore = () => ({ status: 'connected', statusByName: entries, statusForService: service => entries.get(service?.process_name) })",
    '~/stores/config.js': 'export const useConfigStore = () => ({ getAutoRestartPolicy: async () => ({ enabled: false }) })',
  } })
  let css = ''
  const assets = new Map()
  if (process.env.DUMB_CARD_SCREENSHOT_DIR) {
    const root = new URL('../../.output/public/_nuxt/', import.meta.url)
    for (const name of await readdir(root)) {
      if (name.endsWith('.css')) css += '\n' + await readFile(new URL(name, root), 'utf8')
      else if (name.endsWith('.woff2')) assets.set('/' + name, await readFile(new URL(name, root)))
    }
  }
  const requests = []
  const server = http.createServer((request, response) => {
    const path = new URL(request.url, 'http://fixture.invalid').pathname
    requests.push({ path, method: request.method })
    if (path === '/fixture.js') { response.setHeader('content-type', 'text/javascript'); response.end(bundle); return }
    if (path === '/fixture.css') { response.setHeader('content-type', 'text/css'); response.end(css); return }
    if (assets.has(path)) { response.setHeader('content-type', 'font/woff2'); response.end(assets.get(path)); return }
    if (path === '/native-ui') { response.setHeader('content-type', 'text/html'); response.end('<!doctype html><title>Fixture native service UI</title><p>Local fixture service UI</p>'); return }
    if (path === '/') { response.setHeader('content-type', 'text/html'); response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="app"></div><script type="module" src="/fixture.js"></script></body></html>'); return }
    response.statusCode = 404
    response.end('Not found')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  fixture = { requests, origin: 'http://127.0.0.1:' + server.address().port, close: async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) } }
})
after(async () => { await fixture?.close() })

const open = async (type, { search = '', waitForStatus = true } = {}) => {
  const browser = await type.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 850 } })
    const errors = []
    page.setDefaultTimeout(12000)
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', route => new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort())
    await page.goto(fixture.origin + search)
    if (waitForStatus) await page.getByTestId('launch-card').locator('[data-service-status="running"]').waitFor({ state: 'attached' })
    return { browser, page, errors }
  } catch (error) { await browser.close(); throw error }
}
const snapshot = page => page.evaluate(() => cardLaunchFixture.snapshot())
const assertNoAction = async page => {
  const state = await snapshot(page)
  assert.deepEqual(state.routes, [])
  assert.deepEqual(state.lifecycle, [])
  assert.deepEqual(state.updates, [])
  assert.equal(state.drags, 0)
  assert.equal(state.touches, 0)
  assert.equal(page.url(), fixture.origin + '/')
}
const popupFrom = async (page, activate) => {
  const pending = page.waitForEvent('popup')
  await activate()
  const popup = await pending
  try {
    await popup.waitForURL(fixture.origin + '/native-ui?instance=series')
    await popup.getByText('Local fixture service UI', { exact: true }).waitFor()
    assert.equal(await popup.evaluate(() => window.opener), null)
  } finally { await popup.close() }
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': connected status with no service entry loads that service once', { timeout: 30000 }, async () => {
    const { browser, page, errors } = await open(type, { search: '?missing-status=1', waitForStatus: false })
    try {
      await page.getByTestId('launch-card').locator('[data-service-status="running"]').waitFor({ state: 'attached' })
      assert.deepEqual((await snapshot(page)).reads, ['Sonarr Series'])
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': native UI mouse and keyboard launch leave the dashboard and lifecycle untouched', { timeout: 30000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      const card = page.getByTestId('launch-card')
      const action = card.getByRole('link', { name: 'Open Sonarr Series in New Tab', exact: true })
      await action.waitFor()
      assert.equal(await action.getAttribute('href'), fixture.origin + '/native-ui?instance=series')
      assert.equal(await action.getAttribute('title'), 'Open Sonarr Series in New Tab')
      assert.equal(await action.getAttribute('target'), '_blank')
      assert.deepEqual(new Set((await action.getAttribute('rel')).split(/\s+/)), new Set(['noopener', 'noreferrer']))
      assert.equal(await action.getAttribute('draggable'), 'false')
      assert.equal(await action.evaluate(element => element.closest('button') !== null), false, 'A native link must not be nested inside a card button')
      await popupFrom(page, () => action.click())
      await assertNoAction(page)
      await action.focus()
      await popupFrom(page, () => page.keyboard.press('Enter'))
      await assertNoAction(page)
      assert.deepEqual((await snapshot(page)).reads, [], 'connected live status avoids one status request per service card')
      assert.equal(await page.getByTestId('no-ui-card').getByRole('link').count(), 0)

      await page.getByTestId('launch-card').getByText('Sonarr Series', { exact: true }).click()
      assert.deepEqual((await snapshot(page)).routes, [{ name: 'services-serviceId', params: { serviceId: 'Sonarr Series' } }])
      assert.deepEqual((await snapshot(page)).lifecycle, [])
      await card.getByRole('button', { name: 'Restart Sonarr Series', exact: true }).click()
      await page.waitForFunction(() => cardLaunchFixture.snapshot().lifecycle.length === 1)
      assert.deepEqual((await snapshot(page)).lifecycle, [{ name: 'Sonarr Series', action: 'restart' }])
      assert.deepEqual(errors, [])
    } finally { await browser.close() }
  })

  test(name + ': native launch action suppresses tile drag and touch reordering and omits missing targets', { timeout: 30000 }, async () => {
    const { browser, page, errors } = await open(type)
    try {
      const action = page.getByTestId('launch-card').getByRole('link', { name: 'Open Sonarr Series in New Tab', exact: true })
      await action.waitFor()
      assert.equal(await action.evaluate(element => {
        const event = new Event('dragstart', { bubbles: true, cancelable: true })
        element.dispatchEvent(event)
        return event.defaultPrevented
      }), true)
      await action.evaluate(element => {
        // Desktop Firefox has no TouchEvent constructor; propagation uses the
        // same cancelable DOM event without pretending this is physical touch.
        element.dispatchEvent(new Event('touchstart', { bubbles: true, cancelable: true }))
      })
      await assertNoAction(page)
      if (process.env.DUMB_CARD_SCREENSHOT_DIR) {
        await mkdir(process.env.DUMB_CARD_SCREENSHOT_DIR, { recursive: true })
        for (const width of [1100, 430]) {
          await page.setViewportSize({ width, height: 850 })
          await page.evaluate(() => document.fonts.ready)
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
          await page.getByTestId('launch-card').screenshot({ path: join(process.env.DUMB_CARD_SCREENSHOT_DIR, `${name}-service-card-launch-${width}.png`) })
          await page.getByTestId('no-ui-card').screenshot({ path: join(process.env.DUMB_CARD_SCREENSHOT_DIR, `${name}-service-card-no-ui-${width}.png`) })
        }
      }
      await page.evaluate(() => cardLaunchFixture.setUrl(''))
      assert.equal(await page.getByTestId('launch-card').getByRole('link').count(), 0)
      await assertNoAction(page)
      assert.deepEqual(errors, [])
      assert.equal(fixture.requests.some(request => request.method !== 'GET'), false)
    } finally { await browser.close() }
  })
}
