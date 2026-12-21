import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { loadProxyHarness } from './support/proxyHarness.mjs'

test('a malformed UI service cookie rejects only its WebSocket upgrade', async () => {
  const forwarded = []
  const { plugin } = await loadProxyHarness({
    apiUrl: 'http://backend.invalid',
    fetchImpl: async () => new Response(JSON.stringify({ sonarr: 'sonarr' }), { headers: { 'content-type': 'application/json' } }),
    proxy: () => Object.assign(() => {}, { upgrade: request => forwarded.push(request.url) }),
  })

  let requestHook
  await plugin({ hooks: { hook: (_name, handler) => { requestHook = handler } } })
  const server = new EventEmitter()
  requestHook({ node: { req: { socket: { server } } } })

  const unhandled = []
  const collectUnhandled = error => unhandled.push(error)
  process.on('unhandledRejection', collectUnhandled)

  let destroyed = 0
  const socket = { destroy() { destroyed += 1 } }
  try {
    server.emit('upgrade', {
      url: '/socket',
      headers: { host: 'example.test', cookie: 'dumb_ui_service=%' },
    }, socket, Buffer.alloc(0))
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(destroyed, 1)
    assert.deepEqual(unhandled, [])

    let validSocketDestroyed = false
    const validSocket = { destroy() { validSocketDestroyed = true } }
    server.emit('upgrade', {
      url: '/signalr',
      headers: { host: 'example.test', cookie: 'dumb_ui_service=sonarr' },
    }, validSocket, Buffer.alloc(0))
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(forwarded, ['/ui/sonarr/signalr'])
    assert.equal(validSocketDestroyed, false)
  } finally {
    process.off('unhandledRejection', collectUnhandled)
  }
})
