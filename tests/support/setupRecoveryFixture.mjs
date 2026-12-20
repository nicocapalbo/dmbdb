import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { compileScript, parse } from 'vue/compiler-sfc'
const root = fileURLToPath(new URL('../../', import.meta.url))
const entry = [
  "import { createApp, h, ref, computed, onMounted, onBeforeUnmount, watch, watchEffect } from 'vue'",
  "import { createPinia } from 'pinia'",
  "import { useAuthStore } from '~/stores/auth.js'",
  "import App from './app.vue'",
  "import InAppNoticePreferences from './components/InAppNoticePreferences.vue'",
  "import StartupReadinessAction from './components/StartupReadinessAction.vue'",
  "import SetupStatusPanel from './components/SetupStatusPanel.vue'",
  "import { useSetupArrangementsStore } from './stores/setupArrangements.js'",
  "import { processRepository } from './services/process.js'",
  "import { setupErrorText } from './helper/setupArrangements.js'",
  "const fixtureStates = new Map(); const useState=(key, init)=>{if(!fixtureStates.has(key))fixtureStates.set(key,ref(init()));return fixtureStates.get(key)}",
  "Object.assign(globalThis, { useState, ref, computed, onMounted, onBeforeUnmount, watch, watchEffect, useRoute: () => ({path:'/'}), useToast: () => ({success(){},warning(){},error(){}}), useHead(){} })",
  "if(new URLSearchParams(location.search).get('fixture-held')==='1')useState('installationBackupActivity',()=>({})).value={capabilities:null,resolved:false,job:{job_id:'b'.repeat(32),job_type:'installation_backup',status:'running',stage:'inventorying',updated_at:Date.now()/1000},preparation:null,recoveryJob:null,error:'',loading:false,confirmed:true,notifiedKey:null,authorizationRejected:false}",
  "const app = createApp(App);const pinia=createPinia();app.use(pinia);const setup=useSetupArrangementsStore(pinia)",
  "app.component('NuxtLayout',{setup:(_, {slots})=>()=>h('main', slots.default?.())})",
  "app.component('NuxtPage',{setup:()=>()=>h('div',[h(StartupReadinessAction),h(SetupStatusPanel),new URLSearchParams(location.search).has('notice-settings')?h(InAppNoticePreferences):null])})",
  "app.component('NuxtLink',{props:['to'],setup:(props,{slots})=>()=>h('a',{href:props.to},slots.default?.())})",
  "for(const name of ['InfiniDyskMigrationNotice','InfiniDyskV2Notice','UpdateNotice']) app.component(name,{render:()=>null})",
  "app.mount('#app')",
  "globalThis.setupRecovery = { auth(next){Object.assign(useAuthStore(),next)}, setupCapabilityProbes(){return globalThis.__setupRecoverySetupCapabilityProbes||0}, snapshot(){return {lookupState:setup.lookupState,run_id:setup.run?.run_id}}, async refresh(){await setup.refresh()}, updateActivity(job){const activity=useState('installationBackupActivity',()=>({}));activity.value={...activity.value,job,preparation:null,error:'',confirmed:true}}, async timeout(){try{await processRepository().getLatestSetupRun({timeout:30});return ''}catch(error){return setupErrorText(error,'Request failed.','/api/process/setup/runs/latest')}} }",
  "addEventListener('pagehide',()=>app.unmount(),{once:true})",
].join('\n')
const shims = {
  'services/useService.js': "import { processRepository } from " + JSON.stringify(path.join(root, 'services/process.js')) + ";export default()=>({processService:processRepository()})",
  'services/useService.setup.js': "import { processRepository } from " + JSON.stringify(path.join(root, 'services/process.js')) + ";export default()=>{const repository=processRepository();return {processService:{...repository,getCapabilities(...args){globalThis.__setupRecoverySetupCapabilityProbes=(globalThis.__setupRecoverySetupCapabilityProbes||0)+1;return repository.getCapabilities(...args)}}}}",
  'stores/processes.js': "export const useProcessesStore=()=>({projectName:'DUMB',getProcesses:async()=>[]})",
  'stores/logs.js': "export const useLogsStore=()=>({getAllLogs:async()=>[]})",
  'stores/metrics.js': "export const useMetricsStore=()=>({latestSnapshot:null})",
  'stores/status.js': "export const useStatusStore=()=>({resume(){}})",
  'stores/auth.js': "import {reactive} from 'vue';const auth=reactive({_initialized:true,isAuthEnabled:false,isAuthenticated:true,authMode:'local',user:null});export const useAuthStore=()=>auth",
  'stores/ui.js': "export const useUiStore=()=>({loadLogTimestampFormat(){},logTimestampFormat:'iso'})",
  'composables/useAppearance.js': "export const useAppearance=()=>({initAppearance(){}})",
  'composables/useWebSocket.js': "export const useWebSocket=()=>({on(){},reset(){}})",
}
export async function createSetupRecoveryFixture() {
  const result = await build({
    stdin:{contents:entry,resolveDir:root,sourcefile:'setup-recovery-fixture.js'},bundle:true,format:'iife',platform:'browser',write:false,logLevel:'silent',
    define:{'process.env.NODE_ENV':'"production"','import.meta.client':'true'},
    plugins:[{name:'actual-setup-recovery',setup(plugin){
      plugin.onResolve({filter:/^[~@]\//},args=>{
        const name=args.path.slice(2)
        if(name==='services/useService.js'&&args.importer===path.join(root,'stores/setupArrangements.js'))return {path:'services/useService.setup.js',namespace:'setup-recovery'}
        if(shims[name])return {path:name,namespace:'setup-recovery'}
        return {path:path.resolve(root,name)}
      })
      plugin.onLoad({filter:/.*/,namespace:'setup-recovery'},args=>({contents:shims[args.path],loader:'js',resolveDir:root}))
      plugin.onLoad({filter:/\.vue$/},async args=>{
        const {descriptor,errors}=parse(await fs.readFile(args.path,'utf8'),{filename:args.path})
        if(errors.length)throw errors[0]
        return {contents:compileScript(descriptor,{id:args.path,inlineTemplate:true}).content.replace(/import\((['"][^'"]+\.vue['"])\)/g,'import($1).then(module=>module.default||module)'),loader:descriptor.scriptSetup?.lang==='ts'?'ts':'js',resolveDir:path.dirname(args.path)}
      })
    }}],
  })
  const state = {}
  const requests=[]
  const calls=[]
  const reset = updates => {
    Object.keys(state).forEach(key=>delete state[key])
    Object.assign(state,{capabilityStatus:200,runStatus:404,runDetail:'No setup run has been created.',startup:{phase:'ready',terminal:true,expected_services:[],services:{}},delay:0,offline:false,backupSupported:false,installationJob:null,startupControls:false,historyRecords:[],historyPrincipal:'shared_A',historyWriteStatus:200,historyRevision:0,recheckStatus:200,startupReadStatus:200},updates)
    requests.splice(0)
    calls.splice(0)
  }
  reset()
  const server=http.createServer(async (request,response)=>{
    const pathname=new URL(request.url,'http://fixture.test').pathname
    if(pathname==='/fixture.js'){response.setHeader('content-type','text/javascript');response.end(result.outputFiles[0].contents);return}
    if(!pathname.startsWith('/api/')){response.setHeader('content-type','text/html');response.end('<!doctype html><html><body><div id="app"></div><script src="/fixture.js"></script></body></html>');return}
    requests.push(pathname)
    let payload=null
    if(['POST','PATCH'].includes(request.method)){let body='';for await(const chunk of request)body+=chunk;try{payload=JSON.parse(body)}catch{payload=null}}
    calls.push({path:pathname,method:request.method,payload})
    const send=(status,value)=>{response.statusCode=status;response.setHeader('content-type','application/json');response.end(JSON.stringify(value))}
    if(pathname==='/api/process/capabilities'){send(state.capabilityStatus,state.capabilityStatus===200?{setup_arrangements:true,startup_lifecycle:true,installation_backup:state.backupSupported,installation_backup_protocol:1,...(state.startupControls?{startup_readiness_recheck:true,startup_readiness_recheck_protocol:1,startup_history_preferences:true,startup_history_preferences_protocol:1}:{}),...(state.capabilities||{})}:{detail:'private-input-proxy-body'});return}
    if(pathname==='/api/process/installation-backups/status'){send(200,{protocol:1,job:state.installationJob,preparation:null,recovery_required:false});return}
    if(pathname==='/api/preferences/startup-history'){
      const snapshot=()=>({schema_version:1,installation_id:'installation_A',principal_scope:'shared',principal_id:state.historyPrincipal,server_time:100,revision:state.historyRevision,records:state.historyRecords})
      if(request.method==='GET'){send(200,snapshot());return}
      if(request.method!=='PATCH'){send(405,{});return}
      if(state.historyWriteStatus!==200){send(state.historyWriteStatus,{detail:'Saved history could not be confirmed.'});return}
      if(payload?.expected_installation_id!=='installation_A'||payload?.expected_principal_id!==state.historyPrincipal){send(409,{detail:'Preference context changed.'});return}
      for(const update of payload.updates||[]){
        if(update.kind!=='startup_history'||update.subject!==state.startup.startup_history_subject){send(409,{detail:'Startup history changed.'});return}
        state.historyRecords=update.action==='forget'?[]:[{kind:'startup_history',subject:update.subject,dismissed:update.action==='dismiss',snoozed_until:0,seen_at:0,updated_at:100}]
      }
      state.historyRevision++;send(200,snapshot());return
    }
    if(pathname==='/api/process/startup-status/recheck'){
      if(request.method!=='POST'){send(405,{});return}
      if(state.recheckStatus!==200){send(state.recheckStatus,{detail:'Readiness recheck is not available.'});return}
      if(payload?.expected_startup_id!==state.startup.startup_id){send(409,{detail:'Startup changed. Refresh before retrying.'});return}
      state.startup={...state.startup,startup_history_dismissible:false,recheck:{id:'check_A',state:'running',started_at:100,completed_at:null,error:null}}
      send(200,state.startup);return
    }
    if(pathname==='/api/process/startup-status'){
send(state.startupReadStatus,state.startupReadStatus===200?state.startup:{detail:'Startup readiness is temporarily unavailable.'});return}
    if(pathname.startsWith('/api/process/setup/runs/')){
      if(state.offline){request.socket.destroy();return}
      const reply=()=>send(state.runStatus,state.runStatus===200?{run_id:'a'.repeat(32),status:'partial',services:[],actions:[]}: {detail:state.runDetail})
      if(state.delay)setTimeout(reply,state.delay);else reply()
      return
    }
    send(200,{})
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  return {origin:'http://127.0.0.1:'+server.address().port,state,requests,calls,reset,async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve))}}
}
