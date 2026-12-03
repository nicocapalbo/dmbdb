import http from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { createProxyMiddleware } from 'http-proxy-middleware'
import { WebSocketServer } from 'ws'
import { loadProxyHarness } from './proxyHarness.mjs'

const listen = async server => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}
const close = async server => {
  if (!server) return
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
}
const html = `<!doctype html><html><head><link rel="stylesheet" href="/assets/style.css"><script type="module" src="/assets/entry.js"></script><script>window.untrustedInlineRan = true</script></head><body><h1>Sign in</h1><button id="login">Sign in</button><a href="/home" id="home">Home</a></body></html>`
const script = `import { identity } from './state.js';
window.fixtureEntryLoads = (window.fixtureEntryLoads || 0) + 1;
window.initialRouterPath = location.pathname;
if (location.pathname.startsWith('/ui/')) throw new Error('Native router received dashboard prefix');
window.storageEvents = [];
addEventListener('storage', event => storageEvents.push(event.key));
window.signIn = async () => {
  const session = await fetch(new Request('/api/v2/auth/login', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({username:'reader',password:'fixture-passphrase',provider:'local'}) })).then(r => r.json());
  localStorage.setItem('access_token', session.access_token);
  localStorage.setItem('refresh_token', session.refresh_token);
  document.querySelector('h1').textContent = 'Library';
  return session;
};
document.querySelector('#login').onclick = signIn;
if (localStorage.getItem('access_token')) document.querySelector('h1').textContent = 'Library';
document.querySelector('#home').onclick = event => { event.preventDefault(); history.pushState({}, '', '/home'); };
window.loadLibrary = () => fetch(new Request('/api/v2/libraries', {headers:{Authorization:'Bearer '+localStorage.getItem('access_token')}})).then(r=>r.json());
window.checkModuleIdentity = async () => identity === (await import('./state.js')).identity;
window.openSocket = () => new Promise((resolve,reject) => {
  const socket = new WebSocket(location.origin.replace(/^http/,'ws')+'/api/v2/events/ws', ['silo.events.v2','silo.ticket.fixture']);
  socket.onmessage = event => { resolve(JSON.parse(event.data)); socket.close(); };
  socket.onerror = reject;
});`

// Match the pinned native first-run contract: setup discovery chooses /setup,
// creating the first account returns its tokens, and finishing the wizard
// persists setup.completed through the authenticated settings API.
const firstRunScript = `import { identity } from './state.js';
window.initialRouterPath = location.pathname;
if (location.pathname.startsWith('/ui/')) throw new Error('Native router received dashboard prefix');
const status = await fetch(new Request('/api/v2/system/setup')).then(r => r.json());
const heading = document.querySelector('h1');
const button = document.querySelector('#login');
const signedIn = Boolean(localStorage.getItem('access_token'));
if (status.needs_setup) history.replaceState({}, '', '/setup');
if (status.needs_setup) {
  heading.textContent = 'Create the admin account';
  button.textContent = 'Create account';
  button.onclick = async () => {
    const session = await fetch(new Request('/api/v2/auth/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'reader', email: 'reader@example.test', password: 'fixture-passphrase', create_default_profile: true }) })).then(r => r.json());
    localStorage.setItem('access_token', session.access_token);
    localStorage.setItem('refresh_token', session.refresh_token);
    location.reload();
  };
} else if (!signedIn) {
  history.replaceState({}, '', '/login?redirect=%2F');
  heading.textContent = 'Sign in';
  button.textContent = 'Sign in';
  button.onclick = async () => {
    const session = await fetch(new Request('/api/v2/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'reader', password: 'fixture-passphrase', provider: 'local' }) })).then(r => r.json());
    localStorage.setItem('access_token', session.access_token);
    localStorage.setItem('refresh_token', session.refresh_token);
    history.replaceState({}, '', '/');
    location.reload();
  };
} else if (!status.wizard_completed && location.pathname === '/setup') {
  heading.textContent = 'Finish setup';
  button.textContent = 'Finish setup';
  button.onclick = async () => {
    const headers = { Authorization: 'Bearer ' + localStorage.getItem('access_token') };
    const snapshot = await fetch(new Request('/api/v2/admin/settings', { headers }));
    const response = await fetch(new Request('/api/v2/admin/settings', { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json', 'If-Match': snapshot.headers.get('etag') }, body: JSON.stringify({ values: { 'setup.completed': 'true' } }) }));
    if (!response.ok) throw new Error('Setup completion failed');
    history.replaceState({}, '', '/');
    location.reload();
  };
} else {
  heading.textContent = localStorage.getItem('access_token') ? 'Library' : 'Sign in';
  button.hidden = true;
}
document.querySelector('#home').onclick = event => { event.preventDefault(); history.pushState({}, '', '/home'); };`

