import test from 'node:test'
import assert from 'node:assert/strict'
import { cardUpdate, cardProtection, publicProtectionSettings } from '../helper/cardPolicies.js'

const capabilities = { media_library_protection: true, media_library_protection_service_keys: ['silo'] }
const server = { config_key: 'silo', process_name: 'Silo Server' }
const provider = { config_key: 'infinidysk', process_name: 'InfiniDysk' }

test('cards distinguish update checks from installs and omit absent or obsolete schedules', () => {
  assert.equal(cardUpdate({}), null)
  assert.deepEqual(cardUpdate({ auto_update: false }, { auto_update_enabled: true }), { label: 'Off' })
  const config = { auto_update: true, auto_update_mode: 'check_only', auto_update_interval: 24 }
  assert.deepEqual(cardUpdate(config, { next_check_at: 1 }), { label: 'Notify only · 24h', next: null })
  const result = cardUpdate({ ...config, auto_update_mode: 'install' }, { next_check_at: Date.now()/1000 + 3600 })
  assert.equal(result.label, 'Install · 24h')
  assert.ok(result.next)
})

test('cards use advertised servers and sanitized global and instance policies', () => {
  const settings = publicProtectionSettings({ enabled: true, services: [{ process_name: 'Silo-Server', enabled: false, api_key: 'private' }] })
  assert.deepEqual(settings, { enabled: true, disabled: ['siloserver'] })
  assert.equal(cardProtection(server, capabilities, settings), 'Disabled')
  assert.equal(cardProtection(server, capabilities, null), 'Unknown')
  assert.equal(cardProtection(server, capabilities, publicProtectionSettings({ enabled: true })), 'Enabled')
  assert.equal(cardProtection(server, {}, settings), null)
  assert.equal(cardProtection({ config_key: 'tautulli' }, capabilities, settings), null)
  assert.equal(cardProtection(provider, capabilities, publicProtectionSettings({ enabled: false })), 'Disabled')
})

test('storage activity is last-check evidence, never inferred from enabled protection', () => {
  const read = row => cardProtection(provider, capabilities, null, row)
  assert.equal(read(), 'Not checked')
  const protection = { protected: true, process_name: 'InfiniDysk', media_servers: [
    { activity: { state: 'busy', active_sessions: 2 } }, { activity: { state: 'unknown' } },
  ] }
  assert.equal(read({ protection, operation: 'deferred' }), 'Last check: 2 active sessions · activity unknown · update deferred')
  assert.equal(read({ protection, protection_error: 'failed' }), 'Activity unknown')
  assert.equal(read({ protection: { ...protection, process_name: 'Other' } }), 'Not checked')
})
