import assert from 'node:assert/strict'
import test from 'node:test'
import http from 'node:http'
import { once } from 'node:events'
import { chromium, firefox } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'
import { createOnboardingBrowserFixture } from '../support/onboardingBrowserFixture.mjs'

let bundle
async function panelFixture() {
  bundle ||= await buildVueComponentHarness(`
    import { createApp, h, ref } from 'vue'
    import { createPinia } from 'pinia'
    import Transition from '~/components/CleanuparrTransitionPanel.vue'
    import Database from '~/components/ArrPostgresMigrationPanel.vue'
    import NativeCredentials from '~/components/CleanuparrNativeCredentials.vue'
    window.calls = []
    const input = window.fixtureInput
    window.savedTransition = input.savedTransition || null
    const nativeInstance = ref('Automation')
    window.changeNativeInstance = value => { nativeInstance.value = value }
    const app = createApp({render: () => input.kind === 'credentials' ? h(NativeCredentials, {instanceName:nativeInstance.value}) : input.kind === 'database'
      ? h(Database, {open:true,processName:'Cleanuparr Automation',serviceKey:'cleanuparr'})
      : h(Transition, {sourceInstance:'Automation',processName:'NeutArr Automation',capabilities:input.capabilities||{cleanuparr_transition_options:true,cleanuparr_transition_options_protocol:2,cleanuparr_transition_auto_target:true}})})
    app.use(createPinia());app.mount('#app')
    addEventListener('pagehide', () => app.unmount(), {once:true})
  `, { modules: {
    '~/stores/auth.js': `export const useAuthStore=()=>({isAuthEnabled:false,isAuthenticated:false})`,
    '~/services/useService.js': `export default () => ({configService:{getConfig:async()=>({neutarr:{instances:{Automation:{process_name:'NeutArr Automation',enabled:true}}}})},processService:{
      getCapabilities: async()=>({}),
      getCleanuparrTransitionOptions: async source => ({protocol_version:2,auto_create_target:true,sources:[{instance:'Automation',process_name:'NeutArr Automation',notice_subject:'a'.repeat(64),enabled:true,core_services:['infinidysk']}],source_instance:source||'Automation',suggested_target:{instance:source||'Automation',would_create:true,collision:false},existing_targets:[]}),
      cleanuparrTransition: async (operation,payload) => {
        window.calls.push({operation,payload:structuredClone(payload)})
        await new Promise(resolve => setTimeout(resolve, 100))
        if (operation === 'preview') return {protocol_version:1,status:'preview',source_instance:payload.source_instance,target_instance:payload.target_instance,target_mode:payload.target_mode,target_fingerprint:'target-sha',target_creation:{would_create:true},source_fingerprint:'source-sha',source_preserved:true,warnings:['Custom schedules require review'],mappings:[{source_app:'sonarr',source_name:'Shows',target_app:'sonarr',enabled:true,source_policy:{missing_count:2,upgrade_count:1,sleep_seconds:900},proposed_policy:{active_download_limit:10,min_cycle_days:2,use_cutoff:true,monitored_only:true},unmapped_settings:['Independent search intervals']}]}
        if (operation === 'prepare') return window.savedTransition = {protocol_version:1,status:'prepared',source_fingerprint:'source-sha',prepared_id:'transition-fixture',source_preserved:true,target_instance:payload.target_instance,target_process_name:'Cleanuparr '+payload.target_instance}
        return {protocol_version:1,status:operation === 'cutover' ? 'cutover_complete':'rolled_back',source_fingerprint:'source-sha',prepared_id:'transition-fixture',source_preserved:true}
      },
      getCleanuparrTransition: async () => window.savedTransition || {protocol_version:1,status:'not_started'},
      getCleanuparrNativeCredentials: async instance => {window.calls.push({operation:'credentials',instance});await new Promise(resolve=>setTimeout(resolve,100));return {instance,username:'dumb-fixture',password:'cleanuparr-fixture-password'}},
      getPostgresMigrationPreflight: async () => structuredClone(window.fixtureInput.preflight),
      getLatestPostgresMigration: async () => ({job:null}),
      startPostgresMigration: async payload => {window.calls.push({operation:'database',payload}); return {job_id:'database-fixture',status:'queued',mode:payload.mode}},
      getPostgresMigrationStatus: async () => ({job_id:'database-fixture',status:'completed',mode:'rehearsal',result:{validated:true}}),
    }})`,
  } })
  const server=http.createServer((req,res)=>{
    res.setHeader('content-type',req.url==='/fixture.js'?'text/javascript':'text/html')
    res.end(req.url==='/fixture.js'?bundle:'<!doctype html><div id="app"></div><script type="module" src="/fixture.js"></script>')
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  return {origin:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})}
}
async function open(browser, fixture, input) {
  const page=await browser.newPage()
  const errors=[];page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',route=>new URL(route.request().url()).origin===fixture.origin?route.continue():route.abort())
  await page.addInitScript(value=>{window.fixtureInput=value},input)
  await page.goto(fixture.origin)
  return {page,errors}
}
const metadata=key=>({key,name:key==='cleanuparr'?'Cleanuparr':key==='neutarr'?'NeutArr':key,supports_instances:['sonarr','radarr','neutarr','cleanuparr','prowlarr','profilarr','seerr'].includes(key),dependencies:[],service_options:{}})
const preflight=()=>({ready:true,checks:[],confirmation_text:'MIGRATE Cleanuparr Automation',rehearsal_required:true,supports_events_migration:true,supports_users_migration:true,
  sqlite:Object.fromEntries(['main','events','users'].map(key=>[key,{path:'/cleanuparr/automation/'+key+'.db',exists:true,display_size:'4 KiB'}])),postgres:{main_database:'cleanuparr_automation',schemas:['data','events','users']}})

