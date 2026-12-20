import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { chromium, firefox } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

let bundle
const fixture = async () => {
  bundle ||= await buildVueComponentHarness(`
    import { createApp, h } from 'vue'
    import Panel from '~/components/ArrPostgresMigrationPanel.vue'
    const app = createApp({ render: () => h(Panel, {
      open: true,
      processName: window.fixtureJob?.process_name || 'Example Seerr',
      serviceKey: window.fixtureJob?.service_key || 'seerr',
    }) })
    app.mount('#app')
    addEventListener('pagehide', () => app.unmount(), { once: true })
  `, { modules: {
    '~/services/useService.js': `export default () => ({ processService: {
      getPostgresMigrationPreflight: async () => ({ ready: false, checks: [], sqlite: {}, postgres: {} }),
      getLatestPostgresMigration: async () => ({ job: window.fixtureJob }),
    } })`,
  } })
  const server = http.createServer((request, response) => {
    response.setHeader('content-type', request.url === '/fixture.js' ? 'text/javascript' : 'text/html')
    response.end(request.url === '/fixture.js' ? bundle : '<!doctype html><div id="app"></div><script type="module" src="/fixture.js"></script>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }),
  }
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': migration panel reports automatic orphan quarantine for rehearsal and cutover across services', { timeout: 60000 }, async () => {
    const app = await fixture()
    let browser
    try {
      browser = await type.launch({ headless: true })
      for (const [service_key, mode, count] of [['chaptarr', 'rehearsal', 19], ['sonarr', 'cutover', 1], ['seerr', 'rehearsal', 0]]) {
        const page = await browser.newPage()
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        await page.route('**/*', route => new URL(route.request().url()).origin === app.origin ? route.continue() : route.abort())
        await page.addInitScript(input => { window.fixtureJob = input }, {
          job_id: 'example-job', process_name: 'Example Service', service_key,
          status: 'completed', mode, result: { validated: true, normalizations: [
            { table: 'Relationships', action: 'quarantine_orphan_rows', count, constraints: ['first_fk', 'second_fk'], private_body: 'private-row-body', path: '/private/source.db' },
          ] },
        })
        await page.goto(app.origin)
        await page.getByText('Latest migration job', { exact: true }).waitFor()
        const summary = page.getByTestId('orphan-quarantine-summary')
        if (count) {
          assert.match(await summary.textContent(), new RegExp(count + ' ' + (count === 1 ? 'row with a broken relationship was' : 'rows with broken relationships were') + ' excluded only from the imported copy'))
          assert.match(await summary.textContent(), /Original SQLite data and complete backups are retained for recovery/)
          assert.match(await summary.textContent(), /no manual source repair was needed/)
          assert.match(await summary.textContent(), new RegExp('Relationships: ' + count))
        } else assert.equal(await summary.count(), 0)
        assert.doesNotMatch(await page.locator('body').textContent(), /private-row-body|\/private\/source\.db|first_fk|second_fk/)
        assert.deepEqual(errors, [])
        await page.close()
      }
    } finally { await browser?.close(); await app.close() }
  })

  test(name + ': migration panel discloses imported invalid dates without claiming changes for older jobs', { timeout: 60000 }, async () => {
    const app = await fixture()
    let browser
    try {
      browser = await type.launch({ headless: true })
      for (const count of [undefined, 0, 1, 23]) {
        const page = await browser.newPage()
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        await page.route('**/*', route => new URL(route.request().url()).origin === app.origin ? route.continue() : route.abort())
        await page.addInitScript(input => { window.fixtureJob = input }, {
          job_id: 'example-job', process_name: 'Example Seerr', service_key: 'seerr',
          status: 'completed', mode: 'rehearsal', result: { validated: true,
            ...(count === undefined ? {} : { normalizations: [{ table: 'media', column: 'mediaAddedAt', action: 'invalid_date_to_null', count }] }),
          },
        })
        await page.goto(app.origin)
        await page.getByText('Latest migration job', { exact: true }).waitFor()
        const summary = page.getByRole('status')
        if (count) {
          assert.match(await summary.textContent(), new RegExp(count + ' unavailable media-added ' + (count === 1 ? 'date was' : 'dates were') + ' imported as empty'))
          assert.match(await summary.textContent(), /SQLite source and backups were not changed/)
        } else assert.equal(await summary.count(), 0)
        assert.deepEqual(errors, [])
        await page.close()
      }
    } finally { await browser?.close(); await app.close() }
  })
}
