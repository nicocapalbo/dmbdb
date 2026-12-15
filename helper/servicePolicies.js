// Installation policy editing uses the backend's exact process identities and
// policy revisions. No configuration snapshots or credentials are sent back.
export const SERVICE_LOG_LEVELS = Object.freeze(['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'])
export const SERVICE_RESTART_FIELDS = Object.freeze([
  { key: 'restart_on_unhealthy', label: 'Restart on unhealthy checks', type: 'boolean' },
  { key: 'healthcheck_interval', label: 'Health-check interval (seconds)', type: 'number', min: 0, exclusive: true },
  { key: 'unhealthy_threshold', label: 'Consecutive unhealthy checks', type: 'number', min: 1, integer: true },
  { key: 'grace_period_seconds', label: 'Startup grace period (seconds)', type: 'number', min: 0 },
  { key: 'max_restarts', label: 'Maximum restarts per window', type: 'number', min: 0, integer: true },
  { key: 'window_seconds', label: 'Restart window (seconds)', type: 'number', min: 0 },
  { key: 'backoff_seconds', label: 'Restart backoff (seconds, comma separated)', type: 'backoff' },
])
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const clone = value => JSON.parse(JSON.stringify(value))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const boolean = (value, label) => {
  if (typeof value !== 'boolean') throw new Error(`${label} must be enabled or disabled.`)
  return value
}
const numeric = (value, label, min, { integer = false, exclusive = false } = {}) => {
  const description = `${integer ? 'a whole number' : 'a finite number'} ${exclusive ? 'greater than' : 'of at least'} ${min}`
  if (value === '' || value === null || value === undefined || typeof value === 'boolean') {
    throw new Error(`${label} must be ${description}.`)
  }
  const number = Number(value)
  if (!Number.isFinite(number) || integer && !Number.isSafeInteger(number) || number < min || exclusive && number === min) throw new Error(`${label} must be ${description}.`)
  return number
}
export const restartFieldDraftValue = (key, value) => key === 'backoff_seconds'
  ? Array.isArray(value) ? value.join(', ') : String(value ?? '')
  : value
const restartValue = (field, value) => {
  if (field.type === 'boolean') return boolean(value, field.label)
  if (field.type === 'number') return numeric(value, field.label, field.min, field)
  if (typeof value !== 'string' && !Array.isArray(value)) throw new Error('Backoff delays must be comma-separated durations.')
  const values = Array.isArray(value) ? value : value.trim() ? value.split(',').map(item => item.trim()) : []
  if (values.length > 32) throw new Error('Backoff accepts at most 32 durations.')
  return values.map(item => numeric(item, 'Backoff delay', 0))
}
const equivalentDraft = (raw, current, type) => {
  if (same(raw, current)) return true
  if (type === 'number') return typeof raw === 'string' && !!raw.trim() && Number.isFinite(Number(raw)) && Number(raw) === current
  if (type === 'backoff' && typeof raw === 'string' && Array.isArray(current)) {
    const values = raw.trim() ? raw.split(',').map(value => value.trim()) : []
    return values.every(value => value !== '' && Number.isFinite(Number(value))) && same(values.map(Number), current)
  }
  return false
}
const normalizedTime = value => {
  const time = String(value ?? '').trim()
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Update start time must use 24-hour HH:MM format.')
  return time
}

export const createServicePolicyDraft = row => {
  if (!object(row)) return null
  const update = row.policies?.auto_update || {}
  const restart = row.policies?.auto_restart || {}
  return {
    process_name: row.process_name,
    auto_update: { enabled: update.enabled === true, mode: update.mode ?? 'install', interval_hours: update.interval_hours ?? 24, start_time: update.start_time ?? '04:00' },
    auto_restart: {
      enabled: restart.enabled === true,
      overrides: Object.fromEntries(SERVICE_RESTART_FIELDS.map(field => [field.key,
        restart.overrides?.[field.key] == null ? null : restartFieldDraftValue(field.key, restart.overrides[field.key]),
      ])),
    },
    logging: clone(row.policies?.logging || {}),
  }
}

export const createRestartDefaultsDraft = values => object(values)
  ? { ...clone(values), backoff_seconds: restartFieldDraftValue('backoff_seconds', values.backoff_seconds) }
  : null

