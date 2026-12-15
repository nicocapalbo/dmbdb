import assert from 'node:assert/strict'
import test from 'node:test'
import { createNoticePreferencesController, initialNoticePreferences, normalizeNoticePreferences } from '../helper/noticePreferences.js'
import { normalizeStartupHistoryPreferences } from '../helper/startupHistoryPreferences.js'
const row = { kind: 'startup_history', subject: 'b'.repeat(64), dismissed: true, snoozed_until: 0, seen_at: 0, updated_at: 100 }
const snapshot = (records = []) => ({ schema_version: 1, installation_id: 'installation_A', principal_scope: 'shared', principal_id: 'principal_A', server_time: 100, revision: 1, records })
test('startup history uses its own bounded schema without teaching the old notice protocol a new kind', () => {
  assert.equal(normalizeStartupHistoryPreferences(snapshot([row])).records[0].kind, 'startup_history')
  assert.throws(() => normalizeNoticePreferences(snapshot([row])))
  assert.throws(() => normalizeStartupHistoryPreferences(snapshot([{ ...row, kind: 'project_update' }])))
  assert.throws(() => normalizeStartupHistoryPreferences(snapshot([{ ...row, subject: 'invalid' }])))
  assert.throws(() => normalizeStartupHistoryPreferences(snapshot([{ ...row, snoozed_until: 100 }])))
  assert.throws(() => normalizeStartupHistoryPreferences(snapshot([row, { ...row, subject: 'c'.repeat(64) }])))
})
test('unsupported startup history never selects browser fallback and never accesses preference storage', async () => {
  const state = initialNoticePreferences(); let requests = 0
  const model = createNoticePreferencesController({ state, legacyBrowser: false, normalizeSnapshot: normalizeStartupHistoryPreferences,
    repository: { get: async () => { requests++; return snapshot() }, patch: async () => { requests++; return snapshot() } }, getCapabilities: async () => ({ notice_preferences: false }) })
  await model.ensureLoaded()
  assert.equal(state.mode, 'unsupported')
  assert.equal(await model.change('startup_history', row.subject, 'dismiss'), false)
  assert.equal(requests, 0)
})
