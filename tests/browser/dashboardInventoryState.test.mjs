import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

const entry = [
  "import { createApp, h, ref, computed, nextTick, onMounted } from 'vue'",
  "import { createPinia } from 'pinia'",
  "import { useProcessesStore } from '~/stores/processes.js'",
  "import { dashboardInventoryViewState } from '~/helper/dashboardStatus.js'",
  "const app=createApp({setup(){const store=useProcessesStore();const title=ref(null);const view=computed(()=>dashboardInventoryViewState({loaded:store.processesLoaded,loading:store.processesLoading,error:store.processesLoadError,enabledCount:store.enabledProcesses.length}));const load=async()=>{const request=store.getProcesses().catch(()=>{});await nextTick();title.value?.focus();await request};onMounted(load);return()=>h('main',[h('h1',{ref:title,tabindex:-1,'data-testid':'dashboard-title'},'Your media stack'),h('output',{'data-testid':'inventory-state','data-state':view.value},view.value),view.value==='loading'?h('p','Loading services'):null,view.value==='error'?h('section',{role:'alert'},[h('p','Services could not be loaded'),h('button',{type:'button',onClick:load},'Retry')]):null,view.value==='empty'?h('p','No services are enabled'):null,view.value==='ready'?h('p',{'data-testid':'inventory-summary'},store.enabledProcesses.length+' enabled service'):null])}});app.use(createPinia());app.mount('#app');",
].join('\n')

const bundle = await buildVueComponentHarness(entry, {
  modules: {
    '~/services/useService.js': "export default()=>({processService:{fetchProcesses:()=>globalThis.fixtureFetchProcesses()}})",
  },
})

test('service inventory retry is keyboard accessible and does not report failed loads as 0/0', { timeout: 60000 }, async () => {
  const state = { calls: 0 }
  const server = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://fixture.invalid').pathname
    if (path === '/fixture.js') {
      res.setHeader('content-type', 'text/javascript')
      res.end(bundle)
      return
    }
    if (path === '/') {
      res.setHeader('content-type', 'text/html')
      res.end('<!doctype html><div id="app"></div><script type="module" src="/fixture.js"></script>')
      return
    }
    res.statusCode = 404
    res.end()
  })

  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  let browser
  try {
    browser = await chromium.launch({ headless: true })
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => {
      window.fixtureInventoryMode = 'fail'
      window.fixtureFetchProcesses = async () => {
        window.fixtureFetchCount = (window.fixtureFetchCount || 0) + 1
        if (window.fixtureInventoryMode === 'fail') throw new Error('fixture request failed')
        return [{ process_name: 'Example Media', config: { enabled: true } }]
      }
    })
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort())
    await page.goto(origin)

    await page.getByRole('alert').waitFor({ state: 'attached' })
    assert.equal(await page.getByTestId('inventory-state').getAttribute('data-state'), 'error')
    assert.equal(await page.getByText(/0\s+of\s+0/i).count(), 0)
    assert.equal(await page.evaluate(() => window.fixtureFetchCount), 1)

    await page.evaluate(() => { window.fixtureInventoryMode = 'success' })
    await page.getByRole('button', { name: 'Retry' }).focus()
    await page.keyboard.press('Enter')
    await page.getByTestId('inventory-summary').waitFor({ state: 'attached' })
    assert.equal(await page.getByTestId('inventory-state').getAttribute('data-state'), 'ready')
    assert.equal(await page.getByTestId('inventory-summary').innerText(), '1 enabled service')
    assert.equal(await page.evaluate(() => window.fixtureFetchCount), 2)
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'dashboard-title')
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    server.close()
    server.closeAllConnections()
  }
})
