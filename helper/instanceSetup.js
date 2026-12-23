import { filterOnboardingAutomation } from "./cleanuparr.js"

// Provider-owned Zurg and rclone must be created through their parent setup.
export const independentInstances = new Set([
  'radarr', 'sonarr', 'lidarr', 'sportarr', 'whisparr', 'prowlarr',
  'seerr', 'neutarr', 'cleanuparr', 'profilarr', 'kometa',
])

export function instanceError(rows, existing, scheduled = false) {
  const names = new Set(Object.keys(existing || {}).map(key => key.toLowerCase()))
  if (scheduled) names.add('default')
  for (const row of rows) {
    const name = row.instance_name?.trim() || ''
    if (!name) return 'Enter a name for each instance.'
    if (names.has(name.toLowerCase())) return 'Choose a unique name for each new instance.'
    names.add(name.toLowerCase())
    if (scheduled && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(name)) return 'Start with a letter or number and use only letters, numbers, hyphens or underscores.'
    if (!scheduled && !/^[A-Za-z0-9 _-]{1,64}$/.test(name)) return 'Use letters, numbers, spaces, hyphens or underscores.'
    if (scheduled && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(row.schedule)) return 'Choose a daily run time.'
  }
  return ''
}

export function canAddInstance(key, capabilities) {
  if (!independentInstances.has(key)) return false
  if (key === 'kometa') return capabilities?.kometa_onboarding_instances === true
  if (['neutarr', 'cleanuparr'].includes(key) && !capabilities) return false
  return filterOnboardingAutomation([{ key }], capabilities).length === 1
}
