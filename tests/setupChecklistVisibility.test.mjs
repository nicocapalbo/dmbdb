import test from 'node:test'
import assert from 'node:assert/strict'
import { SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY, normalizeSetupChecklistVisibility, setupChecklistDismissed, readSetupChecklistVisibility, saveSetupChecklistDismissal, restoreSetupChecklistVisibility } from '../helper/setupChecklistVisibility.js'

const fixture = () => {
  const values = new Map()
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
}

test('dismissal persists only explicit current-run navigation metadata without setup credentials or expiry', () => {
  const storage = fixture()
  const run = { run_id: 'saved-setup_1', values: { password: 'private-form-value' }, actions: [{ api_key: 'private-api-key' }] }
  const saved = saveSetupChecklistDismissal(storage, run)
  assert.equal(setupChecklistDismissed(saved, run), true)
  assert.deepEqual(readSetupChecklistVisibility(storage), { available: true, preference: saved })
  assert.equal(setupChecklistDismissed(saved, { ...run, run_id: 'another-setup' }), false)
  assert.equal(setupChecklistDismissed(saved, { run_id: '../invalid' }), false)
  assert.doesNotMatch(storage.getItem(SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY), /password|private|api_key|actions|values|expir|ttl/i)
  assert.deepEqual(Object.keys(JSON.parse(storage.getItem(SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY))).sort(), ['hidden', 'runId', 'schema_version', 'user_applied'])
})

test('malformed, old automatic flags and invalid run identities fail open', () => {
  const storage = fixture()
  for (const value of ['{', 'true', '[]', 'null', JSON.stringify({ hidden: true }), JSON.stringify({ schema_version: 1, hidden: true, runId: 'run' }), JSON.stringify({ schema_version: 2, user_applied: true, hidden: true, runId: 'run' })]) {
    storage.setItem(SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY, value)
    assert.equal(readSetupChecklistVisibility(storage).preference, null)
  }
  for (const id of [null, '', '../run', 'x'.repeat(129), 12, 'run with spaces']) {
    assert.equal(saveSetupChecklistDismissal(storage, { run_id: id }), null)
    assert.equal(normalizeSetupChecklistVisibility({ schema_version: 1, user_applied: true, hidden: true, runId: id }), null)
  }
})

test('denied and silently discarded writes cannot be reported as permanent dismissal', () => {
  const denied = { getItem() { throw Error('Storage unavailable') }, setItem() { throw Error('Storage unavailable') }, removeItem() { throw Error('Storage unavailable') } }
  assert.deepEqual(readSetupChecklistVisibility(denied), { available: false, preference: null })
  assert.equal(saveSetupChecklistDismissal(denied, { run_id: 'run' }), null)
  assert.equal(saveSetupChecklistDismissal({ getItem: () => null, setItem() {} }, { run_id: 'run' }), null)
  assert.equal(restoreSetupChecklistVisibility(denied, 'run'), false)
  assert.equal(saveSetupChecklistDismissal(null, { run_id: 'run' }), null)
})

test('restoring a checklist removes only the reviewed run preference and verifies storage', () => {
  const storage = fixture()
  saveSetupChecklistDismissal(storage, { run_id: 'run-one' })
  assert.equal(restoreSetupChecklistVisibility(storage, 'another-run'), false)
  assert.equal(setupChecklistDismissed(readSetupChecklistVisibility(storage).preference, { run_id: 'run-one' }), true)
  assert.equal(restoreSetupChecklistVisibility({ ...storage, removeItem() {} }, 'run-one'), false)
  assert.equal(restoreSetupChecklistVisibility(storage, 'run-one'), true)
  assert.equal(storage.getItem(SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY), null)
})
