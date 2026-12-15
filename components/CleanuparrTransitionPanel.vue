<script setup>
import { computed, ref, watch } from 'vue'
import useService from '~/services/useService.js'

const props = defineProps({ sourceInstance: { type: String, default: '' } })
const emit = defineEmits(['completed'])
const { processService } = useService()
const source = ref(props.sourceInstance)
const target = ref(props.sourceInstance || 'Automation')
const result = ref(null)
const busy = ref('')
const error = ref('')
const policyReviewed = ref(false)
const rollbackReviewed = ref(false)
const sourceFingerprint = computed(() => result.value?.source_fingerprint || '')
const preparedId = computed(() => result.value?.prepared_id || '')
const targetServiceUrl = computed(() => typeof result.value?.target_process_name === 'string' && result.value.target_process_name.trim()
  ? '/services/' + encodeURIComponent(result.value.target_process_name) : '')
const canPrepare = computed(() => !busy.value && sourceFingerprint.value && !preparedId.value
  && !(result.value?.checks || []).some(check => check.critical === true && check.ok === false))
const canCutover = computed(() => !busy.value && preparedId.value && policyReviewed.value
  && result.value?.status === 'prepared')
const canRollback = computed(() => !busy.value && preparedId.value && rollbackReviewed.value
  && result.value?.status !== 'rolled_back')
watch(() => props.sourceInstance, value => { source.value = value; target.value = value || 'Automation'; reset() })
function reset() { result.value = null; error.value = ''; policyReviewed.value = false; rollbackReviewed.value = false }
function settingText(value) { return value === true ? 'On' : value === false ? 'Off' : value ?? 'Not provided' }
function reviewText(value) {
  if (typeof value === 'string') return value
  if (value?.source_app && value?.source_name) return `${value.source_app}: ${value.source_name} → ${value.target_app || value.source_app} (${value.enabled ? 'enabled' : 'disabled'})`
  return value?.detail || value?.message || value?.label || value?.reason || value?.status || 'Review this setting in Cleanuparr.'
}
async function resume() {
  if (busy.value || !source.value.trim() || preparedId.value) return
  busy.value = 'status'
  error.value = ''
  try {
    const next = await processService.getCleanuparrTransition(null, source.value.trim())
    if (next?.status === 'not_started') return
    if (next?.protocol_version !== 1 || next?.source_instance && next.source_instance !== source.value.trim()) throw new Error('The saved transition does not match this source instance.')
    if (next?.prepared_id) {
      result.value = next
      if (next.target_instance) target.value = next.target_instance
    }
  } catch { error.value = 'Could not read the saved migration. Retry loading its status before preparing another target.' }
  finally { busy.value = '' }
}
function disclosure(event) { if (event.target.open && !result.value) resume() }
async function perform(operation) {
  if (busy.value) return
  busy.value = operation
  error.value = ''
  try {
    const payload = operation === 'preview' ? { source_instance: source.value.trim(), target_instance: target.value.trim() }
      : operation === 'prepare' ? { source_instance: source.value.trim(), target_instance: target.value.trim(), source_fingerprint: sourceFingerprint.value }
      : operation === 'cutover' ? { prepared_id: preparedId.value, source_fingerprint: sourceFingerprint.value, confirm_policy_review: true }
      : { prepared_id: preparedId.value }
    const next = operation === 'status'
      ? await processService.getCleanuparrTransition(preparedId.value)
      : await processService.cleanuparrTransition(operation, payload)
    if (next?.protocol_version !== 1) throw new Error('This backend returned an unsupported transition response. Refresh the dashboard and try again.')
    result.value = next
    if (['cutover', 'rollback'].includes(operation)) emit('completed', next)
  } catch (err) {
    error.value = String(err?.response?.data?.detail || err?.message || 'The transition could not be completed. Your saved result remains available; refresh its status before retrying.')
  } finally { busy.value = '' }
}
</script>

