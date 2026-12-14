import assert from 'node:assert/strict'
import test from 'node:test'
import { shouldPollStartupStatus, startupReadiness } from '../helper/startupStatus.js'
test('startup readiness reports actual pending reasons and elapsed time', () => {
  const view = startupReadiness({ phase: 'stabilizing', started_at: 1000, expected_services: ['API', 'Arr'], services: { API: { state: 'ready' }, Arr: { state: 'starting', reason: 'HTTP health check has not passed.' } } }, 1072000)
  assert.equal(view.elapsed, '1m 12s')
  assert.match(view.message, /1 of 2/)
  assert.deepEqual(view.pending, [{ name: 'Arr', state: 'starting', reason: 'HTTP health check has not passed.' }])
})
test('all-green stabilization is explained without inventing a deadline or pending service', () => {
  const view = startupReadiness({ phase: 'stabilizing', expected_services: ['API'], services: { API: { state: 'ready' } } })
  assert.equal(view.pending.length, 0)
  assert.match(view.message, /All|1 of 1/)
  assert.match(view.message, /confirming.*stable/)
  assert.equal(view.elapsed, '')
})

test('intentional recovery hold requires restart and never invents pending service readiness', () => {
  const view = startupReadiness({
    phase: 'recovery_required', terminal: true, started_at: 1000, completed_at: 1010,
    expected_services: ['DUMB API', 'DUMB Frontend'],
    services: { 'DUMB API': { state: 'starting', reason: 'Health probe pending.' } },
    failures: { 'Installation recovery': 'Preserve private state, complete recovery, then restart.' },
  }, 5000000)
  assert.equal(view.label, 'Installation recovery requires attention')
  assert.match(view.message, /Normal services and background workers are paused/)
  assert.match(view.message, /restart DUMB/)
  assert.doesNotMatch(view.message, /Waiting|stable|report ready/)
  assert.deepEqual(view.pending, [])
  assert.equal(view.elapsed, '10s')
  assert.equal(view.failures[0].name, 'Installation recovery')
})


test('typed prepared maintenance stays neutral without promising activation readiness or automatic restoration', () => {
  const view = startupReadiness({ phase: 'recovery_required', maintenance_kind: 'infinidysk_prepared', terminal: true, started_at: 1000, completed_at: 1010, expected_services: ['DUMB API'], services: {}, failures: {} }, 5000000)
  assert.equal(view.preparedMaintenance, true)
  assert.equal(view.label, 'InfiniDysk migration maintenance')
  assert.match(view.message, /review the prepared installation or finish the current operation/)
  assert.match(view.message, /Restart DUMB when that panel asks/)
  assert.doesNotMatch(view.message, /recovery requires|Complete installation recovery|ready for review/)
  assert.deepEqual(view.pending, []); assert.deepEqual(view.failures, [])
})

test('unknown maintenance kinds and actual startup failures never suppress recovery details', () => {
  for (const maintenance_kind of [undefined, true, 'prepared', 'infinidysk_prepared ']) {
    const view = startupReadiness({ phase: 'recovery_required', maintenance_kind })
    assert.equal(view.preparedMaintenance, false)
    assert.equal(view.label, 'Installation recovery requires attention')
  }
  const failed = startupReadiness({ phase: 'recovery_required', maintenance_kind: 'infinidysk_prepared', failures: { 'DUMB Frontend': 'The managed frontend did not start.' } })
  assert.equal(failed.preparedMaintenance, false)
  assert.equal(failed.label, 'Installation recovery requires attention')
  assert.equal(failed.failures.length, 1)
})

test('a degraded boot with every service now ready separates recovery from retained history', () => {
  const names = ['AIOStreams', 'PostgreSQL', 'Zilean', 'DUMB API', 'DUMB Frontend']
  const status = {
    phase: 'degraded', terminal: true, started_at: 1000, completed_at: 1010,
    expected_services: names,
    services: Object.fromEntries(names.map(name => [name, { state: 'ready' }])),
    failures: { AIOStreams: 'The configured service failed to start; review its startup logs before retrying.' },
  }
  const before = structuredClone(status)
  const view = startupReadiness(status)
  assert.equal(view.recoveredStartup, true)
  assert.equal(view.currentStartupError, false)
  assert.equal(view.label, 'Services recovered after startup')
  assert.match(view.message, /All 5 expected services now report ready/)
  assert.match(view.failureHeading, /history/)
  assert.equal(view.failures[0].reason, status.failures.AIOStreams)
  assert.equal(view.elapsed, '10s')
  assert.deepEqual(status, before, 'Rendering must not rewrite the retained boot result')
})

test('partial recovery and unknown orchestration failures never claim recovery', () => {
  const base = {
    phase: 'degraded', terminal: true, expected_services: ['AIOStreams'],
    services: { AIOStreams: { state: 'ready' } },
    failures: { AIOStreams: 'Earlier startup failure.' },
  }
  for (const changes of [
    { services: { AIOStreams: { state: 'starting', reason: 'Application is not ready.' } } },
    { services: {} },
    { expected_services: [] },
    { expected_services: undefined },
    { expected_services: ['AIOStreams', null] },
    { failures: { DUMB: 'Startup orchestration failed.' } },
    { failures: {} },
    { failures: ['Unrecognized legacy failure.'] },
    { terminal: false },
    { phase: 'recovery_required' },
    { phase: 'shutting_down' },
    { phase: 'unrecognized' },
  ]) {
    const view = startupReadiness({ ...base, ...changes })
    assert.equal(view.recoveredStartup, false, JSON.stringify(changes))
    assert.doesNotMatch(view.label, /recovered/i)
  }
  assert.equal(startupReadiness({ ...base, services: {} }).currentStartupError, true)
})

test('launch failure headings do not invent a readiness deadline', () => {
  const view = startupReadiness({
    phase: 'degraded', terminal: true, expected_services: ['AIOStreams'],
    services: { AIOStreams: { state: 'failed' } },
    failures: { AIOStreams: 'The configured service failed to start.' },
  })
  assert.equal(view.failureHeading, 'Startup failures:')
  assert.doesNotMatch(view.failureHeading, /deadline|timed out/i)
})

test('terminal degraded results keep polling without reopening genuine recovery or shutdown', () => {
  for (const status of [undefined, null, {}, { phase: 'stabilizing', terminal: false }, { phase: 'degraded', terminal: true }]) {
    assert.equal(shouldPollStartupStatus(status), true)
  }
  for (const phase of ['ready', 'recovery_required', 'shutting_down', 'unknown']) {
    assert.equal(shouldPollStartupStatus({ phase, terminal: true }), false)
  }
})
