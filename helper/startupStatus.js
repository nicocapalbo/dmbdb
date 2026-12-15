const phases = {
  ready: 'Services ready',
  initializing: 'Initializing DUMB', preinstalling: 'Preinstalling enabled services',
  starting_services: 'Starting enabled services', stabilizing: 'Waiting for service readiness',
  degraded: 'Startup completed with degraded services',
  recovery_required: 'Installation recovery requires attention',
}
export const STARTUP_READINESS_ACTIONS = 'dumb.startupReadinessActions'
export function startupDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return ''
  const elapsed = Math.floor(seconds)
  return elapsed >= 3600 ? Math.floor(elapsed / 3600) + 'h ' + Math.floor(elapsed % 3600 / 60) + 'm'
    : elapsed >= 60 ? Math.floor(elapsed / 60) + 'm ' + elapsed % 60 + 's' : elapsed + 's'
}
export function startupProofFresh(status, now = Date.now()) {
  const current = status?.current_readiness
  const checked = current?.checked_at
  const age = typeof checked === 'number' && Number.isFinite(checked) && checked > 0 ? now - checked * 1000 : NaN
  return current?.protocol === 1 && current.fresh === true && Number.isFinite(age) && age >= -1000 && age <= 30000
}
export function shouldPollStartupStatus(status) {
  // A terminal degraded result retains boot history, while service readiness
  // can still change after a retry. Keep that distinction current when visible.
  return (status?.phase === 'ready' && status?.current_readiness?.protocol === 1) || status?.recheck?.state === 'running' || status?.phase === 'degraded' || status?.terminal !== true
}
export function startupReadiness(status, now = Date.now()) {
  const data = status && typeof status === 'object' ? status : {}
  const services = data.services && typeof data.services === 'object' ? data.services : {}
  const expected = Array.isArray(data.expected_services) ? data.expected_services.filter(name => typeof name === 'string') : Object.keys(services)
  const names = [...new Set(expected)].slice(0, 200)
  const entries = names.map(name => {
    const detail = services[name] || {}
    return { name, state: detail.state || 'pending', reason: typeof detail.reason === 'string' ? detail.reason.slice(0, 600) : 'No readiness result has been reported.' }
  })
  const pending = data.phase === 'recovery_required' ? [] : entries.filter(entry => entry.state !== 'ready')
  const failures = Object.entries(data.failures || {}).slice(0, 200).map(([name, reason]) => ({ name, reason: typeof reason === 'string' ? reason.slice(0, 600) : 'Startup failure details are unavailable.' }))
  const preparedMaintenance = data.phase === 'recovery_required' && data.maintenance_kind === 'infinidysk_prepared' && failures.length === 0
  const completeExpected = Array.isArray(data.expected_services) && data.expected_services.length > 0
    && data.expected_services.length <= 200 && data.expected_services.every(name => typeof name === 'string' && name.trim().length > 0)
  const completeFailures = data.failures !== null && typeof data.failures === 'object'
    && !Array.isArray(data.failures) && Object.keys(data.failures).length <= 200
  const recoveredStartup = data.phase === 'degraded' && data.terminal === true && completeExpected
    && completeFailures && (!Object.hasOwn(data, 'current_readiness') || (data.current_readiness?.protocol === 1 && data.current_readiness.state === 'ready' && startupProofFresh(data, now)))
    && pending.length === 0 && failures.length > 0 && failures.every(failure => names.includes(failure.name))
  const currentReadinessError = ['ready', 'degraded'].includes(data.phase) && Object.hasOwn(data, 'current_readiness')
    && (!startupProofFresh(data, now) || data.current_readiness?.state !== 'ready')
  const currentStartupError = !!currentReadinessError || (data.phase === 'degraded' && !recoveredStartup)
    || (data.phase === 'recovery_required' && !preparedMaintenance)
  const failureHeading = data.phase === 'recovery_required' ? 'Recovery details:'
    : recoveredStartup ? 'Earlier startup failures (history):' : 'Startup failures:'
  const start = Number(data.started_at)
  const finish = Number(data.completed_at)
  const elapsed = Number.isFinite(start) && start > 0 ? startupDuration(((finish > 0 ? finish * 1000 : now) - start * 1000) / 1000) : ''
  let message = names.length ? (names.length - pending.length) + ' of ' + names.length + ' expected services report ready.'
    : 'The controller has not reported its expected services yet.'
  if (recoveredStartup) message = 'All ' + names.length + ' expected services now report ready. Startup failure history is preserved below.'
  else if (preparedMaintenance) message = 'Normal startup is paused. Open the InfiniDysk migration panel to review the prepared installation or finish the current operation. Restart DUMB when that panel asks.'
  else if (data.phase === 'recovery_required') message = 'Normal services and background workers are paused. Complete installation recovery, then restart DUMB before normal services resume.'
  else if (data.phase === 'stabilizing' && names.length && !pending.length) message += ' DUMB is confirming that readiness remains stable.'
  else if (pending.length) message += ' Waiting for the services listed below.'
  else if (currentReadinessError) message += ' Current readiness has not been verified; recheck before treating this startup as recovered.'
  return { label: data.phase === 'ready' && currentReadinessError ? 'Current service readiness needs attention' : recoveredStartup ? 'Services recovered after startup' : preparedMaintenance ? 'InfiniDysk migration maintenance' : phases[data.phase] || 'Starting DUMB', elapsed, message, pending, failures, preparedMaintenance, recoveredStartup, currentStartupError, failureHeading }
}

export function shouldShowStartupBanner(status, { error = '', rechecking = false, historyHidden = false, preferenceError = '', now = Date.now() } = {}) {
  if (error || rechecking || preferenceError || ['running', 'error'].includes(status?.recheck?.state)) return true
  if (!status) return false
  const view = startupReadiness(status, now)
  if (view.currentStartupError) return true
  if (status.phase === 'ready' && status.terminal === true && !view.pending.length && !view.failures.length) return false
  if (view.recoveredStartup && historyHidden) return false
  return true
}

const identity = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
export const startupCanRecheck = (status, capabilities) => capabilities?.startup_readiness_recheck === true
  && capabilities.startup_readiness_recheck_protocol === 1 && identity(status?.startup_id)
  && status.terminal === true && ['ready', 'degraded'].includes(status.phase)
export const startupHistorySubject = (status, now = Date.now()) => startupReadiness(status, now).recoveredStartup
  && status?.startup_history_dismissible === true && identity(status.startup_id) && identity(status.startup_history_subject)
  && status.current_readiness?.protocol === 1 && status.current_readiness.state === 'ready'
  && startupProofFresh(status, now) && status.recheck?.state !== 'error' ? status.startup_history_subject : ''
