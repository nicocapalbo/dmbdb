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
const validRoster = value => Array.isArray(value) && value.length <= 200
  && value.every(name => typeof name === 'string' && name === name.trim() && name.length > 0 && name.length <= 256 && !/[\x00-\x1f\x7f]/.test(name))
  && new Set(value).size === value.length
const sameRoster = (left, right) => validRoster(left) && validRoster(right) && left.length === right.length && left.every((name, index) => name === right[index])
function startupRosterProof(status) {
  const current = status?.current_readiness
  const fields = ['boot_expected_services', 'roster_verified', 'roster_sha256']
  const advertised = fields.some(key => Object.hasOwn(status || {}, key) || Object.hasOwn(current || {}, key))
  const valid = advertised && status.roster_verified === true && current?.roster_verified === true
    && identity(status.roster_sha256) && status.roster_sha256 === current.roster_sha256
    && sameRoster(status.expected_services, current.expected_services)
    && sameRoster(status.boot_expected_services, current.boot_expected_services)
    && identity(status.startup_id) && current.startup_id === status.startup_id && current.phase === status.phase
  return { advertised, valid, boot: valid ? status.boot_expected_services : [] }
}
const legacyExpected = status => Array.isArray(status?.expected_services) && status.expected_services.length > 0
  && status.expected_services.length <= 200 && status.expected_services.every(name => typeof name === 'string' && name.trim().length > 0)
export function startupProofFresh(status, now = Date.now()) {
  const current = status?.current_readiness
  const checked = current?.checked_at
  const age = typeof checked === 'number' && Number.isFinite(checked) && checked > 0 ? now - checked * 1000 : NaN
  const roster = startupRosterProof(status)
  return current?.protocol === 1 && current.fresh === true && Number.isFinite(age) && age >= -1000 && age <= 30000
    && (roster.advertised ? roster.valid : legacyExpected(status))
}
export function shouldPollStartupStatus(status) {
  // A terminal degraded result retains boot history, while service readiness
  // can still change after a retry. Keep that distinction current when visible.
  return (status?.phase === 'ready' && status?.current_readiness?.protocol === 1) || status?.recheck?.state === 'running' || status?.phase === 'degraded' || status?.terminal !== true
}
export function startupReadiness(status, now = Date.now()) {
  const data = status && typeof status === 'object' ? status : {}
  const roster = startupRosterProof(data)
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
  const completeExpected = roster.advertised ? roster.valid : legacyExpected(data)
  const historicalNames = new Set([...names, ...roster.boot])
  const inactive = roster.valid && data.inactive_services && typeof data.inactive_services === 'object' && !Array.isArray(data.inactive_services)
    ? Object.entries(data.inactive_services).slice(0, 200).filter(([name, row]) => validRoster([name]) && !names.includes(name) && row && typeof row === 'object' && !Array.isArray(row) && ['disabled', 'removed', 'stopped', 'managed'].includes(row.state))
      .map(([name, row]) => ({ name, state: row.state, reason: typeof row.reason === 'string' ? row.reason.slice(0, 600) : 'This service is not currently required.' })) : []
  const completeFailures = data.failures !== null && typeof data.failures === 'object'
    && !Array.isArray(data.failures) && Object.keys(data.failures).length <= 200
  const recoveredStartup = data.phase === 'degraded' && data.terminal === true && completeExpected
    && completeFailures && (!Object.hasOwn(data, 'current_readiness') || (data.current_readiness?.protocol === 1 && data.current_readiness.state === 'ready' && startupProofFresh(data, now)))
    && pending.length === 0 && failures.length > 0 && failures.every(failure => historicalNames.has(failure.name))
  const currentReadinessError = ['ready', 'degraded'].includes(data.phase) && (Object.hasOwn(data, 'current_readiness') || roster.advertised)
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
  const emptyReady = roster.valid && !names.length && startupProofFresh(data, now) && data.current_readiness?.state === 'ready'
  if (emptyReady) message = 'No services are currently required by the verified configuration.' + (recoveredStartup ? ' Startup failure history is preserved below.' : '')
  else if (recoveredStartup) message = 'All ' + names.length + ' expected services now report ready. Startup failure history is preserved below.'
  else if (preparedMaintenance) message = 'Normal startup is paused. Open the InfiniDysk migration panel to review the prepared installation or finish the current operation. Restart DUMB when that panel asks.'
  else if (data.phase === 'recovery_required') message = 'Normal services and background workers are paused. Complete installation recovery, then restart DUMB before normal services resume.'
  else if (data.phase === 'stabilizing' && names.length && !pending.length) message += ' DUMB is confirming that readiness remains stable.'
  else if (pending.length) message += ' Waiting for the services listed below.'
  else if (currentReadinessError) message += ' Current readiness has not been verified; recheck before treating this startup as recovered.'
  return { label: data.phase === 'ready' && currentReadinessError ? 'Current service readiness needs attention' : recoveredStartup ? 'Services recovered after startup' : preparedMaintenance ? 'InfiniDysk migration maintenance' : phases[data.phase] || 'Starting DUMB', elapsed, message, pending, inactive, failures, preparedMaintenance, recoveredStartup, currentStartupError, failureHeading }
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
