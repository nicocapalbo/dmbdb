import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { createPinia } from 'pinia'
import { sourceOptionUpdates } from '../helper/sourceSelection.js'
import { setupChecklistGroups } from '../helper/setupChecklistPresentation.js'
import { buildSettingsUtilityCatalog } from '../helper/settingsUtilities.js'

const source = fs.readFileSync(new URL('../stores/onboarding.js', import.meta.url), 'utf8')
  .replace("import { defineStore } from 'pinia'", `import { defineStore } from ${JSON.stringify(import.meta.resolve('pinia'))}`)
  .replace("import useService from '~/services/useService.js'", "const useService = () => { throw new Error('Unexpected network request') }")
  .replace("import { useProcessesStore } from '~/stores/processes.js'", "const useProcessesStore = () => ({ projectName: 'DUMB' })")
  .replace("import { useSetupArrangementsStore } from '~/stores/setupArrangements.js'", 'const useSetupArrangementsStore = () => ({})')
  .replace(/from ['"]~\/([^'"]+\.js)['"]/g, (_match, file) => 'from ' + JSON.stringify(new URL('../' + file, import.meta.url).href))
const { useOnboardingStore } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
const defaults = {
  release_version_enabled: true, release_version: 'v5.0.0', branch_enabled: false,
  branch: 'main', commit_sha: '', mount_backend: 'auto', battery_mode: 'auto',
}
const choices = {
  mount_backend: [{ value: 'auto', label: 'Auto' }, { value: 'builtin', label: 'CLI Debrid engine' }],
  battery_mode: [{ value: 'auto', label: 'Auto' }, { value: 'embedded', label: 'Embedded' }],
}
const makeStore = (dependencies = []) => {
  const store = useOnboardingStore(createPinia())
  store.coreServices = [{ name: 'cli_debrid' }]
  store._coreMeta = [{
    key: 'cli_debrid', name: 'CLI Debrid', dependencies,
    service_options: { cli_debrid: { ...defaults }, cli_battery: { port: 5001 }, phalanx_db: { port: 5002 } },
    service_option_choices: { cli_debrid: structuredClone(choices) },
  }]
  return store
}

test('CLI Debrid options expose only advertised choices without changing the stable service identity', () => {
  const store = makeStore()
  store.step = store.wizardSteps.findIndex(step => step.serviceKey === 'cli_debrid') + 1
  assert.equal(store.currentServiceOptions.key, 'cli_debrid')
  assert.deepEqual(store.currentServiceOptions.choices, choices)
  assert.equal(store.reviewPayload.core_services[0].name, 'cli_debrid')
  assert.deepEqual(store._userServiceOptions, {})
})

test('embedded CLI Debrid drops retained standalone dependency edits without mutating their saved drafts', () => {
  const store = makeStore()
  store._userServiceOptions = {
    cli_debrid: { ...defaults, release_version: 'v5.0.1' },
    'cli_debrid.cli_battery': { port: 5111 },
    'cli_debrid.cli_battery::Archive': { port: 5222 },
    'cli_debrid.phalanx_db': { port: 5333 },
  }
  const before = JSON.parse(JSON.stringify(store._userServiceOptions))
  const payload = store.reviewPayload.core_services[0]
  assert.deepEqual(Object.keys(payload.service_options), ['cli_debrid'])
  assert.equal(payload.service_options.cli_debrid.release_version, 'v5.0.1')
  assert.deepEqual(store.allServicesMeta, ['cli_debrid'])
  assert.deepEqual(store.servicesMetaWithOptions, ['cli_debrid'])
  assert.deepEqual(store._userServiceOptions, before)
})

test('legacy and custom topology keeps only the dependencies actually advertised by DUMB', () => {
  const store = makeStore(['cli_battery'])
  store._userServiceOptions = {
    'cli_debrid.cli_battery': { port: 5111, command: ['/custom/battery'] },
    'cli_debrid.phalanx_db': { port: 5333 },
  }
  assert.deepEqual(store.reviewPayload.core_services[0].service_options, { cli_battery: { port: 5111, command: ['/custom/battery'] } })
  assert.ok(store.servicesMetaWithOptions.includes('cli_debrid.cli_battery'))
  delete store._coreMeta[0].dependencies
  assert.deepEqual(Object.keys(store.reviewPayload.core_services[0].service_options), ['cli_battery', 'phalanx_db'])
})

