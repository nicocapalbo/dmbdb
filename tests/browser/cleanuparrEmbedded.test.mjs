import assert from 'node:assert/strict'
import test from 'node:test'
import http from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, firefox } from 'playwright'
import { WebSocketServer } from 'ws'
import { loadProxyHarness } from '../support/proxyHarness.mjs'

const listen=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port}
const close=server=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})
const token=service=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({iss:'Cleanuparr',aud:'Cleanuparr',sub:service})).toString('base64url')+'.c2ln'
const document=service=>`<!doctype html><html><head><script>window['_server_base_path']='/cleanuparr';</script><script>
const base=document.createElement('base');base.href=window['_server_base_path']+'/';document.head.appendChild(base);
window.initialToken=localStorage.getItem('access_token');
window.identity=${JSON.stringify(service)};
localStorage.setItem('access_token',${JSON.stringify(token(service))});
localStorage.setItem('refresh_token','refresh-'+window.identity);
window.response=fetch(window['_server_base_path']+'/api/auth/status',{headers:{Authorization:'Bearer '+localStorage.getItem('access_token')}}).then(r=>r.json());
window.connection=new WebSocket(location.origin.replace('http','ws')+window['_server_base_path']+'/api/hubs/app?access_token='+encodeURIComponent(localStorage.getItem('access_token')));
window.connection.onmessage=event=>{window.hubIdentity=event.data};
</script></head><body>Cleanuparr fixture</body></html>`

// Only fixed fixture documents are served. Request paths select an existing
// document; they are never interpolated into an HTML or inline-script body.
const fixtureDocuments = Object.freeze({
  housekeeping: document('housekeeping'),
  second_cleaner: document('second_cleaner'),
})