export const buildServicePolicyChanges = (row, draft) => {
  if (!object(row) || !object(draft) || draft.process_name !== row.process_name) throw new Error('Select the exact service or instance before saving.')
  const changes = {}
  const support = row.support || {}
  const policy = row.policies || {}
  if (support.auto_update) {
    const current = policy.auto_update || {}
    const input = draft.auto_update || {}
    const next = {}
    if (input.enabled !== current.enabled) next.enabled = boolean(input.enabled, 'Scheduled updates')
    if (!equivalentDraft(input.interval_hours, current.interval_hours, 'number')) next.interval_hours = numeric(input.interval_hours, 'Update interval (hours)', 0, { exclusive: true })
    if (support.auto_update_mode) {
      if (input.mode !== current.mode) {
        if (!['check_only', 'install'].includes(input.mode)) throw new Error('Choose dashboard-only checks or automatic installation.')
        next.mode = input.mode
      }
    }
    if (support.auto_update_start_time && input.start_time !== current.start_time) next.start_time = normalizedTime(input.start_time)
    const delta = Object.fromEntries(Object.entries(next).filter(([key, value]) => !same(value, current[key])))
    if (Object.keys(delta).length) changes.auto_update = delta
  }
  if (support.auto_restart) {
    const current = policy.auto_restart || {}
    const input = draft.auto_restart || {}
    const enabled = boolean(input.enabled, 'Service auto-restart')
    const delta = {}
    if (enabled !== (current.enabled === true)) delta.enabled = enabled
    // An unchecked membership deliberately removes its entry. Do not send
    // irrelevant override edits or accidentally opt another service in.
    if (enabled) {
      const overrides = {}
      for (const field of SERVICE_RESTART_FIELDS) {
        const raw = input.overrides?.[field.key]
        const before = current.overrides?.[field.key] ?? null
        if (equivalentDraft(raw, before, field.type)) continue
        const next = raw == null ? null : restartValue(field, raw)
        if (!same(next, before)) overrides[field.key] = next
      }
      if (Object.keys(overrides).length) delta.overrides = overrides
    }
    if (Object.keys(delta).length) changes.auto_restart = delta
  }
  const logging = {}
  if (support.logging?.log_level) {
    const level = draft.logging?.log_level
    if (level !== policy.logging?.log_level) {
      if (typeof level !== 'string' || !level.trim() || level.length > 32) throw new Error('Choose a supported log level.')
      logging.log_level = level
    }
  }
  if (support.logging?.suppress_logging) {
    const suppress = boolean(draft.logging?.suppress_logging, 'Suppress service logging')
    if (suppress !== policy.logging?.suppress_logging) logging.suppress_logging = suppress
  }
  if (Object.keys(logging).length) changes.logging = logging
  return changes
}

export const buildRestartDefaultsChanges = (values, draft) => {
  if (!object(values) || !object(draft)) throw new Error('Load global restart defaults before saving.')
  const next = {}
  if (draft.enabled !== values.enabled) next.enabled = boolean(draft.enabled, 'Global auto-restart')
  for (const field of SERVICE_RESTART_FIELDS) {
    if (!equivalentDraft(draft[field.key], values[field.key], field.type)) next[field.key] = restartValue(field, draft[field.key])
  }
  return Object.fromEntries(Object.entries(next).filter(([key, value]) => !same(value, values[key])))
}

export const createServicePolicyState = () => ({
  snapshot: null, selectedProcess: '', draft: null, defaultsDraft: null,
  loading: false, saving: false, savingKind: null,
  error: '', message: '', warnings: [], conflict: false, effects: null, effectsProcess: '',
  resultsByProcess: new Map(),
})

