import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { SERVICE_KEY } from '../constants/enums.js'
import { SERVICE_BRAND_ICONS, serviceBrandSlug, serviceBrandUrl } from '../helper/serviceBrands.js'

test('resolves local service marks by service key before process name', () => {
  assert.equal(serviceBrandSlug({ config_key: 'traefik_proxy_admin', process_name: 'Traefik Proxy Admin' }), 'traefikproxy.svg')
  assert.equal(serviceBrandSlug({ config_key: 'plex', process_name: 'Plex Media Server 2' }), 'plex.svg')
  assert.equal(serviceBrandSlug({ process_name: 'Audiobookshelf Main' }), 'audiobookshelf.svg')
  assert.equal(serviceBrandSlug({ config_key: 'cli_debrid', process_name: 'CLI Debrid' }), 'cli-debrid.svg')
  assert.equal(serviceBrandSlug({ config_key: 'cli_battery', process_name: 'CLI Battery' }), 'cli-battery.svg')
  assert.equal(serviceBrandSlug({ config_key: 'dmb_api_service' }), 'dumb-bridge.svg')
  assert.equal(serviceBrandSlug({ config_key: 'dmb_frontend' }), 'dumb-bridge.svg')
  assert.equal(serviceBrandSlug({ config_key: 'nzbdav' }), 'infinidysk.svg')
  assert.equal(serviceBrandSlug({ process_name: 'Whisparr Main' }), 'whisparr.svg')
  assert.equal(serviceBrandSlug({ process_name: 'Seerr Main' }), 'seerr.svg')
  assert.equal(serviceBrandSlug({ config_key: 'kavita' }), 'kavita.svg')
  assert.equal(serviceBrandSlug({ process_name: 'Riven Backend' }), 'riven.png')
  assert.equal(serviceBrandSlug({ config_key: 'dumb', process_name: 'DUMB API' }), 'dumb-bridge.svg')
  assert.equal(serviceBrandSlug({ config_key: 'dumb_api_service', process_name: 'DUMB API' }), 'dumb-bridge.svg')
  assert.equal(serviceBrandSlug({ config_key: 'dumb_frontend', process_name: 'DUMB Frontend' }), 'dumb-bridge.svg')
})

test('resolves the recovered service marks from their config keys and display names', () => {
  const cases = [
    ['mediastorm', 'mediastorm.png', 'MediaStorm Main'],
    ['zilean', 'zilean.png', 'Zilean Main'],
    ['zurg', 'zurg.png', 'Zurg Main'],
    ['phalanx_db', 'phalanx-db.svg', 'Phalanx DB'],
    ['mariadb', 'mariadb.svg', 'MariaDB'],
    ['mysql', 'mysql.svg', 'MySQL'],
    ['redis', 'redis.svg', 'Redis'],
    ['transmission', 'transmission.svg', 'Transmission'],
    ['slskd', 'slskd.svg', 'slskd'],
  ]

  for (const [key, expected, processName] of cases) {
    assert.equal(serviceBrandSlug({ config_key: key }), expected, `${key} should use its configured mark`)
    assert.equal(serviceBrandSlug({ process_name: processName }), expected, `${processName} should resolve by name`)
  }
})

test('every configured local brand logo exists in the public service-logo directory', () => {
  for (const [serviceKey, logo] of Object.entries(SERVICE_BRAND_ICONS)) {
    const url = serviceBrandUrl({ config_key: serviceKey })
    assert.equal(url, `/images/service-logos/${logo}`, `${serviceKey} should resolve consistently`)
    assert.equal(existsSync(fileURLToPath(new URL(`../public${url}`, import.meta.url))), true, `${url} should exist`)
  }
})

test('every frontend service key resolves to a local brand mark', () => {
  for (const [serviceName, key] of Object.entries(SERVICE_KEY)) {
    assert.ok(SERVICE_BRAND_ICONS[key], `${serviceName} (${key}) should have a local mark`)
  }
})

test('does not guess a logo for an unmapped service', () => {
  for (const name of ['Unmapped service']) {
    assert.equal(serviceBrandUrl({ process_name: name }), '')
  }
})

test('creates a same-origin local URL only for a recognized brand', () => {
  assert.equal(serviceBrandUrl({ config_key: 'radarr' }), '/images/service-logos/radarr.svg')
  assert.equal(serviceBrandUrl({ config_key: 'bazarr' }), '/images/service-logos/bazarr.png')
  assert.equal(serviceBrandUrl({ config_key: 'flaresolverr' }), '/images/service-logos/flaresolverr.png')
  assert.equal(serviceBrandUrl({ config_key: 'unknown-service' }), '')
})
