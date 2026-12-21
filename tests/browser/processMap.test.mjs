import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { chromium } from 'playwright'
import { parse } from 'vue/compiler-sfc'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

const source = await readFile(new URL('../../pages/process-map.vue', import.meta.url), 'utf8')
const styles = parse(source).descriptor.styles.map(style => style.content).join('\n')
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
    status: 'connected', statusForService: service => ({ status: service.enabled ? 'running' : 'stopped' }),
  })`,
  '~/services/useService.js': `export default () => ({ processService: {
    getDependencyGraph: name => new Promise((resolve, reject) => {
      globalThis.requests.push({ name, resolve, reject })
    }),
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

async function openMap(t, mobile = false) {
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: mobile ? 375 : 1440, height: 900 }, hasTouch: mobile, reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(5000)
  await page.route('**/*', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><style>*{box-sizing:border-box}body{margin:0}</style><div id="app"></div>',
  }))
  await page.goto('http://fixture.invalid/process-map')
  await page.addStyleTag({ content: styles })
  await page.addScriptTag({ content: bundle, type: 'module' })
  await page.waitForFunction(() => window.requests?.length === 1)
  await respond(page, 0, 'Seerr Main', seerrGraph)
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

test('switching services clears old relationships during loading and failure, and retry replaces them', async t => {
  const page = await openMap(t)
  const plex = page.getByRole('button', { name: /^Plex Media Server/ })
  const edges = page.locator('.dependency-edge')
  const extra = page.getByRole('button', { name: /^Remote provider/ })
  const links = page.getByRole('list', { name: 'Visible relationships' })
  await extra.waitFor()
  assert.match(await links.textContent(), /Seerr Main\s*→\s*uses\s*Plex Media Server/)
  await plex.press('Enter')
  await page.getByText(/Resolving relationships for Plex/).waitFor()
  assert.equal(await plex.getAttribute('aria-pressed'), 'true')
  assert.equal(await links.count(), 0)
  assert.equal(await edges.count(), 0)
  assert.equal(await extra.count(), 0)
  await respond(page, 1, 'Plex Media Server', null)
  const retry = page.getByRole('button', { name: 'Retry' })
  await retry.waitFor()
  assert.equal(await links.count(), 0)
  assert.equal(await edges.count(), 0)
  assert.equal(await extra.count(), 0)
  await retry.click()
  await respond(page, 2, 'Plex Media Server', {
    nodes: [{ id: 'Plex Media Server' }, { id: 'Media storage' }],
    edges: [{ source: 'Plex Media Server', target: 'Media storage' }],
  })
  await page.getByRole('button', { name: /^Media storage/ }).waitFor()
  assert.match(await links.textContent(), /Plex Media Server\s*→\s*uses\s*Media storage/)
  assert.equal(await edges.count(), 1)
  assert.equal(await extra.count(), 0)
})

test('a late response cannot overwrite a selection restored from the cache with Space', async t => {
  const page = await openMap(t)
  await page.getByRole('button', { name: /^Plex Media Server/ }).click()
  await page.getByText(/Resolving relationships for Plex/).waitFor()
  const seerr = page.getByRole('button', { name: /^Seerr Main/ })
  await seerr.press('Space')
  await page.locator('.dependency-edge').waitFor({ state: 'attached' })
  await respond(page, 1, 'Plex Media Server', { nodes: [], edges: [] })
  assert.equal(await seerr.getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.dependency-edge').count(), 1)
  assert.equal(await page.locator('.inspector-title h2').innerText(), 'Seerr Main')
})

test('refreshes stale relationships when the page regains focus and keeps the last graph visible', async t => {
  const page = await openMap(t)
  const links = page.getByRole('list', { name: 'Visible relationships' })
  assert.match(await links.textContent(), /Seerr Main\s*→\s*uses\s*Plex Media Server/)
  await page.getByText(/^Links checked at /).waitFor()

  assert.equal(await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
    return window.requests.length
  }), 1)

  const baseTime = await page.evaluate(() => Date.now())
  await page.evaluate(now => {
    Date.now = () => now + 6 * 60 * 1000
    window.dispatchEvent(new Event('focus'))
  }, baseTime)

  await page.waitForFunction(() => window.requests.length === 2)
  await page.getByText(/Refreshing relationships for Seerr Main/).waitFor()
  assert.match(await links.textContent(), /Seerr Main\s*→\s*uses\s*Plex Media Server/)
  await respond(page, 1, 'Seerr Main', {
    nodes: [{ id: 'Seerr Main' }, { id: 'Archive' }],
    edges: [{ source: 'Seerr Main', target: 'Archive', strength: 'soft_linkage' }],
    updated_at: '2026-12-20T08:00:00Z',
  })

  await page.getByText(/Seerr Main\s*→\s*uses\s*Archive/).waitFor()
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

  await page.waitForFunction(() => window.requests.length === 2)
  await respond(page, 1, 'Seerr Main', null)
  await page.getByText(/Could not refresh links/).waitFor()
  assert.match(await links.textContent(), /Seerr Main\s*→\s*uses\s*Plex Media Server/)

  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForFunction(() => window.requests.length === 3)
  await respond(page, 2, 'Seerr Main', {
    nodes: [{ id: 'Seerr Main' }, { id: 'Archive' }],
    edges: [{ source: 'Seerr Main', target: 'Archive', strength: 'soft_linkage' }],
    updated_at: '2026-12-20T08:00:00Z',
  })
  await page.getByText(/Seerr Main\s*→\s*uses\s*Archive/).waitFor()
})

test('mobile list supports filtering, empty results and touch selection', async t => {
  const page = await openMap(t, true)
  assert.equal(await page.locator('.process-map-svg').isVisible(), false)
  const list = page.locator('.mobile-service-list')
  await list.waitFor()
  await page.getByRole('button', { name: 'Relationship map' }).click()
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
  await respond(page, 1, 'Plex Media Server', { nodes: [], edges: [] })
  assert.equal(await page.locator('.inspector-title h2').innerText(), 'Plex Media Server')
  assert.equal(await list.locator('[aria-pressed=true] strong').innerText(), 'Plex Media Server')
})
