<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useAuthStore } from '~/stores/auth.js'
import useService from '~/services/useService.js'
import { servicePoliciesRepository } from '~/services/servicePolicies.js'
import { SERVICE_RESTART_FIELDS, SERVICE_LOG_LEVELS, createServicePolicyState, createServicePolicyController, restartFieldDraftValue } from '~/helper/servicePolicies.js'

const props = defineProps({ active: { type: Boolean, default: true }, processes: { type: Array, default: () => [] } })
const auth = useAuthStore()
const { processService } = useService()
const state = reactive(createServicePolicyState())
const context = computed(() => {
  if (auth.isAuthEnabled !== false && (auth.isAuthEnabled !== true || auth.isAuthenticated !== true || !auth.user?.username)) return null
  return JSON.stringify([auth.isAuthEnabled, auth.authMode || 'local', auth.isAuthenticated === true, auth.user?.username || ''])
})
const controller = createServicePolicyController({ state, repository: servicePoliciesRepository(), getContext: () => context.value })
const support = ref('unknown')
const discoveryError = ref('')
const search = ref('')
const legacyProcess = ref('')
let discoveryEpoch = 0
let disposed = false
const busy = computed(() => state.loading || state.saving || support.value === 'checking')
const serviceDirty = computed(() => controller.isServiceDirty())
const defaultsDirty = computed(() => controller.isDefaultsDirty())
const ready = computed(() => support.value === 'supported' && Boolean(state.snapshot) && context.value !== null)
const selected = computed(() => state.snapshot?.services?.find(row => row.process_name === state.selectedProcess) || null)
const rows = computed(() => [...(state.snapshot?.services || [])].sort((a, b) => a.process_name.localeCompare(b.process_name)).filter(row => {
  const query = search.value.trim().toLowerCase()
  return !query || [row.process_name, row.label, row.instance_name, row.config_key].some(value => String(value || '').toLowerCase().includes(query))
}))
const legacyRows = computed(() => props.processes.filter(row => typeof row.process_name === 'string' && row.process_name).sort((a, b) => a.process_name.localeCompare(b.process_name)))
const serviceHref = name => '/services/' + encodeURIComponent(name)
const readable = value => typeof value === 'string' ? value : typeof value?.message === 'string' ? value.message : ''
const blockText = value => ({ commit: 'The saved exact-commit selection constrains automatic updates.', branch: 'The saved branch selection constrains automatic updates.', release: 'The saved release selection constrains automatic updates.', pinned_version: 'The saved version pin constrains automatic updates.', unavailable: 'Update support could not be verified for this saved selection.' }[value] || 'Updates are constrained by the saved source selection.')
const effectText = (kind, value) => ({
  update: { reschedule: 'Saving reschedules future checks; it does not run an update now.', future_start: 'This policy applies when the disabled service is enabled and started.' },
  restart: { live: 'The supervisor uses the saved policy for future recovery decisions; saving does not restart a service.', unsupported: 'Automatic restart is not supported for this service.' },
  logging: { service_restart: 'Logging changes may require a normal service restart to take effect. Saving here does not restart the service.' },
}[kind]?.[value] || '')
const fieldStep = field => ['unhealthy_threshold', 'max_restarts'].includes(field.key) ? 1 : 'any'
const restartValue = value => Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? value ? 'On' : 'Off' : String(value ?? 'Unavailable')
const levelOptions = computed(() => SERVICE_LOG_LEVELS.map(value => typeof value === 'string' ? { value, label: value } : value))
const overrideCount = computed(() => SERVICE_RESTART_FIELDS.filter(field => state.draft?.auto_restart?.overrides?.[field.key] != null).length)
const supportsLogging = row => row?.support?.logging?.log_level === true || row?.support?.logging?.suppress_logging === true
const updateSummary = row => {
  if (row.support?.auto_update !== true) return 'Not supported'
  const policy = row.policies.auto_update
  if (!policy.enabled) return 'Off'
  return (policy.mode === 'check_only' ? 'Notify only' : 'Install updates') + ' · every ' + policy.interval_hours + 'h' + (policy.start_time ? ' · ' + policy.start_time : '')
}
const updateEffective = row => row.support?.auto_update !== true ? 'Not supported' : !row.policies.auto_update?.enabled ? 'Off' : row.constraints?.update_blocked ? blockText(row.constraints.update_block_reason)
  : !row.enabled ? 'Future only — service disabled' : updateSummary(row)
