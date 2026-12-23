import { normalizeEmbeddedService } from './embeddedRequestContext.js'

// Sportarr also uses ASP.NET authentication. Keep its cookies separate
// even when an instance is named like a different application.
const COOKIE_PREFIX = 'dumb_chaptarr_'
const prepared = Symbol('chaptarr request cookies')
const nativeCookie = name => /^[A-Za-z0-9]+(?:Auth|OidcAuth|PlexAuth)(?:C[0-9]+)?$/.test(name)
  || /^\.AspNetCore\.(?:Correlation|OpenIdConnect\.Nonce)\.[A-Za-z0-9_.-]+$/.test(name)
const pairs = value => String(value || '').split(';').map(part => part.trim()).filter(Boolean)
const cookieName = pair => pair.split('=', 1)[0]

// InstanceName controls native auth names. Namespace only cookies issued by
// this instance, preserving custom native names without sharing the cookie jar.
export function prepareChaptarrRequest(req, service = null) {
  if (!req?.headers) return
  const normalized = normalizeEmbeddedService(service)
  if (req[prepared] === normalized) return
  const incoming = pairs(req.headers.cookie ?? req.headers.Cookie)
  const prefix = normalized && COOKIE_PREFIX + normalized + '_'
  const outgoing = prefix ? incoming.flatMap(pair => {
    const name = cookieName(pair)
    const native = name.slice(prefix.length)
    return name.startsWith(prefix) && nativeCookie(native) ? [native + pair.slice(name.length)] : []
  }) : incoming.filter(pair => !cookieName(pair).startsWith(COOKIE_PREFIX))
  delete req.headers.cookie
  delete req.headers.Cookie
  if (outgoing.length) req.headers.cookie = outgoing.join('; ')
  if (normalized) {
    for (const name of Object.keys(req.headers)) {
      if (/^(?:proxy-authorization|x-access-token|x-emby-token|x-mediabrowser-token|x-dumb-.+)$/i.test(name)
        || (name.toLowerCase() === 'authorization' && !/^Basic\s/i.test(String(req.headers[name])))) delete req.headers[name]
    }
  }
  req[prepared] = normalized
}

export function chaptarrResponseCookies(values, service) {
  const normalized = normalizeEmbeddedService(service)
  if (!normalized) return []
  return (Array.isArray(values) ? values : values ? [values] : []).flatMap(value => {
    const attributes = pairs(value)
    const first = attributes.shift() || ''
    if (!nativeCookie(cookieName(first))) return []
    const kept = attributes.filter(part => !/^(?:path|domain|httponly)(?:=|$)/i.test(part))
    return [COOKIE_PREFIX + normalized + '_' + first + '; Path=/; HttpOnly' + (kept.length ? '; ' + kept.join('; ') : '')]
  })
}
