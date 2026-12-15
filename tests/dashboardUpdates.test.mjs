import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createDashboardUpdateRows,
  dashboardProtectionSummary,
  dashboardUpdateIdentity,
  runProtectedDashboardUpdate,
  dashboardInstallableNames,
  formatDashboardUpdateTiming,
  formatDashboardUpdateStatus,
  formatUpdateTiming,
  formatUpdateDuration,
  installCacheLimitGibFromStatus,
  isDumbFrontendProcess,
  isUpdateTransportInterruption,
  mergeDashboardUpdateResult,
  mergeServiceUpdateOperation,
  normalizeInstallCacheLimitGib,
  orderDashboardInstallNames,
  reconcileDashboardUpdateRows,
  mergeUpdateTiming,
  serviceUpdateOperationBusy,
  serviceUpdateOperationFor,
  waitForFrontendUpdateResult,
} from '../helper/dashboardUpdates.js'

test('frontend self-update detection accepts process and config-key aliases', () => {
  assert.equal(isDumbFrontendProcess('DUMB Frontend'), true)
  assert.equal(isDumbFrontendProcess('custom label', 'dumb_frontend'), true)
  assert.equal(isDumbFrontendProcess('Radarr', 'radarr'), false)
  assert.equal(isUpdateTransportInterruption(new Error('network error')), true)
  assert.equal(isUpdateTransportInterruption({ response: { status: 502 } }), true)
  assert.equal(isUpdateTransportInterruption({ response: { status: 500 } }), false)
})

test('frontend update recovery waits through restart and in-progress states', async () => {
  let call = 0
  const status = await waitForFrontendUpdateResult(
    async () => {
      call += 1
      if (call === 1) throw new Error('proxy restarting')
      if (call === 2) return { update_status: { status: 'installing' } }
      return { update_status: { status: 'updated', message: 'ready' } }
    },
    { attempts: 3, intervalMs: 0, sleep: async () => {} },
  )

  assert.equal(call, 3)
  assert.deepEqual(status, { status: 'updated', message: 'ready' })
})

test('frontend update recovery reports an unconfirmed restart without calling it failed', async () => {
  await assert.rejects(
    waitForFrontendUpdateResult(
      async () => ({ update_status: { status: 'installing' } }),
      { attempts: 2, intervalMs: 0, sleep: async () => {} },
    ),
    (error) => {
      assert.equal(error.code, 'FRONTEND_UPDATE_CONFIRMATION_TIMEOUT')
      assert.match(error.message, /could not be confirmed yet/i)
      return true
    },
  )
})

test('update timing formats total install time and observed downtime', () => {
  assert.equal(formatUpdateDuration(0.4), '<1s')
  assert.equal(formatUpdateDuration(97.4), '1m 37s')
  assert.equal(
    formatDashboardUpdateTiming({
      install_duration_seconds: 97.4,
      downtime_seconds: 21.6,
      downtime_status: 'completed',
    }),
    'Install 1m 37s · Downtime 22s',
  )
  assert.equal(
    formatDashboardUpdateTiming({
      install_duration_seconds: 130,
      downtime_seconds: 45,
      downtime_status: 'ongoing',
    }),
    'Install 2m 10s · Downtime at least 45s · readiness not confirmed',
  )
  assert.equal(
    formatDashboardUpdateTiming({
      install_duration_seconds: 12,
      downtime_seconds: 0,
      downtime_status: 'not_observed',
    }),
    'Install 12s · Downtime not observed',
  )
  assert.equal(
    formatUpdateTiming({
      install_duration_seconds: 97.4,
      downtime_seconds: 21.6,
      downtime_status: 'completed',
    }),
    'Install 1m 37s · Downtime 22s',
  )
})

test('per-service recheck retains timing from the completed install response', () => {
  assert.deepEqual(
    mergeUpdateTiming(
      {
        status: 'no_update',
        current_version: 'v0.10.0-rc.3-cf468605',
        available_version: 'v0.10.0-rc.3',
      },
      {
        status: 'updated',
        install_duration_seconds: 97.4,
        downtime_seconds: 21.6,
        downtime_status: 'completed',
        timing_completed_at: '2026-08-05T12:34:56+00:00',
      },
    ),
    {
      status: 'no_update',
      current_version: 'v0.10.0-rc.3-cf468605',
      available_version: 'v0.10.0-rc.3',
      install_duration_seconds: 97.4,
      downtime_seconds: 21.6,
      downtime_status: 'completed',
      timing_completed_at: '2026-08-05T12:34:56+00:00',
    },
  )
})