const restartEffective = row => row.support?.auto_restart !== true ? 'Not supported' : row.policies.auto_restart?.effective?.enabled ? row.enabled ? 'On' : 'Future only — service disabled'
  : row.policies.auto_restart?.enabled && state.snapshot?.defaults?.values?.enabled === false ? 'Off — global switch disabled' : 'Off'
const loggingSummary = row => !supportsLogging(row) ? 'Not supported' : [
  row.support.logging.log_level ? row.policies.logging?.log_level : '',
  row.support.logging.suppress_logging ? row.policies.logging?.suppress_logging ? 'Main log suppressed' : 'Main log visible' : '',
].filter(Boolean).join(' · ')
function select(name) { controller.select(name) }
function toggleOverride(field, enabled) {
  state.draft.auto_restart.overrides[field.key] = enabled
    ? restartFieldDraftValue(field.key, selected.value.policies.auto_restart.effective[field.key] ?? state.snapshot.defaults.values[field.key])
    : null
}
function inheritAll() { for (const field of SERVICE_RESTART_FIELDS) state.draft.auto_restart.overrides[field.key] = null }
async function discover() {
  const epoch = ++discoveryEpoch
  const expectedContext = context.value
  controller.clear()
  discoveryError.value = ''
  if (!expectedContext) { support.value = 'signed-out'; return }
  support.value = 'checking'
  try {
    const capabilities = await processService.getCapabilities()
    if (disposed || epoch !== discoveryEpoch || expectedContext !== context.value) return
    if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) throw new Error('unconfirmed')
    if (capabilities.service_policies !== true) {
      if (![undefined, false].includes(capabilities.service_policies)) throw new Error('unconfirmed')
      support.value = 'unsupported'
      return
    }
    if (capabilities.service_policies_protocol !== 1) throw new Error('unconfirmed')
    support.value = 'supported'
    await controller.load()
  } catch {
    if (disposed || epoch !== discoveryEpoch || expectedContext !== context.value) return
    support.value = 'unavailable'
    discoveryError.value = 'Service policy support could not be confirmed. Retry when the backend is available; no policies have been changed.'
  }
}
watch(context, () => {
  discoveryEpoch++
  controller.clear()
  support.value = 'unknown'
  discoveryError.value = ''
  search.value = ''
  legacyProcess.value = ''
  if (props.active) void discover()
}, { flush: 'sync' })
watch(() => props.active, active => { if (active && support.value === 'unknown') void discover() }, { immediate: true })
onBeforeUnmount(() => { disposed = true; discoveryEpoch++; controller.clear() })
</script>

