import assert from 'node:assert/strict'
import test from 'node:test'
import { setupConsentFields, setupConsentValues, setupFormValues, setupActionDraftValues } from '../helper/setupActionConsent.js'
import { setupGuidanceGroups, setupGuidedDecisions } from '../helper/setupGuidance.js'
import { setupBooleanLabel, setupSettingChanges, setupSettingsReview } from '../helper/setupSettingChanges.js'
import { setupWalkthroughOutcome, setupActionApplyFeedback, setupWalkthroughSummary, setupRunVerificationLabel } from '../helper/setupWalkthrough.js'
const fields = [{ key: 'silo::api_key', type: 'password' }, ...['disable_empty_trash', 'disable_autoscan'].map(key => ({ key: 'silo::' + key, type: 'boolean', transient_consent: true, default: false }))]
const rows = (extra = {}) => ['trash', 'autoscan'].map(key => ({ key, label: key, current: false, requested: false, state: 'unchanged', ...extra }))

test('one-request agreements never inherit stored/default values or direct checklist retries', () => {
  const cached = { 'silo::api_key': 'configured-test-key', 'silo::disable_empty_trash': true, 'silo::disable_autoscan': true }
  assert.equal(setupConsentFields(fields).length, 2)
  assert.deepEqual(setupFormValues(fields, cached), { 'silo::api_key': 'configured-test-key' })
  assert.deepEqual(setupConsentValues(fields), { 'silo::disable_empty_trash': false, 'silo::disable_autoscan': false })
  assert.deepEqual(setupConsentValues(fields, cached, 'preview'), { 'silo::disable_empty_trash': false, 'silo::disable_autoscan': false })
  assert.deepEqual(setupConsentValues(fields, { 'silo::disable_empty_trash': true }), { 'silo::disable_empty_trash': true, 'silo::disable_autoscan': false })
  assert.deepEqual(setupActionDraftValues({ input_fields: fields.map(field => field.key) }, fields, cached), { 'silo::api_key': 'configured-test-key' })
})

test('saved settings and contradictory passed actions cannot become ready before active runtime and restart verification', () => {
  for (const evidence of [
    { setting_changes: rows(), restart_required: true, runtime_verified: false },
    { setting_changes: rows(), restart_required: false, runtime_verified: false },
    { setting_changes: rows(), restart_required: null, runtime_verified: true },
    { setting_changes: rows({ current: true }), restart_required: false, runtime_verified: true },
    { setting_changes: rows({ state: 'unconfirmed' }), restart_required: false, runtime_verified: true },
  ]) {
    const action = { id: 'protection', execution: 'applied', verification: 'passed', required: true, evidence }
    assert.equal(setupWalkthroughOutcome(action).verified, false)
    assert.equal(setupWalkthroughOutcome(action).complete, false)
    assert.equal(setupWalkthroughSummary({ actions: [action] }).requiredRemaining, 1)
    assert.notEqual(setupActionApplyFeedback(action).state, 'success')
  }
  const deferred = { id: 'protection', requires_runtime_verification: true, execution: 'waiting_input', deferred_by_user: true, required: true }
  assert.equal(setupWalkthroughOutcome(deferred).state, 'deferred')
  assert.equal(setupWalkthroughSummary({ actions: [deferred] }).deferred, 1)
  assert.equal(setupWalkthroughSummary({ actions: [deferred] }).requiredRemaining, 1)
  const ready = { setting_changes: rows(), restart_required: false, runtime_verified: true }
  assert.equal(setupSettingsReview(ready).verified, true)
  assert.equal(setupSettingsReview({ ...ready, setting_changes: ready.setting_changes.slice(0, 1) }, true, ['trash', 'autoscan']).verified, false)
  assert.equal(setupSettingsReview(ready, true, ['trash', 'autoscan']).verified, true)
  assert.equal(setupSettingsReview(ready, true, []).verified, false)
  assert.equal(setupWalkthroughOutcome({ execution: 'applied', verification: 'passed', evidence: ready }).verified, true)
})

test('setting results retain changed, unchanged, partial and unconfirmed boundaries without raw native data', () => {
  const partial = { setting_changes: [...rows({ state: 'changed' }).slice(0, 1), ...rows({ state: 'unconfirmed', current: null }).slice(1)], restart_required: true, runtime_verified: false }
  assert.equal(setupSettingsReview(partial).state, 'partial')
  assert.equal(setupSettingChanges({ setting_changes: [{ key: 'unknown', current: 'private-native-value', requested: {}, state: '__proto__' }] })[0].stateLabel, 'Unconfirmed')
  assert.equal(setupSettingChanges({ setting_changes: [{ key: 'unknown', current: 'private-native-value' }] })[0].current, null)
  assert.equal(setupSettingsReview({}), null)
  assert.equal(setupSettingsReview({}, true).verified, false)
  assert.equal(setupRunVerificationLabel({ status: 'complete', actions: [{ requires_runtime_verification: true, execution: 'applied', verification: 'passed' }] }), 'Setup needs attention')
  assert.equal(setupRunVerificationLabel({ status: 'complete', actions: [{ execution: 'applied', verification: 'passed' }] }), 'Setup actions completed')
  assert.equal(setupActionApplyFeedback({ requires_runtime_verification: true }, { error: true }).state, 'unconfirmed')
  assert.match(setupActionApplyFeedback({ requires_runtime_verification: true }, { error: true }).detail, /Recheck this step/)
  assert.equal(setupWalkthroughOutcome({ requires_runtime_verification: true, execution: 'applied', verification: 'passed' }).verified, false)
  assert.equal(setupSettingsReview({ setting_changes: null }), null)
  assert.equal(setupBooleanLabel(null), 'Unconfirmed')
  assert.equal(setupBooleanLabel(false), 'Off')
  assert.equal(setupBooleanLabel(true), 'On')
  assert.equal(setupWalkthroughOutcome({ execution: 'applied', verification: 'passed' }).verified, true, 'Older API actions retain their existing verification contract')
})

test('global setup guidance excludes one-request agreements without altering ordinary drafts', () => {
  const draft = { 'silo::api_key': 'draft-test-key', 'silo::libraries': [{ name: 'Movies', paths: ['/mnt/media/Movies'] }] }
  const before = structuredClone(draft)
  const actions = [{ id: 'silo::protection', input_fields: fields.map(field => field.key), automation: 'after_input' }]
  const groups = setupGuidanceGroups({ services: [{ id: 'silo', service_key: 'silo', name: 'Silo Server' }] }, fields)
  assert.deepEqual(groups.flatMap(group => group.fields.map(field => field.key)), ['silo::api_key'])
  const decisions = setupGuidedDecisions({ fields, actions, values: draft, includeOptional: true })
  assert.deepEqual(decisions.map(decision => decision.key), ['silo::api_key'])
  assert.deepEqual(draft, before)
})
