import assert from 'node:assert/strict'
import test from 'node:test'
import { onboardingAutomation, filterOnboardingAutomation, cleanuparrTransitionSupported, normalizeCleanuparrTransitionOptions, resolveCleanuparrTransitionSource, legacyNeutarrTransitionSources, cleanuparrTransitionNeedsAttention, cleanuparrPreparationRetryPayload, cleanuparrRemovedTargetRecoveryPreview, cleanuparrReplacementChoice } from '../helper/cleanuparr.js'
import { normalizeCleanuparrMigrationPreferences } from '../helper/cleanuparrMigrationPreferences.js'
import { normalizeNoticePreferences } from '../helper/noticePreferences.js'
import { postgresMigrationSupported } from '../helper/backendCapabilities.js'
import { parseCleanuparrLogs } from '../helper/cleanuparrLogsParser.js'
import { injectCleanuparrDocument, prepareCleanuparrRequest } from '../server/utils/cleanuparrEmbedded.js'

const catalog = [{ key: 'sonarr' }, { key: 'neutarr' }, { key: 'cleanuparr' }]
test('migration choices resolve exact service identity without instance_name or display-name guesses', () => {
  const sources = [{ instance: 'InfiniDysk', process_name: 'Nightly backlog', notice_subject: 'a'.repeat(64) }, { instance: 'Debrid', process_name: 'NeutArr Debrid', notice_subject: 'b'.repeat(64) }]
  const options = normalizeCleanuparrTransitionOptions({ protocol_version: 2, auto_create_target: true, sources, existing_targets: [] })
  assert.equal(resolveCleanuparrTransitionSource(options.sources, { processName: 'Nightly backlog' }), 'InfiniDysk')
  assert.equal(resolveCleanuparrTransitionSource(options.sources, { processName: 'NeutArr InfiniDysk' }), '')
  assert.equal(resolveCleanuparrTransitionSource(options.sources, { processName: 'Nightly backlog', sourceInstance: 'Debrid' }), '')
  assert.deepEqual(legacyNeutarrTransitionSources({ neutarr: { instances: { InfiniDysk: { process_name: 'Nightly backlog', enabled: true } } } }).map(row => row.instance), ['InfiniDysk'])
  assert.throws(() => normalizeCleanuparrTransitionOptions({ protocol_version: 2, auto_create_target: true, sources: [sources[0], sources[0]], existing_targets: [] }), /ambiguous/)
})
test('migration dismissal uses its own protocol and never contaminates global notice records', () => {
  const snapshot = { schema_version: 1, installation_id: 'fixture', principal_scope: 'account', principal_id: 'operator', server_time: 100, revision: 1,
    records: [{ kind: 'cleanuparr_migration', subject: 'a'.repeat(64), dismissed: true, snoozed_until: 0, seen_at: 0, updated_at: 100 }] }
  assert.equal(normalizeCleanuparrMigrationPreferences(snapshot).records.length, 1)
  assert.throws(() => normalizeNoticePreferences(snapshot), /Unsupported/)
  assert.throws(() => normalizeCleanuparrMigrationPreferences({ ...snapshot, records: [{ ...snapshot.records[0], subject: 'display-name-guess' }] }), /identity/)
})
test('safe paused preparation can be hidden while active or uncertain recovery retains a compact alert', () => {
  assert.equal(cleanuparrTransitionNeedsAttention({ status: 'prepared', prepared_id: 'saved' }), false)
  assert.equal(cleanuparrTransitionNeedsAttention({ status: 'cutover_complete', prepared_id: 'saved' }), false)
  assert.equal(cleanuparrTransitionNeedsAttention({ status: 'cutting_over', prepared_id: 'saved' }), true)
  assert.equal(cleanuparrTransitionNeedsAttention({ status: 'prepared', recovery_required: true }), true)
  assert.equal(cleanuparrTransitionNeedsAttention(null, true), true)
})
test('preparation retry accepts only the exact server-proved source and owned replacement payload', () => {
  const payload = { source_instance: 'InfiniDysk', target_instance: 'InfiniDysk', target_mode: 'create', source_fingerprint: 'source-proof', target_fingerprint: 'owned-target-proof' }
  const failed = { status: 'prepare_failed', target_instance: 'InfiniDysk', can_retry: true, retryable: true, retry_payload: payload }
  assert.deepEqual(cleanuparrPreparationRetryPayload(failed, 'InfiniDysk'), payload)
  assert.equal(cleanuparrPreparationRetryPayload(failed, 'Debrid'), null)
  assert.equal(cleanuparrPreparationRetryPayload({ ...failed, can_retry: false }, 'InfiniDysk'), null)
  assert.equal(cleanuparrPreparationRetryPayload({ ...failed, retry_payload: { ...payload, unrelated_choice: true } }, 'InfiniDysk'), null)
})
test('replacement onboarding requires capability and catalog while legacy backends keep their original contract', () => {
  assert.deepEqual(onboardingAutomation({}, catalog), { key: 'neutarr', label: 'NeutArr', flag: 'use_neutarr' })
  assert.deepEqual(onboardingAutomation({ cleanuparr_managed_service: true }, catalog), { key: 'cleanuparr', label: 'Cleanuparr', flag: 'use_cleanuparr' })
  assert.equal(onboardingAutomation({ cleanuparr_managed_service: true }, catalog.slice(0, 2)).key, null)
  assert.deepEqual(filterOnboardingAutomation(catalog, {}).map(row => row.key), ['sonarr', 'neutarr'])
  assert.deepEqual(filterOnboardingAutomation(catalog, { cleanuparr_managed_service: true }).map(row => row.key), ['sonarr', 'cleanuparr'])
  assert.equal(cleanuparrTransitionSupported({}), false)
})
test('Cleanuparr multi-store migration never falls back to the historical Arr allowlist', () => {
  assert.equal(postgresMigrationSupported({ postgres_migration: true }, 'cleanuparr'), false)
  const supported = { postgres_migration: true, postgres_migration_service_keys: ['cleanuparr'] }
  assert.equal(postgresMigrationSupported(supported, 'cleanuparr'), false)
  assert.equal(postgresMigrationSupported({ ...supported, cleanuparr_postgres_migration_scope_review: true }, 'cleanuparr'), true)
})
test('native Cleanuparr logs retain job/category fields, multiline errors and native timestamps', () => {
  const parsed = parseCleanuparrLogs([
    '[2026-12-15 20:01:02.123 WRN] [QueueCleaner] [Sonarr] Import needs review',
    'Dec 15, 2026 20:01:03 - INFO - Cleanuparr Automation subprocess: [2026-12-15 20:01:03.456 ERR] [Seeker] Request failed',
    'System.InvalidOperationException: example fixture',
    '   at Example.Method()',
    '2026-12-15 20:01:04.789 +00:00 [INF] [Startup] Listening',
  ], 'Cleanuparr Automation')
  assert.equal(parsed.length, 3)
  assert.equal(parsed[0].level, 'WARNING')
  assert.equal(parsed[0].message, '[QueueCleaner] [Sonarr] Import needs review')
  assert.equal(parsed[1].level, 'ERROR')
  assert.match(parsed[1].message, /Request failed\nSystem.InvalidOperationException.*\n   at Example.Method/)
  assert.equal(parsed[2].timestamp.toISOString(), '2026-12-15T20:01:04.789Z')
})
const jwt = claims => 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.c2ln'
test('embedded native requests retain only Cleanuparr bearer credentials and never dashboard cookies/API keys', () => {
  for (const authorization of ['Bearer dashboard-token', 'Bearer ' + jwt({ iss: 'DUMB', aud: 'DUMB' }), 'Basic ZXhhbXBsZQ==']) {
    const req = { headers: { cookie: 'dumb_access_token=private', authorization, 'x-api-key': 'private', 'x-dumb-ui-service': 'cleanuparr_a' } }
    prepareCleanuparrRequest(req, 'cleanuparr_a')
    assert.deepEqual(req.headers, {})
  }
  const authorization = 'Bearer ' + jwt({ iss: 'Cleanuparr', aud: 'Cleanuparr' })
  const req = { headers: { authorization, cookie: 'unrelated=private' } }
  prepareCleanuparrRequest(req, 'cleanuparr_a')
  assert.deepEqual(req.headers, { authorization })
})
test('embedded native base is rewritten before Angular boots without adopting shared browser tokens', () => {
  const document = injectCleanuparrDocument('<html><head><script>window[\'_server_base_path\'] = \'/cleanuparr\';</script></head><body></body></html>', 'Cleanuparr A')
  assert.match(document, /window\["_server_base_path"\]="\/ui\/cleanuparr_a"/)
  assert.doesNotMatch(document, /_server_base_path[^;]*=\s*'\/cleanuparr'/)
  assert.match(document, /dumb_cleanuparr_/)
})


