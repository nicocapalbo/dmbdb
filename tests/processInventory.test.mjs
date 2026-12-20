import test from 'node:test'
import assert from 'node:assert/strict'
import { loadProcessInventory } from '../helper/processInventory.js'

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

const createState = (overrides = {}) => ({
  processesList: [],
  processesLoading: false,
  processesLoaded: false,
  processesLoadError: false,
  processesLoadRequestId: 0,
  ...overrides,
})

test('a late inventory response cannot overwrite a newer response', async () => {
  const state = createState()
  const older = deferred()
  const newer = deferred()

  const olderRequest = loadProcessInventory({ state, fetchProcesses: () => older.promise })
  const newerRequest = loadProcessInventory({ state, fetchProcesses: () => newer.promise })
  const latestInventory = [{ process_name: 'Latest service' }]

  newer.resolve(latestInventory)
  await newerRequest
  assert.equal(state.processesLoading, false)
  assert.equal(state.processesLoadError, false)

  older.resolve([{ process_name: 'Stale service' }])
  await olderRequest

  assert.equal(state.processesList, latestInventory)
  assert.equal(state.processesLoaded, true)
})

test('a stale failure cannot mark a recovered inventory as failed', async () => {
  const state = createState({
    processesList: [{ process_name: 'Previous service' }],
    processesLoaded: true,
  })
  const older = deferred()
  const newer = deferred()

  const olderRequest = loadProcessInventory({ state, fetchProcesses: () => older.promise })
  const newerRequest = loadProcessInventory({ state, fetchProcesses: () => newer.promise })
  newer.resolve([{ process_name: 'Recovered service' }])
  await newerRequest
  older.reject(new Error('stale request failed'))
  await assert.rejects(olderRequest, /stale request failed/)

  assert.equal(state.processesLoadError, false)
  assert.equal(state.processesLoading, false)
  assert.deepEqual(state.processesList, [{ process_name: 'Recovered service' }])
})

test('a latest-request failure preserves the last inventory and exposes retry state', async () => {
  const previousInventory = [{ process_name: 'Previous service' }]
  const state = createState({
    processesList: previousInventory,
    processesLoaded: true,
  })

  await assert.rejects(
    loadProcessInventory({
      state,
      fetchProcesses: async () => { throw new Error('network unavailable') },
    }),
    /network unavailable/,
  )

  assert.equal(state.processesLoadError, true)
  assert.equal(state.processesLoading, false)
  assert.equal(state.processesList, previousInventory)
})
