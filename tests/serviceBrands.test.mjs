import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { SERVICE_KEY } from '../constants/enums.js'
import { NEUTRAL_SERVICE_BRAND_FALLBACK_KEYS, SERVICE_BRAND_ICONS, serviceBrandSlug, serviceBrandUrl } from '../helper/serviceBrands.js'

const serviceLogoDirectory = fileURLToPath(new URL('../public/images/service-logos/', import.meta.url))
const serviceLogoSources = readFileSync(new URL('../public/images/service-logos/SOURCES.md', import.meta.url), 'utf8')
const excludedArtworkFiles = [
  'audiobookshelf.svg', 'authelia.svg', 'chaptarr.png', 'cloudflare.svg', 'deluge.svg', 'emby.svg',
  'jellyfin.svg', 'mariadb.svg', 'mediastorm.png', 'mysql.svg', 'phalanx-db.svg', 'plex.svg',
  'postgresql.svg', 'qbittorrent.svg', 'radarr.svg', 'rclone.svg', 'redis.svg', 'slskd.svg',
  'sonarr.svg', 'traefikproxy.svg', 'transmission.svg', 'zilean.png', 'zurg.png',
  'aiostreams.png', 'altmount.png', 'bazarr.png', 'cleanuparr.png', 'decypharr.png',
  'dumb-logo.png', 'flaresolverr.png', 'infinidysk.svg', 'kavita.svg', 'kometa.png',
  'lidarr.svg', 'maintainerr.svg', 'navidrome.png', 'neutarr.svg', 'pgadmin.png',
  'profilarr.svg', 'prowlarr.svg', 'pulsarr.svg', 'readarr.svg', 'riven.png',
  'sabnzbd.svg', 'seerr.svg', 'tautulli.svg', 'whisparr.svg',
]
const pathDataOnlyArtworkFiles = ['kavita.svg', 'lidarr.svg', 'prowlarr.svg', 'readarr.svg', 'sabnzbd.svg']

test('resolves local service marks by service key before process name', () => {
  assert.equal(serviceBrandSlug({ config_key: 'traefik_proxy_admin', process_name: 'Traefik Proxy Admin' }), '')
  assert.equal(serviceBrandSlug({ config_key: 'plex', process_name: 'Plex Media Server 2' }), '')
  assert.equal(serviceBrandSlug({ process_name: 'Kavita Main' }), '')
  assert.equal(serviceBrandSlug({ config_key: 'cli_debrid', process_name: 'CLI Debrid' }), 'cli-debrid.svg')
  assert.equal(serviceBrandSlug({ config_key: 'cli_battery', process_name: 'CLI Battery' }), 'cli-battery.svg')
  assert.equal(serviceBrandSlug({ config_key: 'dmb_api_service' }), 'dumb-bridge.svg')
  assert.equal(serviceBrandSlug({ config_key: 'dmb_frontend' }), 'dumb-bridge.svg')
  assert.equal(serviceBrandSlug({ config_key: 'nzbdav' }), '')
  assert.equal(serviceBrandSlug({ process_name: 'Whisparr Main' }), '')
  assert.equal(serviceBrandSlug({ process_name: 'Seerr Main' }), '')
  assert.equal(serviceBrandSlug({ config_key: 'kavita' }), '')
  assert.equal(serviceBrandSlug({ process_name: 'Riven Backend' }), '')
  assert.equal(serviceBrandSlug({ config_key: 'dumb', process_name: 'DUMB API' }), 'dumb-bridge.svg')
  assert.equal(serviceBrandSlug({ config_key: 'dumb_api_service', process_name: 'DUMB API' }), 'dumb-bridge.svg')
  assert.equal(serviceBrandSlug({ config_key: 'dumb_frontend', process_name: 'DUMB Frontend' }), 'dumb-bridge.svg')
})

