import assert from 'node:assert/strict'
import test from 'node:test'
import { shouldPollStartupStatus, startupReadiness, startupCanRecheck, startupHistorySubject, startupProofFresh, shouldShowStartupBanner } from '../helper/startupStatus.js'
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

const controls = { startup_readiness_recheck: true, startup_readiness_recheck_protocol: 1 }
const verified = () => ({ phase: 'degraded', terminal: true, startup_id: 'a'.repeat(64), startup_history_subject: 'b'.repeat(64), startup_history_dismissible: true,
  expected_services: ['API'], services: { API: { state: 'ready' } }, failures: { API: 'Earlier failure.' }, current_readiness: { protocol: 1, state: 'ready', fresh: true, checked_at: Date.now() / 1000 }, recheck: { state: 'idle' } })
test('only fresh verified recovery with exact bounded run and history identities can be dismissed', () => {
  assert.equal(startupHistorySubject(verified()), 'b'.repeat(64))
  for (const changes of [{ startup_id: null }, { startup_history_subject: 'bad' }, { startup_history_dismissible: false }, { phase: 'recovery_required' }, { terminal: false },
    { services: {} }, { recheck: { state: 'error' } }, { current_readiness: null }, { current_readiness: { protocol: 2, state: 'ready', fresh: true } },
    { current_readiness: { protocol: 1, state: 'ready', fresh: false } }, { current_readiness: { protocol: 1, state: 'unknown', fresh: true } }]) {
    assert.equal(startupHistorySubject({ ...verified(), ...changes }), '', JSON.stringify(changes))
  }
})
test('manual readiness checks require the supported protocol, a run identity and a finished normal startup', () => {
  assert.equal(startupCanRecheck(verified(), controls), true)
  for (const capability of [null, {}, { startup_readiness_recheck: true }, { ...controls, startup_readiness_recheck_protocol: 2 }]) assert.equal(startupCanRecheck(verified(), capability), false)
  for (const changes of [{ startup_id: 'bad' }, { phase: 'recovery_required' }, { phase: 'shutting_down' }, { terminal: false }]) assert.equal(startupCanRecheck({ ...verified(), ...changes }, controls), false)
  assert.equal(shouldPollStartupStatus({ phase: 'ready', terminal: true, recheck: { state: 'running' } }), true)
})
test('a stale or current degraded readiness observation cannot be presented as recovered from green historical tiles', () => {
  for (const current_readiness of [{ protocol: 1, fresh: false, state: 'ready' }, { protocol: 1, fresh: true, state: 'degraded' }]) {
    const view = startupReadiness({ ...verified(), current_readiness })
    assert.equal(view.recoveredStartup, false)
    assert.equal(view.currentStartupError, true)
    assert.equal(startupReadiness({ ...verified(), phase: 'ready', current_readiness }).currentStartupError, true)
  }
})

test('new ready observations keep polling and readiness proof expires locally at bounded clock skew', () => {
  const status = verified(), now = 1000000
  status.current_readiness.checked_at = 1000
  assert.equal(shouldPollStartupStatus({ ...status, phase: 'ready' }), true)
  assert.equal(shouldPollStartupStatus({ phase: 'ready', terminal: true }), false)
  for (const offset of [-1001, 30001]) {
    assert.equal(startupProofFresh(status, now + offset), false)
    assert.equal(startupHistorySubject(status, now + offset), '')
    assert.equal(startupReadiness(status, now + offset).currentStartupError, true)
  }
  for (const offset of [-1000, 0, 30000]) assert.equal(startupProofFresh(status, now + offset), true)
  for (const checked_at of [null, undefined, '1000', NaN, Infinity, -1]) {
    assert.equal(startupProofFresh({ ...status, current_readiness: { ...status.current_readiness, checked_at } }, now), false)
  }
  assert.equal(startupReadiness({ ...status, phase: 'ready', current_readiness: null }, now).currentStartupError, true)
})

test('a clean successful startup clears its notice without losing independent readiness polling', () => {
  const status = { ...verified(), phase: 'ready', failures: {}, startup_history_dismissible: false }
  assert.equal(shouldShowStartupBanner(status), false)
  assert.equal(shouldShowStartupBanner({ ...status, recheck: { state: 'complete', error: null } }), false)
  assert.equal(shouldShowStartupBanner({ phase: 'ready', terminal: true, services: {} }), false, 'Older ready snapshots also stay clear')
  assert.equal(shouldPollStartupStatus(status), true, 'Hiding presentation must not stop current readiness monitoring')
  assert.equal(shouldShowStartupBanner({ ...status, phase: 'stabilizing', terminal: false }), true)
})
test('dismissal fully hides only verified recovered history; active or uncertain states always reappear', () => {
  const status = verified()
  assert.equal(shouldShowStartupBanner(status), true)
  assert.equal(shouldShowStartupBanner(status, { historyHidden: true }), false)
  for (const options of [{ error: 'Read failed.' }, { preferenceError: 'Save was not confirmed.' }, { rechecking: true }]) {
    assert.equal(shouldShowStartupBanner(status, { historyHidden: true, ...options }), true)
  }
  for (const changes of [
    { phase: 'recovery_required' }, { phase: 'stabilizing', terminal: false }, { services: {} },
    { recheck: { state: 'running' } }, { recheck: { state: 'error' } },
    { current_readiness: { protocol: 1, state: 'degraded', fresh: true, checked_at: Date.now() / 1000 } },
    { current_readiness: { protocol: 1, state: 'ready', fresh: true, checked_at: Date.now() / 1000 - 31 } },
  ]) assert.equal(shouldShowStartupBanner({ ...status, ...changes }, { historyHidden: true }), true, JSON.stringify(changes))
})
