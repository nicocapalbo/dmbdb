import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { chromium } from 'playwright'
import { compileStyle, parse } from 'vue/compiler-sfc'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

const source = await readFile(new URL('../../pages/process-map.vue', import.meta.url), 'utf8')
const componentFile = new URL('../../pages/process-map.vue', import.meta.url).pathname
const componentScope = 'process-map-fixture'
const descriptor = parse(source, { filename: componentFile }).descriptor
const compiledStyles = compileStyle({
  source: descriptor.styles.map(style => style.content).join('\n'),
  filename: componentFile,
  id: componentScope,
  scoped: true,
})
if (compiledStyles.errors.length) throw compiledStyles.errors[0]
const styles = compiledStyles.code
const targetNames = ['Seerr Main', 'Plex Media Server', 'Archive']
const defaultServices = [
  { process_name: 'Seerr Main', config_key: 'seerr', enabled: true },
  { process_name: 'Plex Media Server', config_key: 'plex', enabled: true },
  { process_name: 'Archive', config_key: 'storage', enabled: true },
]
const bundle = await buildVueComponentHarness(`
  import { createApp, ref, computed, watch, onMounted, onBeforeUnmount, nextTick, useId } from 'vue'
  import ProcessMap from '~/pages/process-map.vue'
  import ServiceGraph from '~/components/ServiceGraph.vue'
  Object.assign(globalThis, { ref, computed, watch, onMounted, onBeforeUnmount, nextTick, useId })
  globalThis.requests = []
  const app = createApp(ProcessMap)
  app.component('ServiceGraph', ServiceGraph)
  app.mount('#app')
`, { modules: {
  '~/stores/processes.js': `export const useProcessesStore = () => ({
    processesLoaded: true,
    getProcesses: async () => {},
    getProcessesList: globalThis.mapServices || ${JSON.stringify(defaultServices)},
  })`,
  '~/stores/status.js': `export const useStatusStore = () => ({
    status: 'connected', statusByName: new Map(), statusForService: service => ({ status: service.enabled ? 'running' : 'stopped' }),
  })`,
  '~/services/useService.js': `export default () => ({ processService: {
    getDependencyGraph: (name, scope, { signal } = {}) => new Promise((resolve, reject) => {
      const request = { name, scope, signal, resolve, reject }
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
      globalThis.requests.push(request)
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

async function respondInventory(page, services, graphFor = () => ({ nodes: [], edges: [] })) {
  for (let index = 0; index < services.length; index += 1) {
    await respond(page, index, services[index].process_name, graphFor(services[index].process_name))
  }
}

async function openMap(t, mobile = false, options = {}) {
  const browser = await chromium.launch({ headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width: mobile ? 375 : 1440, height: 900 }, hasTouch: mobile, reducedMotion: 'reduce',
  })
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()) })
  page.setDefaultTimeout(5000)
  await page.route('**/*', async route => {
    const pathname = new URL(route.request().url()).pathname
    if (/^\/images\/(?:dumb-logo\.png|service-logos\/[a-z0-9._-]+\.(?:png|svg))$/i.test(pathname)) {
      try {
        const body = await readFile(new URL(`../../public${decodeURIComponent(pathname)}`, import.meta.url))
        const contentType = pathname.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : 'image/png'
        await route.fulfill({ body, contentType })
        return
      } catch {
        await route.fulfill({ status: 404, body: 'Fixture image not found' })
        return
      }
    }
    await route.fulfill({
      contentType: 'text/html', body: '<!doctype html><style>*{box-sizing:border-box}body{margin:0}#fixture-sidebar{position:fixed;inset:0 auto 0 0;width:0;background:#111827}#app{width:100%;min-width:0}body.sidebar-expanded #fixture-sidebar{width:220px}body.sidebar-expanded #app{width:calc(100% - 220px);margin-left:220px}body.sidebar-collapsed #fixture-sidebar{width:72px}body.sidebar-collapsed #app{width:calc(100% - 72px);margin-left:72px}</style><aside id="fixture-sidebar" aria-label="Fixture sidebar"></aside><div id="app"></div>',
    })
  })
  await page.goto('http://fixture.invalid/process-map')
  await page.evaluate(({ services, minimal, theme, sidebarState }) => {
    if (services) globalThis.mapServices = services
    if (minimal) localStorage.setItem('dumb.minimalMode', 'true')
    if (theme) document.documentElement.dataset.appearanceTheme = theme
    if (sidebarState) document.body.classList.add(`sidebar-${sidebarState}`)
  }, { services: options.services || null, minimal: Boolean(options.minimal), theme: options.theme || null, sidebarState: options.sidebarState || null })
  await page.addScriptTag({ content: bundle, type: 'module' })
  await page.waitForSelector('.process-map-page')
  await page.addStyleTag({ content: styles })
  await page.evaluate(scope => {
    document.querySelectorAll('.process-map-page, .process-map-page *').forEach(element => element.setAttribute(`data-v-${scope}`, ''))
  }, componentScope)
  if (options.minimal) return page
  const services = (options.services || defaultServices).filter(s => s.enabled)
  const firstBatchSize = Math.min(4, services.length)
  await page.waitForFunction(expected => window.requests?.length >= expected, firstBatchSize).catch(error => {
    throw new Error(`${error.message}; page errors: ${pageErrors.join(' | ') || 'none'}`)
  })
  if (options.leaveRequestsPending) return page
  await respondInventory(page, services, options.graphFor || (name => name === 'Seerr Main' ? seerrGraph : { nodes: [], edges: [] }))
  if (services.length) await page.locator('.inspector-metrics').waitFor({ state: 'attached' })
  return page
}

async function applyScreenshotStyles(page) {
  if (!process.env.DUMB_MAP_GLOBAL_CSS_PATH) return
  const globalStyles = await readFile(process.env.DUMB_MAP_GLOBAL_CSS_PATH, 'utf8')
  const fontPath = process.env.DUMB_MAP_SYMBOL_FONT_PATH
  const fontFace = fontPath
    ? `@font-face{font-family:"Material Symbols Rounded";font-style:normal;font-weight:400;font-display:block;src:url(data:font/woff2;base64,${(await readFile(fontPath)).toString('base64')}) format("woff2")}`
    : ''
  await page.addStyleTag({ content: globalStyles + fontFace })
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
    const scrollPosition = await page.evaluate(() => {
      const maxScroll = document.documentElement.scrollHeight - innerHeight
      scrollTo({ top: maxScroll, behavior: 'instant' })
      return { maxScroll, scrollY }
    })
    assert.ok(scrollPosition.maxScroll > initial, 'the page must have a scrollable range')
    assert.ok(Math.abs(scrollPosition.scrollY - scrollPosition.maxScroll) <= 2, 'the page should scroll to its bottom without relying on smooth-scroll timing')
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
  await extra.click()
  assert.equal(await edges.count(), 0)
  await page.getByLabel('All paths').check()
  assert.equal(await edges.count(), 1)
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
  await page.getByLabel('Show disabled', { exact: true }).check()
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
  await page.getByLabel('Show disabled', { exact: true }).check()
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
  const page = await openMap(t, true, { services: defaultServices.map(s => ({ ...s, enabled: s.process_name !== 'Archive' })) })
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
  await page.getByLabel('Show disabled', { exact: true }).check()
  await filter.fill('STORAGE')
  assert.equal(await page.locator('.inspector-links').count(), 0)
  assert.deepEqual(await list.locator('strong').allTextContents(), ['Archive'])
  assert.equal(await page.locator('.dependency-edge').count(), 0)
  await page.getByRole('checkbox', { name: 'Show disabled' }).uncheck()
  await page.getByText('No services match the current filters.').waitFor()
  await filter.clear()
  assert.equal(await page.locator('.inspector-links').isVisible(), true)
  assert.equal(await list.locator('button').count(), 3)
  assert.equal(await page.locator('.dependency-edge').count(), 0, 'the hidden topology is not mounted while the list view is selected')
  await list.getByRole('button', { name: /^Plex Media Server/ }).tap()
  assert.equal(await page.locator('.inspector-title h2').innerText(), 'Plex Media Server')
  assert.equal(await list.locator('[aria-pressed=true] strong').innerText(), 'Plex Media Server')
  assert.equal(await page.evaluate(() => window.requests.length), 5)
})

test('desktop view controls mount only the selected map, dependency or list view', async t => {
  const page = await openMap(t)
  const list = page.locator('.mobile-service-list')
  const canvas = page.locator('.map-canvas-scroll')
  await page.getByRole('button', { name: 'List', exact: true }).click()
  assert.equal(await list.isVisible(), true)
  assert.equal(await canvas.count(), 0)
  await page.getByRole('button', { name: 'Live topology' }).click()
  assert.equal(await canvas.isVisible(), true)
  assert.equal(await list.count(), 0)
  await page.getByRole('button', { name: 'Dependency paths' }).click()
  assert.equal(await canvas.count(), 0)
  assert.equal(await list.count(), 0)
  await page.getByRole('region', { name: 'Service connections' }).waitFor()
  assert.equal(await page.evaluate(() => window.requests.length), 3, 'changing views does not issue relationship requests')
})

const createInventory = count => Array.from({ length: count }, (_, index) => ({
  process_name: index === 0
    ? 'AServiceNameWithAnExtremelyLongUnbrokenIdentifierToExerciseOverflow'
    : `Service ${String(index).padStart(2, '0')} with a long display name`,
  config_key: `fixture_${['sonarr', 'radarr', 'lidarr', 'whisparr', 'riven', 'decypharr', 'jellyfin', 'audiobookshelf', 'prowlarr', 'bazarr', 'plex', 'tautulli'][index % 12]}`,
  enabled: index < Math.max(1, Math.round(count * 15 / 43)),
}))

test('minimal mode loads the desktop service inventory before requesting relationships', async t => {
  for (const count of [0, 1, 43, 80]) {
    const services = createInventory(count)
    const page = await openMap(t, false, { minimal: true, services, sidebarState: 'expanded' })
    const list = page.locator('.mobile-service-list')
    const toggle = page.getByLabel('Show disabled', { exact: true })
    assert.equal(await toggle.isChecked(), false)
    assert.equal(await list.locator('button').count(), services.filter(service => service.enabled).length)
    await toggle.check()
    await page.waitForFunction(expected => document.querySelectorAll('.mobile-service-list button').length === expected, count)
    assert.equal(await list.isVisible(), true, `${count} services should have a visible list on desktop`)
    assert.equal(await page.locator('.process-map-svg').count(), 0, 'minimal mode should not mount the relationship canvas')
    assert.equal(await page.evaluate(() => window.requests.length), 0, 'initial minimal mode must pause relationship requests')
    assert.equal(await page.locator('.map-heading-bridge').isVisible(), false, 'minimal mode hides the decorative bridge animation')
    if (count === 0) await page.getByText('No services are configured yet.').waitFor()
    if (count > 0) {
      assert.equal(await list.locator('button').count(), count)
      await list.locator('button').first().press('Enter')
      assert.equal(await list.locator('[aria-pressed=true]').count(), 1)
      assert.equal(await page.locator('.inspector-title h2').innerText(), services[0].process_name)
      assert.equal(await page.evaluate(() => window.requests.length), 0, 'selecting an item must not load relationships in minimal mode')
      if (count === 43 && process.env.DUMB_MAP_SCREENSHOT_DIR) {
        await mkdir(process.env.DUMB_MAP_SCREENSHOT_DIR, { recursive: true })
        await applyScreenshotStyles(page)
        await page.screenshot({ path: join(process.env.DUMB_MAP_SCREENSHOT_DIR, 'after-minimal-map.png'), fullPage: true, animations: 'disabled' })
      }
    }
  }
})

test('minimal mode can be toggled both ways without starting an automatic relationship sweep', async t => {
  const page = await openMap(t)
  const initialCalls = await page.evaluate(() => window.requests.length)
  const setMinimalPreference = enabled => page.evaluate(value => {
    const key = 'dumb.minimalMode'
    const oldValue = localStorage.getItem(key)
    const newValue = JSON.stringify(value)
    localStorage.setItem(key, newValue)
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage, url: location.href }))
  }, enabled)

  await setMinimalPreference(true)
  await page.locator('.mobile-service-list').waitFor({ state: 'visible' })
  assert.equal(await page.locator('.process-map-svg').count(), 0)
  assert.equal(await page.evaluate(() => window.requests.length), initialCalls, 'entering minimal mode must pause automatic relationship requests')

  await setMinimalPreference(false)
  await page.locator('.map-canvas-scroll').waitFor({ state: 'attached' })
  assert.equal(await page.locator('.mobile-service-list').count(), 0)
  assert.equal(await page.evaluate(() => window.requests.length), initialCalls, 'leaving minimal mode reuses the fresh graph cache')
})

test('entering minimal mode aborts relationship requests already in flight', async t => {
  const page = await openMap(t, false, { leaveRequestsPending: true })
  await page.waitForFunction(() => window.requests.length === 3)
  const setMinimalPreference = enabled => page.evaluate(value => {
    const key = 'dumb.minimalMode'
    const oldValue = localStorage.getItem(key)
    const newValue = JSON.stringify(value)
    localStorage.setItem(key, newValue)
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage, url: location.href }))
  }, enabled)

  await setMinimalPreference(true)
  await page.locator('.mobile-service-list').waitFor({ state: 'visible' })
  assert.deepEqual(await page.evaluate(() => window.requests.map(request => request.signal?.aborted)), [true, true, true])
  assert.equal(await page.evaluate(() => window.requests.length), 3, 'minimal mode must not replace canceled work with automatic requests')
  assert.equal(await page.locator('.process-map-svg').count(), 0)
})

test('responsive topology stays inside its measured panel and resize does not refetch relationships', async t => {
  const services = createInventory(43)
  services[0].process_name = 'Seerr Main'
  services[0].config_key = 'seerr'
  services[1].process_name = 'Plex Media Server'
  services[1].config_key = 'plex'
  const graphFor = name => name === 'Seerr Main'
    ? {
        nodes: [{ id: 'Seerr Main' }, { id: 'Plex Media Server' }],
        edges: [{ source: 'Seerr Main', target: 'Plex Media Server', strength: 'soft_linkage' }],
      }
    : { nodes: [], edges: [] }
  const page = await openMap(t, false, { services, graphFor, sidebarState: 'expanded' })
  assert.equal(await page.evaluate(() => window.requests.length), 15)
  assert.equal(await page.locator('.service-node').count(), 15)
  assert.equal(await page.locator('.summary-total .summary-number').textContent(), '15')
  assert.equal(await page.locator('.summary-attention .summary-number').textContent(), '0')
  await page.getByLabel('Show disabled', { exact: true }).check()
  for (let i = 0; i < services.length; i++) await respond(page, 15 + i, services[i].process_name, graphFor(services[i].process_name))
  assert.equal(await page.locator('.service-node').count(), 43)
  assert.equal(await page.locator('.dependency-edge').count(), 1)
  const initialCalls = await page.evaluate(() => window.requests.length)
  const initialPath = await page.locator('.dependency-edge').getAttribute('d')
  for (const [width, sidebarState] of [[320, 'collapsed'], [375, 'collapsed'], [768, 'expanded'], [1024, 'collapsed'], [1440, 'expanded'], [1920, 'collapsed']]) {
    await page.setViewportSize({ width, height: 900 })
    await page.locator('body').evaluate((body, state) => {
      body.classList.remove('sidebar-expanded', 'sidebar-collapsed')
      body.classList.add(`sidebar-${state}`)
    }, sidebarState)
    await page.waitForFunction(() => {
      const panel = document.querySelector('.map-panel')
      const canvas = document.querySelector('.map-canvas-scroll')
      const svg = document.querySelector('.process-map-svg')
      const expectedViewWidth = Math.max(320, Math.round(panel?.clientWidth - 32 || 0))
      return panel && canvas && svg && svg.clientWidth > 0
        && svg.viewBox.baseVal.width === expectedViewWidth
        && canvas.scrollWidth <= canvas.clientWidth + 2
    })
    const geometry = await page.evaluate(() => {
      const svg = document.querySelector('.process-map-svg')
      const canvas = document.querySelector('.map-canvas-scroll')
      const viewBox = svg.viewBox.baseVal
      const bounds = [...svg.querySelectorAll('.workflow-zone-shell, .service-node-shell')].map(shape => ({
        x: Number(shape.getAttribute('x')),
        y: Number(shape.getAttribute('y')),
        width: Number(shape.getAttribute('width')),
        height: Number(shape.getAttribute('height')),
      }))
      return {
        viewport: innerWidth,
        pageWidth: document.documentElement.scrollWidth,
        viewWidth: viewBox.width,
        viewHeight: viewBox.height,
        canvasClientWidth: canvas.clientWidth,
        canvasScrollWidth: canvas.scrollWidth,
        bounds,
        overflowingElements: [...document.querySelectorAll('body *')].map(element => {
          const rect = element.getBoundingClientRect()
          return { tag: element.tagName.toLowerCase(), className: typeof element.className === 'string' ? element.className : '', left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) }
        }).filter(rect => rect.right > innerWidth + 1 || rect.left < -1).sort((a, b) => b.right - a.right).slice(0, 8),
      }
    })
    assert.ok(geometry.pageWidth <= geometry.viewport, `${width}px has no page-level horizontal overflow: ${JSON.stringify(geometry.overflowingElements)}`)
    assert.ok(geometry.canvasScrollWidth <= geometry.canvasClientWidth + 2, `${width}px topology fits the measured panel`)
    assert.ok(geometry.bounds.every(rect => rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= geometry.viewWidth && rect.y + rect.height <= geometry.viewHeight), `${width}px outer nodes and family bounds stay inside the SVG viewBox`)
    assert.equal(await page.evaluate(() => window.requests.length), initialCalls, `${width}px resize must not refetch links`)
  }
  assert.notEqual(await page.locator('.dependency-edge').getAttribute('d'), initialPath, 'edge endpoints are recalculated with node positions')
  await page.evaluate(() => { document.documentElement.style.zoom = '2' })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), '200% zoom must not create page-level horizontal overflow')
  assert.equal(await page.evaluate(() => window.requests.length), initialCalls)
  if (process.env.DUMB_MAP_SCREENSHOT_DIR) {
    await mkdir(process.env.DUMB_MAP_SCREENSHOT_DIR, { recursive: true })
    await page.evaluate(() => { document.documentElement.style.zoom = '1' })
    await page.setViewportSize({ width: 1920, height: 1080 })
    await page.waitForTimeout(100)
    await applyScreenshotStyles(page)
    await page.screenshot({ path: join(process.env.DUMB_MAP_SCREENSHOT_DIR, 'after-live-map-43-services.png'), fullPage: true, animations: 'disabled' })
  }
})

test('minimal map text wraps without leaking scoped declarations onto the app shell', async t => {
  for (const width of [320, 375, 768, 1024, 1440, 1920]) {
    const page = await openMap(t, false, { minimal: true, services: createInventory(43), theme: width % 2 ? 'light' : null })
    await page.setViewportSize({ width, height: 900 })
    const bounds = await page.evaluate(() => {
      const inspector = document.querySelector('.service-inspector').getBoundingClientRect()
      const copy = document.querySelector('.inspector-description').getBoundingClientRect()
      const footnote = document.querySelector('.inspector-footnote').getBoundingClientRect()
      const root = document.querySelector('.process-map-page')
      return {
        pageWidth: document.documentElement.scrollWidth,
        viewportWidth: innerWidth,
        inspectorRight: inspector.right,
        descriptionRight: copy.right,
        footnoteRight: footnote.right,
        descriptionWhiteSpace: getComputedStyle(document.querySelector('.inspector-description')).whiteSpace,
        serviceNameWhiteSpace: getComputedStyle(document.querySelector('.mobile-node-copy strong')).whiteSpace,
        mode: root.classList.contains('is-minimal'),
      }
    })
    assert.equal(bounds.mode, true)
    assert.ok(bounds.pageWidth <= bounds.viewportWidth, `${width}px viewport must not gain page-level horizontal overflow`)
    assert.ok(bounds.descriptionRight <= bounds.inspectorRight + 1, `${width}px inspector description should wrap inside its panel`)
    assert.ok(bounds.footnoteRight <= bounds.inspectorRight + 1, `${width}px inspector footnote should wrap inside its panel`)
    assert.equal(bounds.descriptionWhiteSpace, 'normal')
    assert.equal(bounds.serviceNameWhiteSpace, 'normal')
    await page.evaluate(() => { document.documentElement.style.zoom = '2' })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${width}px at 200% zoom must not overflow horizontally`)
  }
})

test('manual relationship loading works in minimal mode and focus does not resume automatic requests', async t => {
  const services = createInventory(43)
  const page = await openMap(t, false, { minimal: true, services })
  await page.getByLabel('Show disabled', { exact: true }).check()
  await page.getByRole('button', { name: 'Load real links' }).click()
  await page.waitForFunction(() => window.requests.length >= 4)
  for (let index = 0; index < services.length; index += 1) {
    await respond(page, index, services[index].process_name, { nodes: [], edges: [] })
  }
  await page.getByText(/^Links checked at /).waitFor()
  const loadedRequestCount = await page.evaluate(() => window.requests.length)
  const baseTime = await page.evaluate(() => Date.now())
  await page.evaluate(now => {
    Date.now = () => now + 6 * 60 * 1000
    window.dispatchEvent(new Event('focus'))
  }, baseTime)
  await page.waitForTimeout(100)
  assert.equal(await page.evaluate(() => window.requests.length), loadedRequestCount)
  assert.equal(await page.locator('.mobile-service-list').isVisible(), true)
})
