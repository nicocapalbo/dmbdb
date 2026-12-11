import { normalizeEmbeddedService } from './embeddedRequestContext.js'

const COOKIE_PREFIX = 'dumb_sabnzbd_'
const nativeCookie = name => name === 'login_cookie' || name === 'login_salt'
const pairs = value => String(value || '').split(';').map(part => part.trim()).filter(Boolean)
const cookieName = pair => pair.split('=', 1)[0]

// SABnzbd's login cookies use generic root-scoped names. Give each dashboard
// service its own names and never send the shared dashboard cookie jar upstream.
export function prepareSabnzbdRequest(req, service = null) {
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
      if (/^(?:proxy-authorization|x-api-key|x-access-token|x-emby-token|x-mediabrowser-token|x-dumb-.+)$/i.test(name)
        || (name.toLowerCase() === 'authorization' && !/^Basic\s/i.test(String(req.headers[name])))) delete req.headers[name]
    }
  }
}

export function sabnzbdResponseCookies(values, service) {
  const normalized = normalizeEmbeddedService(service)
  if (!normalized) return []
  return (Array.isArray(values) ? values : values ? [values] : []).flatMap(value => {
    const attributes = pairs(value)
    const first = attributes.shift() || ''
    if (!nativeCookie(cookieName(first))) return []
    // Root scope supports native Request uploads without changing their bodies.
    // Namespacing and the request filter enforce the actual service boundary.
    const kept = attributes.filter(part => !/^(?:path|domain|httponly)(?:=|$)/i.test(part))
    return [`${COOKIE_PREFIX}${normalized}_${first}; Path=/; HttpOnly${kept.length ? '; ' + kept.join('; ') : ''}`]
  })
}
