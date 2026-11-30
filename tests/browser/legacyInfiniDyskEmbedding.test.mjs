import assert from 'node:assert/strict'
import test from 'node:test'
import http from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, firefox } from 'playwright'
import { createProxyMiddleware } from 'http-proxy-middleware'
import { loadProxyHarness } from '../support/proxyHarness.mjs'

// The reviewed stable routers expose these public schema fields, but protect
// their service inventory. No legacy inventory read is needed for embedding.
const versions = ['2.21.0', '2.21.1', '2.22.0', '2.22.1', '2.23.0']
const listen = async server => {
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}
const close = server => new Promise(resolve => {
  if (!server) return resolve()
  server.close(resolve); server.closeAllConnections()
})
const fixture = async version => {
  const requests = []
  const errors = []
  let upstream, frontend, parent, child
  const cleanup = async () => {
    await close(parent); await close(frontend); await close(upstream)
    if (child && child.exitCode === null) {
      const exit = once(child, 'exit')
      child.kill('SIGTERM')
      const force = setTimeout(() => child.kill('SIGKILL'), 5000)
      await exit; clearTimeout(force)
    }
  }
  try {
    upstream = http.createServer((req, res) => {
      requests.push({path:req.url, authorization:req.headers.authorization, cookie:req.headers.cookie})
      res.setHeader('content-type','application/json')
      if (req.url === '/config/service-ui-map') {res.writeHead(401);res.end('{"detail":"Authentication required"}');return}
      if (req.url === '/openapi.json') {res.end(JSON.stringify({
        info:{title:'Distributed Unlimited Media Bridge',version},
        paths:{'/process/':{get:{}},'/process/capabilities':{get:{}},'/process/startup-status':{get:{}},'/config/service-ui-map':{get:{}}},
      }));return}
      if (req.url === '/health') {res.end('{"status":"healthy"}');return}
      if (req.url.startsWith('/config/embedded-ui-routing/')) {res.writeHead(404);res.end('{"detail":"Not Found"}');return}
      if (req.url.startsWith('/service/ui/infinidysk/')) {
        const path=req.url.slice('/service/ui/infinidysk'.length)
        if(path === '/api/legacy') {res.end('{"legacy":true}');return}
        if(path === '/legacy.js') {res.setHeader('content-type','text/javascript');res.end('window.legacyScriptLoaded=true');return}
        res.setHeader('content-type','text/html')
        res.end('<!doctype html><html><head><script src="/legacy.js"></script></head><body><h1>'+(path==='/queue'?'Legacy queue':'Legacy InfiniDysk')+'</h1><a href="/queue">Queue</a><button id="check">Check legacy API</button><output id="result"></output><script>document.querySelector("#check").onclick=async()=>{const data=await fetch("/api/legacy").then(r=>r.json());document.querySelector("#result").textContent=data.legacy?"Legacy API connected":"Unexpected API"}</script></body></html>')
        return
      }
      res.writeHead(404);res.end('{"detail":"Not Found"}')
    })
    const upstreamUrl=await listen(upstream)
    let frontendUrl
    if(process.env.DUMB_TEST_BUILT === '1') {
      frontend=http.createServer();frontendUrl=await listen(frontend);await close(frontend);frontend=null
      let output=''
      child=spawn(process.execPath,['.output/server/index.mjs'],{env:{PATH:process.env.PATH,NODE_ENV:'production',NITRO_HOST:'127.0.0.1',NITRO_PORT:new URL(frontendUrl).port,DUMB_API_URL:upstreamUrl,DMB_API_URL:upstreamUrl,DUMB_TRAEFIK_URL:upstreamUrl},stdio:['ignore','pipe','pipe']})
      for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{output=(output+chunk).slice(-8000)})
      let ready=false
      for(let attempt=0;attempt<100;attempt++) {
        if(child.exitCode!==null)throw Error('Built frontend exited: '+output)
        try {if((await fetch(frontendUrl+'/api/health')).ok){ready=true;break}}catch{}
        await delay(100)
      }
      if(!ready)throw Error('Built frontend did not start: '+output)
    } else {
      const harness=await loadProxyHarness({apiUrl:upstreamUrl,traefikUrl:upstreamUrl})
      frontend=http.createServer((req,res)=>harness.handler({node:{req,res}}).then(()=>{if(!res.writableEnded&&!res.headersSent)res.end('dashboard')}).catch(error=>{errors.push(error.message);res.writeHead(500);res.end()}))
      frontendUrl=await listen(frontend)
    }
    const proxy=createProxyMiddleware({target:frontendUrl,changeOrigin:false})
    parent=http.createServer((req,res)=>{
      if(req.url === '/parent') {res.setHeader('content-type','text/html');res.end('<!doctype html><title>Legacy backend fixture</title><iframe src="/ui/infinidysk/"></iframe>');return}
      proxy(req,res)
    })
    const origin=await listen(parent)
    return {origin,requests,errors,close:cleanup}
  } catch(error) {await cleanup();throw error}
}

for(const [name,type] of [['chromium',chromium],['firefox',firefox]]) {
  test(name+': released legacy backends retain InfiniDysk UI, scripts, API calls and navigation',{timeout:120000},async()=>{
    const browser=await type.launch({headless:true})
    try {
      for(const version of versions) {
        const app=await fixture(version)
        const context=await browser.newContext()
        await context.addInitScript(()=>localStorage.setItem('dumb_access_token','fixture-dashboard-token'))
        try {
          const page=await context.newPage()
          await page.goto(app.origin+'/parent')
          const frame=page.frames().find(frame=>frame!==page.mainFrame())
          await frame.getByRole('heading',{name:'Legacy InfiniDysk',exact:true}).waitFor()
          assert.equal(await frame.evaluate(()=>window.legacyScriptLoaded),true,version)
          await frame.getByRole('button',{name:'Check legacy API'}).click()
          await frame.getByText('Legacy API connected',{exact:true}).waitFor()
          await frame.getByRole('link',{name:'Queue',exact:true}).click()
          await frame.getByRole('heading',{name:'Legacy queue',exact:true}).waitFor()
          assert.ok(app.requests.some(row=>row.path==='/service/ui/infinidysk/queue'),version+' '+JSON.stringify(app.requests.map(row=>row.path)))
          const proof=app.requests.filter(row=>row.path==='/openapi.json')
          assert.ok(proof.length>0,version)
          assert.ok(proof.every(row=>!row.authorization&&!row.cookie),version)
          assert.equal(app.requests.some(row=>row.path.startsWith('/config/service-ui?')),false)
          assert.deepEqual(app.errors,[])
        } finally {await context.close();await app.close()}
      }
    } finally {await browser.close()}
  })
}
