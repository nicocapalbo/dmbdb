import { normalizeServiceHealthStatus } from './serviceHealth.js'

export const shouldFetchInitialServiceStatus = (connectionStatus, processName, statusByName) => {
  if (connectionStatus !== 'connected' || !processName) return true
  const snapshot = statusByName?.get?.(processName)
  const hasHealth = typeof snapshot?.healthy === 'boolean'
    || typeof snapshot?.health_status === 'string'
  return !hasHealth
}

export const dashboardInventoryViewState = ({
  loaded = false,
  loading = false,
  error = false,
  enabledCount = 0,
} = {}) => {
  if (!loaded && loading) return 'loading'
  if (!loaded && error) return 'error'
  if (!loaded) return 'loading'
  return Number(enabledCount) > 0 ? 'ready' : 'empty'
}

export const summarizeDashboardServices = (services = [], statusByName = new Map()) => {
  const summary = {
    total: 0,
    running: 0,
    stopped: 0,
    starting: 0,
    attention: 0,
    unknown: 0,
  }

  for (const service of Array.isArray(services) ? services : []) {
    const processName = service?.process_name || service?.name
    if (!processName) continue

    summary.total += 1
    const status = statusByName?.get?.(processName) || {}
    const health = normalizeServiceHealthStatus(status.health_status, status.healthy)
    if (health === 'starting') summary.starting += 1
    else if (status.status === 'running') summary.running += 1
    else if (status.status === 'stopped') summary.stopped += 1
    else summary.unknown += 1

    if (health === 'degraded' || health === 'unhealthy') {
      summary.attention += 1
    }
  }

  return summary
}