test('CLI Debrid release, branch and exact source edits retain their selected targets in review', () => {
  const store = makeStore()
  const effective = () => ({ ...defaults, ...store.reviewPayload.core_services[0].service_options.cli_debrid })
  store.setUserServiceOptions('cli_debrid', sourceOptionUpdates('branch', 'feature/legacy', defaults))
  store.setUserServiceOptions('cli_debrid', sourceOptionUpdates('branch_enabled', true, effective()))
  assert.equal(effective().branch, 'feature/legacy')
  assert.equal(effective().branch_enabled, true)
  assert.equal(effective().release_version_enabled, false)
  const sha = 'a'.repeat(40)
  store.setUserServiceOptions('cli_debrid', sourceOptionUpdates('commit_sha', sha.toUpperCase(), effective()))
  assert.equal(effective().commit_sha, sha)
  assert.equal(effective().branch_enabled, false)
  store.setUserServiceOptions('cli_debrid', sourceOptionUpdates('release_version', 'v5.0.2', effective()))
  store.setUserServiceOptions('cli_debrid', sourceOptionUpdates('release_version_enabled', true, effective()))
  assert.equal(effective().release_version, 'v5.0.2')
  assert.equal(effective().commit_sha, '')
})

test('CLI Debrid keeps its service identity and default symlink data path', () => {
  const action = { id: 'cli_debrid::account', service_key: 'cli_debrid', source: 'cli_debrid' }
  assert.equal(setupChecklistGroups([action])[0].label, 'CLI Debrid')
  assert.equal(setupChecklistGroups([action], [{ id: 'cli_debrid', service_key: 'cli_debrid', process_name: 'CLI Debrid' }])[0].label, 'CLI Debrid')
  const capabilities = { symlink_repair: true }
  for (const name of ['CLI Debrid', 'My retained process']) {
    const rows = buildSettingsUtilityCatalog({ capabilities, processes: [{ config_key: 'cli_debrid', process_name: name, config: { enabled: true } }] })
    assert.equal(rows[0].processName, name)
    assert.equal(rows[0].tools[0].href, '/services/' + encodeURIComponent(name) + '?utility=symlinks')
  }
  assert.deepEqual(buildSettingsUtilityCatalog({ capabilities, processes: [{ config_key: 'cli_debrid', process_name: 'CLI Debrid', config: { enabled: false, symlink_backup_roots: ['/mnt/debrid/clid_symlinks'], symlink_backup_path: '/config/symlink-repair/snapshots/cli-debrid-{timestamp}.json' } }] }), [])
})

test('native CLI Debrid provider setup is an explicit choice that omits shortcut credentials without deleting them', () => {
  const store = makeStore()
  store._coreMeta[0].debrid_provider_optional = true
  const entry = store.coreServices[0]
  assert.equal(store.providerStepReady(entry), false)
  entry._providerConfiguration = 'native'
  assert.equal(store.providerStepReady(entry), true)
  let payload = store.reviewPayload.core_services[0]
  assert.equal('debrid_service' in payload, false)
  assert.equal('debrid_key' in payload, false)
  entry.debrid_service = 'RealDebrid'
  entry.debrid_key = 'retained-fixture-key'
  payload = store.reviewPayload.core_services[0]
  assert.equal('debrid_key' in payload, false)
  assert.equal(entry.debrid_key, 'retained-fixture-key')
  entry._providerConfiguration = 'shortcut'
  assert.equal(store.providerStepReady(entry), true)
  assert.equal(store.reviewPayload.core_services[0].debrid_key, 'retained-fixture-key')
  assert.equal('_providerConfiguration' in store.reviewPayload.core_services[0], false)
})

test('old metadata, loosely typed optional flags and unrelated cores keep required provider validation', () => {
  for (const flag of [undefined, false, 'true', 1]) {
    const store = makeStore()
    store._coreMeta[0].debrid_provider_optional = flag
    store.coreServices[0]._providerConfiguration = 'native'
    assert.equal(store.providerStepReady(store.coreServices[0]), false)
  }
  const store = makeStore()
  store._coreMeta[0].key = 'riven_backend'
  store._coreMeta[0].debrid_provider_optional = true
  store.coreServices[0] = { name: 'riven_backend', _providerConfiguration: 'native' }
  assert.equal(store.providerStepReady(store.coreServices[0]), false)
})

test('native setup never coerces other provider credential formats into a RealDebrid shortcut', () => {
  const store = makeStore()
  store._coreMeta[0].debrid_provider_optional = true
  const credentials = { username: 'fixture-user', password: 'fixture-password' }
  store.coreServices[0] = { name: 'cli_debrid', debrid_service: 'Other provider', debrid_key: credentials, _providerConfiguration: 'native' }
  assert.equal('debrid_service' in store.reviewPayload.core_services[0], false)
  assert.equal('debrid_key' in store.reviewPayload.core_services[0], false)
  assert.deepEqual(store.coreServices[0].debrid_key, credentials)
})
