export const MEDIA_PROTECTION_OVERRIDES = Object.freeze({
  SAFE: 'safe',
  KEEP_RUNNING: 'keep_running',
  STOP_NOW: 'stop_now',
})

export const summarizeMediaProtection = (preflight = {}) => {
  const servers = Array.isArray(preflight?.media_servers) ? preflight.media_servers : []
  const busy = servers.filter((entry) => entry?.activity?.state === 'busy')
  const unknown = servers.filter((entry) => entry?.activity?.state === 'unknown')
  return {
    protected: preflight?.protected === true && servers.length > 0,
    blocked: preflight?.blocked === true,
    serverCount: servers.length,
    busyNames: busy.map((entry) => entry?.process_name).filter(Boolean),
    unknownNames: unknown.map((entry) => entry?.process_name).filter(Boolean),
  }
}

export const mediaProtectionIncidentErrors = (incident = {}, processName = '') => {
  const normalize = value => String(value || '').trim().toLowerCase()
  const states = Array.isArray(incident?.media_servers) ? incident.media_servers : []
  const errors = states.filter(state => !processName || normalize(state?.process_name) === normalize(processName))
    .map(state => state?.guard_error)
  if (Array.isArray(incident?.errors)) errors.push(...incident.errors)
  return [...new Set(errors.filter(error => typeof error === 'string' && error.trim()).map(error => error.trim()))]
}
