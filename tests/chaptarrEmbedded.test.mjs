import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareChaptarrRequest, chaptarrResponseCookies } from '../server/utils/chaptarrEmbedded.js'
import { loadProxyHarness } from './support/proxyHarness.mjs'

const cookie = 'dumb_access_token=dashboard; SonarrAuth=foreign; ChaptarrAuth=direct; dumb_chaptarr_chaptarr_CustomBooksAuth=session; dumb_chaptarr_other_CustomBooksAuth=other'

test('Chaptarr receives only its own namespaced native cookies and API key, not dashboard credentials', () => {
  const req = { headers: { cookie, authorization: 'Bearer dashboard', 'x-api-key': 'native-key', 'x-access-token': 'other', 'x-dumb-ui-service': 'chaptarr' } }
  prepareChaptarrRequest(req, 'chaptarr')
  assert.deepEqual(req.headers, { cookie: 'CustomBooksAuth=session', 'x-api-key': 'native-key' })
  prepareChaptarrRequest(req, 'chaptarr')
  assert.equal(req.headers.cookie, 'CustomBooksAuth=session')
  const nativeBasic = { headers: { authorization: 'Basic Zml4dHVyZTpwYXNz' } }
  prepareChaptarrRequest(nativeBasic, 'chaptarr')
  assert.equal(nativeBasic.headers.authorization, 'Basic Zml4dHVyZTpwYXNz')
})

test('Chaptarr cookies stay isolated from DUMB and other applications without rewriting their native cookies', () => {
  const req = { headers: { Cookie: cookie, authorization: 'Bearer dashboard' } }
  prepareChaptarrRequest(req)
  assert.equal(req.headers.cookie, 'dumb_access_token=dashboard; SonarrAuth=foreign; ChaptarrAuth=direct')
  assert.equal(req.headers.authorization, 'Bearer dashboard')
})

test('custom InstanceName, chunked sessions, OIDC nonce/correlation and expiry survive private cookie mapping', () => {
  const response = chaptarrResponseCookies([
    'CustomBooksAuthC1=chunk; Domain=upstream.invalid; Path=/chaptarr; Secure; SameSite=Lax',
    'CustomBooksPlexAuth=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/chaptarr',
    '.AspNetCore.Correlation.oidc-random=value; Path=/chaptarr/signin-oidc; Secure; SameSite=None',
    '.AspNetCore.OpenIdConnect.Nonce.random=value; Path=/chaptarr/signin-oidc; Secure; SameSite=None',
    'unrelated=discard; Path=/',
  ], 'book_manager')
  assert.equal(response.length, 4)
  assert.equal(response[0], 'dumb_chaptarr_book_manager_CustomBooksAuthC1=chunk; Path=/; HttpOnly; Secure; SameSite=Lax')
  assert.match(response[1], /Expires=Thu, 01 Jan 1970 00:00:00 GMT/)
  const req = { headers: { cookie: response.map(value => value.split(';')[0]).join('; ') } }
  prepareChaptarrRequest(req, 'book_manager')
  assert.match(req.headers.cookie, /CustomBooksAuthC1=chunk/)
  assert.match(req.headers.cookie, /\.AspNetCore\.Correlation\.oidc-random=value/)
  assert.doesNotMatch(req.headers.cookie, /dumb_chaptarr/)
  assert.deepEqual(chaptarrResponseCookies('ChaptarrAuth=value', '<invalid>'), [])
})

test('real WebSocket handler isolates Chaptarr sessions and preserves native SignalR API authentication', async () => {
  const forwarded = []
  const { plugin, logs } = await loadProxyHarness({
    apiUrl: 'http://backend.invalid',
    fetchImpl: async () => new Response(JSON.stringify({ chaptarr: 'chaptarr', book_manager: 'chaptarr', sports: 'sportarr', radarr: 'radarr' }), { headers: { 'content-type': 'application/json' } }),
    proxy: () => Object.assign(() => {}, { upgrade: req => forwarded.push({ url: req.url, headers: { ...req.headers } }) }),
  })
  let requestHook, upgrade
  await plugin({ hooks: { hook: (_name, fn) => { requestHook = fn } } })
  const server = { on: (_name, fn) => { upgrade = fn } }
  requestHook({ node: { req: { socket: { server } } } })
  for (const service of ['chaptarr', 'book_manager']) {
    await upgrade({ url: '/ui/' + service + '/chaptarr/signalr?apikey=native-key', headers: {
      host: 'example.test', cookie: cookie + '; dumb_chaptarr_book_manager_CustomBooksAuth=custom',
      authorization: 'Bearer dashboard', 'x-api-key': 'native-key',
    } }, { destroy() { throw new Error('Unexpected rejected Chaptarr WebSocket') } }, Buffer.alloc(0))
    assert.equal(forwarded.at(-1).headers.cookie, 'CustomBooksAuth=' + (service === 'chaptarr' ? 'session' : 'custom'))
    assert.equal(forwarded.at(-1).headers.authorization, undefined)
    assert.equal(forwarded.at(-1).headers['x-api-key'], 'native-key')
    assert.match(forwarded.at(-1).url, /apikey=native-key$/)
  }
  await upgrade({ url: '/signalr?APIKEY=native-key', headers: { host: 'example.test', cookie: cookie + '; dumb_ui_service=chaptarr' } }, { destroy() { throw new Error('Unexpected rejected native SignalR fallback') } }, Buffer.alloc(0))
  assert.equal(forwarded.at(-1).headers.cookie, 'CustomBooksAuth=session')
  assert.ok(logs.some(row => JSON.stringify(row).includes('apikey=[REDACTED]')))
  assert.ok(logs.every(row => !JSON.stringify(row).includes('native-key')))
  await upgrade({ url: '/ui/sports/hubs/notifications', headers: {
    host: 'example.test', cookie: cookie + '; dumb_chaptarr_sports_SportarrAuth=private', authorization: 'Bearer dashboard',
  } }, { destroy() { throw new Error('Sportarr socket rejected') } }, Buffer.alloc(0))
  assert.equal(forwarded.at(-1).headers.cookie, 'SportarrAuth=private')
  assert.equal(forwarded.at(-1).headers.authorization, undefined)
  for (const url of ['/ws/logs' , '/ui/radarr/signalr']) {
    await upgrade({ url, headers: { host: 'example.test', cookie, authorization: 'Bearer dashboard' } }, { destroy() { throw new Error('Unexpected rejected WebSocket') } }, Buffer.alloc(0))
    assert.doesNotMatch(forwarded.at(-1).headers.cookie, /dumb_chaptarr_/)
    assert.equal(forwarded.at(-1).headers.authorization, 'Bearer dashboard')
  }
})
