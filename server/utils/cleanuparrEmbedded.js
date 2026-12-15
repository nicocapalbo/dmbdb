import { normalizeEmbeddedService } from './embeddedRequestContext.js'
import { injectEmbeddedBrowserAdapter } from './embeddedBrowserAdapter.js'

export async function lookupCleanuparrServiceType(apiUrl, service, fetchImpl = fetch) {
  const normalized = normalizeEmbeddedService(service)
  if (!normalized) throw new Error('Invalid embedded identity')
  const response = await fetchImpl(`${apiUrl}/config/embedded-ui-routing/${encodeURIComponent(normalized)}`, { signal: AbortSignal.timeout(5000) })
  if (response.status === 404) return null
  if (!response.ok || !String(response.headers.get('content-type') || '').includes('application/json')) throw new Error('Unavailable embedded identity')
  const row = await response.json()
  if (normalizeEmbeddedService(row?.name) !== normalized || typeof row.config_key !== 'string') throw new Error('Invalid embedded identity')
  return row.config_key === 'cleanuparr' ? 'cleanuparr' : null
}

// This is a routing/credential boundary, not token authentication. The native
// service still validates the signature, lifetime and claims itself.
export function isCleanuparrBearer(value) {
  const token = String(value || '').match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i)?.[1]
  if (!token) return false
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'))
    return claims.iss === 'Cleanuparr' && (claims.aud === 'Cleanuparr'
      || Array.isArray(claims.aud) && claims.aud.includes('Cleanuparr'))
  } catch { return false }
}

export function prepareCleanuparrRequest(req, service = null) {
  if (!req?.headers || !normalizeEmbeddedService(service)) return
  for (const name of Object.keys(req.headers)) {
    if (/^(?:cookie|proxy-authorization|x-api-key|x-sab-api-key|x-access-token|x-emby-token|x-mediabrowser-token|x-dumb-.+)$/i.test(name)
      || name.toLowerCase() === 'authorization' && !isCleanuparrBearer(req.headers[name])) delete req.headers[name]
  }
}

// Run before the native Angular app. Cleanuparr uses generic access_token and
// refresh_token storage names, so each iframe needs a separate storage view.
// Do not adopt origin-wide tokens or clear another app's saved state.
export function installCleanuparrDocument(service) {
  const prefix = 'dumb_cleanuparr_' + service + ':'
  for (const storageName of ['localStorage', 'sessionStorage']) {
    const native = window[storageName]
    const get = Storage.prototype.getItem.bind(native)
    const set = Storage.prototype.setItem.bind(native)
    const remove = Storage.prototype.removeItem.bind(native)
    const keys = () => Array.from({ length: native.length }, (_, index) => native.key(index))
      .filter(key => key?.startsWith(prefix)).map(key => key.slice(prefix.length))
    const methods = {
      getItem: key => get(prefix + String(key)),
      setItem: (key, value) => set(prefix + String(key), String(value)),
      removeItem: key => remove(prefix + String(key)),
      key: index => keys()[Number(index)] ?? null,
      clear: () => keys().forEach(key => remove(prefix + key)),
    }
    const view = new Proxy(Object.create(Storage.prototype), {
      get: (_target, key) => key === 'length' ? keys().length : key in methods ? methods[key] : typeof key === 'symbol' ? undefined : methods.getItem(key),
      set: (_target, key, value) => { methods.setItem(key, value); return true },
      deleteProperty: (_target, key) => { methods.removeItem(key); return true },
      ownKeys: () => keys(),
      getOwnPropertyDescriptor: (_target, key) => keys().includes(key)
        ? { configurable: true, enumerable: true, writable: true, value: methods.getItem(key) } : undefined,
    })
    Object.defineProperty(window, storageName, { configurable: true, get: () => view })
  }
}

export function injectCleanuparrDocument(html, service) {
  const normalized = normalizeEmbeddedService(service)
  if (!normalized) return html
  const base = '/ui/' + normalized
  html = String(html).replace(/window\s*\[\s*(['"])_server_base_path\1\s*\]\s*=\s*(['"])[^'"]*\2\s*;?/g,
    'window["_server_base_path"]=' + JSON.stringify(base) + ';')
  const bootstrap = '<script>(' + installCleanuparrDocument.toString() + ')(' + JSON.stringify(normalized) + ');window["_server_base_path"]=' + JSON.stringify(base) + ';</script>'
  const head = html.match(/<head\b[^>]*>/i)
  const offset = head ? head.index + head[0].length : 0
  html = html.slice(0, offset) + bootstrap + html.slice(offset)
  return injectEmbeddedBrowserAdapter(html, normalized)
}
