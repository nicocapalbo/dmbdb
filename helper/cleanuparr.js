// New backends explicitly advertise the replacement. Older backends keep their
// NeutArr catalog and contract; an unavailable new service never becomes a
// silently altered onboarding request.
export function onboardingAutomation(capabilities = {}, services = []) {
  const replacement = capabilities?.cleanuparr_managed_service === true
  const candidate = replacement ? 'cleanuparr' : 'neutarr'
  const available = services.some(service => service?.key === candidate)
  return {
    key: available ? candidate : null,
    label: replacement ? 'Cleanuparr' : 'NeutArr',
    flag: replacement ? 'use_cleanuparr' : 'use_neutarr',
  }
}

export function filterOnboardingAutomation(services = [], capabilities = {}) {
  const replacement = capabilities?.cleanuparr_managed_service === true
  return services.filter(service => replacement ? service?.key !== 'neutarr' : service?.key !== 'cleanuparr')
}

export function cleanuparrTransitionSupported(capabilities) {
  return capabilities?.neutarr_cleanuparr_migration === true
}

export const CLEANUPARR_MIGRATION_NOTICE_KIND = 'cleanuparr_migration'
export const CLEANUPARR_MIGRATION_SNOOZE_OPTIONS = Object.freeze([
  { value: '86400', label: 'For 1 day' },
  { value: '604800', label: 'For 7 days' },
  { value: '2592000', label: 'For 30 days' },
  { value: 'forever', label: 'Forever' },
])

export const cleanuparrTransitionOptionsSupported = capabilities => capabilities?.cleanuparr_transition_options === true
  && capabilities?.cleanuparr_transition_options_protocol === 2
  && capabilities?.cleanuparr_transition_auto_target === true

const identityText = value => typeof value === 'string' && value.length > 0 && value.length <= 512 && !/[\x00-\x1f\x7f]/.test(value)
export function normalizeCleanuparrTransitionOptions(value) {
  if (!value || value.protocol_version !== 2 || value.auto_create_target !== true || !Array.isArray(value.sources)
    || !Array.isArray(value.existing_targets)) throw new Error('Unsupported migration choices. Update DUMB and refresh this page.')
  const instances = new Set(), processes = new Set()
  const sources = value.sources.map(source => {
    if (!identityText(source?.instance) || !identityText(source?.process_name) || instances.has(source.instance)
      || processes.has(source.process_name)) throw new Error('Migration source identities are missing or ambiguous. Refresh the backend choices.')
    instances.add(source.instance); processes.add(source.process_name)
    return { ...source, notice_subject: /^[a-f0-9]{64}$/.test(source.notice_subject || '') ? source.notice_subject : '' }
  })
  const targets = value.existing_targets.map(target => {
    if (!identityText(target?.instance) || !identityText(target?.process_name)) throw new Error('Unsupported replacement instance identity.')
    return { ...target }
  })
  const advertised = value.target_status
  const suggested = value.suggested_target
  let targetStatus = advertised ?? { status: suggested && identityText(suggested.instance) ? 'ready' : 'unselected', instance: suggested?.instance || null }
  if (!targetStatus || !['ready', 'blocked', 'unselected'].includes(targetStatus.status)
    || !(targetStatus.instance === null || identityText(targetStatus.instance))
    || targetStatus.status === 'ready' && (!suggested || suggested.instance !== targetStatus.instance)) targetStatus = {
      status: 'blocked', instance: null, reason_code: 'target_status_unconfirmed', message: 'Replacement readiness could not be confirmed. Refresh source and target choices.',
    }
  const recovery = targetStatus.recovery
  const validRecovery = recovery?.eligible === true && recovery.kind === 'removed_failed_target'
    && Array.isArray(recovery.previous_prepared_ids) && recovery.previous_prepared_ids.length > 0
    && recovery.previous_prepared_ids.every(identityText)
  return { ...value, sources, existing_targets: targets, target_status: { ...targetStatus,
    recovery: validRecovery ? { ...recovery, previous_prepared_ids: [...recovery.previous_prepared_ids] } : { eligible: false },
  } }
}

// Current process identity and dictionary keys come from the backend. Never
// infer an instance by stripping words from a user-customizable display name.
export function resolveCleanuparrTransitionSource(sources, { processName = '', sourceInstance = '' } = {}) {
  const exactProcess = sources.filter(source => source.process_name === processName)
  if (exactProcess.length === 1) {
    if (sourceInstance && sourceInstance !== exactProcess[0].instance) return ''
    return exactProcess[0].instance
  }
  if (!processName && sourceInstance && sources.some(source => source.instance === sourceInstance)) return sourceInstance
  return ''
}

export function legacyNeutarrTransitionSources(config) {
  return Object.entries(config?.neutarr?.instances || {}).flatMap(([instance, native]) => (
    identityText(instance) && identityText(native?.process_name)
      ? [{ instance, process_name: native.process_name, enabled: native.enabled === true, core_services: [], notice_subject: '' }] : []
  ))
}

export function cleanuparrTransitionNeedsAttention(result, uncertain = false) {
  if (uncertain) return true
  if (!result) return false
  if (result.recovery_required === true || result.restart_required === true) return true
  return !['not_started', 'preview', 'prepared', 'cutover_complete', 'rolled_back', 'completed', 'cancelled'].includes(result.status)
}

export function cleanuparrPreparationRetryPayload(result, sourceInstance) {
  if (!['prepare_failed', 'interrupted'].includes(result?.status) || result.can_retry !== true || result.retryable !== true) return null
  const payload = result.retry_payload
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || Object.keys(payload).sort().join(',') !== 'source_fingerprint,source_instance,target_fingerprint,target_instance,target_mode'
    || payload.source_instance !== sourceInstance || payload.target_instance !== result.target_instance
    || !['create', 'existing'].includes(payload.target_mode)
    || !['source_instance', 'target_instance', 'source_fingerprint', 'target_fingerprint'].every(key => identityText(payload[key]))) return null
  return { ...payload }
}


export function cleanuparrRemovedTargetRecoveryPreview(result) {
  const recovery = result?.recovery
  if (result?.status !== 'preview' || recovery?.kind !== 'removed_failed_target'
    || recovery.confirmation_required !== true || !identityText(recovery.fingerprint)
    || !Array.isArray(recovery.previous_prepared_ids) || !recovery.previous_prepared_ids.length
    || !recovery.previous_prepared_ids.every(identityText)) return null
  return { ...recovery, previous_prepared_ids: [...recovery.previous_prepared_ids] }
}


export function cleanuparrReplacementChoice(result) {
  const modes = [result?.target_mode, result?.target_creation?.target_mode].filter(value => value != null)
  if (!modes.length || modes.some(mode => !['create', 'existing'].includes(mode)) || new Set(modes).size !== 1) return 'Review the selected Cleanuparr replacement and its saved migration status.'
  return modes[0] === 'create' ? 'Replacement choice: a new Cleanuparr instance.' : 'Replacement choice: an existing Cleanuparr instance.'
}
