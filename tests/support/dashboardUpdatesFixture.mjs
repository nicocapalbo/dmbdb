import http from 'node:http'
import { once } from 'node:events'
import { buildVueComponentHarness } from './vueComponentHarness.mjs'
const entry = `
import * as Vue from 'vue'
import Dashboard from '~/pages/index.vue'
import { processRepository } from '~/services/process.js'
const rows = () => ['Provider A','Provider B'].map((name,index) => ({
  process_name:name, name, config_key:index?'altmount':'decypharr',
  config:{enabled:true}, supports_manual_update:true,
  update_status:{status:'update_available',current_version:'1.0',available_version:'2.0'},
}))
const state = Vue.reactive({ processes:rows(), calls:[], toasts:[], mode:'idle', choices:[], late:false,
 auth:{isAuthEnabled:false,isAuthenticated:true,authMode:'local',user:{username:'first'}}, token:'first-token' })
const states = new Map()
let releaseStatus = null
const authService = { getAccessToken: () => state.token }
const processStore = {
 get enabledProcesses(){return state.processes.filter(x=>x.config.enabled)},
 get getProcessesList(){return state.processes},
 async getProcesses(){state.calls.push({kind:'inventory'})},
}
const preflight = name => {
 const activity = state.mode==='busy'?'busy':state.mode==='unknown'?'unknown':'idle'
 return {process_name:name,action:'update',protected:true,blocked:activity!=='idle',
 media_servers:[{key:'plex',process_name:name==='Provider A'?'Plex A':'Plex B',running:true,activity:{state:activity,active_sessions:activity==='busy'?1:0}}]}
}
const service = {
 async getCapabilities(){return {dashboard_bulk_updates:true,media_library_protection:true}},
 async getMediaProtectionPreflight(name,action){
  state.calls.push({kind:'preflight',name,action})
  if(state.mode==='preflight-error')throw new Error('fixture preflight unavailable')
  return preflight(name)
 },
 async getMediaProtectionStatus(name){state.calls.push({kind:'status',name});return {active:[]}},
 async runUpdateCheck(name){state.calls.push({kind:'check',name});return {status:'update_available',current_version:'1.0',available_version:'2.0'}},
 async runUpdateInstall(name,allow,target,protectionOverride){
  state.calls.push({kind:'install',name,allow,target,protectionOverride})
  if(state.late==='blocked'){state.late=false;const result={status:'blocked',message:'Source selection requires review'};state.processes.find(row=>row.process_name===name).update_status=result;return result}
  if(state.late){state.late=false;state.mode='busy';const result={status:'protection_required',media_protection:preflight(name),message:'New playback activity'};state.processes.find(row=>row.process_name===name).update_status=result;return result}
  if(state.mode==='transport')throw new Error('fixture disconnected')
  if(state.mode==='install-error')throw {response:{status:500,data:{message:'Fixture update failed'}}}
  if(state.mode==='blocked')return {status:'blocked',message:'Source selection requires review'}
  const result={status:'updated',current_version:'2.0',available_version:'2.0'};state.processes.find(row=>row.process_name===name).update_status=result;return result
 },
 async getUpdateStatus(name){state.calls.push({kind:'update-status',name});if(state.statusHeld)return new Promise(resolve=>{releaseStatus=resolve});return state.statusResult||{status:'updated'}},
}
const installResult = service.runUpdateInstall
globalThis.dashboardProtectionHttpPost = async (url,payload) => {
 state.calls.push({kind:'http-install',url,payload})
 return {data:await installResult(payload.process_name,payload.allow_override,payload.target??null,payload.protection_override??null)}
}
service.runUpdateInstall=processRepository().runUpdateInstall
globalThis.dashboardProtectionBackend={processService:service,configService:{}}
globalThis.dashboardProtectionAuth=state.auth
globalThis.dashboardProtectionAuthService=authService
Object.assign(globalThis,{
 ...Object.fromEntries(['ref','reactive','computed','watch','onMounted','onUnmounted'].map(key=>[key,Vue[key]])),
 useState:(key,init)=>{if(!states.has(key))states.set(key,Vue.ref(init()));return states.get(key)},
 useProcessesStore:()=>processStore,useRoute:()=>({fullPath:'/'}),
 useToast:()=>Object.fromEntries(['success','error','warning'].map(kind=>[kind,value=>state.toasts.push({kind,...value})])),
})
const app=Vue.createApp(Dashboard)
app.component('InfoBar',{render:()=>null})
app.component('NuxtLink',{setup:(_,ctx)=>()=>Vue.h('span',ctx.slots.default?.())})
app.component('ServiceCard',{props:['process'],emits:['install-update'],setup:(props,{emit})=>()=>Vue.h('button',{'data-card-update':props.process.process_name,onClick:()=>emit('install-update',props.process)},'Card update '+props.process.process_name)})
app.mount('#app')
window.dashboardProtectionFixture={
 ready:true,snapshot:()=>JSON.parse(JSON.stringify({calls:state.calls,toasts:state.toasts,rows:states.get('dashboardUpdateRows')?.value,progress:states.get('dashboardUpdateProgress')?.value})),
 setMode:mode=>{state.mode=mode},setLate:(kind=true)=>{state.late=kind},
 setStatus:(result,held=false)=>{state.statusResult=result;state.statusHeld=held},
 releaseStatus:()=>{state.statusHeld=false;releaseStatus?.(state.statusResult);releaseStatus=null},
 async setSource(name){state.processes.find(row=>row.process_name===name).config.branch='custom';await Vue.nextTick()},
 async setKey(name,key){state.processes.find(row=>row.process_name===name).config_key=key;await Vue.nextTick()},
 async setVersion(name,version){const row=states.get('dashboardUpdateRows').value.find(x=>x.process_name===name);row.update_status={...row.update_status,available_version:version};await Vue.nextTick()},
 async setAuth(){state.token='second-token';state.auth.user={username:'second'};await Vue.nextTick()},
 async removeTarget(name){state.processes=state.processes.filter(row=>row.process_name!==name);await Vue.nextTick()},
 unmount:()=>app.unmount(),
}
addEventListener('pagehide',()=>app.unmount(),{once:true})
`

