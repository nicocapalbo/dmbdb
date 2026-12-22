export const NOTICE_PREFERENCE_KINDS = Object.freeze([
  'project_update', 'infinidysk_invitation', 'infinidysk_major_completion',
  'infinidysk_postgres_completion', 'setup_checklist', 'setup_walkthrough',
])
const kinds = new Set(NOTICE_PREFERENCE_KINDS)
const object = value => value && typeof value === 'object' && !Array.isArray(value)
const plainObject = value => object(value) && Object.prototype.toString.call(value) === '[object Object]'
const boundedText = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value)
const timestamp = value => value == null ? 0 : Number.isSafeInteger(value) && value >= 0 ? value : null
const binding = snapshot => snapshot ? JSON.stringify([snapshot.installation_id, snapshot.principal_id]) : ''

export const initialNoticePreferences = () => ({ mode: 'unknown', loaded: false, loading: false, saving: false, error: '', errorCode: '', snapshot: null, observedAt: 0, contextVersion: 0 })
export const noticePreferencesReady = state => state.mode === 'browser' || (state.mode === 'server' && state.loaded)

export const normalizeNoticePreferences = (value, { allowedKinds = kinds, maxRecords = 4096 } = {}) => {
  if (!object(value) || value.schema_version !== 1
    || !(value.installation_id === null || boundedText(value.installation_id, 128))
    || !['account', 'shared'].includes(value.principal_scope) || !boundedText(value.principal_id, 256)
    || !Number.isSafeInteger(value.server_time) || value.server_time < 0 || !Number.isSafeInteger(value.revision) || value.revision < 0
    || !Array.isArray(value.records) || value.records.length > maxRecords) throw new Error('Unsupported notice preference snapshot.')
  const unique = new Set()
  const records = value.records.map(record => {
    if (!object(record) || !allowedKinds.has(record.kind) || !boundedText(record.subject, 512) || typeof record.dismissed !== 'boolean'
      || ['snoozed_until', 'seen_at', 'updated_at'].some(key => !Number.isSafeInteger(record[key]) || record[key] < 0)) throw new Error('Unsupported notice preference record.')
    const key = record.kind + '\0' + record.subject
    if (unique.has(key)) throw new Error('Duplicate notice preference record.')
    unique.add(key)
    const result = { kind: record.kind, subject: record.subject, dismissed: record.dismissed,
      snoozed_until: timestamp(record.snoozed_until), seen_at: timestamp(record.seen_at), updated_at: timestamp(record.updated_at) }
    if (record.kind === 'setup_walkthrough' && record.value != null) {
      const position = record.value
      if (!object(position) || Object.keys(position).sort().join(',') !== 'activeActionId,includeOptionalChecks,paused,runId'
        || position.runId !== record.subject || !(position.activeActionId === null || boundedText(position.activeActionId, 512))
        || typeof position.includeOptionalChecks !== 'boolean' || typeof position.paused !== 'boolean') throw new Error('Unsupported walkthrough position.')
      result.value = { runId: position.runId, activeActionId: position.activeActionId, includeOptionalChecks: position.includeOptionalChecks, paused: position.paused }
    }
    return result
  })
  // An uninitialized controller is still authoritative: no browser preferences
  // may be imported merely because the read-only GET has not created an ID yet.
  if (value.installation_id === null && records.length) throw new Error('Unbound notice preferences contain records.')
  return { schema_version: 1, installation_id: value.installation_id, principal_scope: value.principal_scope,
    principal_id: value.principal_id, server_time: timestamp(value.server_time), revision: value.revision, records }
}