for(const [name,type] of [['chromium',chromium],['firefox',firefox]]) {
  test(name+': native Cleanuparr bases, authentication storage, HTTP and hubs stay instance-scoped', {timeout:90000},async()=>{
    const seen=[]
    const upstream=http.createServer((req,res)=>{
      if(req.url==='/config/service-ui-map'){res.statusCode=401;res.setHeader('content-type','application/json');res.end('{}');return}
      if(req.url.startsWith('/config/embedded-ui-routing/')){const service=decodeURIComponent(req.url.split('/').at(-1));res.setHeader('content-type','application/json');res.end(JSON.stringify({name:service,config_key:'cleanuparr'}));return}
      if(req.url==='/health'){res.end('ok');return}
      const match=req.url.match(/^\/service\/ui\/((?:housekeeping|second_cleaner))(\/.*)$/)
      if(!match){res.setHeader('content-type','application/json');res.end('{}');return}
      const [,service,path]=match
      seen.push({service,path,cookie:req.headers.cookie||'',authorization:req.headers.authorization||''})
      if(path.startsWith('/api/auth/status')){res.setHeader('content-type','application/json');res.end(JSON.stringify({service}));return}
      res.setHeader('content-type','text/html');res.setHeader('set-cookie','unrelated_native=must-not-escape; Path=/');res.end(service === 'housekeeping' ? fixtureDocuments.housekeeping : fixtureDocuments.second_cleaner)
    })
    const ws=new WebSocketServer({noServer:true})
    upstream.on('upgrade',(req,socket,head)=>ws.handleUpgrade(req,socket,head,connection=>{
      const service=req.url.match(/^\/service\/ui\/((?:housekeeping|second_cleaner))\//)?.[1]
      seen.push({service,path:req.url,cookie:req.headers.cookie||'',authorization:req.headers.authorization||'',websocket:true})
      connection.send(service||'unknown')
    }))
    const upstreamUrl=await listen(upstream)
    let server,built,browser,output=''
    try {
      const harness=await loadProxyHarness({apiUrl:upstreamUrl,traefikUrl:upstreamUrl})
      let requestHook;await harness.plugin({hooks:{hook:(name,fn)=>{if(name==='request')requestHook=fn}}})
      server=http.createServer((req,res)=>{
        const event={node:{req,res}};requestHook(event)
        harness.handler(event).then(()=>{if(!res.writableEnded&&!res.headersSent){res.setHeader('content-type','text/html');res.end('<!doctype html><body>Dashboard fixture</body>')}}).catch(error=>{res.statusCode=500;res.end(String(error))})
      })
      const origin=await listen(server)
      if(process.env.DUMB_TEST_BUILT==='1'){
        await close(server);server=null
        built=spawn(process.execPath,['.output/server/index.mjs'],{env:{PATH:process.env.PATH,NODE_ENV:'production',NITRO_HOST:'127.0.0.1',NITRO_PORT:new URL(origin).port,DUMB_API_URL:upstreamUrl,DMB_API_URL:upstreamUrl,DUMB_TRAEFIK_URL:upstreamUrl},stdio:['ignore','pipe','pipe']})
        for(const stream of [built.stdout,built.stderr])stream.on('data',chunk=>{output=(output+chunk).slice(-8000)})
        let ready=false
        for(let attempt=0;attempt<100;attempt++){if(built.exitCode!==null||built.signalCode!==null)throw new Error(output);try{if((await fetch(origin+'/api/health')).ok){ready=true;break}}catch{}await delay(100)}
        assert.equal(ready,true,output)
      }
      browser=await type.launch({headless:true});const context=await browser.newContext()
      const dashboard=await context.newPage();await dashboard.goto(origin+'/')
      await dashboard.evaluate(()=>{localStorage.setItem('access_token','dashboard-token');localStorage.setItem('unrelated','keep')})
      await context.addCookies([{name:'dumb_access_token',value:'dashboard-cookie',url:origin},{name:'arr_auth',value:'other-app-cookie',url:origin}])
      const pages=[]
      for(const service of ['housekeeping','second_cleaner']){
        const page=await context.newPage();pages.push(page);const pageErrors=[];page.on('pageerror',error=>pageErrors.push(error.message))
        await page.goto(origin+'/api/health')
        await page.setContent('<!doctype html><iframe src="/ui/'+service+'/" referrerpolicy="same-origin"></iframe>')
        const frame=page.frames().find(frame=>frame!==page.mainFrame())
        pages[pages.length-1]=frame
        try { await frame.waitForFunction(()=>window.hubIdentity&&window.response,null,{timeout:10000}) } catch(error) { throw new Error(JSON.stringify({pageErrors,seen,state:await frame.evaluate(()=>({base:window['_server_base_path'],identity:window.identity,hub:window.hubIdentity,storage:typeof localStorage.getItem}))})+' '+error.message) }
        assert.equal(await frame.evaluate(()=>window.initialToken),null)
        assert.equal(await frame.evaluate(()=>window.response.then(value=>value.service)),service)
        assert.equal(await frame.evaluate(()=>window.hubIdentity),service)
        assert.equal(await frame.evaluate(()=>document.baseURI),origin+'/ui/'+service+'/')
        assert.equal(await frame.evaluate(()=>localStorage.getItem('refresh_token')),'refresh-'+service)
      }
      assert.equal(await pages[0].evaluate(()=>localStorage.getItem('refresh_token')),'refresh-housekeeping')
      await pages[0].evaluate(()=>localStorage.clear())
      assert.equal(await pages[1].evaluate(()=>localStorage.getItem('refresh_token')),'refresh-second_cleaner')
      assert.equal(await dashboard.evaluate(()=>localStorage.getItem('access_token')),'dashboard-token')
      assert.equal(await dashboard.evaluate(()=>localStorage.getItem('unrelated')),'keep')
      assert.equal(seen.filter(row=>row.service).every(row=>!row.cookie),true,JSON.stringify(seen))
      for(const row of seen.filter(row=>row.path.startsWith('/api/auth/status')))assert.equal(row.authorization,'Bearer '+token(row.service))
      assert.equal((await context.cookies()).some(cookie=>cookie.name==='unrelated_native'),false)
      assert.deepEqual(harness.errors,[])
      await context.close()
    } finally {
      await browser?.close()
      if(built&&built.exitCode===null&&built.signalCode===null){built.kill('SIGTERM');await Promise.race([once(built,'exit'),delay(5000)]);if(built.exitCode===null&&built.signalCode===null){built.kill('SIGKILL');await once(built,'exit')}}
      if(server)await close(server)
      for(const client of ws.clients)client.terminate()
      ws.close();await close(upstream)
    }
  })
}
