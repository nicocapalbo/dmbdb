const normalizeName = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '')
const normalizeUiName = value => String(value || '').toLowerCase().replace(/\s+/g, '_').replace(/\//g, '_')

export const serviceUiMetadataSupported = capabilities => (
  // These exact adapter flags were introduced with metadata_only in the same
  // backend commit. Older GET handlers regenerate routes, even with this query.
  capabilities?.infinidysk_v2_embedded_ui_adapter === true
  && capabilities?.infinidysk_v2_embedded_ui_protocol === 1
)

export const isLocalServiceUiHost = hostname => {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return false
  if (['localhost', '127.0.0.1', '::1'].includes(host) || host.endsWith('.local')) return true
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (match) {
    const parts = match.slice(1).map(Number)
    if (parts.some(part => part > 255)) return false
    const [a, b] = parts
    return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
  }
  return host.includes(':') && (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd'))
}

export const serviceUiDefaultEmbedSrc = match => {
  if (!match?.name) return null
  const name = encodeURIComponent(match.name)
  const normalized = normalizeName(match.name)
  // Authelia deliberately denies framing. Its separate public portal launcher
  // remains authoritative; do not weaken or bypass the identity provider policy.
  if (normalized === 'authelia') return null
  if (['infinidysk', 'nzbdav'].includes(normalized)) return `/ui/${encodeURIComponent(normalizeUiName(match.name))}/`
  if (match.name === 'plex') return `/ui/${name}/web/index.html#!/`
  if (match.name === 'zilean') return `/ui/${name}/`
  return `/ui/${name}${match.path ? '/' : ''}`
}

export const serviceUiDirectUrl = ({ match, service, location, embedSrc = serviceUiDefaultEmbedSrc(match), nativeV2 = false } = {}) => {
  if (!match || !location?.hostname) return ''
  const port = [
    match.port, match.ui_port, match.web_port, match.http_port, match.https_port,
    match.external_port, match.local_port, Array.isArray(match.ports) ? match.ports[0] : null,
    service?.port, service?.ui_port, service?.web_port,
    Array.isArray(service?.ports) ? service.ports[0] : null,
    Array.isArray(service?.ports_config) ? service.ports_config[0] : null,
  ].map(value => value == null || value === '' ? NaN : Number(value))
    .find(value => Number.isInteger(value) && value >= 1 && value <= 65535)
  const protocol = match.protocol || match.scheme || (location.protocol === 'https:' ? 'https' : 'http')
  if (!port || !['http', 'https'].includes(protocol)) return ''
  const base = `${protocol}://${location.hostname}:${port}`
  if (nativeV2) return base
  if (normalizeName(match.name || match.process_name).includes('dumbapi')) return `${base}/scalar`
  const prefix = match.name ? `/ui/${encodeURIComponent(match.name)}` : null
  if (prefix && embedSrc?.startsWith(prefix)) return base + (embedSrc.slice(prefix.length) || '/')
  const rawPath = match.path || match.ui_path || match.base_path || ''
  return base + (rawPath ? (rawPath.startsWith('/') ? rawPath : '/' + rawPath) : '')
}

export const localServiceUiLaunchUrl = (service, metadata, location) => {
  if (metadata?.enabled !== true || !isLocalServiceUiHost(location?.hostname)) return ''
  const target = normalizeName(service?.process_name)
  if (!target) return ''
  const matches = (Array.isArray(metadata.services) ? metadata.services : []).filter(entry => (
    normalizeName(entry?.process_name) === target || normalizeName(entry?.name) === target
  ))
  // Do not guess between colliding instance names or infer UIs from port alone.
  if (matches.length !== 1) return ''
  const match = matches[0]
  const nativeV2 = ['infinidysk', 'nzbdav'].includes(normalizeName(match.config_key || match.name))
    && String(service?.config?.runtime_generation || '1') === '2'
  return serviceUiDirectUrl({ match, service, location, nativeV2 })
}