test('blocked replacement readiness preserves the exact source catalog and stays instance-scoped', () => {
  const sources = [{ instance: 'InfiniDysk', process_name: 'NeutArr InfiniDysk', notice_subject: 'a'.repeat(64) }]
  const options = normalizeCleanuparrTransitionOptions({ protocol_version: 2, auto_create_target: true, sources, source_instance: 'InfiniDysk', existing_targets: [], suggested_target: null,
    target_status: { status: 'blocked', instance: 'InfiniDysk', reason_code: 'target_review_required', message: 'Review the retained replacement.' } })
  assert.equal(resolveCleanuparrTransitionSource(options.sources, { processName: 'NeutArr InfiniDysk', sourceInstance: 'InfiniDysk' }), 'InfiniDysk')
  assert.equal(options.target_status.status, 'blocked')
  assert.equal(options.target_status.instance, 'InfiniDysk')
  assert.equal(options.suggested_target, null)
  assert.equal(options.sources[0].notice_subject, 'a'.repeat(64))
})
test('older proposal responses remain readable while malformed target readiness never erases sources', () => {
  const sources = [{ instance: 'media', process_name: 'Nightly backlog' }]
  const input = { protocol_version: 2, auto_create_target: true, sources, existing_targets: [], suggested_target: { instance: 'media' } }
  assert.equal(normalizeCleanuparrTransitionOptions(input).target_status.status, 'ready')
  const unknown = normalizeCleanuparrTransitionOptions({ ...input, target_status: { status: 'ready', instance: 'another' } })
  assert.deepEqual(unknown.sources.map(row => row.instance), ['media'])
  assert.equal(unknown.target_status.status, 'blocked')
  assert.equal(unknown.target_status.instance, null)
  assert.equal(unknown.target_status.reason_code, 'target_status_unconfirmed')
})


