export const SERVICE_BRAND_ICONS = Object.freeze({
  plex: 'plex.svg', jellyfin: 'jellyfin.svg', emby: 'emby.svg', sonarr: 'sonarr.svg',
  radarr: 'radarr.svg', lidarr: 'lidarr.svg', readarr: 'readarr.svg', prowlarr: 'prowlarr.svg',
  bazarr: 'bazarr.png', overseerr: 'seerr.svg', jellyseerr: 'seerr.svg', seerr: 'seerr.svg',
  qbittorrent: 'qbittorrent.svg', sabnzbd: 'sabnzbd.svg',
  deluge: 'deluge.svg', flaresolverr: 'flaresolverr.png', transmission: 'transmission.svg',
  slskd: 'slskd.svg',
  audiobookshelf: 'audiobookshelf.svg', traefik_proxy_admin: 'traefikproxy.svg',
  // The API and frontend share DUMB's bridge/network identity mark.
  dumb: 'dumb-bridge.svg', dumb_api: 'dumb-bridge.svg', dumb_api_service: 'dumb-bridge.svg', dumb_frontend: 'dumb-bridge.svg',
  dmb_api_service: 'dumb-bridge.svg', dmb_frontend: 'dumb-bridge.svg',
  api_service: 'dumb-bridge.svg', frontend: 'dumb-bridge.svg',
  traefik: 'traefikproxy.svg', cloudflared: 'cloudflare.svg', authelia: 'authelia.svg',
  cli_debrid: 'cli-debrid.svg', cli_battery: 'cli-battery.svg',
  decypharr: 'decypharr.png', infinidysk: 'infinidysk.svg',
  pulsarr: 'pulsarr.svg', maintainerr: 'maintainerr.svg', aiostreams: 'aiostreams.png',
  altmount: 'altmount.png', profilarr: 'profilarr.svg', neutarr: 'neutarr.svg',
  cleanuparr: 'cleanuparr.png', riven: 'riven.png', riven_backend: 'riven.png', riven_frontend: 'riven.png',
  tautulli: 'tautulli.svg', kometa: 'kometa.png', navidrome: 'navidrome.png',
  chaptarr: 'chaptarr.png', silo: 'silo.png', pgadmin: 'pgadmin.png', postgresql: 'postgresql.svg', postgres: 'postgresql.svg',
  mediastorm: 'mediastorm.png', whisparr: 'whisparr.svg', zilean: 'zilean.png', zurg: 'zurg.png',
  phalanx_db: 'phalanx-db.svg', mariadb: 'mariadb.svg', mysql: 'mysql.svg', redis: 'redis.svg',
  nzbdav: 'infinidysk.svg',
  rclone: 'rclone.svg', kavita: 'kavita.svg',
})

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