<template>
  <div class="service-policies dumb-page" data-testid="service-policies">
    <p>Review updates, automatic restart and logging for each service or instance. Saving a policy does not enable, start, stop or update a service now. Future scheduled jobs use the saved policy.</p>
    <p v-if="support === 'checking' || state.loading" role="status">Loading service policies…</p>
    <p v-if="support === 'signed-out'" role="status">Sign in to load service policies.</p>
    <div v-if="discoveryError" role="alert" class="service-policies__notice">{{ discoveryError }}</div>
    <div v-if="support === 'unsupported'" class="service-policies__notice" data-testid="service-policies-unsupported">
      <p>This backend does not advertise the central Service Policies editor. Existing service-page controls remain available.</p>
      <label v-if="legacyRows.length">Service or instance
        <select v-model="legacyProcess" class="dumb-control px-3 py-2" aria-label="Service or instance"><option value="">Choose a service</option><option v-for="row in legacyRows" :key="row.process_name" :value="row.process_name">{{ row.process_name }}</option></select>
      </label>
      <a v-if="legacyProcess" :href="serviceHref(legacyProcess)">Open selected service page</a><a v-else href="/">Open service pages from the dashboard</a>
    </div>
    <button v-if="support === 'unavailable' || support === 'unsupported' || (support === 'supported' && !state.snapshot)" type="button" class="dumb-button" :disabled="busy" @click="discover">Retry loading policies</button>
    <div v-if="state.error" role="alert" class="service-policies__notice" data-testid="service-policies-error">{{ state.error }}</div>
    <div v-if="state.conflict" class="service-policies__notice" data-testid="service-policies-conflict">
      <p>The backend did not apply this change. Review the reason above, then reload current policies when they are available.</p>
      <button type="button" class="dumb-button" :disabled="busy" @click="controller.load({ discard: true })">Reload latest policies and discard this draft</button>
    </div>
    <p v-if="state.message && !serviceDirty && !defaultsDirty" role="status" data-testid="service-policies-result">{{ state.message }}</p>
    <ul v-if="state.warnings?.length" class="service-policies__notice" aria-label="Policy save notes"><li v-for="(warning, index) in state.warnings" :key="index">{{ readable(warning) || 'Review the saved policy and any required follow-up.' }}</li></ul>
    <button v-if="ready && state.effects?.update_schedule === 'retry_required' && state.effectsProcess === state.selectedProcess" type="button" class="dumb-button" :disabled="busy || serviceDirty || defaultsDirty || state.conflict" @click="controller.retrySchedule()">Retry applying saved update schedule</button>
    <template v-if="ready">
      <div class="service-policies__toolbar">
        <label>Search services or instances<input v-model="search" class="dumb-control px-3 py-2" type="search" placeholder="Search services or instances" /></label>
        <button type="button" class="dumb-button" :disabled="busy" @click="controller.load()">Refresh policies</button>
      </div>
      <p class="service-policies__muted">All configured services are included, even when disabled. Select one to edit its policy below.</p>
      <div class="service-policies__overview" aria-label="Service policy overview">
        <article v-for="row in rows" :key="row.process_name" class="service-policies__row dumb-panel dumb-panel--quiet" :class="{ 'service-policies__row--selected': row.process_name === state.selectedProcess }" :data-policy-process="row.process_name">
          <div class="service-policies__row-heading"><button type="button" class="dumb-button !text-left" :aria-pressed="row.process_name === state.selectedProcess" :aria-label="'Edit policies for ' + row.process_name" :disabled="busy" @click="select(row.process_name)">{{ row.process_name }}</button><span class="dumb-badge" :class="row.enabled ? 'dumb-badge--signal' : ''">{{ row.enabled ? 'Enabled service' : 'Disabled · future policy only' }}</span></div>
          <p v-if="row.instance_name" class="service-policies__muted">Instance: {{ row.instance_name }}</p>
          <dl class="service-policies__summary">
            <div><dt>Auto-update</dt><dd>Configured: {{ updateSummary(row) }}</dd><dd>Effective: {{ updateEffective(row) }}</dd></div>
            <div><dt>Auto-restart</dt><dd>Configured: {{ row.policies.auto_restart?.enabled ? 'Opted in' : 'Not opted in' }}</dd><dd>Effective: {{ restartEffective(row) }}</dd></div>
            <div><dt>Logging</dt><dd>Configured: {{ loggingSummary(row) }}</dd><dd v-if="effectText('logging', row.constraints?.logging_effect)">{{ effectText('logging', row.constraints.logging_effect) }}</dd></div>
          </dl>
        </article>
      </div>
      <p v-if="!rows.length" role="status">{{ state.snapshot.services.length ? 'No services match this search.' : 'No services are configured.' }}</p>
      <section v-if="selected && state.draft" class="service-policies__editor dumb-panel p-4" data-testid="service-policy-editor">
        <h3>Policies for {{ selected.process_name }}</h3>
        <p v-if="!selected.enabled" class="service-policies__notice">This service is disabled. Saving its policies will not enable or start it.</p>
        <p v-if="defaultsDirty" class="service-policies__notice">Save or discard your global defaults draft before editing this service.</p>
        <fieldset :disabled="busy || defaultsDirty">
          <legend class="service-policies__sr-only">Selected service policies</legend>
          <div v-if="selected.support.auto_update === true" class="service-policies__group">
            <h4>Automatic updates</h4>
            <label class="service-policies__check"><input v-model="state.draft.auto_update.enabled" type="checkbox" />Enable automatic update checks for this service</label>
            <label v-if="selected.support.auto_update_mode === true">Update action<select v-model="state.draft.auto_update.mode" class="dumb-control px-3 py-2" aria-label="Update action"><option value="check_only">Notify only</option><option value="install">Install updates</option></select></label>
            <div class="service-policies__fields"><label>Check interval (hours)<input v-model.number="state.draft.auto_update.interval_hours" class="dumb-control px-3 py-2" type="number" min="0" step="any" /></label><label v-if="selected.support.auto_update_start_time === true">Daily start time<input v-model="state.draft.auto_update.start_time" class="dumb-control px-3 py-2" type="time" /></label></div>
            <p v-if="selected.constraints?.update_blocked" class="service-policies__notice">{{ blockText(selected.constraints.update_block_reason) }}</p>
            <p v-if="effectText('update', selected.constraints?.update_effect)" class="service-policies__muted">{{ effectText('update', selected.constraints.update_effect) }}</p>
          </div>
          <p v-else>Automatic update policy is not supported for this service.</p>
          <div v-if="selected.support.auto_restart === true" class="service-policies__group">
            <h4>Automatic restart</h4>
            <label class="service-policies__check"><input v-model="state.draft.auto_restart.enabled" type="checkbox" />Allow automatic restart for this service</label>
            <p v-if="state.snapshot.defaults.values.enabled === false" class="service-policies__notice">Global auto-restart is off. Saving a service opt-in does not turn on the global switch.</p>
            <details><summary>Per-service restart overrides ({{ overrideCount }} explicit)</summary>
              <div class="service-policies__fields">
                <div v-for="field in SERVICE_RESTART_FIELDS" :key="field.key" class="service-policies__override">
                  <label class="service-policies__check"><input type="checkbox" :checked="state.draft.auto_restart.overrides[field.key] !== null" :disabled="!state.draft.auto_restart.enabled" @change="toggleOverride(field, $event.target.checked)" />Override {{ field.label }}</label>
                  <template v-if="state.draft.auto_restart.overrides[field.key] !== null">
                    <label v-if="field.type === 'boolean'" class="service-policies__check"><input v-model="state.draft.auto_restart.overrides[field.key]" type="checkbox" :disabled="!state.draft.auto_restart.enabled" />{{ field.label }}</label>
                    <label v-else>{{ field.label }}<input v-model="state.draft.auto_restart.overrides[field.key]" class="dumb-control px-3 py-2" :type="field.type === 'number' ? 'number' : 'text'" :min="field.min" :step="fieldStep(field)" :disabled="!state.draft.auto_restart.enabled" /></label>
                  </template>
                  <p v-else-if="selected.policies.auto_restart.overrides[field.key] != null" class="service-policies__muted">Override removal pending; the inherited value will be confirmed after saving.</p>
                  <p v-else class="service-policies__muted">Inherited: {{ restartValue(selected.policies.auto_restart.effective[field.key] ?? state.snapshot.defaults.values[field.key]) }}</p>
                </div>
              </div>
              <button type="button" class="dumb-button" @click="inheritAll">Use global defaults for this service</button>
            </details>
            <p v-if="effectText('restart', selected.constraints?.auto_restart_effect)" class="service-policies__muted">{{ effectText('restart', selected.constraints.auto_restart_effect) }}</p>
          </div>
          <p v-else>Automatic restart policy is not supported for this service.</p>
          <div v-if="supportsLogging(selected)" class="service-policies__group">
            <h4>Logging</h4>
            <label v-if="selected.support.logging.log_level === true">Log level<select v-model="state.draft.logging.log_level" class="dumb-control px-3 py-2" aria-label="Log level"><option v-for="level in levelOptions" :key="level.value" :value="level.value">{{ level.label }}</option></select></label>
            <label v-if="selected.support.logging.suppress_logging === true" class="service-policies__check"><input v-model="state.draft.logging.suppress_logging" type="checkbox" />Suppress this service in the main log</label>
            <p v-if="effectText('logging', selected.constraints?.logging_effect)" class="service-policies__muted">{{ effectText('logging', selected.constraints.logging_effect) }}</p>
          </div>
          <div class="service-policies__actions"><button type="button" class="dumb-button dumb-button--primary" :disabled="!serviceDirty" @click="controller.saveService()">{{ state.savingKind === 'service' ? 'Saving service policies…' : 'Save selected service policies' }}</button><button type="button" class="dumb-button" :disabled="!serviceDirty" @click="controller.resetService()">Discard service draft</button></div>
        </fieldset>
        <a class="dumb-button w-fit" :href="serviceHref(selected.process_name)">Open this service page</a>
      </section>
      <details v-if="state.snapshot.defaults.support?.auto_restart === true" class="service-policies__defaults dumb-panel dumb-panel--quiet p-4" data-testid="service-policy-defaults">
        <summary>Global auto-restart defaults</summary>
        <p>The master switch and defaults apply to all opted-in services. Saving here does not change any service's opt-in or overrides.</p>
        <p v-if="!state.snapshot.services.some(row => row.policies.auto_restart?.enabled === true)">No services are opted in. Enabling the global switch alone does not opt in any service.</p>
        <p v-if="serviceDirty" class="service-policies__notice">Save or discard the service draft before editing global defaults.</p>
        <fieldset :disabled="busy || serviceDirty">
          <legend class="service-policies__sr-only">Global restart defaults</legend>
          <label class="service-policies__check"><input v-model="state.defaultsDraft.enabled" type="checkbox" />Enable global automatic restart</label>
          <div class="service-policies__fields"><label v-for="field in SERVICE_RESTART_FIELDS" :key="field.key" :class="field.type === 'boolean' ? 'service-policies__check' : ''"><input v-if="field.type === 'boolean'" v-model="state.defaultsDraft[field.key]" type="checkbox" /><span>Global {{ field.label }}</span><input v-if="field.type !== 'boolean'" v-model="state.defaultsDraft[field.key]" class="dumb-control px-3 py-2" :type="field.type === 'number' ? 'number' : 'text'" :min="field.min" :step="fieldStep(field)" /></label></div>
          <div class="service-policies__actions"><button type="button" class="dumb-button dumb-button--primary" :disabled="!defaultsDirty" @click="controller.saveDefaults()">{{ state.savingKind === 'defaults' ? 'Saving global defaults…' : 'Save global restart defaults' }}</button><button type="button" class="dumb-button" :disabled="!defaultsDirty" @click="controller.resetDefaults()">Discard global defaults draft</button></div>
        </fieldset>
      </details>
    </template>
  </div>
