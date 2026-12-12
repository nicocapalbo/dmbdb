import assert from 'node:assert/strict'
import test from 'node:test'
import http from 'node:http'
import { once } from 'node:events'
import { chromium, firefox } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

let bundle
const capabilities = { postgres_migration: true, postgres_migration_service_keys: ['chaptarr'], chaptarr_postgres_migration_scope_review: true }
const preflight = () => ({
  ready: true, checks: [], confirmation_text: 'MIGRATE Chaptarr Books',
  migration_notice: 'Chaptarr keeps staging SQLite; cache data must not be discarded.',
  supports_log_migration: true, supports_cache_migration: true,
  cache_migration_required: true, rehearsal_required: true,
  preserved_sqlite_stores: ['/chaptarr/config/staging.db'],
  sqlite: {
    main: { path: '/chaptarr/config/chaptarr.db', exists: true, bytes: 4096, display_size: '4 KiB' },
    log: { path: '/chaptarr/config/logs.db', exists: true, bytes: 2048, display_size: '2 KiB' },
    cache: { path: '/chaptarr/config/cache.db', exists: true, bytes: 1024, display_size: '1 KiB' },
    staging: { path: '/chaptarr/config/staging.db', exists: true, bytes: 4096, display_size: '4 KiB' },
  },
  postgres: { main_database: 'books_main', log_database: 'books_log', cache_database: 'books_cache' },
})

async function fixture() {
  bundle ||= await buildVueComponentHarness(`
    import { createApp, h } from 'vue'
    import Panel from '~/components/ArrPostgresMigrationPanel.vue'
    import { postgresMigrationSupported } from '~/helper/backendCapabilities.js'
    window.fixtureState = { starts: [], reads: 0, job: null }
    const serviceKey = window.fixtureInput.serviceKey || 'chaptarr'
    const processName = window.fixtureInput.processName || 'Chaptarr Books'
    const app = createApp({ render: () => postgresMigrationSupported(window.fixtureInput.capabilities, serviceKey)
      ? h(Panel, { open: true, processName, serviceKey })
      : h('p', 'Database migration unavailable') })
    app.mount('#app')
    addEventListener('pagehide', () => app.unmount(), { once: true })
  `, { modules: {
    '~/services/useService.js': `export default () => ({ processService: {
      getPostgresMigrationPreflight: async () => { window.fixtureState.reads++; return structuredClone(window.fixtureInput.preflight) },
      getLatestPostgresMigration: async () => ({ job: window.fixtureState.job }),
      getPostgresMigrationStatus: async () => structuredClone(window.fixtureState.job),
      startPostgresMigration: async payload => {
        window.fixtureState.starts.push(structuredClone(payload))
        window.fixtureState.job = { job_id: 'books-job-' + window.fixtureState.starts.length,
          process_name: payload.process_name, service_key: window.fixtureInput.serviceKey || 'chaptarr', mode: payload.mode,
          status: 'completed', result: { validated: true } }
        return { job_id: window.fixtureState.job.job_id, process_name: payload.process_name, service_key: window.fixtureInput.serviceKey || 'chaptarr' }
      },
    } })`,
  } })
  const server = http.createServer((request, response) => {
    response.setHeader('content-type', request.url === '/fixture.js' ? 'text/javascript' : 'text/html')
    response.end(request.url === '/fixture.js' ? bundle : '<!doctype html><div id="app"></div><script type="module" src="/fixture.js"></script>')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { origin: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections() }) }
}

async function open(browser, app, input) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => new URL(route.request().url()).origin === app.origin ? route.continue() : route.abort())
  await page.addInitScript(value => { window.fixtureInput = value }, input)
  await page.goto(app.origin)
  return { page, errors }
}

