import assert from 'node:assert/strict'
import test from 'node:test'
import { setupActionApplyFeedback, setupWalkthroughOutcome, setupDraftAfterApply } from '../helper/setupWalkthrough.js'
import { setupActionFields } from '../helper/setupArrangements.js'
import { setupFieldGuidance } from '../helper/setupGuidance.js'

test('apply feedback separates accepted checks, unchecked saves, unfinished input, partial results and failures', () => {
  for (const [action, state] of [
    [{ execution: 'applied', verification: 'passed' }, 'success'],
    [{ execution: 'already_present', verification: 'passed' }, 'success'],
    [{ execution: 'applied', verification: 'not_checked' }, 'saved_unverified'],
    [{ execution: 'waiting_input' }, 'input'],
    [{ execution: 'failed', verification: 'passed' }, 'failed'],
    [{ execution: 'partial', verification: 'passed' }, 'partial'],
    [{ execution: 'applied', verification: 'partial' }, 'partial'],
    [{ execution: 'running' }, 'pending'],
  ]) assert.equal(setupActionApplyFeedback(action).state, state)
  assert.equal(setupActionApplyFeedback({}, { pending: true }).state, 'pending')
  assert.equal(setupActionApplyFeedback({}, { changed: true }).state, 'changed')
  assert.equal(setupActionApplyFeedback({ execution: 'applied', verification: 'passed' }, { error: true }).state, 'failed')
  assert.equal(setupWalkthroughOutcome({ execution: 'partial', verification: 'passed' }).complete, false)
})

test('Silo action forms only include advertised fields and keep the independent library action explicit', () => {
  const fields = ['admin_username', 'admin_email', 'admin_password', 'api_key', 'libraries', 'save_protection_key'].map(name => ({ key: 'silo::' + name }))
  assert.deepEqual(setupActionFields({ input_fields: ['silo::admin_username', 'silo::admin_email', 'silo::admin_password', 'silo::api_key'] }, fields).map(field => field.key), ['silo::admin_username', 'silo::admin_email', 'silo::admin_password', 'silo::api_key'])
  assert.deepEqual(setupActionFields({ input_fields: ['silo::libraries', 'silo::api_key'] }, fields).map(field => field.key), ['silo::api_key', 'silo::libraries'])
  const library = { key: 'silo::libraries', service_key: 'silo', type: 'libraries', supports_scan_on_create: true, requires_scan_on_create: true }
  assert.match(setupFieldGuidance(library, { fields: [library] }).description, /both creation and scan approval/)
  assert.equal(setupFieldGuidance({ ...library, optional: true, step_required: true }, { fields: [library] }).requirementLabel, 'Needed for this step')
})

test('incomplete library responses preserve local folder corrections while verified results and cleared secrets remain canonical', () => {
  const action = { id: 'silo::libraries', input_fields: ['silo::libraries', 'silo::api_key'] }
  const fields = [{ key: 'silo::libraries', type: 'libraries' }, { key: 'silo::api_key', type: 'password' }]
  const chosen = [{ name: 'Movies', paths: ['/mnt/media/Movies', '/mnt/media/Movies/Kids'], scan_on_create: false }]
  const draft = { 'silo::libraries': chosen, 'silo::api_key': 'private-local-key', 'other::choice': 'kept' }
  const run = { values: { 'silo::libraries': [], 'silo::api_key': '[configured]' }, actions: [{ id: action.id, execution: 'waiting_input', verification: 'not_checked' }] }
  const retained = setupDraftAfterApply(draft, run, action, fields)
  assert.deepEqual(retained['silo::libraries'], chosen)
  assert.equal(retained['other::choice'], 'kept')
  assert.equal(Object.hasOwn(retained, 'silo::api_key'), false)
  run.actions[0] = { id: action.id, execution: 'applied', verification: 'passed' }
  assert.deepEqual(setupDraftAfterApply(draft, run, action, fields)['silo::libraries'], [])
})
