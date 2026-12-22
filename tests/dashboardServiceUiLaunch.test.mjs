import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import { compileScript, parse } from 'vue/compiler-sfc'
import { serviceUiMetadataSupported } from '../helper/serviceUiLaunch.js'

const source = fs.readFileSync(new URL('../pages/index.vue', import.meta.url), 'utf8')
const { descriptor } = parse(source)
const script = compileScript(descriptor, { id: 'dashboard-service-ui-launch' })
const names = new Set(['loadDashboardServiceUi', 'initializeDashboardUpdates', 'onTileDragStart'])
const producers = script.scriptSetupAst.filter(statement => statement.type === 'VariableDeclaration'
  && statement.declarations.some(declaration => names.has(declaration.id.name)))
assert.equal(producers.length, names.size)
const code = producers.map(statement => descriptor.scriptSetup.content.slice(statement.start, statement.end)).join('\n')

const dashboard = (capabilities, { fail = false, readCapabilities = async () => capabilities, readMetadata = null } = {}) => {
  const calls = { metadata: [], updates: 0 }
  const serviceUiMetadata = { value: { enabled: true, services: ['stale'] } }
  const authContext = { value: 'first' }
  const context = {
    dashboardAuthContext: () => authContext.value, dashboardPageActive: true,
    backendCapabilities: { value: null }, serviceUiMetadata, serviceUiMetadataSupported,
    processService: { getCapabilities: readCapabilities },
    configService: { getServiceUiStatus: async options => {
      calls.metadata.push(options)
      if (fail) throw new Error('Unavailable metadata')
      if (readMetadata) return readMetadata()
      return { enabled: true, services: [{ name: 'sonarr_main' }, { name: 'sonarr_kids' }] }
    } },
    dashboardUpdatesSupported: { value: true },
    refreshDashboardUpdateInventory: async () => { calls.updates++ },
    persistInFlight: { value: false },
    isReordering: { value: false }, draggedServiceName: { value: '' },
    console: { warn() {} },
  }
  const functions = vm.runInNewContext(code + '\n;({ initializeDashboardUpdates, onTileDragStart })', context)
  return { calls, context, authContext, serviceUiMetadata, ...functions }
}

test('dashboard performs one proven read-only bulk metadata read for all cards', async () => {
  const state = dashboard({ infinidysk_v2_embedded_ui_adapter: true, infinidysk_v2_embedded_ui_protocol: 1 })
  await state.initializeDashboardUpdates()
  assert.equal(state.calls.metadata.length, 1)
  assert.equal(state.calls.metadata[0].metadataOnly, true)
  assert.equal(state.serviceUiMetadata.value.services.length, 2)
  assert.equal(state.calls.updates, 1)
})

test('old or unknown backends do not trigger a legacy route-generating metadata request', async () => {
  for (const capabilities of [undefined, {}, { infinidysk_v2_embedded_ui_adapter: true }, { infinidysk_v2_embedded_ui_adapter: 'true', infinidysk_v2_embedded_ui_protocol: 1 }]) {
    const state = dashboard(capabilities)
    await state.initializeDashboardUpdates()
    assert.equal(state.calls.metadata.length, 0)
    assert.equal(state.serviceUiMetadata.value, null)
    assert.equal(state.calls.updates, 1)
  }
})

test('unavailable metadata removes stale launch links without blocking dashboard updates', async () => {
  const state = dashboard({ infinidysk_v2_embedded_ui_adapter: true, infinidysk_v2_embedded_ui_protocol: 1 }, { fail: true })
  await state.initializeDashboardUpdates()
  assert.equal(state.calls.metadata.length, 1)
  assert.equal(state.serviceUiMetadata.value, null)
  assert.equal(state.calls.updates, 1)
})

test('a capability response from a previous account cannot start metadata reads', async () => {
  let resolve
  const state = dashboard(null, { readCapabilities: () => new Promise(done => { resolve = done }) })
  const pending = state.initializeDashboardUpdates()
  state.authContext.value = 'second'
  resolve({ infinidysk_v2_embedded_ui_adapter: true, infinidysk_v2_embedded_ui_protocol: 1 })
  await pending
  assert.equal(state.calls.metadata.length, 0)
  assert.equal(state.calls.updates, 0)
  assert.equal(state.context.backendCapabilities.value, null)
})

test('late metadata from a previous account cannot overwrite the new account links', async () => {
  let resolve
  let started
  const reading = new Promise(done => { started = done })
  let reads = 0
  const state = dashboard({ infinidysk_v2_embedded_ui_adapter: true, infinidysk_v2_embedded_ui_protocol: 1 }, {
    readMetadata: () => ++reads === 1 ? new Promise(done => { resolve = done; started() }) : { services: ['second-account'] },
  })
  const first = state.initializeDashboardUpdates()
  await reading
  assert.equal(state.calls.metadata.length, 1)
  state.authContext.value = 'second'
  await state.initializeDashboardUpdates()
  resolve({ services: ['first-account'] })
  await first
  assert.deepEqual(state.serviceUiMetadata.value.services, ['second-account'])
  assert.equal(state.calls.metadata.length, 2)
})

test('dragging a launch control never enters dashboard tile-reordering state', () => {
  const state = dashboard({})
  let prevented = 0
  let transfer = 0
  state.onTileDragStart({ process_name: 'Sonarr Kids' }, {
    cancelable: true,
    target: { closest: selector => selector === '[data-service-launch]' },
    preventDefault() { prevented++ },
    dataTransfer: { setData() { transfer++ } },
  })
  assert.equal(prevented, 1)
  assert.equal(transfer, 0)
  assert.equal(state.context.isReordering.value, false)
  assert.equal(state.context.draggedServiceName.value, '')
})

test('config repository metadata-only requests cannot invoke route generation or config writes', async () => {
  const repositorySource = fs.readFileSync(new URL('../services/config.js', import.meta.url), 'utf8')
  const calls = []
  const normalizedRepositorySource = repositorySource.replace(/\r\n/g, '\n')
  const repository = vm.runInNewContext(normalizedRepositorySource.replace(/^import .*;\n/gm, '').replace('export const configRepository', 'const configRepository') + '\nconfigRepository()', {
    axios: { get: async (...args) => { calls.push(args); return { data: {} } } },
  })
  await repository.getServiceUiStatus({ metadataOnly: true })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], '/api/config/service-ui')
  assert.equal(calls[0][1].params.metadata_only, true)
  assert.equal(calls[0][1].timeout, 15000)
  await repository.getServiceUiStatus()
  assert.equal(calls[1].length, 1, 'Existing service-page calls retain their original contract')
})