const validateSnapshot = snapshot => {
  const malformed = () => { throw new Error('The backend returned malformed policy values or support flags. Reload before editing policies.') }
  const finite = value => typeof value === 'number' && Number.isFinite(value)
  const restartFields = (values, partial = false) => {
    if (!object(values)) malformed()
    for (const field of SERVICE_RESTART_FIELDS) {
      if (partial && !Object.hasOwn(values, field.key)) continue
      const value = values[field.key]
      if (partial && value === null) continue
      if (field.type === 'boolean' && typeof value !== 'boolean') malformed()
      if (field.type === 'number' && (!finite(value) || field.integer && !Number.isSafeInteger(value))) malformed()
      if (field.type === 'backoff' && (!Array.isArray(value) || value.length > 32 || !value.every(finite))) malformed()
    }
  }
  if (!object(snapshot) || snapshot.protocol !== 1 || !/^[a-f0-9]{64}$/.test(snapshot.context_id || '')
    || !object(snapshot.defaults?.values) || !/^[a-f0-9]{64}$/.test(snapshot.defaults?.revision || '')
    || !Array.isArray(snapshot.services)) throw new Error('The backend did not return a supported policy snapshot. Refresh backend capabilities before retrying.')
  if (typeof snapshot.defaults.support?.auto_restart !== 'boolean' || typeof snapshot.defaults.values.enabled !== 'boolean') malformed()
  restartFields(snapshot.defaults.values)
  const names = new Set()
  for (const row of snapshot.services) {
    if (!object(row) || typeof row.process_name !== 'string' || !row.process_name || names.has(row.process_name)
      || !/^[a-f0-9]{64}$/.test(row.revision || '')) throw new Error('The service policy inventory is ambiguous. Reload before making changes.')
    names.add(row.process_name)
    if (typeof row.enabled !== 'boolean' || !object(row.support) || !object(row.policies)
      || !['auto_update', 'auto_update_mode', 'auto_update_start_time', 'auto_restart'].every(key => typeof row.support[key] === 'boolean')
      || !object(row.support.logging) || !['log_level', 'suppress_logging'].every(key => typeof row.support.logging[key] === 'boolean')) malformed()
    const restart = row.policies.auto_restart
    if (!object(restart) || typeof restart.enabled !== 'boolean' || typeof restart.configured !== 'boolean'
      || !object(restart.effective) || typeof restart.effective.enabled !== 'boolean') malformed()
    restartFields(restart.overrides, true)
    restartFields(restart.effective)
    if (row.support.auto_update) {
      const update = row.policies.auto_update
      if (!object(update) || typeof update.enabled !== 'boolean' || typeof update.mode !== 'string'
        || !finite(update.interval_hours) || typeof update.start_time !== 'string') malformed()
    }
    if (row.support.logging.log_level && typeof row.policies.logging?.log_level !== 'string') malformed()
    if (row.support.logging.suppress_logging && typeof row.policies.logging?.suppress_logging !== 'boolean') malformed()
    if (!object(row.constraints) || typeof row.constraints.update_blocked !== 'boolean') malformed()
  }
  return snapshot
}
const causeMessage = error => {
  const detail = error?.response?.data?.detail ?? error?.data?.detail
  return typeof detail === 'string' && detail ? detail : error?.message || 'Policy changes could not be confirmed. Reload current policies before retrying.'
}