export const createNoticePreferencesController = ({ state, repository, getCapabilities, getContext = () => 'shared', clock = () => Date.now(), normalizeSnapshot = normalizeNoticePreferences, legacyBrowser = true }) => {
  let epoch = 0
  let context = getContext()
  let pending = null
  let queue = Promise.resolve()
  let writes = 0
  let protocolConfirmed = false
  const reset = () => {
    epoch++
    pending = null
    writes = 0
    protocolConfirmed = false
    Object.assign(state, initialNoticePreferences(), { contextVersion: epoch })
    context = getContext()
  }
  const syncContext = () => { if (context !== getContext()) reset(); return context !== null }
  const current = (generation, origin) => generation === epoch && origin === context && origin === getContext()
  const apply = (snapshot, { observed = false } = {}) => {
    if (binding(state.snapshot) === binding(snapshot) && state.snapshot?.revision > snapshot.revision) return false
    if (observed && state.snapshot && binding(state.snapshot) !== binding(snapshot)) {
      // A confirmed GET has discovered another controller/principal. Pending
      // intents belong to the previous binding, even if usernames are equal.
      epoch++; writes = 0; state.saving = false; state.contextVersion = epoch
    }
    state.snapshot = snapshot
    state.loaded = true
    state.observedAt = clock()
    return true
  }
  const record = (kind, subject) => state.mode === 'server' && state.loaded
    ? state.snapshot?.records.find(item => item.kind === kind && item.subject === subject) || null : null
  const isHidden = (kind, subject) => {
    const value = record(kind, subject)
    const now = (state.snapshot?.server_time || 0) + Math.max(0, clock() - state.observedAt) / 1000
    return !!value && (value.dismissed || value.snoozed_until > now)
  }
  const ensureLoaded = ({ force = false } = {}) => {
    if (!syncContext()) return Promise.resolve(null)
    if (pending) return pending
    if (!force && noticePreferencesReady(state)) return Promise.resolve(state.snapshot)
    const generation = epoch, origin = context
    state.loading = true
    let request
    let failedEndpoint = '/api/process/capabilities'
    request = (async () => {
      try {
        if (!protocolConfirmed) {
          const capabilities = await getCapabilities()
          if (!current(generation, origin)) return null
          if (!plainObject(capabilities) || ![undefined, false, true].includes(capabilities.notice_preferences)) throw new Error('Notice preference support is unconfirmed.')
          if (capabilities.notice_preferences !== true) {
            if (state.mode === 'server') throw new Error('Notice preference support could not be confirmed.')
            state.mode = legacyBrowser ? 'browser' : 'unsupported'; state.loaded = true; state.error = ''; state.errorCode = ''
            return null
          }
          state.mode = 'server'
          if (capabilities.notice_preferences_protocol !== 1) throw new Error('Unsupported notice preference protocol.')
          protocolConfirmed = true
        }
        failedEndpoint = '/api/preferences/notices'
        const snapshot = normalizeSnapshot(await repository.get())
        if (!current(generation, origin)) return null
        const previousBinding = binding(state.snapshot)
        apply(snapshot, { observed: true })
        // A successful read does not free a full preference budget. Keep its
        // management guidance until a confirmed write or a new context.
        if (state.errorCode !== 'preferences_capacity' || previousBinding !== binding(state.snapshot)) {
          state.error = ''; state.errorCode = ''
        }
        return state.snapshot
      } catch (error) {
        if (current(generation, origin)) {
          const status = Number(error?.response?.status)
          const failure = Number.isInteger(status) && status > 0
            ? `HTTP ${status}`
            : error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT'
              ? 'request timed out'
              : 'network or protocol error'
          state.error = `Could not sync in-app notice preferences from ${failedEndpoint} (${failure}). Retry to check your saved choices; browser-only choices have not been substituted.`
          state.errorCode = 'sync_unconfirmed'
        }
        return null
      } finally {
        if (pending === request) { pending = null; state.loading = false }
      }
    })()
    pending = request
    return request
  }
  const changeMany = updates => {
    if (!syncContext()) return Promise.resolve(false)
    const generation = epoch, origin = context
    const intentBinding = binding(state.snapshot)
    writes++; state.saving = true
    const operation = queue.catch(() => {}).then(async () => {
      await ensureLoaded()
      if (!current(generation, origin) || state.mode !== 'server' || !state.loaded) return false
      if (intentBinding && intentBinding !== binding(state.snapshot)) {
        state.error = 'Your notice preference context changed. Refresh and review the current notices before saving again.'
        state.errorCode = 'context_changed'
        return false
      }
      try {
        for (let offset = 0; offset < updates.length; offset += 16) {
          if (!current(generation, origin)) return false
          const expected = state.snapshot
          const snapshot = normalizeSnapshot(await repository.patch({
            expected_installation_id: expected.installation_id,
            expected_principal_id: expected.principal_id,
            updates: updates.slice(offset, offset + 16),
          }))
          if (!current(generation, origin)) return false
          // A successful first save may create both installation and principal
          // bindings. Other identity changes must first be observed with GET.
          const before = binding(expected), latest = binding(state.snapshot)
          const initialized = expected.installation_id === null && latest === before
          if ((!initialized && latest !== before && latest !== binding(snapshot))
            || expected.principal_scope !== snapshot.principal_scope
            || (!initialized && expected.installation_id !== snapshot.installation_id)
            || (!initialized && expected.principal_id !== snapshot.principal_id)) throw new Error('Notice preference context changed.')
          apply(snapshot)
        }
        state.error = ''
        state.errorCode = ''
        return true
      } catch (error) {
        if (current(generation, origin)) {
          const detail = error?.response?.data?.detail
          const capacity = detail?.reason_code === 'preferences_capacity' || detail?.code === 'preferences_capacity'
          state.errorCode = capacity ? 'preferences_capacity' : error?.response?.status === 409 ? 'context_changed' : 'save_unconfirmed'
          state.error = capacity
            ? 'Your saved notice preferences are full. Remove obsolete presentation records in Settings → Notifications → In-app notices before saving another choice. Existing choices have not been evicted.'
            : error?.response?.status === 409
            ? 'Your notice preference context changed or persistence is temporarily held. Refresh before trying again; this action has not been replayed.'
            : 'Saving in-app notice preferences could not be confirmed. Your last confirmed choices remain in use; refresh before retrying.'
        }
        return false
      }
    }).finally(() => {
      if (current(generation, origin)) { writes--; state.saving = writes > 0 }
    })
    queue = operation
    return operation
  }
  const change = (kind, subject, action, options = {}) => changeMany([{ kind, subject, action, ...options }])
  return { ensureLoaded, record, isHidden, change, changeMany, resetContext: reset }
}
