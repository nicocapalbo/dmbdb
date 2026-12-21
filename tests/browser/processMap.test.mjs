import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { chromium } from 'playwright'
import { parse } from 'vue/compiler-sfc'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

const source = await readFile(new URL('../../pages/process-map.vue', import.meta.url), 'utf8')
const styles = parse(source).descriptor.styles.map(style => style.content).join('\n')
const targetNames = ['Seerr Main', 'Plex Media Server', 'Archive']
const bundle = await buildVueComponentHarness(`
  import { createApp, ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
  import ProcessMap from '~/pages/process-map.vue'
  Object.assign(globalThis, { ref, computed, watch, onMounted, onBeforeUnmount, nextTick })
  globalThis.requests = []
  createApp(ProcessMap).mount('#app')
`, { modules: {
  '~/stores/processes.js': `export const useProcessesStore = () => ({
    processesLoaded: true,
    getProcesses: async () => {},
    getProcessesList: [
      { process_name: 'Seerr Main', config_key: 'seerr', enabled: true },
      { process_name: 'Plex Media Server', config_key: 'plex', enabled: true },
      { process_name: 'Archive', config_key: 'storage', enabled: false },
    ],
  })`,
  '~/stores/status.js': `export const useStatusStore = () => ({
    status: 'connected', statusByName: new Map(), statusForService: service => ({ status: service.enabled ? 'running' : 'stopped' }),
  })`,
  '~/services/useService.js': `export default () => ({ processService: {
    getDependencyGraph: name => new Promise((resolve, reject) => {
      globalThis.requests.push({ name, resolve, reject })
    }),
    getStartupStatus: async () => ({ services: {} }),
  } })`,
} })

const seerrGraph = {
  nodes: [{ id: 'Seerr Main' }, { id: 'Plex Media Server' }, { id: 'Remote provider' }],
  edges: [{ source: 'Seerr Main', target: 'Plex Media Server', strength: 'soft_linkage' }],
  updated_at: '2026-12-20T07:00:00Z',
}

async function respond(page, index, expectedName, graph) {
  await page.waitForFunction(i => Boolean(window.requests?.[i]), index)
  assert.equal(await page.evaluate(i => window.requests[i].name, index), expectedName)
  await page.evaluate(async ({ index, graph }) => {
    const request = window.requests[index]
    if (graph) request.resolve(graph)
    else request.reject(new Error('Unavailable'))
    await window.nextTick()
  }, { index, graph })
}

async function respondBatch(page, start, graphFor = () => ({ nodes: [], edges: [] })) {
  for (let offset = 0; offset < targetNames.length; offset += 1) {
    await respond(page, start + offset, targetNames[offset], graphFor(targetNames[offset]))
  }
}

async function openMap(t, mobile = false) {
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: mobile ? 375 : 1440, height: 900 }, hasTouch: mobile, reducedMotion: 'reduce',
  })
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()) })
  page.setDefaultTimeout(5000)
  await page.route('**/*', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><style>*{box-sizing:border-box}body{margin:0}</style><div id="app"></div>',
  }))
  await page.goto('http://fixture.invalid/process-map')
  await page.addStyleTag({ content: styles })
  await page.addScriptTag({ content: bundle, type: 'module' })
  await page.waitForFunction(() => window.requests?.length === 3).catch(error => {
    throw new Error(`${error.message}; page errors: ${pageErrors.join(' | ') || 'none'}`)
  })
  await respondBatch(page, 0, name => name === 'Seerr Main' ? seerrGraph : { nodes: [], edges: [] })
  await page.locator('.dependency-edge').waitFor({ state: 'attached' })
  return page
}

test('the whole map page can scroll on desktop and mobile', async t => {
  for (const mobile of [false, true]) {
    const page = await openMap(t, mobile)
    await page.evaluate(() => {
      document.body.style.minHeight = '1300px'
      document.documentElement.style.minHeight = '1300px'
    })
    const initial = await page.evaluate(() => scrollY)
    assert.ok(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight), 'the page content must extend beyond the viewport')
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
    assert.ok(await page.waitForFunction(y => scrollY > y, initial).then(() => true))
    assert.ok(await page.evaluate(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2))
  }
})

test('switching the inspected service keeps the complete shared relationship graph', async t => {
  const page = await openMap(t)
  const plex = page.getByRole('button', { name: /^Plex Media Server/ })
  const edges = page.locator('.dependency-edge')
  const extra = page.getByRole('button', { name: /^Remote provider/ })
  const links = page.getByRole('list', { name: 'Visible relationships' })
  await extra.waitFor()
  assert.match(await links.textContent(), /Seerr Main\s*→\s*provides to\s*Plex Media Server/)
  await plex.press('Enter')
  assert.equal(await plex.getAttribute('aria-pressed'), 'true')
  assert.match(await links.textContent(), /Seerr Main\s*→\s*provides to\s*Plex Media Server/)
  assert.equal(await edges.count(), 1)
  assert.equal(await extra.count(), 1)
  assert.equal(await page.evaluate(() => window.requests.length), 3)
})

