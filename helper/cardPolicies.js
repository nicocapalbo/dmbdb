// Match DUMB's storage targets. A server policy isn't evidence of idle playback.
const storageKeys = new Set(['rclone', 'infinidysk', 'decypharr', 'zurg', 'altmount', 'cli_debrid'])
const normalized = name => String(name || '').toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu, '')

export function publicProtectionSettings(root) {
  if (!root || typeof root !== 'object') return null
  const disabled = []
  const seen = new Set()
  for (const entry of Array.isArray(root.services) ? root.services : []) {
    const name = normalized(entry?.process_name)
    if (!name || seen.has(name)) continue
    seen.add(name)
    if (entry.enabled === false) disabled.push(name)
  }
  return { enabled: root.enabled !== false, disabled }
}

export function cardProtection(service, capabilities, settings, row) {
  if (!capabilities?.media_library_protection) return null
  const key = service.config_key
  const media = capabilities.media_library_protection_service_keys || ['plex', 'jellyfin', 'emby']
  if (media.includes(key)) {
    if (!settings) return 'Unknown'
    return settings.enabled && !settings.disabled.includes(normalized(service.process_name)) ? 'Enabled' : 'Disabled'
  }
  if (!storageKeys.has(key)) return null
  if (settings?.enabled === false) return 'Disabled'
  if (row?.protection_loading) return 'Checking…'
  if (row?.protection_error) return 'Activity unknown'
  const check = row?.protection
  if (!check || check.process_name !== service.process_name) return 'Not checked'
  if (check.migration_blocked) return 'Recovery hold'
  if (!check.protected) return 'Last check: no affected servers'
  const activity = check.media_servers.map(server => server.activity)
  const busy = activity.filter(item => item.state === 'busy')
  const unknown = activity.some(item => item.state === 'unknown')
  const sessions = busy.every(item => Number.isInteger(item.active_sessions))
    ? busy.reduce((sum, item) => sum + item.active_sessions, 0) : 0
  const parts = []
  if (busy.length) parts.push(sessions ? sessions + (sessions === 1 ? ' active session' : ' active sessions') : 'busy')
  if (unknown) parts.push('activity unknown')
  if (!parts.length) parts.push('idle or stopped')
  if (row.operation === 'deferred' || row.update_status?.status === 'deferred') parts.push('update deferred')
  return 'Last check: ' + parts.join(' · ')
}

export function cardUpdate(config, status) {
  const enabled = config?.auto_update ?? status?.auto_update_enabled
  if (typeof enabled !== 'boolean') return null
  if (!enabled) return { label: 'Off' }
  const mode = config?.auto_update_mode ?? status?.auto_update_mode
  const action = mode === 'check_only' ? 'Notify only' : mode === 'install' ? 'Install' : 'Enabled'
  const hours = Number(config?.auto_update_interval ?? status?.auto_update_interval)
  const time = new Date(status?.next_check_at * 1000)
  return {
    label: Number.isFinite(hours) && hours > 0 ? action + ' · ' + hours + 'h' : action,
    next: time.getTime() > Date.now()
      ? time.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null,
  }
}