test('Clyde and legacy CLI Debrid names use one neutral utility symbol, separate from CLI Battery', () => {
  assert.equal(serviceBrandSlug({ config_key: 'cli_debrid' }), 'cli-debrid.svg')
  assert.equal(serviceBrandSlug({ config_key: 'cli-debrid' }), 'cli-debrid.svg')
  assert.equal(serviceBrandSlug({ config_key: 'clidebrid' }), 'cli-debrid.svg')
  assert.equal(serviceBrandSlug({ config_key: 'clyde' }), 'cli-debrid.svg')
  assert.equal(serviceBrandSlug({ process_name: 'Clyde (formerly CLI Debrid)' }), 'cli-debrid.svg')
  assert.equal(serviceBrandSlug({ process_name: 'CLI Debrid Main' }), 'cli-debrid.svg')
  assert.equal(serviceBrandSlug({ process_name: 'Clyde Main' }), 'cli-debrid.svg')
  assert.equal(serviceBrandSlug({ config_key: 'cli_battery' }), 'cli-battery.svg')
})

test('every configured local brand logo exists in the public service-logo directory', () => {
  for (const [serviceKey, logo] of Object.entries(SERVICE_BRAND_ICONS)) {
    const url = serviceBrandUrl({ config_key: serviceKey })
    assert.equal(url, `/images/service-logos/${logo}`, `${serviceKey} should resolve consistently`)
    assert.equal(existsSync(fileURLToPath(new URL(`../public${url}`, import.meta.url))), true, `${url} should exist`)
  }
})

test('every frontend service has either a bundled mark or a deliberate neutral fallback', () => {
  for (const [serviceName, key] of Object.entries(SERVICE_KEY)) {
    assert.ok(SERVICE_BRAND_ICONS[key] || NEUTRAL_SERVICE_BRAND_FALLBACK_KEYS.includes(key), `${serviceName} (${key}) needs a bundled mark or documented neutral fallback`)
  }
})

test('unsupported artwork keys resolve to no image so the UI shows its neutral symbol', () => {
  for (const key of NEUTRAL_SERVICE_BRAND_FALLBACK_KEYS) {
    assert.equal(serviceBrandSlug({ config_key: key }), '', `${key} should not point at an unapproved image`)
    assert.equal(serviceBrandUrl({ config_key: key }), '')
  }
})

test('distributed logo files, mappings, and provenance manifest stay in sync', () => {
  const files = readdirSync(serviceLogoDirectory).filter(file => /\.(?:png|svg)$/i.test(file)).sort()
  const mappedFiles = [...new Set(Object.values(SERVICE_BRAND_ICONS))].sort()
  const uiFiles = []

  assert.deepEqual(files, [...new Set([...mappedFiles, ...uiFiles])].sort(), 'do not leave unused image files in the static service-logo directory')
  for (const file of files) {
    assert.ok(serviceLogoSources.includes(file), `${file} needs a provenance entry in SOURCES.md`)
  }
  for (const file of excludedArtworkFiles) {
    assert.equal(existsSync(new URL(`../public/images/service-logos/${file}`, import.meta.url)), false, `${file} must not ship while its record marks it unresolved`)
    assert.ok(serviceLogoSources.includes(file), `${file} needs an exclusion reason in SOURCES.md`)
  }
})

test('baseline evidence matrix and archived hashes cover all 51 audited service-logo files', () => {
  const baselineFiles = [...excludedArtworkFiles, ...readdirSync(serviceLogoDirectory).filter(file => /\.(?:png|svg)$/i.test(file))].sort()
  assert.equal(new Set(baselineFiles).size, 51, 'the audit baseline must contain 47 excluded files and four shipped files')

  const matrix = serviceLogoSources.split('## Baseline evidence matrix (51 service-logo files)')[1]?.split('### Audited baseline SHA-256 values')[0]
  assert.ok(matrix, 'SOURCES.md must contain the full baseline evidence matrix')
  const matrixFiles = [...matrix.matchAll(/^\| `([^`]+)` —/gm)].map(match => match[1]).sort()
  assert.deepEqual(matrixFiles, baselineFiles, 'the evidence matrix must have one row for every baseline image')

  const baselineHashBlock = serviceLogoSources.match(/### Audited baseline SHA-256 values[\s\S]*?~~~text\s+([\s\S]*?)\s+~~~/)?.[1]
  assert.ok(baselineHashBlock, 'SOURCES.md must preserve the baseline hash block')
  const baselineHashes = new Map(baselineHashBlock.split(/\r?\n/).map(line => {
    const match = line.match(/^([a-f0-9]{64})\s+public\/images\/service-logos\/([^/]+)$/)
    assert.ok(match, `invalid baseline hash row: ${line}`)
    return [match[2], match[1]]
  }))
  assert.deepEqual([...baselineHashes.keys()].sort(), baselineFiles, 'baseline hashes must cover the same 51 images as the matrix')
})

test('manifest distinguishes the five path-data-only SVG comparisons from byte-identical files', () => {
  for (const file of pathDataOnlyArtworkFiles) {
    const row = serviceLogoSources.split(/\r?\n/).find(line => line.startsWith(`- \`${file}\``))
    assert.ok(row, `${file} needs an explicit provenance row`)
    assert.match(row, /path data matches; other SVG content differs/i, `${file} must be identified as a path-data-only match`)
    assert.doesNotMatch(row, /\bexact\b/i, `${file} must not be described as a byte-exact match`)
  }
})

