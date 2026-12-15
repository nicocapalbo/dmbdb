import assert from 'node:assert/strict'
import test from 'node:test'
import { onboardingAutomation, filterOnboardingAutomation, cleanuparrTransitionSupported } from '../helper/cleanuparr.js'
import { postgresMigrationSupported } from '../helper/backendCapabilities.js'
import { parseCleanuparrLogs } from '../helper/cleanuparrLogsParser.js'
import { injectCleanuparrDocument, prepareCleanuparrRequest } from '../server/utils/cleanuparrEmbedded.js'

const catalog = [{ key: 'sonarr' }, { key: 'neutarr' }, { key: 'cleanuparr' }]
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