for (const [name,type] of [['chromium',chromium],['firefox',firefox]]) {
  test(name+': new onboarding selects Cleanuparr and its opt-in flags, legacy backends retain NeutArr', {timeout:90000}, async()=>{
    const fixture=await createOnboardingBrowserFixture();let browser
    try {
      browser=await type.launch({headless:true})
      for (const supported of [true,false]) {
        const page=await browser.newPage()
        await page.addInitScript(input=>{window.__onboardingFixtureInput=input},{step:'core',coreCatalog:['sonarr','radarr','neutarr','cleanuparr','decypharr','plex','prowlarr','seerr','profilarr'].map(metadata),capabilities:supported?{cleanuparr_managed_service:true}:{},config:{}})
        await page.goto(fixture.origin)
        const label=supported?'Cleanuparr':'NeutArr'
        await page.getByRole('checkbox',{name:'Enable '+label+' (Arrs only)',exact:true}).check()
        await page.getByRole('button',{name:'Apply recommendations',exact:true}).click()
        const state=await page.evaluate(()=>window.onboardingFixture.snapshot())
        assert.equal(state.coreServices.some(row=>row.name===(supported?'cleanuparr':'neutarr')),true)
        assert.equal(state.coreServices.some(row=>row.name===(supported?'neutarr':'cleanuparr')),false)
        const arrOptions=Object.entries(state.userServiceOptions).filter(([key])=>/^sonarr::|^radarr::/.test(key))
        assert.equal(arrOptions.length>0,true)
        for(const [,value] of arrOptions) assert.equal(value[supported?'use_cleanuparr':'use_neutarr'],true)
        assert.equal(state.metadataUnchanged,true)
        await page.close()
      }
    } finally {await browser?.close();await fixture.close()}
  })
  test(name+': transition previews before preparation, requires policy review for cutover and preserves rollback', {timeout:90000}, async()=>{
    const fixture=await panelFixture();let browser
    try {
      browser=await type.launch({headless:true});const {page,errors}=await open(browser,fixture,{kind:'transition'})
      await page.getByText('Move this NeutArr instance to Cleanuparr',{exact:true}).click()
      assert.deepEqual(await page.evaluate(()=>window.calls),[])
      await page.getByRole('button',{name:'Preview migration',exact:true}).click()
      await page.getByText('Custom schedules require review',{exact:true}).waitFor()
      assert.match(await page.locator('[data-cleanuparr-transition]').innerText(),/Independent search intervals/)
      assert.equal(await page.getByText('Active download limit: 10',{exact:true}).count(),1)
      assert.equal(await page.getByText('Minimum search cycle: 2 days',{exact:true}).count(),1)
      assert.equal(await page.getByText('Cycle interval: 900 seconds',{exact:true}).count(),1)
      assert.equal(await page.getByRole('button',{name:'Switch to Cleanuparr',exact:true}).count(),0)
      await page.getByRole('button',{name:'Create and prepare paused Cleanuparr',exact:true}).click()
      await page.getByText('Last received migration status:',{exact:false}).filter({hasText:'prepared'}).waitFor()
      const switchButton=page.getByRole('button',{name:'Switch to Cleanuparr',exact:true})
      assert.equal(await switchButton.isDisabled(),true)
      assert.equal(await page.getByRole('link',{name:'Open prepared Cleanuparr in a new tab'}).getAttribute('href'),'/services/Cleanuparr%20Automation')
      await page.getByRole('checkbox',{name:/I have reviewed Cleanuparr/}).check()
      await switchButton.click()
      await page.getByText('cutover_complete',{exact:true}).waitFor()
      await page.getByRole('checkbox',{name:/Restore the saved NeutArr automation/}).check()
      await page.getByRole('button',{name:'Restore NeutArr automation',exact:true}).click()
      await page.getByText('rolled_back',{exact:true}).waitFor()
      const calls=await page.evaluate(()=>window.calls)
      assert.deepEqual(calls.map(row=>row.operation),['preview','prepare','cutover','rollback'])
      assert.equal(calls[1].payload.source_fingerprint,'source-sha')
      assert.equal(calls[0].payload.target_instance,'Automation')
      assert.equal(calls[0].payload.target_mode,'create')
      assert.equal(calls[1].payload.target_fingerprint,'target-sha')
      assert.equal(calls[2].payload.confirm_policy_review,true)
      assert.deepEqual(errors,[])
    } finally {await browser?.close();await fixture.close()}
  })
  test(name+': old protocol1 prepared work remains usable without promising new automatic creation', {timeout:90000},async()=>{
    const fixture=await panelFixture();let browser
    try {
      browser=await type.launch({headless:true});const {page,errors}=await open(browser,fixture,{kind:'transition',capabilities:{neutarr_cleanuparr_migration:true},savedTransition:{protocol_version:1,status:'prepared',source_instance:'Automation',target_instance:'Existing target',target_process_name:'Cleanuparr Existing target',prepared_id:'legacy-saved',source_fingerprint:'legacy-source'}})
      await page.getByText('Move this NeutArr instance to Cleanuparr',{exact:true}).click()
      await page.getByText('Update DUMB to create a replacement automatically.',{exact:false}).waitFor()
      assert.equal(await page.getByRole('combobox',{name:'Source NeutArr instance'}).inputValue(),'Automation')
      assert.equal(await page.getByRole('button',{name:'Preview migration',exact:true}).count(),0)
      await page.getByRole('checkbox',{name:/I have reviewed Cleanuparr/}).check()
      await page.getByRole('button',{name:'Switch to Cleanuparr',exact:true}).click()
      await page.getByText('cutover_complete',{exact:true}).waitFor()
      const calls=await page.evaluate(()=>window.calls)
      assert.equal(calls.length,1);assert.equal(calls[0].payload.prepared_id,'legacy-saved')
      assert.deepEqual(errors,[])
    } finally {await browser?.close();await fixture.close()}
  })
  test(name+': saved transition resumes after reopening without browser-side state or replaying preparation', {timeout:90000},async()=>{
    const fixture=await panelFixture();let browser
    try {
      browser=await type.launch({headless:true});const {page,errors}=await open(browser,fixture,{kind:'transition',savedTransition:{protocol_version:1,status:'prepared',source_instance:'Automation',target_instance:'Replacement',prepared_id:'saved-transition',source_fingerprint:'saved-source'}})
      await page.getByText('Move this NeutArr instance to Cleanuparr',{exact:true}).click()
      await page.getByText('prepared',{exact:true}).waitFor()
      assert.equal(await page.getByRole('combobox',{name:'Source NeutArr instance'}).inputValue(),'Automation')
      assert.deepEqual(await page.evaluate(()=>window.calls),[])
      assert.equal(await page.getByRole('button',{name:'Switch to Cleanuparr',exact:true}).isDisabled(),true)
      await page.getByRole('checkbox',{name:/I have reviewed Cleanuparr/}).check()
      await page.getByRole('button',{name:'Switch to Cleanuparr',exact:true}).click()
      await page.getByText('cutover_complete',{exact:true}).waitFor()
      const calls=await page.evaluate(()=>window.calls)
      assert.equal(calls.length,1);assert.equal(calls[0].payload.prepared_id,'saved-transition')
      assert.deepEqual(errors,[])
    } finally {await browser?.close();await fixture.close()}
  })
  test(name+': native account is fetched only on reveal and cleared on close, hide and instance navigation', {timeout:90000},async()=>{
    const fixture=await panelFixture();let browser
    try {
      browser=await type.launch({headless:true});const {page,errors}=await open(browser,fixture,{kind:'credentials'})
      await page.getByText('Native Cleanuparr sign-in',{exact:true}).click()
      assert.deepEqual(await page.evaluate(()=>window.calls),[])
      assert.doesNotMatch(await page.locator('body').innerText(),/cleanuparr-fixture-password/)
      await page.getByRole('button',{name:'Reveal native sign-in',exact:true}).click()
      await page.getByText('cleanuparr-fixture-password',{exact:true}).waitFor()
      assert.equal((await page.evaluate(()=>window.calls)).length,1)
      assert.equal(await page.evaluate(()=>[localStorage,sessionStorage].some(storage=>Object.values(storage).some(value=>String(value).includes('cleanuparr-fixture-password')))),false)
      await page.getByText('Native Cleanuparr sign-in',{exact:true}).click()
      await page.getByText('Native Cleanuparr sign-in',{exact:true}).click()
      assert.doesNotMatch(await page.locator('body').innerText(),/cleanuparr-fixture-password/)
      assert.equal((await page.evaluate(()=>window.calls)).length,1)
      await page.getByRole('button',{name:'Reveal native sign-in',exact:true}).click()
      await page.getByText('cleanuparr-fixture-password',{exact:true}).waitFor()
      await page.evaluate(()=>window.changeNativeInstance('Second'))
      await page.getByRole('button',{name:'Reveal native sign-in',exact:true}).waitFor()
      assert.doesNotMatch(await page.locator('body').innerText(),/cleanuparr-fixture-password/)
      await page.getByRole('button',{name:'Reveal native sign-in',exact:true}).click()
      await page.getByText('cleanuparr-fixture-password',{exact:true}).waitFor()
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))})
      assert.doesNotMatch(await page.locator('body').innerText(),/cleanuparr-fixture-password/)
      assert.deepEqual(errors,[])
    } finally {await browser?.close();await fixture.close()}
  })
  test(name+': a partial PostgreSQL plan cannot start even after every confirmation is filled', {timeout:90000},async()=>{
    const fixture=await panelFixture();let browser
    try {
      browser=await type.launch({headless:true});const partial=preflight();delete partial.sqlite.users
      const {page,errors}=await open(browser,fixture,{kind:'database',preflight:partial})
      await page.getByRole('alert').filter({hasText:'A partial database plan cannot start.'}).waitFor()
      await page.getByRole('checkbox',{name:'I understand this migration requires downtime and application-level validation.'}).check()
      await page.getByRole('checkbox',{name:/I understand DUMB will preserve SQLite/}).check()
      await page.getByRole('checkbox',{name:/I authorize DUMB to create the named PostgreSQL database/}).check()
      await page.getByRole('textbox').fill('MIGRATE Cleanuparr Automation')
      assert.equal(await page.getByRole('button',{name:/Run rehearsal/}).isDisabled(),true)
      assert.deepEqual(await page.evaluate(()=>window.calls),[])
      assert.deepEqual(errors,[])
    } finally {await browser?.close();await fixture.close()}
  })
  test(name+': PostgreSQL migration requires all stores and sends scope acknowledgment only after review', {timeout:90000},async()=>{
    const fixture=await panelFixture();let browser
    try {
      browser=await type.launch({headless:true});const {page,errors}=await open(browser,fixture,{kind:'database',preflight:preflight()})
      await page.getByText('Events (required): 4 KiB',{exact:true}).waitFor()
      await page.getByText('Users and authentication (required): 4 KiB',{exact:true}).waitFor()
      assert.equal(await page.getByRole('checkbox',{name:/Migrate the service log/}).count(),0)
      const start=page.getByRole('button',{name:/Run rehearsal/})
      assert.equal(await start.isDisabled(),true)
      await page.getByRole('checkbox',{name:'I understand this migration requires downtime and application-level validation.'}).check()
      await page.getByRole('checkbox',{name:/I understand DUMB will preserve SQLite/}).check()
      await page.getByRole('checkbox',{name:/I authorize DUMB to create the named PostgreSQL database/}).check()
      await page.getByRole('textbox').fill('MIGRATE Cleanuparr Automation')
      await start.click()
      await page.waitForFunction(()=>window.calls.length===1)
      const [call]=await page.evaluate(()=>window.calls)
      assert.equal(call.payload.acknowledge_cleanuparr_scope,true)
      assert.equal(call.payload.include_logs,true)
      assert.equal(call.payload.mode,'rehearsal')
      assert.deepEqual(errors,[])
    } finally {await browser?.close();await fixture.close()}
  })
}
