import assert from 'node:assert/strict'
import test from 'node:test'

import { createCapabilitiesRepository } from '../services/capabilities.js'
import { processRepository } from '../services/process.js'

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

test('coalesces concurrent capability endpoint requests', async () => {
  const response = deferred()
  const calls = []
  const repository = createCapabilitiesRepository({
    get: (url, options) => {
      calls.push({ url, options })
      return response.promise
    },
  })

  const firstCall = repository.getCapabilities(15000)
  const secondCall = repository.getCapabilities(15000)
  await Promise.resolve()

  assert.deepEqual(calls, [{
    url: '/api/process/capabilities',
    options: { timeout: 15000 },
  }])
  response.resolve({ data: { authelia_integration: true } })
  assert.deepEqual(await Promise.all([firstCall, secondCall]), [
    { authelia_integration: true },
    { authelia_integration: true },
  ])
})

test('retries capability endpoint requests after a failure', async () => {
  let calls = 0
  const repository = createCapabilitiesRepository({
    get: () => {
      calls += 1
      return calls === 1
        ? Promise.reject(new Error('temporary failure'))
        : Promise.resolve({ data: { recovered: true } })
    },
  })

  await assert.rejects(repository.getCapabilities(15000), /temporary failure/)
  assert.deepEqual(await repository.getCapabilities(15000), { recovered: true })
  assert.equal(calls, 2)
})

test('does not share capability requests with different timeouts', async () => {
  const first = deferred()
  const second = deferred()
  const calls = []
  const repository = createCapabilitiesRepository({
    get: (url, options) => {
      calls.push(options.timeout)
      return options.timeout === 1000 ? first.promise : second.promise
    },
  })

  const firstCall = repository.getCapabilities(1000)
  const secondCall = repository.getCapabilities(5000)
  await Promise.resolve()
  assert.deepEqual(calls, [1000, 5000])
  first.resolve({ data: { timeout: 1000 } })
  second.resolve({ data: { timeout: 5000 } })
  assert.deepEqual(await Promise.all([firstCall, secondCall]), [
    { timeout: 1000 },
    { timeout: 5000 },
  ])
})

test('preserves the original no-timeout capability request shape', async () => {
  const calls = []
  const repository = createCapabilitiesRepository({
    get: (...args) => {
      calls.push(args)
      return Promise.resolve({ data: { supported: true } })
    },
  })

  assert.deepEqual(await repository.getCapabilities(), { supported: true })
  assert.deepEqual(calls, [['/api/process/capabilities']])
})

test('processService coalesces concurrent capability requests and retries after failure', async () => {
  const response = deferred()
  let calls = 0
  const capabilityRepository = createCapabilitiesRepository({
    get: (url, options) => {
      calls += 1
      assert.equal(url, '/api/process/capabilities')
      assert.deepEqual(options, { timeout: 15000 })
      return calls === 1
        ? response.promise
        : Promise.resolve({ data: { recovered: true } })
    },
  })
  const processService = processRepository({ capabilities: capabilityRepository })

  const firstCall = processService.getCapabilities()
  const secondCall = processService.getCapabilities()
  await Promise.resolve()
  assert.equal(calls, 1)
  response.resolve({ data: { shared: true } })
  assert.deepEqual(await Promise.all([firstCall, secondCall]), [
    { shared: true },
    { shared: true },
  ])
  assert.deepEqual(await processService.getCapabilities(), { recovered: true })
  assert.equal(calls, 2)
})

test('coalesces thirteen concurrent processService consumers to one request', async () => {
  const response = deferred()
  let calls = 0
  const capabilityRepository = createCapabilitiesRepository({
    get: () => {
      calls += 1
      return response.promise
    },
  })
  const processService = processRepository({ capabilities: capabilityRepository })

  const requests = Array.from({ length: 13 }, () => processService.getCapabilities())
  await Promise.resolve()
  assert.equal(calls, 1)
  response.resolve({ data: { shared: true } })
  assert.equal((await Promise.all(requests)).length, 13)
})
