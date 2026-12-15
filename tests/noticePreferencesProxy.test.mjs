import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import { loadProxyHarness } from './support/proxyHarness.mjs'

const listen = async server => { server.listen(0, '127.0.0.1'); await once(server, 'listening'); return `http://127.0.0.1:${server.address().port}` }
const close = server => new Promise(resolve => { server.close(resolve); server.closeAllConnections() })

test('dashboard notice preferences and readiness checks remain DUMB API calls despite stale service cookies', async () => {
  const calls = []
  const backend = http.createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json')
    if (request.url === '/config/service-ui-map') return response.end(JSON.stringify({ silo: 'silo', infinidysk: 'infinidysk' }))
    let body = ''
    for await (const chunk of request) body += chunk
    calls.push({ path: request.url, method: request.method, body, authorization: request.headers.authorization })
    response.end(JSON.stringify({ path: request.url }))
  })
  const origin = await listen(backend)
  const { handler } = await loadProxyHarness({ apiUrl: origin, traefikUrl: origin })
  const frontend = http.createServer((request, response) => {
    handler({ node: { req: request, res: response } }).then(() => {
      if (!response.writableEnded && !response.headersSent) response.end('not proxied')
    }).catch(() => { response.writeHead(500).end() })
  })
  try {
    const address = await listen(frontend)
    for (const service of ['silo', 'infinidysk']) {
      for (const [path, methods] of [['/preferences/notices', ['GET', 'PATCH']], ['/preferences/startup-history', ['GET', 'PATCH']], ['/process/startup-status', ['GET']], ['/process/startup-status/recheck', ['POST']]]) {
      for (const method of methods) {
        const body = method === 'PATCH' ? JSON.stringify({ updates: [] }) : method === 'POST' ? JSON.stringify({ expected_startup_id: 'a'.repeat(64) }) : undefined
        const result = await fetch(address + '/api' + path, { method, body,
          headers: { cookie: `dumb_ui_service=${service}`, referer: `${address}/settings`, authorization: 'Bearer fixture-only-token', ...(body ? { 'content-type': 'application/json' } : {}) } })
        assert.equal(result.status, 200)
        assert.deepEqual(await result.json(), { path })
        assert.equal(calls.at(-1).method, method)
        assert.equal(calls.at(-1).body, body || '')
        assert.equal(calls.at(-1).authorization, 'Bearer fixture-only-token')
      }
      }
    }
    assert.equal(calls.length, 12)
    assert.equal(calls.some(call => call.path.includes('/service/ui/')), false)
  } finally { await close(frontend); await close(backend) }
})
