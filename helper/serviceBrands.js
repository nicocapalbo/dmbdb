export const SERVICE_BRAND_ICONS = Object.freeze({
  // The API and frontend share DUMB's bridge/network identity mark.
  dumb: 'dumb-bridge.svg', dumb_api: 'dumb-bridge.svg', dumb_api_service: 'dumb-bridge.svg', dumb_frontend: 'dumb-bridge.svg',
  dmb_api_service: 'dumb-bridge.svg', dmb_frontend: 'dumb-bridge.svg',
  api_service: 'dumb-bridge.svg', frontend: 'dumb-bridge.svg',
  cli_debrid: 'cli-debrid.svg', clyde: 'cli-debrid.svg', cli_battery: 'cli-battery.svg',
  silo: 'silo.png',
})

// Services retain their labels and use neutral UI glyphs until the manifest
// records artwork-specific permission, brand conditions, and required notices.
export const NEUTRAL_SERVICE_BRAND_FALLBACK_KEYS = Object.freeze([
  'aiostreams', 'altmount', 'audiobookshelf', 'authelia', 'bazarr', 'chaptarr',
  'cleanuparr', 'cloudflared', 'decypharr', 'deluge', 'emby', 'flaresolverr',
  'infinidysk', 'jellyfin', 'jellyseerr', 'kavita', 'kometa', 'lidarr',
  'maintainerr', 'mariadb', 'mediastorm', 'mysql', 'navidrome', 'neutarr',
  'nzbdav', 'overseerr', 'pgadmin', 'phalanx_db', 'plex', 'postgres',
  'postgresql', 'profilarr', 'prowlarr', 'qbittorrent', 'radarr', 'rclone',
  'readarr', 'redis', 'riven', 'riven_backend', 'riven_frontend', 'sabnzbd',
  'seerr', 'slskd', 'sonarr', 'tautulli', 'traefik', 'traefik_proxy_admin',
  'transmission', 'whisparr', 'zilean', 'zurg',
])

const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '')

export const serviceBrandSlug = (service = {}) => {
  const key = String(service?.config_key || service?.key || '').toLowerCase()
  if (SERVICE_BRAND_ICONS[key]) return SERVICE_BRAND_ICONS[key]
  const normalizedKey = normalize(key)
  const keyMatch = Object.entries(SERVICE_BRAND_ICONS).find(([name]) => normalize(name) === normalizedKey)
  if (keyMatch) return keyMatch[1]
  const process = normalize(service?.process_name || service?.name)
  const match = Object.keys(SERVICE_BRAND_ICONS).sort((a, b) => normalize(b).length - normalize(a).length)
    .find(name => process.startsWith(normalize(name)))
  return match ? SERVICE_BRAND_ICONS[match] : ''
}

export const serviceBrandUrl = service => {
  const slug = serviceBrandSlug(service)
  return slug ? `/images/service-logos/${slug}` : ''
}