test('distributed file checksums in SOURCES.md match every shipped image', () => {
  const checksumBlock = serviceLogoSources.match(/## SHA-256 checksums of shipped service directory images[\s\S]*?~~~text\s+([\s\S]*?)\s+~~~/)?.[1]
  assert.ok(checksumBlock, 'SOURCES.md must keep a checksum block for bundled images')

  const checksums = new Map(checksumBlock.split(/\r?\n/).map(line => {
    const match = line.match(/^([a-f0-9]{64})\s+public\/images\/service-logos\/([^/]+)$/)
    assert.ok(match, `invalid image checksum row: ${line}`)
    return [match[2], match[1]]
  }))
  const files = readdirSync(serviceLogoDirectory).filter(file => /\.(?:png|svg)$/i.test(file)).sort()
  assert.deepEqual([...checksums.keys()].sort(), files)
  for (const file of files) {
    const image = readFileSync(new URL(`../public/images/service-logos/${file}`, import.meta.url))
    const canonicalImage = file.endsWith('.svg') ? Buffer.from(image.toString('utf8').replace(/\r\n/g, '\n'), 'utf8') : image
    const actual = createHash('sha256').update(canonicalImage).digest('hex')
    assert.equal(actual, checksums.get(file), `${file} checksum differs from SOURCES.md`)
  }
})

test('built service images contain only the source-approved local set', () => {
  const buildLogoDirectory = fileURLToPath(new URL('../.output/public/images/service-logos/', import.meta.url))
  if (!existsSync(buildLogoDirectory)) {
    assert.notEqual(process.env.DUMB_TEST_REQUIRE_BUILT_ASSETS, '1', 'the built asset integrity check requires pnpm build output')
    return
  }

  const sourceFiles = readdirSync(serviceLogoDirectory).filter(file => /\.(?:png|svg)$/i.test(file)).sort()
  const builtFiles = readdirSync(buildLogoDirectory).filter(file => /\.(?:png|svg)$/i.test(file)).sort()
  assert.deepEqual(builtFiles, sourceFiles, 'the production output must not retain removed service artwork')
  for (const file of sourceFiles) {
    const source = readFileSync(new URL(`../public/images/service-logos/${file}`, import.meta.url))
    const built = readFileSync(new URL(`../.output/public/images/service-logos/${file}`, import.meta.url))
    assert.deepEqual(built, source, `${file} in the production output must match its source`)
  }
})

test('Silo keeps the unchanged upstream image permitted for service identification', () => {
  const siloLogo = readFileSync(new URL('../public/images/service-logos/silo.png', import.meta.url))
  const digest = createHash('sha256').update(siloLogo).digest('hex')
  assert.equal(digest, '4837c2f9b3aad6917db3c534eb40e03fadcdf6e651da63dc45a902e2bdd13a2a')
})

test('does not guess a logo for an unmapped service', () => {
  for (const name of ['Unmapped service']) {
    assert.equal(serviceBrandUrl({ process_name: name }), '')
  }
})

test('creates a same-origin local URL only for a recognized brand', () => {
  assert.equal(serviceBrandUrl({ config_key: 'silo' }), '/images/service-logos/silo.png')
  assert.equal(serviceBrandUrl({ config_key: 'readarr' }), '')
  assert.equal(serviceBrandUrl({ config_key: 'bazarr' }), '')
  assert.equal(serviceBrandUrl({ config_key: 'flaresolverr' }), '')
  assert.equal(serviceBrandUrl({ config_key: 'unknown-service' }), '')
})