</template>

<style scoped>
.service-policies { display:grid; gap:1rem; min-width:0; color:var(--app-text); }
.service-policies p { margin:0; }
.service-policies h3 { margin:0; font-size:1.2rem; font-weight:600; overflow-wrap:anywhere; }
.service-policies h4,.service-policies dt { font-weight:600; }
.service-policies a { color:inherit; text-decoration:underline; text-underline-offset:3px; }
.service-policies label { display:grid; gap:.4rem; min-width:0; }
.service-policies input:not([type=checkbox]),.service-policies select { width:100%; min-width:0; }
.service-policies button:not(.dumb-button) { text-align:left; }
.service-policies button:disabled,.service-policies fieldset:disabled { opacity:.6; }
.service-policies button:focus-visible,.service-policies input:focus-visible,.service-policies select:focus-visible,.service-policies summary:focus-visible,.service-policies a:focus-visible { outline:2px solid currentColor; outline-offset:3px; }
.service-policies .service-policies__check { display:flex; align-items:center; gap:.5rem; }
.service-policies__muted { color:var(--app-text-muted); font-size:.875rem; }
.service-policies__notice { padding:.75rem; border-left:3px solid currentColor; border-radius:.3rem; background:var(--app-bg-soft); overflow-wrap:anywhere; }
.service-policies__toolbar { display:flex; flex-wrap:wrap; align-items:end; gap:.75rem; }
.service-policies__toolbar label { flex:1; }
.service-policies__overview { display:grid; gap:.6rem; max-height:28rem; overflow:auto; padding:.15rem; }
.service-policies__row,.service-policies__editor,.service-policies__defaults { min-width:0; }
.service-policies__row--selected { outline:2px solid currentColor; outline-offset:-2px; }
.service-policies__row-heading { display:flex; align-items:center; flex-wrap:wrap; gap:.5rem; }
.service-policies__row-heading button { font-weight:600; overflow-wrap:anywhere; }
.service-policies__row-heading span { font-size:.8rem; }
.service-policies__summary,.service-policies__fields { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr)); gap:.75rem; margin:.6rem 0 0; }
.service-policies__summary dd { margin:0; font-size:.85rem; overflow-wrap:anywhere; }
.service-policies__editor,.service-policies__group,.service-policies__defaults { display:grid; gap:.9rem; }
.service-policies fieldset { border:0; padding:0; margin:0; min-width:0; display:grid; gap:1rem; }
.service-policies__group + .service-policies__group { border-top:1px solid var(--app-border); padding-top:1rem; }
.service-policies summary { cursor:pointer; font-weight:600; }
.service-policies details > :not(summary) { margin-top:.8rem; }
.service-policies__actions { display:flex; flex-wrap:wrap; gap:.5rem; }
.service-policies__sr-only { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }
</style>