const modules = {
 'axios':'export default{post:(url,payload)=>globalThis.dashboardProtectionHttpPost(url,payload)}',
 '~/services/useService.js':'export default()=>globalThis.dashboardProtectionBackend',
 '~/services/auth.js':'export const authRepository=()=>globalThis.dashboardProtectionAuthService',
 '~/stores/auth.js':'export const useAuthStore=()=>globalThis.dashboardProtectionAuth',
 '~/stores/status.js': 'export const useStatusStore=()=>({status:"disconnected",fallbackStatus:"idle",hasSnapshot:false,statusForService:()=>({})})',
 '~/stores/config.js':'export const useConfigStore=()=>({loadAutoRestartPolicy:async()=>{}})',
 '~/stores/ui.js':'export const useUiStore=()=>({sidebarPreferences:{service_order:[]},loadSidebarPreferences:async()=>{}})',
 '~/stores/geekMetrics.js':'export const useGeekMetricsStore=()=>({startPolling(){},stopPolling(){}})',
 '~/components/SetupStatusPanel.vue':"export default{render:()=>null}",
}
export const createDashboardUpdatesFixture = async ({ css = '', assets = {} } = {}) => {
 const bundle=await buildVueComponentHarness(entry,{modules,defines:{'import.meta.client':'true'},eagerComponents:['MediaProtectionDecisionModal']})
 const server=http.createServer((request,response)=>{
  if(Object.hasOwn(assets,request.url)){response.setHeader('content-type','font/woff2');response.end(assets[request.url]);return}
  if(request.url==='/fixture.js'){response.setHeader('content-type','text/javascript');response.end(bundle);return}
  if(request.url==='/fixture.css'){response.setHeader('content-type','text/css');response.end(css);return}
  response.setHeader('content-type','text/html')
  response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="app"></div><script type="module" src="/fixture.js"></script></body></html>')
 })
 server.listen(0,'127.0.0.1');await once(server,'listening')
 return{origin:'http://127.0.0.1:'+server.address().port,close:()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)})}
}