test('fresh removed-target recovery requires explicit server eligibility and a confirmed preview proof', () => {
  const input = { protocol_version: 2, auto_create_target: true, sources: [{ instance: 'media', process_name: 'NeutArr media' }], existing_targets: [], suggested_target: null,
    target_status: { status: 'blocked', instance: 'media', recovery: { eligible: true, kind: 'removed_failed_target', previous_prepared_ids: ['retained-old-job'] } } }
  assert.equal(normalizeCleanuparrTransitionOptions(input).target_status.recovery.eligible, true)
  assert.equal(normalizeCleanuparrTransitionOptions({ ...input, target_status: { ...input.target_status, recovery: { ...input.target_status.recovery, previous_prepared_ids: [] } } }).target_status.recovery.eligible, false)
  const preview = { status: 'preview', recovery: { kind: 'removed_failed_target', fingerprint: 'opaque-recovery-proof', confirmation_required: true, previous_prepared_ids: ['retained-old-job'] } }
  assert.equal(cleanuparrRemovedTargetRecoveryPreview(preview).fingerprint, 'opaque-recovery-proof')
  assert.equal(cleanuparrRemovedTargetRecoveryPreview({ ...preview, status: 'prepare_failed' }), null)
  assert.equal(cleanuparrRemovedTargetRecoveryPreview({ ...preview, recovery: { ...preview.recovery, confirmation_required: false } }), null)
  assert.equal(cleanuparrRemovedTargetRecoveryPreview({ ...preview, recovery: { ...preview.recovery, fingerprint: '' } }), null)
})


test('replacement choice comes only from consistent public mode, not post-provision existence', () => {
  assert.equal(cleanuparrReplacementChoice({ status: 'prepared', target_mode: 'create', target_creation: { target_mode: 'create', exists: true, would_create: false } }), 'Replacement choice: a new Cleanuparr instance.')
  assert.equal(cleanuparrReplacementChoice({ status: 'prepared', target_mode: 'existing', target_creation: { target_mode: 'existing', would_create: true } }), 'Replacement choice: an existing Cleanuparr instance.')
  assert.equal(cleanuparrReplacementChoice({ target_creation: { target_mode: 'create', would_create: false } }), 'Replacement choice: a new Cleanuparr instance.')
  for (const result of [{ target_creation: { would_create: true } }, { target_creation: { would_create: false } }, { target_mode: 'create', target_creation: { target_mode: 'existing' } }, { target_mode: 'unknown', target_creation: { target_mode: 'create' } }]) assert.equal(cleanuparrReplacementChoice(result), 'Review the selected Cleanuparr replacement and its saved migration status.')
  assert.doesNotMatch(cleanuparrReplacementChoice({ status: 'cutover_complete', target_mode: 'create', target_creation: { would_create: false } }), /paused|will be created/i)
})
