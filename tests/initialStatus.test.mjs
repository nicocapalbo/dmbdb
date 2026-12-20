import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { queueInitialStatus } from '../helper/initialStatus.js'

test('initial checks are bounded and re-evaluate live status as slots open', async () => {
  const started = []
  const hold = Promise.withResolvers()
  const live = new Set()
  for (let i = 0; i < 10; i++) {
    queueInitialStatus(async () => {
      if (live.has(i)) return
      started.push(i)
      await hold.promise
    })
  }
  await setImmediate()
  assert.deepEqual(started, [0, 1, 2, 3])
  live.add(5)
  hold.resolve()
  await setImmediate()
  assert.deepEqual(started, [0, 1, 2, 3, 4, 6, 7, 8, 9])
})
