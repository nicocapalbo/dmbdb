import { normalizeServiceHealthStatus } from './serviceHealth.js'

export function summarizeServices(entries) {
  const counts = { running: 0, stopped: 0, degraded: 0, unhealthy: 0, unknown: 0 }
  for (const entry of entries) {
    if (entry?.status === 'stopped') counts.stopped++
    else if (entry?.status !== 'running') counts.unknown++
    else {
      counts.running++
      const health = normalizeServiceHealthStatus(entry.health_status, entry.healthy)
      if (health === 'degraded' || health === 'unhealthy') counts[health]++
    }
  }
  return counts
}

export function feedLabel(store) {
  if (store.installationPaused) return 'Paused for maintenance'
  const age = time => Math.max(0, Math.floor((store.now - time) / 1000))
  if (store.status === 'connected' && store.lastSnapshot && age(store.lastSnapshot) < 10)
    return 'Live · ' + age(store.lastSnapshot) + 's ago'
  if (store.lastPoll && age(store.lastPoll) < 20) return 'API fallback · ' + age(store.lastPoll) + 's ago'
  const last = Math.max(store.lastSnapshot, store.lastPoll)
  return last ? 'Stale · ' + age(last) + 's ago' : 'Waiting for status'
}
