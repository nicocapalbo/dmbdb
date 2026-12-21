import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { chromium, firefox } from 'playwright'
import { loadProxyHarness } from '../support/proxyHarness.mjs'

async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}
async function close(server) {
  if (!server) return
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
}
async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const exited = once(child, 'exit')
  child.kill('SIGTERM')
  const force = setTimeout(() => child.kill('SIGKILL'), 5000)
  try { await exited } finally { clearTimeout(force) }
}

// Protocol fixture only: native /sabnzbd UI, API, login, assets and forms.
// No NNTP connection, NZB submission or actual upstream download is performed.
const html = `<!doctype html><html><head>
<link rel="stylesheet" href="/sabnzbd/static/style.css">
<script src="/sabnzbd/static/app.js"></script>
</head><body>
<div id="ready">SABnzbd</div>
<a id="configuration" href="/sabnzbd/config/">Configuration</a>
<form id="login" action="/sabnzbd/login/" method="post">
<input name="username" value="operator"><input name="password" value="fixture-passphrase"><button>Sign in</button>
</form>
<script>
window.nativeApi = () => new Promise((resolve, reject) => {
  const xhr = new XMLHttpRequest();
  xhr.open('GET', '/sabnzbd/api?mode=version&apikey=fixture-key&output=json');
  xhr.onload = () => resolve(JSON.parse(xhr.responseText));
  xhr.onerror = reject; xhr.send();
});
window.requestApi = () => fetch(new Request(location.origin + '/sabnzbd/api?mode=queue&apikey=fixture-key&output=json', {
  headers: { Authorization: 'Bearer dashboard-token', 'X-Api-Key': 'foreign-api-key' }
})).then(response => response.json());
</script></body></html>`

