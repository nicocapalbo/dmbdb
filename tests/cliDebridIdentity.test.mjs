import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  isCliDebridIdentity,
  resolveCliDebridProcessName,
  serviceDisplayName,
} from '../helper/cliDebridIdentity.js'

test('all supported Clyde and legacy aliases share a display identity without changing CLI Battery', () => {
  for (const value of ['clyde', 'cli_debrid', 'cli-debrid', 'clidebrid', 'CLI Debrid', 'Clyde Main', 'CLI Debrid Main']) {
    assert.equal(isCliDebridIdentity(value), true, `${value} should be recognized`)
  }
  assert.equal(isCliDebridIdentity('cli_battery'), false)
  assert.equal(isCliDebridIdentity('Clydearr'), false, 'a similar prefix is not a Clyde service')
  assert.equal(isCliDebridIdentity('clidebridder'), false, 'a similar legacy prefix is not CLI Debrid')
  assert.equal(serviceDisplayName('CLI Debrid'), 'Clyde')
  assert.equal(serviceDisplayName('cli_debrid'), 'Clyde')
  assert.equal(serviceDisplayName('clyde'), 'Clyde')
  assert.equal(serviceDisplayName('Clyde (formerly CLI Debrid)'), 'Clyde')
  assert.equal(serviceDisplayName('CLI Debrid Main'), 'Clyde Main')
  assert.equal(serviceDisplayName('CLI Debrid Archive'), 'Clyde Archive')
  assert.equal(serviceDisplayName({ config_key: 'cli_debrid', process_name: 'Saved Main' }), 'Saved Main')
  assert.equal(serviceDisplayName('CLI Battery'), 'CLI Battery')
})

test('onboarding logs render modern Clyde labels while retaining raw process values', () => {
  const source = fs.readFileSync(
    new URL('../components/onboarding/StepLogs.vue', import.meta.url),
    'utf8',
  )
  assert.match(source, /import \{ serviceDisplayName \} from '~\/helper\/cliDebridIdentity\.js'/)
  assert.match(source, /value: process,\s*label: serviceDisplayName\(process\)/)
  assert.match(source, /serviceDisplayName\(log\.process\)/)
  assert.match(source, /log\.process === selectedProcessFilter\.value/)

  const log = { process: 'CLI Debrid Main' }
  assert.equal(serviceDisplayName(log.process), 'Clyde Main')
  assert.equal(log.process, 'CLI Debrid Main')
})

test('detail aliases resolve only to one matching retained process name and instance', () => {
  const services = [
    { config_key: 'cli_debrid', process_name: 'CLI Debrid Main', instance_name: 'Main' },
    { config_key: 'cli_debrid', process_name: 'CLI Debrid Archive', instance_name: 'Archive' },
  ]
  assert.equal(resolveCliDebridProcessName('clyde-main', services), 'CLI Debrid Main')
  assert.equal(resolveCliDebridProcessName('cli-debrid:archive', services), 'CLI Debrid Archive')
  assert.equal(resolveCliDebridProcessName('clidebrid', services), null, 'an ambiguous root alias must not select an arbitrary instance')
  assert.equal(resolveCliDebridProcessName('clyde-missing', services), null)
  assert.equal(resolveCliDebridProcessName('radarr-main', services), null)
  assert.equal(resolveCliDebridProcessName('clyde', [{ config_key: 'clyde', process_name: 'Clyde' }]), 'Clyde')
})
