import assert from 'node:assert/strict'
import test from 'node:test'
import { isLocalServiceUiHost, localServiceUiLaunchUrl, serviceUiDirectUrl, serviceUiMetadataSupported } from '../helper/serviceUiLaunch.js'

const location = { hostname: 'localhost', protocol: 'http:' }
const metadata = services => ({ enabled: true, services })
const match = (name, port, extra = {}) => ({ name, process_name: name, port, ...extra })

test('bulk metadata requires the exact read-only adapter contract, not truthy legacy flags', () => {
  const supported = { infinidysk_v2_embedded_ui_adapter: true, infinidysk_v2_embedded_ui_protocol: 1 }
  assert.equal(serviceUiMetadataSupported(supported), true)
  for (const value of [{}, null, { ...supported, infinidysk_v2_embedded_ui_adapter: 'true' }, { ...supported, infinidysk_v2_embedded_ui_protocol: '1' }]) assert.equal(serviceUiMetadataSupported(value), false)
})

test('local host policy preserves private/local access without inventing remote direct addresses', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]', '10.2.3.4', '192.168.1.3', '172.16.2.3', 'service.local', '[fd00::1]']) assert.equal(isLocalServiceUiHost(host), true, host)
  for (const host of ['', 'dashboard.example', '203.0.113.20', '172.32.0.1', '192.168.1.999']) assert.equal(isLocalServiceUiHost(host), false, host)
})

test('advertised instance and custom port resolve without service selection or injected auth', () => {
  const entries = metadata([match('sonarr_kids', 9911, { process_name: 'Sonarr Kids', path: '/sonarr_kids' }), match('sonarr_main', 8989, { process_name: 'Sonarr Main' })])
  assert.equal(localServiceUiLaunchUrl({ process_name: 'Sonarr Kids' }, entries, location), 'http://localhost:9911/')
  assert.equal(localServiceUiLaunchUrl({ process_name: 'Sonarr Main' }, entries, location), 'http://localhost:8989/')
  assert.equal(localServiceUiLaunchUrl({ process_name: 'PostgreSQL', port: 5432 }, entries, location), '')
})

test('service-page native destinations retain Plex, API and InfiniDysk v2 paths', () => {
  for (const [service, entry, destination] of [
    [{ process_name: 'Plex' }, match('plex', 32400, { process_name: 'Plex' }), 'http://localhost:32400/web/index.html#!/'],
    [{ process_name: 'DUMB API' }, match('dumb_api', 8000, { process_name: 'DUMB API' }), 'http://localhost:8000/scalar'],
    [{ process_name: 'InfiniDysk', config: { runtime_generation: '2' } }, match('infinidysk', 3000, { process_name: 'InfiniDysk', config_key: 'infinidysk' }), 'http://localhost:3000'],
  ]) assert.equal(localServiceUiLaunchUrl(service, metadata([entry]), location), destination)
  assert.equal(serviceUiDirectUrl({ match: match('zilean', 8181), location, embedSrc: '/ui/zilean/scalar/v2' }), 'http://localhost:8181/scalar/v2')
})

test('missing, disabled, ambiguous or invalid UI metadata never guesses a launch URL', () => {
  const service = { process_name: 'Sonarr' }
  for (const entries of [null, { enabled: false, services: [match('Sonarr', 8989)] }, metadata([]), metadata([match('Sonarr', 8989), match('son-arr', 9999)])]) assert.equal(localServiceUiLaunchUrl(service, entries, location), '')
  assert.equal(localServiceUiLaunchUrl(service, metadata([match('Sonarr', 8989)]), { hostname: 'dashboard.example', protocol: 'https:' }), '')
  for (const port of [0, 65536, 3.5, 'not-a-port']) assert.equal(localServiceUiLaunchUrl(service, metadata([match('Sonarr', port)]), location), '')
  assert.equal(localServiceUiLaunchUrl(service, metadata([match('Sonarr', 8989, { protocol: 'javascript' })]), location), '')
})

test('malformed port arrays cannot turn a string into a first-character destination', () => {
  for (const ports of ['8989', { 0: 8989 }]) {
    for (const input of [
      { match: { name: 'sonarr', ports } },
      { match: { name: 'sonarr' }, service: { ports } },
      { match: { name: 'sonarr' }, service: { ports_config: ports } },
    ]) assert.equal(serviceUiDirectUrl({ ...input, location }), '')
  }
  assert.equal(serviceUiDirectUrl({ match: { name: 'sonarr', ports: [9911] }, location }), 'http://localhost:9911/')
})
