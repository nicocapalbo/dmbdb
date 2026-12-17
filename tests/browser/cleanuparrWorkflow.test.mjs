import assert from 'node:assert/strict'
import test from 'node:test'
import http from 'node:http'
import { once } from 'node:events'
import { chromium, firefox } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'
import { createOnboardingBrowserFixture } from '../support/onboardingBrowserFixture.mjs'

const nativeAuthFixture = `
  import { reactive } from 'vue'
  let auth
  export const useAuthStore = () => {
    if (!auth) {
      const input = window.fixtureInput
      auth = reactive({ isAuthEnabled: input.authEnabled === true, isAuthenticated: input.authEnabled === true,
        authMode: 'local', user: input.authEnabled ? { username: 'fixture-' + window.nativeActor } : null })
      window.switchNativeActor = actor => {
        window.nativeActor = actor
        auth.isAuthenticated = actor !== null
        auth.user = actor === null ? null : { username: 'fixture-' + actor }
      }
    }
    return auth
  }
`
const nativePreferencesFixture = `
  const actor = () => ['a', 'b'].includes(window.nativeActor) ? window.nativeActor : 'a'
  const snapshot = who => ({ schema_version: 1, installation_id: 'native-signin-fixture',
    principal_scope: window.fixtureInput.authEnabled ? 'account' : 'shared',
    principal_id: window.fixtureInput.authEnabled ? 'native-principal-' + who : 'native-principal-shared',
    server_time: 1000, revision: window.nativePreferenceRevisions.get(who),
    records: structuredClone(window.nativePreferenceRecords.get(who)) })
  export const cleanuparrNativeSignInPreferencesRepository = () => ({
    async get() {
      const who = actor(), value = snapshot(who)
      window.nativePreferenceCalls.push({ method: 'GET', actor: who })
      await window.nativePreferenceReadGate
      return value
    },
    async patch(payload) {
      const who = actor(), before = snapshot(who)
      window.nativePreferenceCalls.push({ method: 'PATCH', actor: who, payload: structuredClone(payload) })
      await window.nativePreferenceWriteGate
      if (payload.expected_installation_id !== before.installation_id || payload.expected_principal_id !== before.principal_id) throw { response: { status: 409 } }
      const records = new Map(window.nativePreferenceRecords.get(who).map(record => [record.subject, record]))
      for (const update of payload.updates) {
        if (update.kind !== 'cleanuparr_native_signin' || !['dismiss', 'restore'].includes(update.action)) throw { response: { status: 422 } }
        records.set(update.subject, { kind: update.kind, subject: update.subject, dismissed: update.action === 'dismiss', snoozed_until: 0, seen_at: 0, updated_at: 1000 })
      }
      window.nativePreferenceRecords.set(who, [...records.values()])
      window.nativePreferenceRevisions.set(who, window.nativePreferenceRevisions.get(who) + 1)
      return snapshot(who)
    },
  })
`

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
    const nativeInstance = ref(input.nativeInstance || 'Automation'), nativePanel = ref(null)
    window.nativeActor = input.nativeActor || 'a'
    window.nativePreferenceCalls = []
    window.nativePreferenceRecords = new Map(['a', 'b'].map(actor => [actor, structuredClone(input.nativeRecords?.[actor] || [])]))
    window.nativePreferenceRevisions = new Map([['a', 1], ['b', 1]])
    window.nativeCredentialResponses = 0
    window.holdNativeCredentials = () => { window.nativeCredentialGate = new Promise(resolve => { window.releaseNativeCredentials = resolve }) }
    window.holdNativePreferenceRead = () => { window.nativePreferenceReadGate = new Promise(resolve => { window.releaseNativePreferenceRead = resolve }) }
    window.holdNativePreferenceWrite = () => { window.nativePreferenceWriteGate = new Promise(resolve => { window.releaseNativePreferenceWrite = resolve }) }
    window.setNativeCardHidden = (actor, subject, hidden) => {
      const records = new Map(window.nativePreferenceRecords.get(actor).map(record => [record.subject, record]))
      records.set(subject, { kind: 'cleanuparr_native_signin', subject, dismissed: hidden, snoozed_until: 0, seen_at: 0, updated_at: 1000 })
      window.nativePreferenceRecords.set(actor, [...records.values()])
      window.nativePreferenceRevisions.set(actor, window.nativePreferenceRevisions.get(actor) + 1)
    }
    window.changeNativeInstance = value => { nativeInstance.value = value }
    window.openNativeSignIn = () => nativePanel.value?.open()
    const app = createApp({render: () => input.kind === 'credentials' ? h(NativeCredentials, {ref:nativePanel,instanceName:nativeInstance.value,
      noticeSubject:Object.hasOwn(input.nativeSubjects || {}, nativeInstance.value) ? input.nativeSubjects[nativeInstance.value] : '',capabilities:input.capabilities || {}}) : input.kind === 'database'
      ? h(Database, {open:true,processName:'Cleanuparr Automation',serviceKey:'cleanuparr'})
      : h(Transition, {sourceInstance:'Automation',processName:'NeutArr Automation',capabilities:input.capabilities||{cleanuparr_transition_options:true,cleanuparr_transition_options_protocol:2,cleanuparr_transition_auto_target:true}})})
    app.use(createPinia());app.mount('#app')
    addEventListener('pagehide', () => app.unmount(), {once:true})
  `, { modules: {
    '~/stores/auth.js': nativeAuthFixture,
    '~/services/cleanuparrNativeSignInPreferences.js': nativePreferencesFixture,
    '~/services/useService.js': `export default () => ({configService:{getConfig:async()=>({neutarr:{instances:{Automation:{process_name:'NeutArr Automation',enabled:true}}}})},processService:{
      getCapabilities: async()=>window.fixtureInput.capabilities || {},
      getCleanuparrTransitionOptions: async source => ({protocol_version:2,auto_create_target:true,sources:[{instance:'Automation',process_name:'NeutArr Automation',notice_subject:'a'.repeat(64),enabled:true,core_services:['infinidysk']}],source_instance:source||'Automation',suggested_target:{instance:source||'Automation',would_create:true,collision:false},existing_targets:[]}),
      cleanuparrTransition: async (operation,payload) => {
        window.calls.push({operation,payload:structuredClone(payload)})
        await new Promise(resolve => setTimeout(resolve, 100))
        if (operation === 'preview') return {protocol_version:1,status:'preview',source_instance:payload.source_instance,target_instance:payload.target_instance,target_mode:payload.target_mode,target_fingerprint:'target-sha',target_creation:{would_create:true},source_fingerprint:'source-sha',source_preserved:true,warnings:['Custom schedules require review'],mappings:[{source_app:'sonarr',source_name:'Shows',target_app:'sonarr',enabled:true,source_policy:{missing_count:2,upgrade_count:1,sleep_seconds:900},proposed_policy:{active_download_limit:10,min_cycle_days:2,use_cutoff:true,monitored_only:true},unmapped_settings:['Independent search intervals']}]}
        if (operation === 'prepare') return window.savedTransition = {protocol_version:1,status:'prepared',source_fingerprint:'source-sha',prepared_id:'transition-fixture',source_preserved:true,target_instance:payload.target_instance,target_process_name:'Cleanuparr '+payload.target_instance}
        return {protocol_version:1,status:operation === 'cutover' ? 'cutover_complete':'rolled_back',source_fingerprint:'source-sha',prepared_id:'transition-fixture',source_preserved:true}
      },
      getCleanuparrTransition: async () => window.savedTransition || {protocol_version:1,status:'not_started'},
      getCleanuparrNativeCredentials: async instance => {
        const actor = window.nativeActor
        window.calls.push({operation:'credentials',instance})
        await window.nativeCredentialGate
        await new Promise(resolve=>setTimeout(resolve,100))
        window.nativeCredentialResponses++
        return {instance,username:'dumb-fixture',password:window.fixtureInput.authEnabled ? 'cleanuparr-fixture-password-' + actor + '-' + instance : 'cleanuparr-fixture-password'}
      },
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


const nativeSubjects = { Automation: 'a'.repeat(64), Second: 'b'.repeat(64) }
const nativeInput = () => ({ kind: 'credentials', authEnabled: true, nativeSubjects,
  capabilities: { cleanuparr_native_signin_preferences: true, cleanuparr_native_signin_preferences_protocol: 1 } })
const nativeCalls = page => page.evaluate(() => window.calls.filter(call => call.operation === 'credentials'))
const nativePatches = page => page.evaluate(() => window.nativePreferenceCalls.filter(call => call.method === 'PATCH'))
const nativeCard = page => page.locator('[data-cleanuparr-credentials-card]')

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
      await page.getByText('Native Cleanuparr sign-in',{exact:true}).click()
      await page.getByRole('button',{name:'Reveal native sign-in',exact:true}).waitFor()
      assert.doesNotMatch(await page.locator('body').innerText(),/cleanuparr-fixture-password/)
      await page.getByRole('button',{name:'Reveal native sign-in',exact:true}).click()
      await page.getByText('cleanuparr-fixture-password',{exact:true}).waitFor()
      await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))})
      assert.doesNotMatch(await page.locator('body').innerText(),/cleanuparr-fixture-password/)
      assert.deepEqual(errors,[])
    } finally {await browser?.close();await fixture.close()}
  })

  test(name + ': native sign-in collapsed card hides without credentials and the manual tool preserves its saved choice', { timeout: 45000 }, async () => {
    const fixture = await panelFixture(); let browser
    try {
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture, nativeInput())
      await nativeCard(page).waitFor()
      assert.equal(await page.locator('[data-cleanuparr-credentials]').getAttribute('open'), null)
      assert.deepEqual(await nativeCalls(page), [])
      await page.getByRole('button', { name: 'Hide sign-in card', exact: true }).click()
      await nativeCard(page).waitFor({ state: 'detached' })
      assert.deepEqual(await nativeCalls(page), [])
      assert.deepEqual((await nativePatches(page)).map(call => call.payload), [{ expected_installation_id: 'native-signin-fixture', expected_principal_id: 'native-principal-a',
        updates: [{ kind: 'cleanuparr_native_signin', subject: nativeSubjects.Automation, action: 'dismiss' }] }])
      await page.evaluate(() => window.openNativeSignIn())
      await page.getByRole('button', { name: 'Show card automatically', exact: true }).waitFor()
      assert.deepEqual(await nativeCalls(page), [], 'Opening the actual component ref must not reveal or restore anything')
      assert.equal((await nativePatches(page)).length, 1)
      assert.equal(await page.evaluate(() => window.nativePreferenceRecords.get('a')[0].dismissed), true)
      await page.getByRole('button', { name: 'Hide sign-in card', exact: true }).click()
      await nativeCard(page).waitFor({ state: 'detached' })
      assert.equal((await nativePatches(page)).length, 1, 'Hiding an already hidden manual card needs no duplicate write')
      await page.evaluate(() => window.openNativeSignIn())
      await page.getByRole('button', { name: 'Show card automatically', exact: true }).click()
      await page.getByRole('button', { name: 'Show card automatically', exact: true }).waitFor({ state: 'detached' })
      assert.deepEqual((await nativePatches(page)).map(call => call.payload.updates[0].action), ['dismiss', 'restore'])
      assert.deepEqual(await nativeCalls(page), [])
      assert.deepEqual(errors, [])
    } finally { try { await browser?.close() } finally { await fixture.close() } }
  })

  test(name + ': native sign-in hidden refresh clears revealed credentials before a manual reopen', { timeout: 45000 }, async () => {
    const fixture = await panelFixture(); let browser
    try {
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture, nativeInput())
      await page.getByText('Native Cleanuparr sign-in', { exact: true }).click()
      await page.getByRole('button', { name: 'Reveal native sign-in', exact: true }).click()
      await page.getByText('cleanuparr-fixture-password-a-Automation', { exact: true }).waitFor()
      const reads = await page.evaluate(() => window.nativePreferenceCalls.filter(call => call.method === 'GET').length)
      await page.evaluate(subject => {
        window.holdNativePreferenceRead()
        window.setNativeCardHidden('a', subject, true)
        document.dispatchEvent(new Event('visibilitychange'))
      }, nativeSubjects.Automation)
      await page.waitForFunction(count => window.nativePreferenceCalls.filter(call => call.method === 'GET').length > count, reads)
      await page.evaluate(() => window.releaseNativePreferenceRead())
      await nativeCard(page).waitFor({ state: 'detached' })
      await page.evaluate(() => window.openNativeSignIn())
      await page.getByRole('button', { name: 'Reveal native sign-in', exact: true }).waitFor()
      assert.doesNotMatch(await page.locator('body').innerText(), /cleanuparr-fixture-password/)
      assert.equal((await nativeCalls(page)).length, 1, 'Metadata refresh and manual reopening must not fetch another credential copy')
      assert.deepEqual(await nativePatches(page), [])
      assert.equal(await page.evaluate(() => [localStorage, sessionStorage].some(storage => Object.values(storage).some(value => String(value).includes('cleanuparr-fixture-password')))), false)
      assert.deepEqual(errors, [])
    } finally { try { await browser?.close() } finally { await fixture.close() } }
  })

  test(name + ': native sign-in delayed hide blocks Reveal and rejects a late credential response after confirmation', { timeout: 45000 }, async () => {
    const fixture = await panelFixture(); let browser
    try {
      browser = await type.launch({ headless: true }); const { page, errors } = await open(browser, fixture, nativeInput())
      await page.getByText('Native Cleanuparr sign-in', { exact: true }).click()
      await page.evaluate(() => { window.holdNativeCredentials(); window.holdNativePreferenceWrite() })
      await page.getByRole('button', { name: 'Reveal native sign-in', exact: true }).click()
      await page.waitForFunction(() => window.calls.filter(call => call.operation === 'credentials').length === 1)
      await page.getByRole('button', { name: 'Hide sign-in card', exact: true }).click()
      await page.waitForFunction(() => window.nativePreferenceCalls.some(call => call.method === 'PATCH'))
      await page.evaluate(() => window.openNativeSignIn())
      const reveal = page.getByRole('button', { name: 'Reveal native sign-in', exact: true })
      await reveal.waitFor()
      assert.equal(await reveal.isDisabled(), true, 'A pending saved-hide write must fence another credential request')
      await reveal.click({ force: true })
      assert.equal((await nativeCalls(page)).length, 1)
      await page.evaluate(() => window.releaseNativePreferenceWrite())
      await nativeCard(page).waitFor({ state: 'detached' })
      await page.evaluate(() => window.releaseNativeCredentials())
      await page.waitForFunction(() => window.nativeCredentialResponses === 1)
      await page.evaluate(() => window.openNativeSignIn())
      await reveal.waitFor()
      assert.equal(await reveal.isDisabled(), false)
      assert.doesNotMatch(await page.locator('body').innerText(), /cleanuparr-fixture-password/)
      assert.equal((await nativeCalls(page)).length, 1, 'The discarded response must not repopulate the helper or trigger a replay')
      assert.equal((await nativePatches(page)).length, 1)
      assert.equal(await page.evaluate(() => window.nativePreferenceRecords.get('a')[0].dismissed), true)
      assert.deepEqual(errors, [])
    } finally { try { await browser?.close() } finally { await fixture.close() } }
  })

  test(name + ': native sign-in account and instance changes discard late credentials while the new context remains usable', { timeout: 60000 }, async () => {
    const fixture = await panelFixture(); let browser
    try {
      browser = await type.launch({ headless: true })
      for (const change of ['account', 'instance']) {
        const { page, errors } = await open(browser, fixture, nativeInput())
        await page.getByText('Native Cleanuparr sign-in', { exact: true }).click()
        await page.evaluate(() => window.holdNativeCredentials())
        await page.getByRole('button', { name: 'Reveal native sign-in', exact: true }).click()
        await page.waitForFunction(() => window.calls.filter(call => call.operation === 'credentials').length === 1)
        if (change === 'account') await page.evaluate(() => window.switchNativeActor('b'))
        else await page.evaluate(() => window.changeNativeInstance('Second'))
        await page.getByText('Native Cleanuparr sign-in', { exact: true }).waitFor()
        await page.evaluate(() => window.releaseNativeCredentials())
        await page.waitForFunction(() => window.nativeCredentialResponses === 1)
        await page.evaluate(() => window.openNativeSignIn())
        await page.getByRole('button', { name: 'Reveal native sign-in', exact: true }).waitFor()
        assert.doesNotMatch(await page.locator('body').innerText(), /cleanuparr-fixture-password/)
        assert.equal((await nativeCalls(page)).length, 1)
        assert.deepEqual(await nativePatches(page), [])
        await page.getByRole('button', { name: 'Reveal native sign-in', exact: true }).click()
        await page.getByText(change === 'account' ? 'cleanuparr-fixture-password-b-Automation' : 'cleanuparr-fixture-password-a-Second', { exact: true }).waitFor()
        assert.equal((await nativeCalls(page)).length, 2)
        assert.deepEqual(errors, [])
        await page.close()
      }
    } finally { try { await browser?.close() } finally { await fixture.close() } }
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
