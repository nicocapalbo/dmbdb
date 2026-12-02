import { randomBytes } from 'node:crypto'
import { normalizeEmbeddedService } from './embeddedRequestContext.js'
import { injectEmbeddedBrowserAdapter } from './embeddedBrowserAdapter.js'

const COOKIE_PREFIX = 'dumb_silo_'
const nativeCookie = name => /^silo_oauth_(?:complete|[a-f0-9]{16})$/.test(name)
const pairs = value => String(value || '').split(';').map(part => part.trim()).filter(Boolean)
const cookieName = pair => pair.split('=', 1)[0]
export const isSiloService = (service, type) => type ? type === 'silo' : ['silo', 'silo_server'].includes(normalizeEmbeddedService(service))

export async function lookupSiloServiceType(apiUrl, service, fetchImpl = fetch) {
  const normalized = normalizeEmbeddedService(service)
  if (!normalized) throw new Error('Invalid embedded identity')
  const response = await fetchImpl(`${apiUrl}/config/embedded-ui-routing/${encodeURIComponent(normalized)}`, { signal: AbortSignal.timeout(5000) })
  if (response.status === 404) return null
  if (!response.ok || !String(response.headers.get('content-type') || '').includes('application/json')) throw new Error('Unavailable embedded identity')
  const row = await response.json()
  if (normalizeEmbeddedService(row?.name) !== normalized || typeof row.config_key !== 'string') throw new Error('Invalid embedded identity')
  return row.config_key === 'silo' ? 'silo' : null
}

// Native bearer tokens remain in their originating request. Cookie sessions
// belong to one embedded Silo instance; dashboard/direct-port cookies never do.
export function prepareSiloRequest(req, service = null) {
  if (!req?.headers) return
  const normalized = normalizeEmbeddedService(service)
  const incoming = pairs(req.headers.cookie ?? req.headers.Cookie)
  const prefix = normalized && `${COOKIE_PREFIX}${normalized}_`
  const outgoing = prefix ? incoming.flatMap(pair => {
    const name = cookieName(pair)
    const native = name.slice(prefix.length)
    return name.startsWith(prefix) && nativeCookie(native) ? [native + pair.slice(name.length)] : []
  }) : incoming.filter(pair => !cookieName(pair).startsWith(COOKIE_PREFIX) && !nativeCookie(cookieName(pair)))
  delete req.headers.cookie
  delete req.headers.Cookie
  if (outgoing.length) req.headers.cookie = outgoing.join('; ')
  if (normalized) {
    for (const name of Object.keys(req.headers)) {
      if (/^(?:proxy-authorization|x-api-key|x-access-token|x-emby-token|x-mediabrowser-token|x-dumb-.+)$/i.test(name)) delete req.headers[name]
    }
  }
}

export function siloResponseCookies(values, service) {
  const normalized = normalizeEmbeddedService(service)
  if (!normalized) return []
  return (Array.isArray(values) ? values : values ? [values] : []).flatMap(value => {
    const attributes = pairs(value)
    const first = attributes.shift() || ''
    const name = cookieName(first)
    if (!nativeCookie(name)) return []
    // Root scope permits fetch(Request) without mutating upload semantics.
    // Private names and the request filter enforce the service boundary.
    const kept = attributes.filter(part => !/^(?:path|domain|httponly)(?:=|$)/i.test(part))
    return [`${COOKIE_PREFIX}${normalized}_${first}; Path=/; HttpOnly${kept.length ? '; ' + kept.join('; ') : ''}`]
  })
}

export const isSiloExternalLoginRedirect = (location, pathname) =>
  /^\/api\/v2\/auth\/oauth\/\d+\/(?:init|(?:native\/)?start)$/.test(pathname) && /^https?:\/\//i.test(String(location || ''))