// The optional native target must be a disposable Silo instance supplied by the
// caller. No fixture changes or production credentials are applied to it.
export async function startSiloProxyFixture({ nativeUrl, freshSetup = false, guideAccountCreated = false, dashboardAuthEnabled = false, proofUnavailable = false, built = process.env.DUMB_TEST_BUILT === '1' } = {}) {
  const requests = []
  const metadataRequests = []
  const setupState = new Map()
  const nativeProxy = nativeUrl && createProxyMiddleware({ target: nativeUrl, changeOrigin: false, ws: false,
    pathRewrite: path => path.replace(/^\/service\/ui\/(?:silo_server|cinema_server)/, '') || '/' })
  const upstream = http.createServer(async (req, res) => {
    if (req.url === '/config/service-ui-map') {
      metadataRequests.push({ path: req.url, headers: { ...req.headers } })
      if (dashboardAuthEnabled) { res.statusCode = 401; res.end('Authentication required'); return }
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ silo_server: 'silo', cinema_server: 'silo' }))
      return
    }
    if (req.url.startsWith('/config/embedded-ui-routing/')) {
      metadataRequests.push({ path: req.url, headers: { ...req.headers } })
      if (proofUnavailable) { res.statusCode = 503; res.end('Unavailable'); return }
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ name: req.url.split('/').at(-1), config_key: 'silo' }))
      return
    }
    const match = req.url.match(/^\/service\/ui\/([^/?]+)(\/.*)?$/)
    if (!match) {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ service: 'dumb', path: req.url, cookie: req.headers.cookie }))
      return
    }
    const [, service, suffix] = match
    const path = suffix || '/'
    const row = { service, url: req.url, path, method: req.method, headers: { ...req.headers }, body: '' }
    requests.push(row)
    if (nativeProxy) {
      // Let the native proxy own this stream. Observing `data` before its
      // asynchronous preparation can consume a login/upload body prematurely.
      nativeProxy(req, res)
      return
    }
    for await (const chunk of req) row.body += chunk
    res.setHeader('content-type', 'application/json')
    const pathname = new URL(path, 'http://fixture.invalid').pathname
    if (freshSetup && !setupState.has(service)) setupState.set(service, { account: guideAccountCreated, completed: false })
    const setup = setupState.get(service)
    if (pathname === '/sw.js') {
      res.setHeader('content-type', 'text/javascript')
      res.end(`self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));self.addEventListener('message',event=>event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(clients=>event.ports[0].postMessage(clients.map(client=>client.url)))));`)
    } else if (pathname === '/assets/entry.js' || pathname === '/assets/state.js') {
      res.setHeader('content-type', 'text/javascript')
      res.end(pathname.endsWith('entry.js') ? freshSetup ? firstRunScript : script : 'export const identity = {};')
    } else if (pathname === '/assets/style.css') {
      res.setHeader('content-type', 'text/css')
      res.end('body { color: rgb(1, 2, 3); }')
    } else if (setup && pathname === '/api/v2/system/setup') {
      res.end(JSON.stringify({ needs_setup: !setup.account, wizard_completed: setup.completed }))
    } else if (setup && pathname === '/api/v2/auth/setup' && req.method === 'POST') {
      if (setup.account) { res.statusCode = 409; res.end('{}'); return }
      setup.account = true
      res.statusCode = 201
      res.end(JSON.stringify({ access_token: 'native-' + service, refresh_token: 'refresh-' + service }))
    } else if (setup && pathname === '/api/v2/admin/settings') {
      if (req.headers.authorization !== 'Bearer native-' + service) { res.statusCode = 401; res.end('{}'); return }
      if (req.method === 'PUT') {
        if (req.headers['if-match'] !== '"fixture-settings"') { res.statusCode = 412; res.end('{}'); return }
        setup.completed = JSON.parse(row.body).values?.['setup.completed'] === 'true'
      }
      res.setHeader('etag', '"fixture-settings"')
      res.end(JSON.stringify({ values: { 'setup.completed': String(setup.completed) } }))
    } else if (pathname === '/api/v2/auth/login') {
      res.end(JSON.stringify({ access_token: 'native-' + service, refresh_token: 'refresh-' + service }))
    } else if (pathname === '/api/v2/libraries') {
      if (req.headers.authorization !== 'Bearer native-' + service) { res.statusCode = 401; res.end('{}'); return }
      res.end(JSON.stringify({ service, libraries: ['Movies'] }))
    } else if (pathname === '/api/v2/playback/file') {
      res.writeHead(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 2-4/10', 'accept-ranges': 'bytes' })
      res.end('234')
    } else if (pathname === '/api/v2/auth/oauth/3/start' || pathname === '/api/v2/auth/oauth/3/init') {
      res.writeHead(302, { location: 'https://identity.example/authorize?state=fixture%2Bstate',
        'set-cookie': 'silo_oauth_1234567890abcdef=binder; Path=/api/v2/auth/oauth/3/callback; HttpOnly; SameSite=Lax' })
      res.end()
    } else if (pathname === '/api/v2/auth/oauth/complete') {
      res.end(JSON.stringify({ cookie: req.headers.cookie }))
    } else {
      res.setHeader('content-type', 'text/html')
      res.setHeader('content-security-policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; base-uri 'self'; connect-src 'self' ws:; style-src 'self'")
      res.end(html)
    }
  })
  const ws = new WebSocketServer({ noServer: true })
  upstream.on('upgrade', (req, socket, head) => {
    requests.push({ service: req.url.match(/^\/service\/ui\/([^/]+)/)?.[1], url: req.url, headers: { ...req.headers }, method: 'WS' })
    if (nativeProxy) { nativeProxy.upgrade(req, socket, head); return }
    ws.handleUpgrade(req, socket, head, connection => connection.send(JSON.stringify({ path: req.url, protocol: req.headers['sec-websocket-protocol'] })))
  })
  const upstreamUrl = await listen(upstream)
  const { handler, plugin, errors } = await loadProxyHarness({ apiUrl: upstreamUrl, traefikUrl: upstreamUrl })
  let requestHook
  await plugin({ hooks: { hook: (name, fn) => { if (name === 'request') requestHook = fn } } })
  let frontend = http.createServer((req, res) => {
    const event = { node: { req, res } }
    requestHook(event)
    handler(event).then(() => { if (!res.writableEnded && !res.headersSent) res.end('dashboard') })
      .catch(error => { res.statusCode = 500; res.end(String(error)) })
  })
  const origin = await listen(frontend)
  let child
  let output = ''
  if (built) {
    await close(frontend)
    frontend = null
    child = spawn(process.execPath, ['.output/server/index.mjs'], {
      env: { PATH: process.env.PATH, NODE_ENV: 'production', NITRO_HOST: '127.0.0.1', NITRO_PORT: new URL(origin).port,
        DUMB_API_URL: upstreamUrl, DMB_API_URL: upstreamUrl, DUMB_TRAEFIK_URL: upstreamUrl }, stdio: ['ignore', 'pipe', 'pipe'],
    })
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-8000) })
    let ready = false
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) break
      try { if ((await fetch(origin + '/api/health')).ok) { ready = true; break } } catch {}
      await delay(100)
    }
    if (!ready) {
      if (child.exitCode === null) { child.kill('SIGKILL'); await once(child, 'exit') }
      await close(upstream)
      throw new Error('Built Silo fixture failed: ' + output)
    }
  }
  return { origin, requests, metadataRequests, errors, close: async () => {
    if (child?.exitCode === null) {
      const exited = once(child, 'exit')
      child.kill('SIGTERM')
      const force = setTimeout(() => child.kill('SIGKILL'), 5000)
      try { await exited } finally { clearTimeout(force) }
    }
    await close(frontend)
    ws.close()
    await close(upstream)
  } }
}
