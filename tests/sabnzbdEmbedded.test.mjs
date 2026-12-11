import assert from 'node:assert/strict'
import test from 'node:test'
import { prepareSabnzbdRequest, sabnzbdResponseCookies } from '../server/utils/sabnzbdEmbedded.js'
import { loadProxyHarness } from './support/proxyHarness.mjs'

test('SABnzbd receives only its own namespaced login cookies and native Basic authentication', () => {
  const headers = {
    cookie: 'dumb_access_token=secret; login_cookie=foreign; dumb_sabnzbd_sabnzbd_login_cookie=session; dumb_sabnzbd_sabnzbd_login_salt=salt; dumb_sabnzbd_other_login_cookie=other',
    authorization: 'Bearer dashboard-token', 'x-api-key': 'another-app', 'x-dumb-ui-service': 'sabnzbd',
  }
  prepareSabnzbdRequest({ headers }, 'sabnzbd')
  assert.deepEqual(headers, { cookie: 'login_cookie=session; login_salt=salt' })
  const native = { headers: { authorization: 'Basic Zml4dHVyZTpwYXNz' } }
  prepareSabnzbdRequest(native, 'sabnzbd')
  assert.equal(native.headers.authorization, 'Basic Zml4dHVyZTpwYXNz')
})

test('SABnzbd login cookies never reach DUMB or another application', () => {
  const request = { headers: { Cookie: 'dumb_access_token=keep; login_salt=foreign; dumb_sabnzbd_sabnzbd_login_cookie=private' } }
  prepareSabnzbdRequest(request)
  assert.deepEqual(request.headers, { cookie: 'dumb_access_token=keep' })
})

test('SABnzbd response cookies retain expiry and secure attributes under private names', () => {
  assert.deepEqual(sabnzbdResponseCookies([
    'login_cookie=session; Domain=upstream.invalid; Path=/; Secure; HttpOnly; SameSite=Lax',
    'login_salt=; Path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'foreign_app=discard; Path=/',
  ], 'sabnzbd'), [
    'dumb_sabnzbd_sabnzbd_login_cookie=session; Path=/; HttpOnly; Secure; SameSite=Lax',
    'dumb_sabnzbd_sabnzbd_login_salt=; Path=/; HttpOnly; expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ])
  assert.deepEqual(sabnzbdResponseCookies('login_cookie=value', '<invalid>'), [])
})

test('actual WebSocket upgrade handler strips SABnzbd credentials from DUMB and other services', async () => {
  const forwarded = []
  const { plugin } = await loadProxyHarness({
    apiUrl: 'http://backend.invalid',
    fetchImpl: async () => new Response(JSON.stringify({ radarr: 'radarr', infinidysk: 'infinidysk' }), { headers: { 'content-type': 'application/json' } }),
    proxy: () => Object.assign(() => {}, { upgrade: request => forwarded.push({ url: request.url, cookie: request.headers.cookie || '' }) }),
  })
  let requestHook, upgrade
  await plugin({ hooks: { hook: (_name, handler) => { requestHook = handler } } })
  const server = { on: (_name, handler) => { upgrade = handler } }
  requestHook({ node: { req: { socket: { server } } } })
  for (const [url, service] of [['/ws/logs', 'radarr'], ['/ui/radarr/signalr', 'radarr'], ['/signalr', 'radarr'], ['/ws', 'infinidysk']]) {
    await upgrade({ url, headers: { host: 'example.test', cookie: `dumb_access_token=keep; dumb_ui_service=${service}; dumb_sabnzbd_sabnzbd_login_cookie=private; login_salt=foreign` } }, { destroy() { throw new Error('Unexpected rejected WebSocket') } }, Buffer.alloc(0))
    assert.doesNotMatch(forwarded.at(-1).cookie, /sabnzbd|login_cookie|login_salt/)
    assert.match(forwarded.at(-1).cookie, /dumb_access_token=keep/)
  }
  assert.equal(forwarded.length, 4)
})