test('install cache limit helpers preserve valid GiB values and reject unsafe input', () => {
  assert.equal(installCacheLimitGibFromStatus({ max_size_bytes: 25 * (1024 ** 3) }), 25)
  assert.equal(installCacheLimitGibFromStatus({}, 12), 12)
  assert.equal(normalizeInstallCacheLimitGib('48.5'), 48.5)
  assert.equal(normalizeInstallCacheLimitGib(0), null)
  assert.equal(normalizeInstallCacheLimitGib(1025), null)
})

test('dashboard inventory includes only enabled update-capable services', () => {
  const rows = createDashboardUpdateRows([
    {
      process_name: 'Radarr',
      config_key: 'radarr',
      config: { enabled: true },
      supports_manual_update: true,
    },
    {
      process_name: 'Disabled Sonarr',
      config: { enabled: false },
      supports_manual_update: true,
    },
    {
      process_name: 'PostgreSQL',
      config: { enabled: true },
      supports_manual_update: false,
    },
  ])

  assert.deepEqual(rows.map((row) => row.process_name), ['Radarr'])
  assert.equal(formatDashboardUpdateStatus(rows[0]), 'Not checked')
})

test('bulk selection excludes blocked source targets', () => {
  let rows = createDashboardUpdateRows([
    {
      process_name: 'Radarr',
      config: { enabled: true },
      supports_manual_update: true,
    },
    {
      process_name: 'InfiniDysk',
      config: { enabled: true },
      supports_manual_update: true,
    },
  ])
  rows = mergeDashboardUpdateResult(rows, 'Radarr', { status: 'update_available' })
  rows = mergeDashboardUpdateResult(rows, 'InfiniDysk', { status: 'blocked', reason: 'commit' })

  assert.deepEqual(dashboardInstallableNames(rows), ['Radarr'])
  assert.equal(formatDashboardUpdateStatus(rows[1]), 'Review source')
})

test('cached scheduled check-only results populate the pending update count', () => {
  const rows = createDashboardUpdateRows([
    {
      process_name: 'Radarr',
      config: {
        enabled: true,
        auto_update: true,
        auto_update_mode: 'check_only',
      },
      supports_manual_update: true,
      update_status: {
        status: 'update_available',
        current_version: '1.0.0',
        available_version: '1.1.0',
      },
    },
  ])

  assert.deepEqual(dashboardInstallableNames(rows), ['Radarr'])
  assert.equal(formatDashboardUpdateStatus(rows[0]), 'Update available')
})

test('bulk install order updates the frontend and API last', () => {
  const rows = [
    { process_name: 'DUMB API', config_key: 'dumb' },
    { process_name: 'DUMB Frontend', config_key: 'dumb_frontend' },
    { process_name: 'Radarr', config_key: 'radarr' },
  ]

  assert.deepEqual(
    orderDashboardInstallNames(rows.map((row) => row.process_name), rows),
    ['Radarr', 'DUMB Frontend', 'DUMB API'],
  )
})

test('deferred protected updates get an operator-facing status', () => {
  assert.equal(formatDashboardUpdateStatus({
    operation: 'deferred',
    update_status: { status: 'protection_required' },
  }), 'Protected · deferred')
})

test('inventory refresh preserves an in-flight install when the panel reopens', () => {
  const services = [{
    process_name: 'Pulsarr',
    config: { enabled: true },
    supports_manual_update: true,
    update_status: { status: 'scheduled' },
  }]
  const currentRows = mergeDashboardUpdateResult(
    createDashboardUpdateRows(services),
    'Pulsarr',
    { status: 'update_available', available_version: '0.17.4' },
    'installing',
  )

  const rows = reconcileDashboardUpdateRows(services, currentRows, true)

  assert.equal(rows[0].operation, 'installing')
  assert.equal(rows[0].update_status.status, 'update_available')
  assert.equal(formatDashboardUpdateStatus(rows[0]), 'Installing')
})

