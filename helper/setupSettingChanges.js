const states = {
  changed: 'Changed', unchanged: 'Unchanged', not_requested: 'Not requested',
  unconfirmed: 'Unconfirmed', failed: 'Needs attention',
}
export function setupSettingChanges(evidence = {}) {
  if (!Array.isArray(evidence?.setting_changes)) return []
  return evidence.setting_changes.slice(0, 20)
    .filter(row => row && typeof row.key === 'string' && row.key.length <= 256)
    .map(row => {
      const state = Object.hasOwn(states, row.state) ? row.state : 'unconfirmed'
      return {
        key: row.key,
        label: typeof row.label === 'string' ? row.label.slice(0, 200) : 'Native setting',
        current: typeof row.current === 'boolean' ? row.current : null,
        requested: typeof row.requested === 'boolean' ? row.requested : null,
        state, stateLabel: states[state], apiOnly: row.api_only === true,
      }
    })
}
export const setupBooleanLabel = value => value === true ? 'On' : value === false ? 'Off' : 'Unconfirmed'
export function setupSettingsReview(evidence = {}, required = false, requiredKeys = []) {
  const rows = setupSettingChanges(evidence)
  if (!rows.length && !required) return null
  const expected = Array.isArray(requiredKeys) ? requiredKeys.filter(key => typeof key === 'string' && key.length <= 256) : []
  const keys = new Set(rows.map(row => row.key))
  const missingRequired = required && (!expected.length || expected.some(key => !keys.has(key)) || keys.size !== rows.length)
  const restartRequired = typeof evidence?.restart_required === 'boolean' ? evidence.restart_required : null
  const verified = rows.length > 0 && !missingRequired && evidence?.runtime_verified === true && restartRequired === false
    && rows.every(row => row.current !== null && row.current === row.requested && !['failed', 'unconfirmed'].includes(row.state))
  const partial = rows.some(row => row.state === 'changed') && rows.some(row => ['failed', 'unconfirmed'].includes(row.state))
  const unconfirmed = !rows.length || missingRequired || rows.some(row => ['failed', 'unconfirmed'].includes(row.state))
  const state = verified ? 'verified' : partial ? 'partial' : unconfirmed ? 'unconfirmed' : restartRequired ? 'restart' : 'unchecked'
  return {
    rows, restartRequired, verified, missingRequired, state,
    label: verified ? 'Settings checked for the active runtime' : partial ? 'Some settings changed; verification is incomplete'
      : unconfirmed ? 'Setting changes are not fully confirmed' : restartRequired ? 'Restart needed before verification' : 'Native settings still need verification',
  }
}