test('keyboard selection can return to a service without losing the shared graph', async t => {
  const page = await openMap(t)
  await page.getByRole('button', { name: /^Plex Media Server/ }).click()
  const seerr = page.getByRole('button', { name: /^Seerr Main/ })
  await seerr.press('Space')
  await page.locator('.dependency-edge').waitFor({ state: 'attached' })
  assert.equal(await seerr.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.dependency-edge').count(), 1)
  assert.equal(await page.locator('.inspector-title h2').innerText(), 'Seerr Main')
  assert.equal(await page.evaluate(() => window.requests.length), 3)
})

test('refreshes stale relationships when the page regains focus and keeps the last graph visible', async t => {
  const page = await openMap(t)
  const links = page.getByRole('list', { name: 'Visible relationships' })
  assert.match(await links.textContent(), /Seerr Main\s*→\s*provides to\s*Plex Media Server/)
  await page.getByText(/^Links checked at /).waitFor()

  assert.equal(await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
    return window.requests.length
  }), 3)

  const baseTime = await page.evaluate(() => Date.now())
  await page.evaluate(now => {
    Date.now = () => now + 6 * 60 * 1000
    window.dispatchEvent(new Event('focus'))
  }, baseTime)

  await page.waitForFunction(() => window.requests.length === 6)
  await page.getByText(/Refreshing real links/).waitFor()
  assert.match(await links.textContent(), /Seerr Main\s*→\s*provides to\s*Plex Media Server/)
  await respondBatch(page, 3, name => name === 'Seerr Main' ? {
    nodes: [{ id: 'Seerr Main' }, { id: 'Archive' }],
    edges: [{ source: 'Seerr Main', target: 'Archive', strength: 'soft_linkage' }],
    updated_at: '2026-12-20T08:00:00Z',
  } : { nodes: [], edges: [] })

  await page.getByText(/Seerr Main\s*→\s*provides to\s*Archive/).waitFor()
  assert.doesNotMatch(await links.textContent(), /Plex Media Server/)
  await page.getByText(/^Links checked at /).waitFor()
})

test('retries a failed stale relationship refresh when the page regains focus again', async t => {
  const page = await openMap(t)
  const links = page.getByRole('list', { name: 'Visible relationships' })
  const baseTime = await page.evaluate(() => Date.now())
  await page.evaluate(now => {
    Date.now = () => now + 6 * 60 * 1000
    window.dispatchEvent(new Event('focus'))
  }, baseTime)

  await page.waitForFunction(() => window.requests.length === 6)
  await respond(page, 3, 'Seerr Main', null)
  await respond(page, 4, 'Plex Media Server', { nodes: [], edges: [] })
  await respond(page, 5, 'Archive', { nodes: [], edges: [] })
  await page.getByText(/last complete graph remains visible/).waitFor()
  assert.match(await links.textContent(), /Seerr Main\s*→\s*provides to\s*Plex Media Server/)

  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForFunction(() => window.requests.length === 9)
  await respondBatch(page, 6, name => name === 'Seerr Main' ? {
    nodes: [{ id: 'Seerr Main' }, { id: 'Archive' }],
    edges: [{ source: 'Seerr Main', target: 'Archive', strength: 'soft_linkage' }],
    updated_at: '2026-12-20T08:00:00Z',
  } : { nodes: [], edges: [] })
  await page.getByText(/Seerr Main\s*→\s*provides to\s*Archive/).waitFor()
})

test('mobile list supports filtering, empty results and touch selection', async t => {
  const page = await openMap(t, true)
  const list = page.locator('.mobile-service-list')
  await page.getByRole('button', { name: 'Service list' }).click()
  assert.equal(await page.locator('.process-map-svg').isVisible(), false)
  assert.equal(await list.isVisible(), true)
  await page.getByRole('button', { name: 'Family map' }).click()
  assert.equal(await page.locator('.process-map-svg').isVisible(), true)
  assert.equal(await list.isVisible(), false)
  await page.getByRole('button', { name: 'Service list' }).click()
  assert.equal(await page.locator('.process-map-svg').isVisible(), false)
  assert.equal(await list.isVisible(), true)
  const filter = page.getByRole('searchbox', { name: 'Filter services' })
  await filter.fill('STORAGE')
  assert.equal(await page.locator('.inspector-links').count(), 0)
  assert.deepEqual(await list.locator('strong').allTextContents(), ['Archive'])
  assert.equal(await page.locator('.dependency-edge').count(), 0)
  await page.getByRole('checkbox', { name: 'Show disabled' }).uncheck()
  await page.getByText('No services match the current filters.').waitFor()
  await filter.clear()
  assert.equal(await page.locator('.inspector-links').isVisible(), true)
  assert.equal(await list.locator('button').count(), 3)
  assert.equal(await page.locator('.dependency-edge').count(), 1)
  await list.getByRole('button', { name: /^Plex Media Server/ }).tap()
  assert.equal(await page.locator('.inspector-title h2').innerText(), 'Plex Media Server')
  assert.equal(await list.locator('[aria-pressed=true] strong').innerText(), 'Plex Media Server')
  assert.equal(await page.evaluate(() => window.requests.length), 3)
})