test('inventory refresh clears completed modal-local operations when idle', () => {
  const services = [{
    process_name: 'Pulsarr',
    config: { enabled: true },
    supports_manual_update: true,
    update_status: { status: 'updated' },
  }]
  const currentRows = mergeDashboardUpdateResult(
    createDashboardUpdateRows(services),
    'Pulsarr',
    { status: 'update_available' },
    'installing',
  )

  const rows = reconcileDashboardUpdateRows(services, currentRows, false)

  assert.equal(rows[0].operation, 'idle')
  assert.equal(rows[0].update_status.status, 'updated')
})

test('per-service update progress survives modal and service-page remounts', () => {
  const operations = mergeServiceUpdateOperation({}, 'InfiniDysk', {
    operation: 'installing',
    progress: 'Installing update for InfiniDysk...',
    update_status: { status: 'update_available', available_version: 'v0.10.0-rc.4' },
    started_at: 1785924000000,
  })

  const reattached = serviceUpdateOperationFor(operations, 'InfiniDysk')
  assert.equal(serviceUpdateOperationBusy(reattached), true)
  assert.equal(reattached.operation, 'installing')
  assert.equal(reattached.progress, 'Installing update for InfiniDysk...')
  assert.equal(reattached.update_status.available_version, 'v0.10.0-rc.4')
})

test('per-service update completion remains isolated by process name', () => {
  let operations = mergeServiceUpdateOperation({}, 'InfiniDysk', {
    operation: 'installing',
  })
  operations = mergeServiceUpdateOperation(operations, 'Pulsarr', {
    operation: 'checking',
  })
  operations = mergeServiceUpdateOperation(operations, 'InfiniDysk', {
    operation: 'idle',
    progress: '',
    update_status: {
      status: 'no_update',
      current_version: 'v0.10.0-rc.4-a1b2c3d4',
      install_duration_seconds: 42,
    },
    completed_at: 1785924042000,
  })

  assert.equal(serviceUpdateOperationBusy(serviceUpdateOperationFor(operations, 'InfiniDysk')), false)
  assert.equal(serviceUpdateOperationFor(operations, 'InfiniDysk').update_status.install_duration_seconds, 42)
  assert.equal(serviceUpdateOperationFor(operations, 'Pulsarr').operation, 'checking')
})

const protection = (name = 'Provider A', state = 'idle') => ({
  process_name: name, action: 'update', protected: true, blocked: state !== 'idle',
  media_servers: [{ key: 'plex', process_name: 'Plex Main', running: true, activity: { state, active_sessions: state === 'busy' ? 1 : 0 } }],
})

test('protection gate makes no install request when preflight fails or is unbound', async () => {
  for (const read of [
    async () => { throw new Error('offline') },
    async () => ({ protected: false }),
    async () => protection('Different target'),
    async () => protection('Provider A', 'unrecognized'),
    async () => ({ ...protection('Provider A', 'unknown'), blocked: false }),
  ]) {
    let installs = 0
    await assert.rejects(runProtectedDashboardUpdate({
      processName: 'Provider A', protectionSupported: true, preflight: read,
      install: async () => { installs++ }, choose: async () => 'stop_now',
    }), error => error.code === 'MEDIA_PROTECTION_PREFLIGHT_FAILED')
    assert.equal(installs, 0)
  }
})

test('each protected update requires its own decision and exact override payload', async () => {
  const choices = ['safe', 'keep_running', 'stop_now']
  const sent = []
  for (const choice of choices) {
    let decisions = 0
    const result = await runProtectedDashboardUpdate({
      processName: 'Provider A', protectionSupported: true,
      preflight: async () => protection(),
      choose: async () => { decisions++; return choice },
      install: async override => { sent.push(override); return { status: 'updated' } },
    })
    assert.equal(result.status, 'updated')
    assert.equal(decisions, 1)
  }
  assert.deepEqual(sent, choices)
})

