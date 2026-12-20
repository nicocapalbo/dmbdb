import assert from 'node:assert/strict'
import test from 'node:test'
import { summarizeServices, feedLabel } from '../helper/stackStatus.js'

test('health counts are subsets of running, not inferred for stopped or unknown services', () => {
  assert.deepEqual(summarizeServices([
    { status: 'running', healthy: false }, { status: 'running', health_status: 'degraded' },
    { status: 'stopped', healthy: false }, {}, { status: 'unknown' },
  ]), { running: 2, stopped: 1, degraded: 1, unhealthy: 1, unknown: 2 })
})
test('an open socket without new samples is not live', () => {
  const state = { now: 25000, lastSnapshot: 2000, lastPoll: 0, status: 'connected' }
  assert.match(feedLabel(state), /^Stale/)
  assert.match(feedLabel({ ...state, lastPoll: 23000 }), /^API fallback/)
  assert.match(feedLabel({ ...state, lastSnapshot: 24000 }), /^Live/)
  assert.match(feedLabel({ ...state, installationPaused: true }), /^Paused/)
})

import { exclusiveAction } from '../helper/serviceActionGuard.js'

test('same-service requests conflict across actions, different services proceed and failures release', async () => {
  const held = Promise.withResolvers()
  const starting = exclusiveAction('Plex', () => held.promise)
  await assert.rejects(exclusiveAction(' plex ', () => assert.fail('duplicate')), { code: 'ACTION_BUSY' })
  assert.equal(await exclusiveAction('Sonarr', () => 'independent'), 'independent')
  held.reject(new Error('Failed'))
  await assert.rejects(starting, /Failed/)
  assert.equal(await exclusiveAction('Plex', () => 'retried'), 'retried')
})
