import { editableSetupChoices, setupActionFields, setupActionMatchesService, setupRunStatusLabel } from './setupArrangements.js'

import { setupSettingsReview } from './setupSettingChanges.js'

export const SETUP_WALKTHROUGH_STORAGE_KEY = 'dumb.setup.walkthrough.v1'

export function setupWalkthroughInstructions(action = {}) {
  const authored = Array.isArray(action.instructions) ? action.instructions
    : typeof action.instructions === 'string' ? action.instructions.split(/\r?\n/) : []
  const normalize = value => value.trim().replace(/\s+/g, ' ')
  const seen = new Set(typeof action.reason === 'string' ? [normalize(action.reason)] : [])
  return authored.filter(value => typeof value === 'string').map(value => value.trim()).filter(value => {
    const key = normalize(value)
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function setupWalkthroughOutcome(action = {}) {
  const execution = action.execution || 'pending'
  const manual = action.evidence?.level === 'user_attested' || execution === 'user_confirmed'
  const notApplicable = execution === 'not_applicable'
  const verified = !manual && action.verification === 'passed'
    && ['applied', 'already_present', 'passed'].includes(execution)
  if (execution === 'failed' || action.verification === 'failed') return { state: 'failed', label: manual ? 'A check failed after your manual confirmation' : 'Needs attention', complete: false, resolved: false, verified: false, manual }
  if (execution === 'partial' || action.verification === 'partial') return { state: 'partial', label: 'Partly applied; needs attention', complete: false, resolved: false, verified: false, manual }
  const settingsReview = setupSettingsReview(action.evidence, action.requires_runtime_verification === true, action.required_setting_keys)
  if (settingsReview && !settingsReview.verified) {
    if (action.deferred_by_user === true || execution === 'declined') return { state: 'deferred', label: 'Left for later', complete: false, resolved: false, verified: false, manual: false }
    return { state: settingsReview.state, label: settingsReview.label, complete: false, resolved: false, verified: false, manual: false }
  }
  if (notApplicable) return { state: 'not_required', label: 'Not needed for this setup', complete: true, resolved: true, verified: false, manual: false }
  if (verified) return { state: 'verified', label: 'Checked successfully', complete: true, resolved: true, verified: true, manual: false }
  if (manual) return { state: 'manual', label: 'Confirmed by you; not automatically checked', complete: false, resolved: true, verified: false, manual: true }
  if (action.deferred_by_user === true || execution === 'declined') return { state: 'deferred', label: 'Left for later', complete: false, resolved: false, verified: false, manual: false }
  if (execution === 'running') return { state: 'running', label: 'DUMB is working on this step', complete: false, resolved: false, verified: false, manual: false }
  if (execution === 'waiting_dependency') return { state: 'waiting', label: 'Waiting for another app or setup step', complete: false, resolved: false, verified: false, manual: false }
  if (['applied', 'already_present'].includes(execution) && ['not_checked', 'unavailable'].includes(action.verification)) {
    const verificationLabel = action.verification === 'unavailable'
      ? 'Configuration saved; automatic verification unavailable'
      : 'Configuration saved; not rechecked'
    return {
      state: 'saved_unverified',
      label: execution === 'already_present' && action.verification === 'unavailable'
        ? 'Already configured; automatic verification unavailable'
        : execution === 'already_present' ? 'Already configured; not rechecked' : verificationLabel,
      complete: false,
      resolved: true,
      verified: false,
      unverified: true,
      manual: false,
    }
  }
  if (['applied', 'already_present'].includes(execution)) return { state: 'unchecked', label: 'Configuration saved; connection not verified', complete: false, resolved: false, verified: false, manual: false }
  return { state: 'input', label: 'Ready for your review', complete: false, resolved: false, verified: false, manual: false }
}

export function setupRunVerificationLabel(run = {}) {
  const actions = run.actions || []
  const missingProof = actions.some(action => action.requires_runtime_verification === true && !setupWalkthroughOutcome(action).verified)
  if (run.status === 'complete' && missingProof) {
    const hasUnverifiedRuntimeSettings = actions.some(action => action.requires_runtime_verification === true && setupWalkthroughOutcome(action).unverified)
    const hasOtherMissingProof = actions.some(action => {
      if (action.requires_runtime_verification !== true) return false
      const outcome = setupWalkthroughOutcome(action)
      return !outcome.verified && !outcome.unverified
    })
    return hasUnverifiedRuntimeSettings && !hasOtherMissingProof
      ? 'Setup has saved settings without verification'
      : 'Setup needs attention'
  }
  return setupRunStatusLabel(run.status)
}

export function setupActionApplyFeedback(action = {}, { pending = false, changed = false, error = false } = {}) {
  if (pending) return { state: 'pending', title: 'Applying this step…', detail: 'Wait for DUMB to return the result. Other setup steps are applied separately.' }
  if (changed) return { state: 'changed', title: 'Your edits have not been applied', detail: 'Choose Apply configuration to send these changes for this step.' }
  if (error) return { state: action.requires_runtime_verification === true ? 'unconfirmed' : 'failed', title: 'DUMB could not confirm this request', detail: action.requires_runtime_verification === true ? 'Recheck this step to inspect the current state before requesting another change. This request has not confirmed the settings or active runtime.' : 'Review the request error below and retry this step. It has not been marked complete.' }
  const outcome = setupWalkthroughOutcome(action)
  if (outcome.verified) return { state: 'success', title: action.execution === 'already_present' ? 'Configuration already present and checked' : 'Configuration applied and checked', detail: 'This result is for this step. Continue to the next unfinished step to apply its configuration separately.' }
  if (outcome.state === 'partial') return { state: 'partial', title: 'Some changes may have been applied', detail: 'This step still needs attention. Review the result before retrying; later steps remain separate.' }
  if (outcome.state === 'failed') return { state: 'failed', title: 'This step needs attention', detail: 'Review the reported reason, correct the configuration and retry this step.' }
  if (outcome.state === 'running') return { state: 'pending', title: 'DUMB is still working on this step', detail: 'Wait for its returned result before treating this step as complete.' }
  if (outcome.state === 'restart') return { state: 'restart', title: 'Settings saved; restart still required', detail: 'Wait until playback has finished, restart this service from its service controls, then choose Recheck this step. The active runtime has not been verified.' }
  if (outcome.state === 'unconfirmed') return { state: 'unconfirmed', title: 'Some setting changes are unconfirmed', detail: 'Recheck this step to inspect the current state before requesting another change. This step has not been marked complete.' }
  if (outcome.state === 'saved_unverified') {
    const unavailable = action.verification === 'unavailable'
    return {
      state: 'saved_unverified',
      title: unavailable ? 'Configuration is saved; automatic verification is unavailable' : 'Configuration is saved; it has not been rechecked',
      detail: unavailable
        ? 'DUMB found this step configured, but this version cannot verify it automatically. It is not counted as unfinished; open Configured, not verified to review the limitation.'
        : 'DUMB found this step configured, but has not rechecked it. It is listed separately from unfinished tasks; choose Recheck this step when the app is available.',
    }
  }
  if (outcome.state === 'unchecked') return { state: 'unchecked', title: 'Configuration saved; check still needed', detail: 'DUMB has not verified this step. Recheck it before treating the connection as complete.' }
  return { state: 'input', title: 'This step still needs your input', detail: 'Review the reported requirement, then apply this step again. No completion has been confirmed.' }
}

// A rejected or incomplete library apply can return an older saved value.
// Keep the user's nonsecret library corrections until that step is verified.
export function setupDraftAfterApply(draft = {}, run = {}, action = {}, fields = []) {
  const allowed = new Set(setupActionFields(action, fields).map(field => field.key))
  const pending = Object.fromEntries(Object.entries(draft).filter(([key]) => !allowed.has(key)))
  const returned = (run.actions || []).find(item => item.id === action.id)
  const libraryKeys = new Set(setupActionFields(action, fields).filter(field => field.type === 'libraries').map(field => field.key))
  const corrections = setupWalkthroughOutcome(returned || {}).verified ? {} : Object.fromEntries(Object.entries(draft).filter(([key]) => libraryKeys.has(key)))
  return { ...editableSetupChoices(run.values || {}), ...pending, ...corrections }
}

const prerequisiteId = value => typeof value === 'string' ? value : value?.id

export function setupWalkthroughActions(run = {}, { serviceKey = '', instanceKey = '', includeOptionalChecks = false } = {}) {
  const actions = (run.actions || []).filter(action => action?.id && action.internal !== true)
  const remaining = new Map(actions.map((action, index) => [action.id, { action, index }]))
  const ordered = []
  while (remaining.size) {
    const ready = [...remaining.values()].filter(({ action }) => (action.prerequisites || []).every(value => !remaining.has(prerequisiteId(value))))
    const next = (ready.length ? ready : [...remaining.values()]).sort((left, right) => left.index - right.index)[0]
    ordered.push(next.action)
    remaining.delete(next.action.id)
  }
  return ordered.filter(action => setupActionMatchesService(action, serviceKey, instanceKey)
    && (includeOptionalChecks || action.explicit_only !== true))
}

export function setupWalkthroughPrerequisites(action = {}, run = {}) {
  const actions = new Map((run.actions || []).map(item => [item.id, item]))
  return (action.prerequisites || []).map(value => {
    const id = prerequisiteId(value)
    const prerequisite = actions.get(id)
    const outcome = prerequisite ? setupWalkthroughOutcome(prerequisite) : null
    return {
      id,
      label: prerequisite?.label || 'Another setup step',
      known: Boolean(prerequisite),
      ready: outcome?.complete === true,
      status: outcome?.label || 'DUMB will check this prerequisite before applying changes',
    }
  })
}

export function setupWalkthroughSummary(run = {}, options = {}) {
  const actions = setupWalkthroughActions(run, options)
  const outcomes = actions.map(action => ({ action, outcome: setupWalkthroughOutcome(action) }))
  return {
    total: actions.length,
    verified: outcomes.filter(item => item.outcome.verified).length,
    unverified: outcomes.filter(item => item.outcome.unverified).length,
    notRequired: outcomes.filter(item => item.outcome.state === 'not_required').length,
    manual: outcomes.filter(item => item.outcome.state === 'manual').length,
    confirmations: outcomes.filter(item => item.outcome.state === 'manual'),
    deferred: outcomes.filter(item => item.outcome.state === 'deferred').length,
    remaining: outcomes.filter(item => !item.outcome.resolved),
    requiredRemaining: outcomes.filter(item => item.action.required === true && !item.outcome.resolved).length,
  }
}

export function setupWalkthroughPreference(value, run = {}) {
  const runId = typeof run.run_id === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(run.run_id) ? run.run_id : null
  const sameRun = value?.runId === runId
  const active = typeof value?.activeActionId === 'string' && value.activeActionId.length <= 512
    && (run.actions || []).some(action => action.id === value.activeActionId) ? value.activeActionId : null
  return {
    runId,
    activeActionId: sameRun ? active : null,
    paused: sameRun && value?.paused === true,
    includeOptionalChecks: sameRun && value?.includeOptionalChecks === true,
  }
}

export function readSetupWalkthroughPreference(storage, run) {
  try { return setupWalkthroughPreference(JSON.parse(storage?.getItem(SETUP_WALKTHROUGH_STORAGE_KEY) || 'null'), run) }
  catch { return setupWalkthroughPreference(null, run) }
}

export function writeSetupWalkthroughPreference(storage, run, value) {
  const preference = setupWalkthroughPreference(value, run)
  try { if (preference.runId) storage?.setItem(SETUP_WALKTHROUGH_STORAGE_KEY, JSON.stringify(preference)) } catch { /* Navigation still works without browser storage. */ }
  return preference
}
