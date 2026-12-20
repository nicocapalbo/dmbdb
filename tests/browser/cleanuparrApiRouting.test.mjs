import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { loadProxyHarness } from '../support/proxyHarness.mjs'

const listen = async server => { server.listen(0, '127.0.0.1'); await once(server, 'listening'); return 'http://127.0.0.1:' + server.address().port }
const close = server => new Promise(resolve => { if (!server?.listening) return resolve(); server.close(resolve); server.closeAllConnections() })
const controls = [
  ['GET', '/api/process/cleanuparr-transition/options?source_instance=media'],
  ['POST', '/api/process/cleanuparr-transition/preview'],
  ['POST', '/api/process/cleanuparr-transition/prepare'],
  ['POST', '/api/process/cleanuparr-transition/cutover'],
  ['POST', '/api/process/cleanuparr-transition/rollback'],
  ['GET', '/api/process/cleanuparr-transition/status?prepared_id=retained'],
  ['GET', '/api/process/cleanuparr-native-credentials?instance=media'],
  ['GET', '/api/preferences/cleanuparr-migration'],
  ['PATCH', '/api/preferences/cleanuparr-migration'],
  ['GET', '/api/preferences/cleanuparr-native-signin'],
  ['PATCH', '/api/preferences/cleanuparr-native-signin'],
]
const fixture = async () => {
  const seen = []
  const send = (response, value) => { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify(value)) }
  const api = http.createServer(async (request, response) => {
    let body = ''; for await (const chunk of request) body += chunk
    if (request.url === '/config/service-ui-map') return send(response, {})
    if (request.url === '/health') return send(response, { status: 'healthy' })
    const record = { owner: 'dumb', path: request.url, method: request.method, body, authorization: request.headers.authorization || '', routingHeader: request.headers['x-dumb-ui-service'] || '' }
    seen.push(record); send(response, record)
  })
  const native = http.createServer(async (request, response) => {
    for await (const chunk of request) { /* Drain only; the fixture never runs a service operation. */ }
    const record = { owner: 'native', path: request.url, method: request.method }
    seen.push(record); send(response, record)
  })
  let frontend, child, closing, output = ''
  const cleanup = () => {
    if (closing) return closing
    closing = (async () => {
      try {
        if (child && child.exitCode === null && child.signalCode === null) {
          const exited = once(child, 'exit'), force = setTimeout(() => child.kill('SIGKILL'), 4000)
          try { child.kill('SIGTERM'); await exited } finally { clearTimeout(force) }
        }
        if (child) assert.ok(child.exitCode !== null || child.signalCode !== null, 'The exact packaged frontend child must terminate')
      } finally { await close(frontend); await close(api); await close(native) }
    })()
    return closing
  }
  try {
    const apiUrl = await listen(api), traefikUrl = await listen(native)
    frontend = http.createServer()
    const origin = await listen(frontend)
    if (process.env.DUMB_TEST_BUILT === '1') {
      await close(frontend); frontend = null
      child = spawn(process.execPath, ['.output/server/index.mjs'], { env: { PATH: process.env.PATH, NODE_ENV: 'production', NITRO_HOST: '127.0.0.1', NITRO_PORT: new URL(origin).port, DUMB_API_URL: apiUrl, DMB_API_URL: apiUrl, DUMB_TRAEFIK_URL: traefikUrl }, stdio: ['ignore', 'pipe', 'pipe'] })
      for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-2000) })
      let ready = false
      for (let attempt = 0; attempt < 100; attempt++) {
        if (child.exitCode !== null) throw Error('Packaged frontend exited: ' + output)
        try { if ((await fetch(origin + '/api/health', { signal: AbortSignal.timeout(500) })).ok) { ready = true; break } } catch {}
        await delay(100)
      }
      assert.equal(ready, true, 'The packaged frontend must become ready')
    } else {
      const harness = await loadProxyHarness({ apiUrl, traefikUrl })
      frontend.on('request', (request, response) => {
        harness.handler({ node: { req: request, res: response } }).then(() => {
          if (!response.writableEnded && !response.headersSent) { response.statusCode = 404; response.end() }
        }).catch(() => { response.statusCode = 500; response.end('Fixture proxy failed') })
      })
    }
    return { origin, seen, close: cleanup }
  } catch (error) { await cleanup(); throw error }
}

test('Cleanuparr controls stay on DUMB with stale native cookies, absent or embedded referrers, and routing hints', { timeout: 45000 }, async () => {
  const app = await fixture()
  try {
    for (const service of ['neutarr', 'cleanuparr', 'profilarr']) {
      for (const context of [{}, { referer: app.origin + '/services/NeutArr' }, { referer: app.origin + '/ui/' + service + '/' }, { 'x-dumb-ui-service': service }]) {
        for (const [method, path] of controls) {
          const body = method === 'GET' ? undefined : JSON.stringify({ source_instance: 'media', target_instance: 'media', target_mode: 'create' })
          const response = await fetch(app.origin + path, { method, headers: { accept: 'application/json', 'content-type': 'application/json', cookie: 'dumb_ui_service=' + service + '; dumb_access_token=fixture-cookie', authorization: 'Bearer fixture-dashboard-token', ...context }, body, signal: AbortSignal.timeout(5000) })
          assert.equal(response.status, 200)
          const result = await response.json()
          assert.equal(result.owner, 'dumb', service + ' must not own a dashboard migration control')
          assert.equal(result.path, path.slice('/api'.length), 'The DUMB route and query must reach the backend unchanged')
          assert.equal(result.method, method)
          assert.equal(result.body, body || '')
          assert.equal(result.authorization, 'Bearer fixture-dashboard-token')
          assert.equal(result.routingHeader, '', 'An embedded routing hint must never cross into DUMB')
        }
      }
    }
    assert.equal(app.seen.some(record => record.owner === 'native'), false, 'No control request may reach the native upstream')
  } finally { await app.close() }
})

test('native API paths and explicit UI namespaces keep their native owner after Cleanuparr controls are pinned', { timeout: 30000 }, async () => {
  const app = await fixture()
  try {
    for (const service of ['neutarr', 'cleanuparr']) {
      for (const path of ['/api/native-health', '/api/process/cleanuparr-transition-other/status', '/api/preferences/cleanuparr-native-signin-other', '/ui/' + service + '/api/process/cleanuparr-transition/status']) {
        const response = await fetch(app.origin + path, { headers: { accept: 'application/json', cookie: 'dumb_ui_service=' + service }, signal: AbortSignal.timeout(5000) })
        assert.equal(response.status, 200)
        const result = await response.json()
        assert.equal(result.owner, 'native')
        const nativePath = path.startsWith('/ui/') ? path.slice(('/ui/' + service).length) : path
        assert.equal(result.path, '/service/ui/' + service + nativePath)
      }
    }
    assert.equal(app.seen.some(record => record.owner === 'dumb'), false)
  } finally { await app.close() }
})
