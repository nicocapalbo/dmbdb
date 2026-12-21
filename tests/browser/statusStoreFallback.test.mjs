import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import { chromium } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

const entry = `
import { createApp, reactive } from 'vue'
import { createPinia } from 'pinia'
import { useStatusStore } from '~/stores/status.js'
const processes = reactive({ processesList: [] })
Object.defineProperty(processes, 'getProcessesList', { get: () => processes.processesList })
globalThis.fixtureProcesses = processes
globalThis.fixtureStatusRequests = []
globalThis.fixtureActiveRequests = 0
globalThis.fixtureMaximumActiveRequests = 0
globalThis.fixtureFetchProcessStatusDetails = async (name) => {
  globalThis.fixtureStatusRequests.push(name)
  globalThis.fixtureActiveRequests += 1
  globalThis.fixtureMaximumActiveRequests = Math.max(globalThis.fixtureMaximumActiveRequests, globalThis.fixtureActiveRequests)
  await new Promise(resolve => setTimeout(resolve, 8))
  globalThis.fixtureActiveRequests -= 1
  return { process_name: name, status: 'running', healthy: true, health_status: 'healthy' }
}
const app = createApp({ render: () => null })
app.use(createPinia())
const status = useStatusStore()
globalThis.fixturePrepareStatus = (count) => {
  processes.processesList = Array.from({ length: count }, (_, index) => ({ process_name: 'Service ' + index }))
  status.statusByName.clear()
  status.hasSnapshot = false
  status.snapshotGeneration += 1
  status.fallbackStatus = 'idle'
  status.installationPaused = false
  globalThis.fixtureStatusRequests.length = 0
  globalThis.fixtureActiveRequests = 0
  globalThis.fixtureMaximumActiveRequests = 0
}
globalThis.fixtureRefreshStatus = () => status.refreshStatusFallback()
globalThis.fixtureScheduleStatus = delay => status.scheduleStatusFallback(delay)
globalThis.fixtureApplySnapshot = (entries) => status.applyPayload({ type: 'status', processes: entries })
globalThis.fixtureStatusSnapshot = () => ({
  calls: [...globalThis.fixtureStatusRequests],
  maximumActiveRequests: globalThis.fixtureMaximumActiveRequests,
  hasSnapshot: status.hasSnapshot,
  generation: status.snapshotGeneration,
  fallbackStatus: status.fallbackStatus,
  statuses: Array.from(status.statusByName.entries()).map(([name, value]) => [name, value.status]),
})
app.mount('#app')
addEventListener('pagehide', () => app.unmount(), { once: true })
`

const bundle = await buildVueComponentHarness(entry, {
  defines: { 'import.meta.client': 'true' },
  modules: {
    '~/stores/processes.js': 'export const useProcessesStore=()=>globalThis.fixtureProcesses',
    '~/services/process.js': 'export const processRepository=()=>({fetchProcessStatusDetails:(name,options)=>globalThis.fixtureFetchProcessStatusDetails(name,options)})',
    '@/services/auth': 'export const refreshTokenForWebSocket=async()=>true',
  },
})

const server = http.createServer((request, response) => {
  const path = new URL(request.url, 'http://fixture.invalid').pathname
  if (path === '/fixture.js') {
    response.setHeader('content-type', 'text/javascript')
    response.end(bundle)
    return
  }
  if (path === '/') {
    response.setHeader('content-type', 'text/html')
    response.end('<!doctype html><div id="app"></div><script type="module" src="/fixture.js"></script>')
    return
  }
  response.statusCode = 404
  response.end()
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')

test('shared status fallback is deduplicated and caps concurrent requests', { timeout: 30000 }, async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:' + server.address().port)
    await page.evaluate(() => fixturePrepareStatus(14))
    const [first, second] = await page.evaluate(() => Promise.all([
      fixtureRefreshStatus(),
      fixtureRefreshStatus(),
    ]))
    const snapshot = await page.evaluate(() => fixtureStatusSnapshot())
    assert.equal(snapshot.calls.length, 14, 'Concurrent triggers should share one request per service')
    assert.equal(new Set(snapshot.calls).size, 14, 'Service names should be deduplicated')
    assert.equal(snapshot.maximumActiveRequests, 6, 'The coordinator should run up to six requests in parallel')
    assert.equal(first.successes, 14)
    assert.equal(second.successes, 14)
    assert.equal(snapshot.fallbackStatus, 'complete')
    assert.equal(snapshot.statuses.length, 14)
    assert.ok(snapshot.statuses.every(([, status]) => status === 'running'))
  } finally {
    await browser.close()
  }
})

test('a valid WebSocket snapshot cancels a pending fallback timer', { timeout: 30000 }, async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:' + server.address().port)
    await page.evaluate(() => {
      fixturePrepareStatus(2)
      fixtureScheduleStatus(50)
      fixtureApplySnapshot([
        { process_name: 'Service 0', status: 'running', healthy: true },
        { process_name: 'Service 1', status: 'stopped', healthy: false },
      ])
    })
    await page.waitForTimeout(100)
    const snapshot = await page.evaluate(() => fixtureStatusSnapshot())
    assert.deepEqual(snapshot.calls, [])
    assert.equal(snapshot.hasSnapshot, true)
    assert.equal(snapshot.fallbackStatus, 'live')
    assert.deepEqual(snapshot.statuses, [['Service 0', 'running'], ['Service 1', 'stopped']])
  } finally {
    await browser.close()
  }
})

test('late fallback replies cannot overwrite a newer live snapshot', { timeout: 30000 }, async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:' + server.address().port)
    await page.evaluate(() => {
      fixturePrepareStatus(8)
      globalThis.fixtureResolvers = new Map()
      globalThis.fixtureFetchProcessStatusDetails = name => {
        globalThis.fixtureActiveRequests += 1
        globalThis.fixtureMaximumActiveRequests = Math.max(globalThis.fixtureMaximumActiveRequests, globalThis.fixtureActiveRequests)
        return new Promise(resolve => fixtureResolvers.set(name, response => {
          globalThis.fixtureActiveRequests -= 1
          resolve(response)
        }))
      }
    })
    const pending = page.evaluate(() => fixtureRefreshStatus())
    await page.waitForFunction(() => fixtureResolvers.size === 6)
    const before = await page.evaluate(() => fixtureStatusSnapshot().generation)
    await page.evaluate(() => fixtureApplySnapshot(fixtureProcesses.processesList.map(service => ({
      process_name: service.process_name,
      status: 'running',
      healthy: true,
    }))))
    await page.evaluate(() => {
      for (const [name, resolve] of fixtureResolvers) resolve({ process_name: name, status: 'stopped', healthy: false })
    })
    await pending
    const snapshot = await page.evaluate(() => fixtureStatusSnapshot())
    assert.equal(snapshot.hasSnapshot, true)
    assert.equal(snapshot.generation, before + 1)
    assert.equal(snapshot.fallbackStatus, 'live')
    assert.ok(snapshot.statuses.every(([, status]) => status === 'running'))
  } finally {
    await browser.close()
  }
})

test.after(async () => {
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
})