async function acknowledge(page) {
  await page.getByRole('checkbox', { name: 'I understand this migration requires downtime and application-level validation.' }).check()
  await page.getByRole('checkbox', { name: /I understand DUMB will preserve SQLite/ }).check()
  await page.getByRole('checkbox', { name: 'I authorize DUMB to create the three named PostgreSQL target databases; existing databases will not be reset or dropped.' }).check()
  await page.getByRole('textbox').fill('MIGRATE Chaptarr Books')
}

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  test(name + ': Chaptarr migration reviews required cache and retained SQLite before separate rehearsal and cutover', { timeout: 90000 }, async () => {
    const app = await fixture()
    let browser
    try {
      browser = await type.launch({ headless: true })
      const { page, errors } = await open(browser, app, { capabilities, preflight: preflight() })
      await page.getByText('1. Preflight', { exact: true }).waitFor()
      assert.equal(await page.getByText('Chaptarr database scope', { exact: true }).count(), 1)
      assert.equal(await page.getByText('Cache (required): 1 KiB', { exact: true }).count(), 1)
      assert.equal(await page.getByText('Cache (required): books_cache', { exact: true }).count(), 1)
      assert.equal(await page.getByText('/chaptarr/config/staging.db', { exact: true }).count(), 1)
      assert.equal(await page.getByText('Chaptarr keeps staging SQLite; cache data must not be discarded.', { exact: true }).count(), 1)
      assert.equal(await page.getByText('I understand Servarr does not support assistance for this migration.', { exact: true }).count(), 0)
      assert.equal(await page.getByRole('checkbox', { name: /cache/i }).count(), 0)
      assert.equal(await page.getByRole('radio', { name: /Cut over to PostgreSQL/ }).isDisabled(), true)
      assert.equal(await page.getByRole('button', { name: /Run rehearsal/ }).isDisabled(), true)
      assert.equal((await page.evaluate(() => window.fixtureState.starts)).length, 0)
      await acknowledge(page)
      await page.getByRole('button', { name: /Run rehearsal/ }).click()
      await page.getByText('Rehearsal passed — ready for PostgreSQL cutover', { exact: true }).waitFor()
      let starts = await page.evaluate(() => window.fixtureState.starts)
      assert.equal(starts.length, 1)
      assert.equal(starts[0].mode, 'rehearsal')
      assert.equal(starts[0].include_logs, false)
      assert.equal(starts[0].acknowledge_chaptarr_scope, true)
      assert.equal(Object.hasOwn(starts[0], 'include_cache'), false)
      assert.equal(await page.getByRole('button', { name: /Start guarded cutover/ }).isDisabled(), true)
      await page.getByRole('textbox').fill('MIGRATE Chaptarr Books')
      await page.getByRole('button', { name: /Start guarded cutover/ }).click()
      await page.getByText('Migration completed successfully — PostgreSQL cutover is complete', { exact: true }).waitFor()
      starts = await page.evaluate(() => window.fixtureState.starts)
      assert.deepEqual(starts.map(value => value.mode), ['rehearsal', 'cutover'])
      assert.ok(starts.every(value => value.confirmation === 'MIGRATE Chaptarr Books' && value.acknowledge_backup && value.acknowledge_target_reset && value.acknowledge_unsupported))
      assert.match(await page.locator('section').textContent(), /staging.db still uses local SQLite/)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })

  test(name + ': missing Chaptarr capability or required-cache contract never starts a partial migration', { timeout: 90000 }, async () => {
    const app = await fixture()
    let browser
    try {
      browser = await type.launch({ headless: true })
      for (const advertised of [false, true]) {
        for (const missing of ['supports_cache_migration', 'cache_migration_required', 'rehearsal_required', 'cache_database', 'main_database', 'log_database', 'staging_path', 'preserved_sqlite_stores']) {
          const input = preflight()
          if (missing.endsWith('_database')) delete input.postgres[missing]
          else if (missing === 'staging_path') delete input.sqlite.staging.path
          else delete input[missing]
          const { page, errors } = await open(browser, app, { capabilities: advertised ? capabilities : { postgres_migration: true }, preflight: input })
          if (!advertised) {
            await page.getByText('Database migration unavailable', { exact: true }).waitFor()
            assert.equal(await page.getByRole('button', { name: /Run rehearsal/ }).count(), 0)
            assert.equal(await page.evaluate(() => window.fixtureState.reads), 0)
          } else {
            await page.getByRole('alert').waitFor()
            await acknowledge(page)
            assert.equal(await page.getByRole('button', { name: /Run rehearsal/ }).isDisabled(), true)
          }
          assert.deepEqual(await page.evaluate(() => window.fixtureState.starts), [])
          assert.deepEqual(errors, [])
          await page.close()
        }
      }
    } finally { await browser?.close(); await app.close() }
  })

  test(name + ': legacy service migration payload omits the Chaptarr-only review acknowledgement', { timeout: 60000 }, async () => {
    const app = await fixture()
    let browser
    try {
      browser = await type.launch({ headless: true })
      const input = preflight()
      input.confirmation_text = 'MIGRATE Sonarr Books'
      delete input.supports_cache_migration
      delete input.cache_migration_required
      const { page, errors } = await open(browser, app, { serviceKey: 'sonarr', processName: 'Sonarr Books', capabilities: { postgres_migration: true, postgres_migration_service_keys: ['sonarr'] }, preflight: input })
      await page.getByText('1. Preflight', { exact: true }).waitFor()
      await page.getByRole('checkbox', { name: 'I understand Servarr does not support assistance for this migration.' }).check()
      await page.getByRole('checkbox', { name: /I understand DUMB will preserve SQLite/ }).check()
      await page.getByRole('checkbox', { name: 'I authorize DUMB to reset the named PostgreSQL target databases during import.' }).check()
      await page.getByRole('textbox').fill('MIGRATE Sonarr Books')
      await page.getByRole('button', { name: /Run rehearsal/ }).click()
      await page.waitForFunction(() => window.fixtureState.starts.length === 1)
      const payload = (await page.evaluate(() => window.fixtureState.starts))[0]
      assert.equal(Object.hasOwn(payload, 'acknowledge_chaptarr_scope'), false)
      assert.equal(payload.acknowledge_target_reset, true)
      assert.deepEqual(errors, [])
    } finally { await browser?.close(); await app.close() }
  })

  test(name + ': Chaptarr distinguishes absent and unknown cache state while keeping log migration optional', { timeout: 90000 }, async () => {
    const app = await fixture()
    let browser
    try {
      browser = await type.launch({ headless: true })
      for (const absent of [true, false]) {
        const input = preflight()
        input.sqlite.cache = { path: '/chaptarr/config/cache.db', exists: absent ? false : null, bytes: null, display_size: null }
        input.ready = absent
        const { page, errors } = await open(browser, app, { capabilities, preflight: input })
        await page.getByText('Cache (required): ' + (absent ? 'not present' : 'unknown'), { exact: true }).waitFor()
        await acknowledge(page)
        if (absent) {
          await page.getByRole('checkbox', { name: /Migrate the service log database too/ }).check()
          await page.getByRole('button', { name: /Run rehearsal/ }).click()
          await page.waitForFunction(() => window.fixtureState.starts.length === 1)
          assert.equal((await page.evaluate(() => window.fixtureState.starts))[0].include_logs, true)
        } else {
          assert.equal(await page.getByRole('button', { name: /Run rehearsal/ }).isDisabled(), true)
          assert.deepEqual(await page.evaluate(() => window.fixtureState.starts), [])
        }
        assert.deepEqual(errors, [])
        await page.close()
      }
    } finally { await browser?.close(); await app.close() }
  })
}