export const createServicePolicyController = ({ state = createServicePolicyState(), repository, getContext = () => 'shared' }) => {
  let epoch = 0
  let pending = null
  const row = () => state.snapshot?.services.find(item => item.process_name === state.selectedProcess) || null
  const isServiceDirty = () => {
    if (!row() || !state.draft) return false
    try { return Object.keys(buildServicePolicyChanges(row(), state.draft)).length > 0 } catch { return true }
  }
  const isDefaultsDirty = () => {
    if (!state.snapshot || !state.defaultsDraft) return false
    try { return Object.keys(buildRestartDefaultsChanges(state.snapshot.defaults.values, state.defaultsDraft)).length > 0 } catch { return true }
  }
  const restoreFeedback = name => {
    const result = state.resultsByProcess.get(name)
    const selected = state.snapshot?.services.find(item => item.process_name === name)
    if (result && result.context_id === state.snapshot?.context_id && result.revision === selected?.revision) {
      state.effects = clone(result.effects)
      state.effectsProcess = name
      state.warnings = clone(result.warnings)
      state.message = result.message
    } else {
      if (result) state.resultsByProcess.delete(name)
      state.effects = null; state.effectsProcess = ''; state.warnings = []; state.message = ''
    }
  }
  const applySnapshot = (snapshot, selected = state.selectedProcess) => {
    state.snapshot = clone(validateSnapshot(snapshot))
    for (const [name, result] of state.resultsByProcess) {
      const fresh = state.snapshot.services.find(item => item.process_name === name)
      if (result.context_id !== state.snapshot.context_id || result.revision !== fresh?.revision) state.resultsByProcess.delete(name)
    }
    state.selectedProcess = state.snapshot.services.some(item => item.process_name === selected)
      ? selected : state.snapshot.services[0]?.process_name || ''
    state.draft = createServicePolicyDraft(row())
    state.defaultsDraft = createRestartDefaultsDraft(state.snapshot.defaults.values)
    restoreFeedback(state.selectedProcess)
  }
  const clear = () => {
    epoch += 1
    pending?.abort()
    pending = null
    Object.assign(state, createServicePolicyState())
  }
  const begin = () => {
    pending?.abort()
    pending = new AbortController()
    const generation = ++epoch
    const context = getContext()
    return { signal: pending.signal, current: () => generation === epoch && context != null && getContext() === context }
  }
  const reportError = error => {
    const status = Number(error?.response?.status ?? error?.status)
    state.conflict = status === 409
    state.error = state.conflict
      ? `${causeMessage(error)} Reload current policies and review your changes before saving again.`
      : causeMessage(error)
    state.message = ''
  }
  const load = async ({ discard = false } = {}) => {
    if (state.saving) return false
    if (!discard && (isServiceDirty() || isDefaultsDirty())) {
      state.error = 'Save or reset your changes before refreshing policies.'
      return false
    }
    if (getContext() == null) { clear(); return false }
    const operation = begin()
    state.loading = true
    state.error = ''; state.message = ''; state.warnings = []; state.conflict = false; state.effects = null; state.effectsProcess = ''
    try {
      const snapshot = await repository.getPolicies({ signal: operation.signal })
      if (!operation.current()) return false
      applySnapshot(snapshot)
      return true
    } catch (error) {
      if (operation.current()) reportError(error)
      return false
    } finally {
      if (operation.current()) { state.loading = false; pending = null }
    }
  }
  const select = name => {
    if (name === state.selectedProcess) return true
    if (state.saving || isServiceDirty()) {
      state.error = 'Save or reset the selected service changes before choosing another service.'
      return false
    }
    if (!state.snapshot?.services.some(item => item.process_name === name)) return false
    state.selectedProcess = name
    state.draft = createServicePolicyDraft(row())
    state.error = ''; state.conflict = false
    restoreFeedback(name)
    return true
  }
  const save = async (kind, retrySchedule = false) => {
    if (state.loading || state.saving || !state.snapshot || getContext() == null) return false
    if (state.conflict) {
      state.error = 'Reload current policies and review your changes before saving again.'
      return false
    }
    if (kind === 'service' && isDefaultsDirty() || kind === 'defaults' && isServiceDirty()) {
      state.error = 'Save or reset the other policy editor before applying these changes.'
      return false
    }
    let payload
    try {
      if (kind === 'service') {
        const selected = row()
        if (retrySchedule && (isServiceDirty() || state.effects?.update_schedule !== 'retry_required'
          || state.effectsProcess !== selected?.process_name || selected?.support?.auto_update !== true)) {
          throw new Error('Retry scheduling only for the saved, unchanged service policy shown here.')
        }
        const changes = retrySchedule
          ? { auto_update: { enabled: selected.policies.auto_update.enabled } }
          : buildServicePolicyChanges(selected, state.draft)
        if (!Object.keys(changes).length) { state.message = 'No service policy changes to save.'; return true }
        payload = { process_name: selected.process_name, expected_revision: selected.revision, changes, persist: true }
      } else {
        const defaults = buildRestartDefaultsChanges(state.snapshot.defaults.values, state.defaultsDraft)
        if (!Object.keys(defaults).length) { state.message = 'No global restart changes to save.'; return true }
        payload = { expected_defaults_revision: state.snapshot.defaults.revision, defaults, persist: true }
      }
    } catch (error) { reportError(error); return false }
    const contextId = state.snapshot.context_id
    const selectedName = state.selectedProcess
    const operation = begin()
    state.saving = true; state.savingKind = kind
    state.error = ''; state.message = ''; state.warnings = []; state.conflict = false
    try {
      const result = await repository.updatePolicies(payload, { signal: operation.signal })
      if (!operation.current()) return false
      validateSnapshot(result)
      if (result.context_id !== contextId) {
        const changed = new Error('The backend context changed while saving. Reload current policies before retrying.')
        changed.status = 409
        throw changed
      }
      applySnapshot(result, selectedName)
      state.warnings = Array.isArray(result.warnings) ? result.warnings.filter(value => typeof value === 'string') : []
      state.effects = object(result.effects) ? clone(result.effects) : null
      state.effectsProcess = kind === 'service' ? selectedName : ''
      if (state.effects?.update_schedule === 'retry_required' && !state.warnings.length) {
        state.warnings = ['The policy was saved, but the update schedule could not be confirmed. Retry applying the saved schedule.']
      }
      state.message = state.warnings.length
        ? 'Policies saved; review the scheduling or runtime feedback below.'
        : retrySchedule ? `Saved update schedule reapplied for ${selectedName}.`
          : kind === 'service' ? `Policies saved for ${selectedName}.` : 'Global auto-restart defaults saved.'
      if (kind === 'service') state.resultsByProcess.set(selectedName, {
        context_id: state.snapshot.context_id, revision: row().revision,
        effects: clone(state.effects), warnings: clone(state.warnings), message: state.message,
      })
      return true
    } catch (error) {
      if (operation.current()) reportError(error)
      return false
    } finally {
      if (operation.current()) { state.saving = false; state.savingKind = null; pending = null }
    }
  }
  return {
    state, load, select, clear, isServiceDirty, isDefaultsDirty,
    saveService: () => save('service'), saveDefaults: () => save('defaults'),
    retrySchedule: () => save('service', true),
    resetService: () => { if (!state.saving) { state.draft = createServicePolicyDraft(row()); state.error = ''; state.message = '' } },
    resetDefaults: () => { if (!state.saving) { state.defaultsDraft = createRestartDefaultsDraft(state.snapshot?.defaults?.values); state.error = ''; state.message = '' } },
  }
}
