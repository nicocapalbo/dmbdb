import assert from 'node:assert/strict'
import test from 'node:test'
import { isSiloService, prepareSiloRequest, siloResponseCookies, siloDocumentPolicy, injectSiloDocument, isSiloExternalLoginRedirect } from '../server/utils/siloEmbedded.js'
import { loadProxyHarness } from './support/proxyHarness.mjs'

test('Silo cookies isolate embedded OAuth flows from dashboard, direct-port and other embedded sessions', () => {
  const req = { headers: { cookie: 'dumb_access_token=dashboard; silo_oauth_complete=direct; dumb_silo_silo_server_silo_oauth_complete=embedded; dumb_silo_other_silo_oauth_complete=foreign; arbitrary=value', authorization: 'Bearer native', 'x-emby-token': 'foreign', 'proxy-authorization': 'foreign', range: 'bytes=0-3' } }
  prepareSiloRequest(req, 'silo_server')
  assert.equal(req.headers.cookie, 'silo_oauth_complete=embedded')
  assert.equal(req.headers.authorization, 'Bearer native')
  assert.equal(req.headers.range, 'bytes=0-3')
  assert.equal(req.headers['x-emby-token'], undefined)
  assert.equal(req.headers['proxy-authorization'], undefined)
  const other = { headers: { cookie: 'dumb_access_token=dashboard; dumb_silo_silo_server_silo_oauth_complete=embedded; silo_oauth_complete=direct' } }
  prepareSiloRequest(other)
  assert.equal(other.headers.cookie, 'dumb_access_token=dashboard')
  assert.deepEqual(siloResponseCookies(['silo_oauth_complete=proof; Path=/api/v2/auth/oauth/complete; Domain=internal.invalid; HttpOnly; Secure; SameSite=Lax', 'silo_oauth_1234567890abcdef=binder; Path=/callback; Max-Age=0', 'unexpected=ignored'], 'silo_server'), [
    'dumb_silo_silo_server_silo_oauth_complete=proof; Path=/; HttpOnly; Secure; SameSite=Lax',
    'dumb_silo_silo_server_silo_oauth_1234567890abcdef=binder; Path=/; HttpOnly; Max-Age=0',
  ])
})

test('Silo CSP retains reader restrictions and grants a unique nonce only to dashboard bootstrap', () => {
  const policy = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'self'; worker-src 'self' blob:"
  const one = siloDocumentPolicy({ 'content-security-policy': policy })
  const two = siloDocumentPolicy({ 'content-security-policy': policy })
  assert.notEqual(one.nonce, two.nonce)
  assert.match(one.headers['content-security-policy'], /script-src 'self' 'wasm-unsafe-eval' 'nonce-/)
  assert.match(one.headers['content-security-policy'], /object-src 'none'; base-uri 'self'; worker-src 'self' blob:/)
  assert.doesNotMatch(one.headers['content-security-policy'], /unsafe-inline|'unsafe-eval'/)
  const html = injectSiloDocument('<html><head><script type="module" src="/assets/app.js"></script><link rel="manifest" href="/site.webmanifest"></head></html>', 'silo_server', one.nonce)
  assert.match(html, /src="\/ui\/silo_server\/assets\/app.js"/)
  assert.match(html, /href="\/ui\/silo_server\/site.webmanifest"/)
  assert.equal((html.match(new RegExp(`nonce="${one.nonce}"`, 'g')) || []).length, 2)
  assert.equal(isSiloExternalLoginRedirect('https://idp.example/authorize', '/api/v2/auth/oauth/3/start'), true)
  assert.equal(isSiloExternalLoginRedirect('https://idp.example/authorize', '/api/v2/auth/oauth/3/init'), true)
  assert.equal(isSiloExternalLoginRedirect('https://idp.example/authorize', '/api/v2/me'), false)
  assert.equal(isSiloService('silo_server'), true)
  assert.equal(isSiloService('custom_server', 'silo'), true)
  assert.equal(isSiloService('silo_server', 'radarr'), false)
})

test('native Silo API routing remains explicit and preserves range, bearer and raw query bytes', async () => {
  const calls = []
  const { handler } = await loadProxyHarness({ apiUrl: 'http://api.invalid', traefikUrl: 'http://traefik.invalid',
    proxy: options => (req, _res, done) => { calls.push({ target: options.target, url: req.url, headers: { ...req.headers } }); done() },
    fetchImpl: async () => new Response(JSON.stringify({ silo_server: 'silo' }), { headers: { 'content-type': 'application/json' } }),
  })
  const request = async url => {
    const req = { url, method: 'GET', headers: { host: 'example.test', accept: 'application/json', cookie: 'dumb_ui_service=silo_server; dumb_access_token=dashboard', authorization: 'Bearer silo', range: 'bytes=0-3' } }
    await handler({ node: { req, res: { setHeader() {}, getHeader() {}, end() {} } } })
    return calls.at(-1)
  }
  const native = await request('/ui/silo_server/api/v2/playback?token=example%2Bvalue')
  assert.equal(native.url, '/ui/silo_server/api/v2/playback?token=example%2Bvalue')
  assert.equal(native.target, 'http://traefik.invalid')
  assert.equal(native.headers.cookie, undefined)
  assert.equal(native.headers.authorization, 'Bearer silo')
  assert.equal(native.headers.range, 'bytes=0-3')
  const dashboard = await request('/api/health')
  assert.equal(dashboard.url, '/api/health')
  assert.equal(dashboard.target, 'http://api.invalid')
})