// Preserve upstream's EPUB/reader restrictions. Authorize only this response's
// bootstrap instead of enabling arbitrary inline scripts or extra code origins.
export function siloDocumentPolicy(headers) {
  const nonce = randomBytes(24).toString('base64url')
  const authorize = value => {
    const directives = String(value || "default-src 'self'; script-src 'self'").split(';').map(part => part.trim()).filter(Boolean)
    const script = directives.findIndex(part => /^script-src\s/i.test(part))
    const source = script < 0 ? directives.find(part => /^default-src\s/i.test(part))?.replace(/^default-src/i, 'script-src') || "script-src 'self'" : directives[script]
    const authorized = source.replace(/\s+'none'(?=\s|$)/g, '') + ` 'nonce-${nonce}'`
    if (script < 0) directives.push(authorized)
    else directives[script] = authorized
    const element = directives.findIndex(part => /^script-src-elem\s/i.test(part))
    if (element >= 0) directives[element] = directives[element].replace(/\s+'none'(?=\s|$)/g, '') + ` 'nonce-${nonce}'`
    return directives.join('; ')
  }
  const result = { ...headers }
  for (const name of ['content-security-policy', 'content-security-policy-report-only']) {
    const policy = headers[name]
    if (policy || name === 'content-security-policy') result[name] = Array.isArray(policy) ? policy.map(authorize) : authorize(policy)
  }
  return { headers: result, nonce }
}

// This function runs in Silo's iframe before its React router or token storage.
export function installSiloDocument(service) {
  const prefix = `/ui/${service}`
  const storagePrefix = `dumb_silo_${service}:`
  const workers = navigator.serviceWorker
  if (typeof workers?.getRegistration === 'function') {
    const getRegistration = workers.getRegistration
    workers.getRegistration = function (value) {
      if (value === undefined) return getRegistration.call(this, `${location.origin}${prefix}/`)
      const url = new URL(String(value), location.href)
      if (url.origin === location.origin && !/^\/(?:service\/ui|ui)\//.test(url.pathname)) url.pathname = prefix + url.pathname
      return getRegistration.call(this, url.href)
    }
  }
  const proto = window.Storage?.prototype
  if (proto) {
    const get = proto.getItem
    const set = proto.setItem
    const remove = proto.removeItem
    const key = proto.key
    const length = Object.getOwnPropertyDescriptor(proto, 'length')?.get
    const ownKeys = storage => Array.from({ length: length.call(storage) }, (_, index) => key.call(storage, index)).filter(name => name?.startsWith(storagePrefix))
    proto.getItem = function (name) { return get.call(this, storagePrefix + String(name)) }
    proto.setItem = function (name, value) { return set.call(this, storagePrefix + String(name), value) }
    proto.removeItem = function (name) { return remove.call(this, storagePrefix + String(name)) }
    proto.clear = function () { for (const name of ownKeys(this)) remove.call(this, name) }
    proto.key = function (index) { return ownKeys(this)[Number(index)]?.slice(storagePrefix.length) ?? null }
    Object.defineProperty(proto, 'length', { configurable: true, get() { return ownKeys(this).length } })
    window.addEventListener('storage', event => {
      if (event.key === null) return
      if (!event.key.startsWith(storagePrefix)) { event.stopImmediatePropagation(); return }
      Object.defineProperty(event, 'key', { value: event.key.slice(storagePrefix.length) })
    }, true)
  }
  const path = location.pathname
  if (path === prefix || path.startsWith(prefix + '/')) {
    history.replaceState(history.state, '', (path.slice(prefix.length) || '/') + location.search + location.hash)
  }
}

export function injectSiloDocument(html, service, nonce) {
  const normalized = normalizeEmbeddedService(service)
  if (!normalized || !/^[A-Za-z0-9_-]{16,128}$/.test(nonce || '')) return html
  const prefix = `/ui/${normalized}`
  const bootstrap = `<base href="${prefix}/"><script nonce="${nonce}">(${installSiloDocument.toString()})(${JSON.stringify(normalized)});</script>`
  html = String(html).replace(/<base\b[^>]*>/gi, '')
    .replace(/<(?:script|link)\b[^>]*>/gi, tag => tag.replace(/\s(src|href)\s*=\s*(["'])(\/(?:assets\/[^"']+|favicon\.ico|apple-touch-icon\.png|site\.webmanifest))\2/i,
      (_attribute, name, quote, source) => ` ${name}=${quote}${prefix}${source}${quote}`))
  const head = html.match(/<head\b[^>]*>/i)
  const offset = head ? head.index + head[0].length : 0
  html = html.slice(0, offset) + bootstrap + html.slice(offset)
  return injectEmbeddedBrowserAdapter(html, normalized, { nonce })
}
