import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareSetupRunInventory } from '../helper/setupRunInventorySync.js'

const run = services => ({ run_id: 'saved-run', services })
const service = (service_key, instance_key = '', extra = {}) => ({
  service_key,
  instance_key,
  process_name: instance_key ? `${service_key} ${instance_key}` : service_key,
  ...extra,
})
const process = (config_key, enabled = true, instance_name = '') => ({ config_key, instance_name, config: { enabled } })

test('setup inventory comparison matches selected managed identities and ignores external and extra inventory entries', () => {
  const result = compareSetupRunInventory(run([
    service('sonarr', 'sonarr.Series'),
    service('remote-plex', '', { external: true }),
  ]), 'ready', [
    process('sonarr', true, 'Series'),
    process('radarr', false),
  ])
  assert.deepEqual(result, { state: 'matches', missing: [], disabled: [] })
})

test('setup inventory comparison reports only missing or explicitly disabled saved managed services as changed', () => {
  const result = compareSetupRunInventory(run([
    service('sonarr', 'Series'),
    service('radarr'),
    service('plex', '', { selection_kind: 'external' }),
  ]), 'ready', [
    process('sonarr.Series', false),
    process('seerr', true),
  ])
  assert.deepEqual(result, { state: 'changed', missing: ['radarr'], disabled: ['sonarr Series'] })
})

test('setup inventory comparison stays unknown when the inventory is stale, incomplete, or cannot establish a selected identity', () => {
  assert.deepEqual(compareSetupRunInventory(run([service('sonarr')]), 'error', [process('sonarr')]), { state: 'unknown', missing: [], disabled: [] })
  assert.deepEqual(compareSetupRunInventory(run([service('sonarr')]), 'ready', [{ config_key: 'sonarr' }]), { state: 'unknown', missing: [], disabled: [] })
  assert.deepEqual(compareSetupRunInventory(run([{ process_name: 'Sonarr' }]), 'ready', [process('sonarr')]), { state: 'unknown', missing: [], disabled: [] })
})