<template>
  <details class="mx-4 my-3 rounded border border-cyan-700/60 bg-slate-900 p-4" data-cleanuparr-transition @toggle="disclosure">
    <summary class="cursor-pointer font-semibold">Move this NeutArr instance to Cleanuparr</summary>
    <div class="mt-4 space-y-4 text-sm">
      <p>Migration is optional. Preview reads your settings; preparation creates a paused Cleanuparr configuration. NeutArr keeps running until you explicitly switch. Its settings and search history are retained.</p>
      <div class="grid gap-3 sm:grid-cols-2">
        <label>Source NeutArr instance<input v-model="source" :disabled="Boolean(preparedId) || Boolean(busy)" class="mt-1 block w-full rounded bg-slate-800 p-2" @input="reset" /></label>
        <label>Target Cleanuparr instance<input v-model="target" :disabled="Boolean(preparedId) || Boolean(busy)" class="mt-1 block w-full rounded bg-slate-800 p-2" @input="reset" /></label>
      </div>
      <button :disabled="Boolean(busy) || !source.trim() || !target.trim() || Boolean(preparedId)" class="rounded bg-cyan-800 px-3 py-2 disabled:opacity-50" @click="perform('preview')">Preview migration</button>
      <button v-if="!preparedId" :disabled="Boolean(busy) || !source.trim()" class="ml-2 rounded border border-slate-500 px-3 py-2 disabled:opacity-50" @click="resume">Resume saved migration</button>
      <p v-if="busy" role="status">{{ busy === 'preview' ? 'Reading current settings…' : busy === 'prepare' ? 'Preparing Cleanuparr…' : busy === 'cutover' ? 'Checking Cleanuparr and switching automation…' : busy === 'rollback' ? 'Restoring NeutArr automation…' : 'Refreshing transition status…' }}</p>
      <p v-if="error" role="alert" class="text-rose-200">{{ error }}</p>
      <div v-if="result" class="space-y-3">
        <p role="status">Migration status: <strong>{{ result.status }}</strong></p>
        <div v-if="result.mappings?.length" class="space-y-3">
          <div v-for="(mapping, index) in result.mappings" :key="index" class="rounded border border-slate-700 p-3">
            <p class="font-semibold">{{ reviewText(mapping) }}</p>
            <div class="mt-2 grid gap-3 sm:grid-cols-2">
              <div v-if="mapping.source_policy"><p class="font-medium">NeutArr settings</p><p>Missing per cycle: {{ settingText(mapping.source_policy.missing_count) }}</p><p>Upgrades per cycle: {{ settingText(mapping.source_policy.upgrade_count) }}</p><p>Cycle interval: {{ settingText(mapping.source_policy.sleep_seconds) }} seconds</p></div>
              <div v-if="mapping.proposed_policy"><p class="font-medium">Proposed Cleanuparr settings</p><p>Active download limit: {{ settingText(mapping.proposed_policy.active_download_limit) }}<span v-if="mapping.proposed_policy.active_download_limit === 0"> (no limit)</span></p><p>Minimum search cycle: {{ settingText(mapping.proposed_policy.min_cycle_days) }} days</p><p>Cutoff upgrades: {{ settingText(mapping.proposed_policy.use_cutoff) }}</p><p>Monitored items only: {{ settingText(mapping.proposed_policy.monitored_only) }}</p></div>
            </div>
            <ul v-if="mapping.unmapped_settings?.length" class="mt-2 list-disc pl-5 text-amber-100"><li v-for="setting in mapping.unmapped_settings" :key="String(setting)">Review: {{ reviewText(setting) }}</li></ul>
          </div>
        </div>
        <ul v-if="result.warnings?.length" class="list-disc space-y-1 pl-5 text-amber-100"><li v-for="(warning, index) in result.warnings" :key="index">{{ reviewText(warning) }}</li></ul>
        <ul v-if="result.checks?.length" class="list-disc space-y-1 pl-5"><li v-for="(check, index) in result.checks" :key="index">{{ check.ok === false ? 'Needs attention: ' : '' }}{{ reviewText(check) }}</li></ul>
        <p>Switching can enable the reviewed Seeker searches. Download-cleanup jobs stay off until you enable them separately in Cleanuparr.</p>
        <p>NeutArr search history, strike history and schedules are not assumed to have an equivalent Cleanuparr setting. Review any unmatched settings before switching.</p>
        <button v-if="!preparedId" :disabled="!canPrepare" class="rounded bg-cyan-800 px-3 py-2 disabled:opacity-50" @click="perform('prepare')">Prepare paused Cleanuparr instance</button>
        <template v-else>
          <a v-if="targetServiceUrl" :href="targetServiceUrl" target="_blank" rel="noopener noreferrer" class="inline-block rounded border border-cyan-600 px-3 py-2">Open prepared Cleanuparr in a new tab</a>
          <label class="flex items-start gap-2"><input v-model="policyReviewed" type="checkbox" :disabled="Boolean(busy)" /><span>I have reviewed Cleanuparr's search and cleanup policies and want to stop this NeutArr instance and switch to Cleanuparr.</span></label>
          <div class="flex flex-wrap gap-2">
            <button :disabled="!canCutover" class="rounded bg-emerald-800 px-3 py-2 disabled:opacity-50" @click="perform('cutover')">Switch to Cleanuparr</button>
            <button :disabled="Boolean(busy)" class="rounded border border-slate-500 px-3 py-2 disabled:opacity-50" @click="perform('status')">Refresh migration status</button>
          </div>
          <label class="flex items-start gap-2"><input v-model="rollbackReviewed" type="checkbox" :disabled="Boolean(busy)" /><span>Restore the saved NeutArr automation selection and stop the prepared Cleanuparr instance. Keep both applications' data.</span></label>
          <button :disabled="!canRollback" class="rounded border border-amber-600 px-3 py-2 disabled:opacity-50" @click="perform('rollback')">Restore NeutArr automation</button>
        </template>
      </div>
    </div>
  </details>
</template>
