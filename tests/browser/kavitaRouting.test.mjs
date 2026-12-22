import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import test from 'node:test'
import { chromium } from 'playwright'
import { loadProxyHarness } from '../support/proxyHarness.mjs'

const listen = async server => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}

const close = async server => {
  if (!server?.listening) return
  server.closeAllConnections?.()
  await new Promise(resolve => server.close(resolve))
}

test('Kavita embedded base URL keeps its assets and API inside the service proxy', { timeout: 90000 }, async () => {
  const requests = []
  const upstream = http.createServer(async (req, res) => {
    if (req.url === '/config/service-ui-map') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ kavita: 'kavita' }))
      return
    }

    const match = req.url.match(/^\/service\/ui\/([^/]+)(\/.*)$/)
    if (!match) {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ service: 'dumb', path: req.url }))
      return
    }

    const [, service, path] = match
    const applicationPath = path.startsWith('/kavita/') ? path : `/kavita${path === '/' ? '/' : path}`
    requests.push({ service, path, applicationPath, referer: req.headers.referer })

    if (applicationPath === '/kavita/' || applicationPath === '/kavita') {
      res.setHeader('content-type', 'text/html; charset=utf-8')
      res.end(`<!doctype html><html><head><base href="/kavita/"><script defer src="main.js"></script></head><body><main id="status">loading</main></body></html>`)
      return
    }
    if (applicationPath === '/kavita/main.js') {
      res.setHeader('content-type', 'text/javascript; charset=utf-8')
      res.end(`fetch(document.querySelector('base').href + 'api/health').then(async response => {
        window.kavitaHealth = { status: response.status, body: await response.json() };
        document.querySelector('#status').textContent = 'ready';
      });`)
      return
    }
    if (applicationPath === '/kavita/api/health') {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ healthy: true }))
      return
    }

    res.writeHead(404)
    res.end(`Unexpected Kavita path: ${applicationPath}`)
  })

  const upstreamUrl = await listen(upstream)
  let frontend
  let browser
  try {
    const harness = await loadProxyHarness({ apiUrl: upstreamUrl, traefikUrl: upstreamUrl })
    let requestHook
    await harness.plugin({ hooks: { hook: (name, fn) => { if (name === 'request') requestHook = fn } } })
    frontend = http.createServer((req, res) => {
      const event = { node: { req, res } }
      requestHook(event)
      harness.handler(event).then(() => {
        if (!res.writableEnded && !res.headersSent) res.end('dashboard')
      }).catch(error => { res.statusCode = 500; res.end(String(error)) })
    })
    const origin = await listen(frontend)
    browser = await chromium.launch({ headless: true })
    const page = await browser.newPage()
    await page.goto(`${origin}/api/health`)
    await page.setContent('<iframe src="/ui/kavita/kavita/"></iframe>')
    const frame = page.frames().find(candidate => candidate !== page.mainFrame())
    assert.ok(frame)
    await frame.waitForFunction(() => window.kavitaHealth)

    assert.equal(new URL(frame.url()).pathname, '/ui/kavita/kavita/')
    assert.equal(await frame.evaluate(() => document.querySelector('base').getAttribute('href')), '/ui/kavita/kavita/')
    assert.deepEqual(await frame.evaluate(() => window.kavitaHealth), {
      status: 200,
      body: { healthy: true },
    })
    assert.ok(requests.some(request => request.applicationPath === '/kavita/main.js'))
    assert.ok(requests.some(request => request.applicationPath === '/kavita/api/health'))
    assert.deepEqual(harness.errors, [])
  } finally {
    if (browser) await browser.close()
    await close(frontend)
    await close(upstream)
  }
})
