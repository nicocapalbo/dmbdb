import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { createPinia } from 'pinia'
import { groupOnboardingServices } from '../helper/onboardingServiceGroups.js'
import { sourceOptionUpdates } from '../helper/sourceSelection.js'
import { configuredSourceTargetInstalled, resolveConfiguredSourceTarget } from '../helper/configuredSourceTarget.js'
import { buildSettingsUtilityCatalog } from '../helper/settingsUtilities.js'

const storeSource = fs.readFileSync(new URL('../stores/onboarding.js', import.meta.url), 'utf8')
  .replace("import { defineStore } from 'pinia'", 'import { defineStore } from ' + JSON.stringify(import.meta.resolve('pinia')))
  .replace("import useService from '~/services/useService.js'", "const useService = () => { throw new Error('Unexpected network request') }")
  .replace("import { useProcessesStore } from '~/stores/processes.js'", "const useProcessesStore = () => ({ projectName: 'DUMB' })")
  .replace("import { useSetupArrangementsStore } from '~/stores/setupArrangements.js'", 'const useSetupArrangementsStore = () => ({})')
  .replace(/from ['"]~\/([^'"]+\.js)['"]/g, (_match, file) => 'from ' + JSON.stringify(new URL('../' + file, import.meta.url).href))
const { useOnboardingStore } = await import('data:text/javascript;base64,' + Buffer.from(storeSource).toString('base64'))
const defaults = { port: 8789, config_dir: '/chaptarr/config', release_version_enabled: false, release_version: 'latest', branch_enabled: false, branch: 'develop', commit_sha: '' }
const metadata = { key: 'chaptarr', name: 'Chaptarr', service_options: defaults }
function makeStore(advertised = true) {
  const store = useOnboardingStore(createPinia())
  store._coreMeta = []
  store._optionalMeta = advertised ? [structuredClone(metadata)] : []
  store.optionalServices = advertised ? ['chaptarr'] : []
  return store
}

test('Chaptarr is optional library automation with advertised path and source options retained in review', () => {
  const store = makeStore()
  assert.equal(groupOnboardingServices([metadata])[0].key, 'library-automation')
  assert.deepEqual(store.servicesMetaWithOptions, ['chaptarr'])
  store.setUserServiceOptions('chaptarr', { port: 8790, config_dir: '/example/books/config' })
  const commit = 'a'.repeat(40)
  store.setUserServiceOptions('chaptarr', sourceOptionUpdates('commit_sha', commit, defaults))
  assert.deepEqual(store.reviewPayload.optional_services, ['chaptarr'])
  const options = store.reviewPayload.optional_service_options.chaptarr
  assert.equal(options.port, 8790)
  assert.equal(options.config_dir, '/example/books/config')
  assert.equal(resolveConfiguredSourceTarget({ ...defaults, ...options }, 'chaptarr').value, commit)
  store.setUserServiceOptions('chaptarr', sourceOptionUpdates('branch_enabled', true, { ...defaults, ...options }))
  const target = resolveConfiguredSourceTarget({ ...defaults, ...store.reviewPayload.optional_service_options.chaptarr }, 'chaptarr')
  assert.equal(target.kind, 'branch')
  assert.equal(target.value, 'develop')
  assert.equal(configuredSourceTargetInstalled(target, { configured_target_kind: 'branch', configured_target_installed: true, current_version: 'develop-abc', available_version: 'develop-def' }), false)
})

test('older backend catalogs never acquire Chaptarr options or database actions from frontend fallbacks', () => {
  const store = makeStore(false)
  store.setUserServiceOptions('chaptarr', { port: 8790, commit_sha: 'a'.repeat(40) })
  assert.deepEqual(store.servicesMetaWithOptions, [])
  assert.deepEqual(store.reviewPayload.optional_services, [])
  assert.deepEqual(store.reviewPayload.optional_service_options, {})
  assert.deepEqual(buildSettingsUtilityCatalog({ processes: [{ config_key: 'chaptarr', process_name: 'Chaptarr', enabled: true, config: { enabled: true } }], capabilities: { database_health_metrics: true, postgres_migration: true, arr_postgres_migration: true } }), [])
})

test('Chaptarr database health uses explicit capability advertisement without enabling unsupported migration', () => {
  const rows = buildSettingsUtilityCatalog({ processes: [{ config_key: 'chaptarr', process_name: 'Chaptarr', enabled: true, config: { enabled: true } }], capabilities: { database_health_metrics: true, database_health_service_keys: ['chaptarr'], postgres_migration: true } })
  assert.deepEqual(rows[0].tools.map(tool => tool.id), ['database-health'])
})

test('Chaptarr native Arr log dispatch preserves native time, severity and multiline diagnostics', async () => {
  const source = fs.readFileSync(new URL('../helper/ServiceTypeLP.js', import.meta.url), 'utf8')
    .replace('import { SERVICE_KEY } from "~/constants/enums.js";', 'const SERVICE_KEY = {}')
    .replace(/import \{ logsParser } from ["']~\/helper\/logsParser\.js["'];/, 'const logsParser = () => []')
    .replace(/from ["']~\/helper\/([^"']+\.js)["']/g, (_match, file) => 'from ' + JSON.stringify(new URL('../helper/' + file, import.meta.url).href))
  const { serviceTypeLP } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
  const [sport] = serviceTypeLP({ serviceKey: 'sportarr', processName: 'Sports', logsRaw: '[2026-12-12 16:00:00.123 +02:00] [WRN] Event delayed\nRetry later' })
  assert.equal(sport.timestamp.toISOString(), '2026-12-12T14:00:00.123Z')
  assert.equal(sport.level, 'WARN')
  assert.equal(sport.message, 'Event delayed\nRetry later')
  const [entry] = serviceTypeLP({ serviceKey: 'chaptarr', processName: 'Custom book manager', logsRaw: '2026-12-12 16:00:00.123|ERROR|ImportService|Import failed\nDiagnostic continuation' })
  assert.equal(entry.timestamp.getTime(), new Date('2026-12-12T16:00:00.123').getTime())
  assert.equal(entry.level, 'ERROR')
  assert.equal(entry.process, 'ImportService')
  assert.match(entry.message, /Import failed\nDiagnostic continuation/)
})


test('Chaptarr migration eligibility requires an explicit new-backend service advertisement', () => {
  const process = { config_key: 'chaptarr', process_name: 'Chaptarr', enabled: true, config: { enabled: true } }
  for (const capabilities of [null, { postgres_migration: true }, { arr_postgres_migration: true },
    { postgres_migration: true, postgres_migration_service_keys: [] },
    { postgres_migration: true, postgres_migration_service_keys: ['sonarr'] },
    { postgres_migration: true, postgres_migration_service_keys: ['chaptarr'] },
    { postgres_migration: true, postgres_migration_service_keys: ['chaptarr'], chaptarr_postgres_migration_scope_review: 'true' },
    { postgres_migration: 'true', postgres_migration_service_keys: ['chaptarr'] }]) {
    const rows = buildSettingsUtilityCatalog({ processes: [process], capabilities })
    assert.equal(rows.some(row => row.tools.some(tool => tool.id === 'database-migration')), false)
  }
  const rows = buildSettingsUtilityCatalog({ processes: [process], capabilities: { postgres_migration: true, postgres_migration_service_keys: ['chaptarr'], chaptarr_postgres_migration_scope_review: true } })
  assert.deepEqual(rows[0].tools.map(tool => tool.id), ['database-migration'])
})