test('decline, stale target and backend recovery hold never dispatch', async () => {
  for (const mode of ['decline', 'stale', 'hold']) {
    let current = true
    let installs = 0
    const result = await runProtectedDashboardUpdate({
      processName: 'Provider A', protectionSupported: true,
      preflight: async () => mode === 'hold'
        ? { process_name: 'Provider A', action: 'update', protected: false, blocked: true, migration_blocked: true, media_servers: [] }
        : protection(),
      choose: async () => { if (mode === 'stale') current = false; return mode === 'decline' ? null : 'stop_now' },
      isCurrent: () => current,
      install: async () => { installs++; return { status: 'updated' } },
    })
    assert.equal(installs, 0)
    assert.ok(['deferred', 'blocked'].includes(result.status))
  }
})

test('late protection response cannot reuse the earlier override', async () => {
  const sent = []
  let decisions = 0
  let snapshot = protection()
  const result = await runProtectedDashboardUpdate({
    processName: 'Provider A', protectionSupported: true,
    preflight: async () => snapshot,
    choose: async value => { decisions++; assert.equal(value.blocked, decisions > 1); return decisions === 1 ? 'safe' : null },
    install: async override => {
      sent.push(override); snapshot = protection('Provider A', 'busy')
      return { status: 'protection_required', media_protection: snapshot }
    },
  })
  assert.deepEqual(sent, ['safe'])
  assert.equal(decisions, 2)
  assert.equal(result.status, 'deferred')
})

test('a changed activity snapshot after a choice requires another review before dispatch', async () => {
  let reads = 0
  let decisions = 0
  let installs = 0
  const result = await runProtectedDashboardUpdate({
    processName: 'Provider A', protectionSupported: true,
    preflight: async () => ++reads === 1 ? protection() : protection('Provider A', 'unknown'),
    choose: async () => ++decisions === 1 ? 'safe' : null,
    install: async () => { installs++; return { status: 'updated' } },
  })
  assert.equal(installs, 0)
  assert.equal(decisions, 2)
  assert.equal(result.status, 'deferred')
})

test('legacy backend can proceed without invented protection endpoints, but blocked remains blocked', async () => {
  let sent
  const result = await runProtectedDashboardUpdate({
    processName: 'Old service', protectionSupported: false,
    preflight: async () => assert.fail('No unsupported endpoint'),
    choose: async () => assert.fail('No fabricated decision'),
    install: async override => { sent = override; return { status: 'blocked', message: 'Review source' } },
  })
  assert.equal(sent, null)
  assert.equal(result.status, 'blocked')
})

test('protection summary and target identity retain real instance/version boundaries', () => {
  assert.match(dashboardProtectionSummary(protection('Provider A', 'busy')), /Plex|1 busy/)
  const a = createDashboardUpdateRows([{ process_name: 'Sonarr Series', config_key: 'sonarr', config: { enabled: true, branch: 'main' }, supports_manual_update: true, update_status: { status: 'update_available', available_version: '1.2' } }])[0]
  assert.notEqual(dashboardUpdateIdentity(a), dashboardUpdateIdentity({ ...a, update_status: { ...a.update_status, available_version: '1.3' } }))
  assert.notEqual(dashboardUpdateIdentity(a), dashboardUpdateIdentity({ ...a, process_name: 'Sonarr UHD' }))
})

test('a deferred target is not inherited by a changed source when the backend omits its version', () => {
  const service = { process_name: 'Provider A', config_key: 'decypharr', config: { enabled: true, branch: 'main' }, supports_manual_update: true, update_status: { status: 'update_available', available_version: '2.0' } }
  const previous = mergeDashboardUpdateResult(createDashboardUpdateRows([service]), 'Provider A', { status: 'protection_required', available_version: '2.0' }, 'deferred')
  const unchanged = reconcileDashboardUpdateRows([{ ...service, update_status: { status: 'protection_required' } }], previous)
  assert.equal(unchanged[0].update_status.available_version, '2.0')
  const changed = reconcileDashboardUpdateRows([{ ...service, config: { ...service.config, branch: 'custom' }, update_status: { status: 'protection_required' } }], previous)
  assert.equal(changed[0].update_status.available_version, undefined)
  assert.deepEqual(dashboardInstallableNames(changed), [])
})