for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox]]) {
  test(`${name}: SABnzbd native base, assets, login, API and reload remain in the service context`, { timeout: 90000 }, async () => {
    const requests = []
    const upstream = http.createServer(async (req, res) => {
      res.setHeader('content-type', 'application/json')
      if (req.url === '/config/service-ui-map') {
        res.end(JSON.stringify({ sabnzbd: 'sabnzbd', radarr: 'radarr' })); return
      }
      const match = req.url.match(/^\/service\/ui\/([^/]+)(\/.*)$/)
      if (!match) { res.end(JSON.stringify({ service: 'dumb', path: req.url, cookies: req.headers.cookie || '' })); return }
      const [, service, path] = match
      let body = ''
      for await (const chunk of req) body += chunk
      requests.push({ service, path, body, method: req.method, cookie: req.headers.cookie || '', authorization: req.headers.authorization, apiKey: req.headers['x-api-key'] })
      if (path === '/sabnzbd/static/style.css') {
        res.setHeader('content-type', 'text/css'); res.end('@import "nested.css"; body { color: rgb(1, 2, 3); }')
      } else if (path === '/sabnzbd/static/nested.css') {
        res.setHeader('content-type', 'text/css'); res.end('body { background: rgb(4, 5, 6); }')
      } else if (path === '/sabnzbd/static/app.js') {
        res.setHeader('content-type', 'text/javascript'); res.end('window.sabAssetLoaded = true;')
      } else if (path === '/sabnzbd/login/' && req.method === 'POST') {
        res.writeHead(303, { location: '/sabnzbd/', 'set-cookie': ['login_cookie=session; Path=/; HttpOnly', 'login_salt=salt; Path=/; HttpOnly'] }); res.end()
      } else if (path.startsWith('/sabnzbd/api?')) {
        res.end(JSON.stringify({ service, path, authenticated: req.headers.cookie === 'login_cookie=session; login_salt=salt' }))
      } else if (service === 'sabnzbd' && !path.startsWith('/sabnzbd/')) {
        res.writeHead(404); res.end(JSON.stringify({ error: 'native base was lost' }))
      } else {
        res.setHeader('content-type', 'text/html'); res.end(html)
      }
    })
    const upstreamUrl = await listen(upstream)
    let frontend, child, browser, output = ''
    let errors = []
    try {
      let origin
      if (process.env.DUMB_TEST_BUILT === '1') {
        const reserve = http.createServer(); origin = await listen(reserve); await close(reserve)
        child = spawn(process.execPath, ['.output/server/index.mjs'], {
          env: { PATH: process.env.PATH, NODE_ENV: 'production', NITRO_HOST: '127.0.0.1', NITRO_PORT: new URL(origin).port,
            DUMB_API_URL: upstreamUrl, DMB_API_URL: upstreamUrl, DUMB_TRAEFIK_URL: upstreamUrl },
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-8000) })
        let ready = false
        for (let attempt = 0; attempt < 100; attempt++) {
          if (child.exitCode !== null || child.signalCode !== null) throw new Error('Built frontend exited: ' + output)
          try { if ((await fetch(origin + '/api/health')).ok) { ready = true; break } } catch {}
          await delay(100)
        }
        assert.ok(ready, 'Built frontend did not start: ' + output)
      } else {
        const harness = await loadProxyHarness({ apiUrl: upstreamUrl, traefikUrl: upstreamUrl }); errors = harness.errors
        frontend = http.createServer((req, res) => harness.handler({ node: { req, res } }).then(() => {
          if (!res.writableEnded && !res.headersSent) res.end('dashboard')
        }).catch(error => { res.statusCode = 500; res.end(String(error)) }))
        origin = await listen(frontend)
      }
      browser = await browserType.launch({ headless: true })
      const context = await browser.newContext()
      await context.addCookies([{ name: 'dumb_access_token', value: 'dashboard-secret', url: origin }])
      const page = await context.newPage()
      await page.goto(origin + '/api/health')
      await page.setContent('<iframe src="/ui/sabnzbd/sabnzbd/"></iframe>')
      const frame = page.frames().find(frame => frame.parentFrame() === page.mainFrame())
      await frame.waitForFunction(() => window.sabAssetLoaded && typeof window.nativeApi === 'function')
      await frame.waitForFunction(() => getComputedStyle(document.body).color === 'rgb(1, 2, 3)'
        && getComputedStyle(document.body).backgroundColor === 'rgb(4, 5, 6)')
      await context.addCookies([{ name: 'dumb_ui_service', value: 'radarr', url: origin }])
      assert.equal((await frame.evaluate(() => window.nativeApi())).service, 'sabnzbd')
      await Promise.all([frame.waitForNavigation(), frame.locator('#login button').click()])
      await frame.waitForFunction(() => typeof window.nativeApi === 'function')
      assert.equal((await frame.evaluate(() => window.requestApi())).authenticated, true)
      await Promise.all([frame.waitForNavigation(), frame.locator('#configuration').click()])
      assert.match(frame.url(), /\/ui\/sabnzbd\/sabnzbd\/config\//)
      await Promise.all([frame.waitForNavigation(), frame.evaluate(() => location.reload())])
      await frame.waitForFunction(() => typeof window.nativeApi === 'function')
      assert.equal((await frame.evaluate(() => window.nativeApi())).authenticated, true)
      const main = await context.request.get(origin + '/api/process/processes')
      const mainValue = await main.json()
      assert.equal(mainValue.service, 'dumb')
      assert.doesNotMatch(mainValue.cookies, /login_cookie|login_salt|dumb_sabnzbd/)
      const login = requests.find(row => row.path === '/sabnzbd/login/' && row.method === 'POST')
      assert.deepEqual(Object.fromEntries(new URLSearchParams(login.body)), { username: 'operator', password: 'fixture-passphrase' })
      assert.ok(requests.some(row => row.path === '/sabnzbd/static/nested.css'))
      for (const request of requests.filter(row => row.service === 'sabnzbd')) {
        assert.doesNotMatch(request.cookie, /dumb_|dashboard-secret/)
        assert.equal(request.authorization, undefined)
        assert.equal(request.apiKey, undefined)
      }
      const cookies = await context.cookies()
      assert.ok(cookies.some(cookie => cookie.name === 'dumb_sabnzbd_sabnzbd_login_cookie' && cookie.httpOnly))
      assert.equal(cookies.some(cookie => cookie.name === 'login_cookie'), false)
      assert.deepEqual(errors, [])
    } finally {
      if (browser) await browser.close()
      await stop(child)
      await close(frontend)
      await close(upstream)
      assert.ok(!child || child.exitCode !== null || child.signalCode !== null)
    }
  })
}
