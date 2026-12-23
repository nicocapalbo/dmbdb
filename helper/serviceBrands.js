export const SERVICE_BRAND_ICONS = Object.freeze({
  // Reuse the navigation logo rather than bundling a second copy.
  dumb: 'dumb-logo.png', dumb_api: 'dumb-logo.png', dumb_api_service: 'dumb-logo.png', dumb_frontend: 'dumb-logo.png',
  dmb_api_service: 'dumb-logo.png', dmb_frontend: 'dumb-logo.png',
  api_service: 'dumb-logo.png', frontend: 'dumb-logo.png',
  cli_debrid: 'cli-debrid.svg', clyde: 'cli-debrid.svg', cli_battery: 'cli-battery.svg',
  sonarr: 'sonarr-upstream.svg',
  radarr: 'radarr-upstream.svg',
  sportarr: 'sportarr-upstream.png',
  lidarr: 'lidarr-upstream.svg',
  readarr: 'readarr-upstream.svg',
  whisparr: 'whisparr-upstream.svg',
  bazarr: 'bazarr-upstream.png',
  plex: 'plex-app.png',
  jellyfin: 'jellyfin-official.svg',
  authelia: 'authelia-official.svg',
  deluge: 'deluge-original.svg',
  qbittorrent: 'qbittorrent-tray.svg',
  silo: 'silo.png',
  aiostreams: 'aiostreams-upstream.png',
  altmount: 'altmount-upstream.png',
  audiobookshelf: 'audiobookshelf-upstream.png',
  chaptarr: 'chaptarr-upstream.png',
  cleanuparr: 'cleanuparr-upstream.png',
  decypharr: 'decypharr-upstream.png',
  flaresolverr: 'flaresolverr-upstream.png',
  infinidysk: 'infinidysk-upstream.svg',
  kavita: 'kavita-upstream.svg',
  kometa: 'kometa-upstream.png',
  maintainerr: 'maintainerr-upstream.svg',
  mediastorm: 'mediastorm-upstream.png',
  navidrome: 'navidrome-upstream.png',
  neutarr: 'neutarr-upstream.svg',
  pgadmin: 'pgadmin-upstream.png',
  profilarr: 'profilarr-upstream.svg',
  prowlarr: 'prowlarr-upstream.svg',
  pulsarr: 'pulsarr-upstream.svg',
  rclone: 'rclone-upstream.svg',
  riven: 'riven-upstream.png',
  sabnzbd: 'sabnzbd-upstream.svg',
  seerr: 'seerr-upstream.svg',
  tautulli: 'tautulli-upstream.svg',
  traefik: 'traefik-upstream.png',
  traefik_proxy_admin: 'tpa-icon.svg',
  transmission: 'transmission-upstream.svg',
  zilean: 'zilean-upstream.png',
  zurg: 'zurg-upstream.png',
  nzbdav: 'infinidysk-upstream.svg',
  riven_backend: 'riven-upstream.png',
  riven_frontend: 'riven-upstream.png',
})

// No suitable unmodified identifier, or specific restrictions apply.
export const NEUTRAL_SERVICE_BRAND_FALLBACK_KEYS = Object.freeze([
  'cloudflared', 'emby', 'jellyseerr', 'mariadb', 'mysql', 'overseerr',
  'phalanx_db', 'postgres', 'postgresql', 'redis', 'slskd',
])

const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '')

export const serviceBrandSlug = (service = {}) => {
  const key = String(service?.config_key || service?.key || '').toLowerCase()
  if (SERVICE_BRAND_ICONS[key]) return SERVICE_BRAND_ICONS[key]
  const normalizedKey = normalize(key)
  const keyMatch = Object.entries(SERVICE_BRAND_ICONS).find(([name]) => normalize(name) === normalizedKey)
  if (keyMatch) return keyMatch[1]
  // Never infer a third-party mark from a different service's display name.
  const displayName = String(service?.process_name || service?.name || '').trim().toLowerCase()
  const process = normalize(displayName)
  const match = Object.keys(SERVICE_BRAND_ICONS).sort((a, b) => normalize(b).length - normalize(a).length)
    .find(name => {
      if (!['cli-battery.svg', 'cli-debrid.svg', 'dumb-logo.png'].includes(SERVICE_BRAND_ICONS[name])) {
        return !key && displayName.split(/[\s_-]/, 1)[0] === name
      }
      return process.startsWith(normalize(name))
    })
  return match ? SERVICE_BRAND_ICONS[match] : ''
}

export const serviceBrandUrl = service => {
  const slug = serviceBrandSlug(service)
  if (slug === 'dumb-logo.png') return '/images/dumb-logo.png'
  return slug ? `/images/service-logos/${slug}` : ''
}

export const serviceSymbolColor = service => {
  const key = normalize(service?.config_key || service?.key || service?.process_name)
  const hue = [...key].reduce((n, ch) => (31 * n + ch.charCodeAt(0)) % 360, 0)
  return `color-mix(in srgb, hsl(${hue} 82% 56%) 68%, var(--app-text))`
}

// Use locally bundled Material Symbols, not third-party logo substitutes.
const serviceSymbols = {
  plex: 'play_circle', jellyfin: 'video_library', emby: 'live_tv', silo: 'play_circle',
  radarr: 'movie', sonarr: 'tv', lidarr: 'music_note', sportarr: 'sports_soccer', bazarr: 'subtitles',
  readarr: 'book', chaptarr: 'auto_stories', whisparr: 'theaters', prowlarr: 'travel_explore',
  navidrome: 'headphones', kavita: 'menu_book', audiobookshelf: 'headphones',
  kometa: 'collections', seerr: 'playlist_add', overseerr: 'playlist_add', jellyseerr: 'playlist_add',
  tautulli: 'monitoring', maintainerr: 'inventory_2', cleanuparr: 'cleaning_services',
  postgres: 'database', postgresql: 'database', pgadmin: 'storage', mysql: 'database',
  mariadb: 'database', redis: 'memory', phalanxdb: 'database',
  authelia: 'lock', cloudflared: 'cloud', traefik: 'alt_route', traefikproxyadmin: 'alt_route',
  infinidysk: 'hard_drive', nzbdav: 'hard_drive', rclone: 'cloud_sync', zurg: 'folder_open',
  riven: 'movie', rivenfrontend: 'web', rivenbackend: 'settings', decypharr: 'downloading',
  qbittorrent: 'download', deluge: 'water_drop', transmission: 'swap_vert', sabnzbd: 'cloud_download',
  zilean: 'search', neutarr: 'manage_search', profilarr: 'tune', pulsarr: 'notifications',
  aiostreams: 'stream', mediastorm: 'cast', altmount: 'folder_shared', slskd: 'music_note',
  dumb: 'hub', dmb: 'hub', clyde: 'terminal', clidebrid: 'terminal', clibattery: 'battery_full',
}
export const serviceSymbol = service => {
  const key = normalize(service?.config_key || service?.key || service?.process_name)
  return serviceSymbols[key] || 'deployed_code'
}
