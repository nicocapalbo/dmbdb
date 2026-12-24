import assert from 'node:assert/strict'
import test from 'node:test'

import { createSingleFlightRequest } from '../helper/singleFlightRequest.js'

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

test('shares an in-flight request and makes a fresh request after it settles', async () => {
  const first = deferred()
  let calls = 0
  const load = createSingleFlightRequest(() => {
    calls += 1
    return calls === 1 ? first.promise : Promise.resolve('fresh')
  })

  const firstCall = load()
  const secondCall = load()
  await Promise.resolve()

  assert.equal(calls, 1)
  first.resolve('shared')
  assert.deepEqual(await Promise.all([firstCall, secondCall]), ['shared', 'shared'])
  assert.equal(await load(), 'fresh')
  assert.equal(calls, 2)
})

test('clears a rejected request so a later call can retry', async () => {
  let calls = 0
  const load = createSingleFlightRequest(() => {
    calls += 1
    if (calls === 1) return Promise.reject(new Error('temporary failure'))
    return Promise.resolve('recovered')
  })

  await assert.rejects(load(), /temporary failure/)
  assert.equal(await load(), 'recovered')
  assert.equal(calls, 2)
})

test('keeps requests with different arguments independent', async () => {
  const first = deferred()
  const second = deferred()
  const load = createSingleFlightRequest((timeout) => (
    timeout === 1000 ? first.promise : second.promise
  ))

  const firstCall = load(1000)
  const secondCall = load(5000)
  await Promise.resolve()

  first.resolve('short timeout')
  second.resolve('long timeout')
  assert.deepEqual(await Promise.all([firstCall, secondCall]), [
    'short timeout',
    'long timeout',
  ])
})
