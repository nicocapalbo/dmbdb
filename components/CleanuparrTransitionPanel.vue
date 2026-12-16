<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import useService from '~/services/useService.js'
import { useCleanuparrMigrationPreferencesStore } from '~/stores/cleanuparrMigrationPreferences.js'
import {
  CLEANUPARR_MIGRATION_NOTICE_KIND as noticeKind,
  CLEANUPARR_MIGRATION_SNOOZE_OPTIONS as snoozeOptions,
  cleanuparrTransitionNeedsAttention,
  cleanuparrPreparationRetryPayload,
  cleanuparrTransitionOptionsSupported,
  legacyNeutarrTransitionSources,
  normalizeCleanuparrTransitionOptions,
  resolveCleanuparrTransitionSource,
} from '~/helper/cleanuparr.js'

const props = defineProps({ sourceInstance: { type: String, default: '' }, processName: { type: String, default: '' }, capabilities: { type: Object, default: null } })
const emit = defineEmits(['completed'])
const { processService, configService } = useService()
const preferences = useCleanuparrMigrationPreferencesStore()
const card = ref(null)
const choices = ref({ sources: [], existing_targets: [] })
const source = ref('')
const replacementName = ref('')
const targetMode = ref('create')
const existingTarget = ref('')
const result = ref(null)
const retainedResult = ref(null)
const busy = ref('')
const error = ref('')
const lastFailedRequest = ref(null)
const choicesError = ref('')
const uncertain = ref(false)
const statusReadFailed = ref(false)
const policyReviewed = ref(false)
const rollbackReviewed = ref(false)
const manualOpen = ref(false)
const panelOpen = ref(false)
const initialized = ref(false)
const hideDuration = ref('604800')
const noticeClock = ref(Date.now())
let generation = 0
let expiryTimer = null
let pollTimer = null
let pollCount = 0
let pollFailures = 0
const statusPolling = ref(false)
const pollingPaused = ref(false)

const automaticSupported = computed(() => cleanuparrTransitionOptionsSupported(props.capabilities))
const selectedSource = computed(() => choices.value.sources.find(row => row.instance === source.value) || null)
const subject = computed(() => selectedSource.value?.notice_subject || '')
const target = computed(() => targetMode.value === 'existing' ? existingTarget.value : replacementName.value.trim())
const proposedTarget = computed(() => choices.value.suggested_target?.instance === target.value ? choices.value.suggested_target : null)
const collision = computed(() => targetMode.value === 'create' && (typeof proposedTarget.value?.collision === 'boolean'
  ? proposedTarget.value.collision : proposedTarget.value?.would_create !== true && choices.value.existing_targets.some(row => row.instance === target.value)))
const sourceFingerprint = computed(() => result.value?.source_fingerprint || '')
const targetFingerprint = computed(() => result.value?.target_fingerprint || '')
const preparedId = computed(() => result.value?.prepared_id || '')
const targetServiceUrl = computed(() => typeof result.value?.target_process_name === 'string' && result.value.target_process_name.trim()
  ? '/services/' + encodeURIComponent(result.value.target_process_name) : '')
const activeOperation = computed(() => Boolean(result.value) && !['not_started', 'preview', 'prepared', 'cutover_complete', 'rolled_back', 'completed', 'cancelled', 'failed', 'prepare_failed', 'interrupted', 'recovery_required'].includes(result.value.status))
const retryPayload = computed(() => cleanuparrPreparationRetryPayload(result.value, source.value))
const canRetry = computed(() => Boolean(retryPayload.value) && !busy.value && !activeOperation.value && !uncertain.value)
const needsAttention = computed(() => cleanuparrTransitionNeedsAttention(result.value, uncertain.value)
  || !preparedId.value && cleanuparrTransitionNeedsAttention(retainedResult.value))
const preferenceSupported = computed(() => props.capabilities?.cleanuparr_transition_preferences === true)
const hidden = computed(() => { noticeClock.value; return Boolean(subject.value && preferences.ready && preferences.isHidden(noticeKind, subject.value)) })
const invitationVisible = computed(() => Boolean(selectedSource.value) && (!preferenceSupported.value || preferences.mode === 'unsupported'
  || preferences.ready && !hidden.value))
const showDetails = computed(() => manualOpen.value || invitationVisible.value)
const canHide = computed(() => Boolean(subject.value) && preferences.ready && !preferences.saving && !preferences.loading && !busy.value)
const canPreview = computed(() => automaticSupported.value && selectedSource.value && target.value && !collision.value && !busy.value && !preparedId.value && !uncertain.value)
const canPrepare = computed(() => automaticSupported.value && !busy.value && !uncertain.value && sourceFingerprint.value && targetFingerprint.value && !preparedId.value
  && !(result.value?.checks || []).some(check => check.critical === true && check.ok === false))
const canCutover = computed(() => !busy.value && !uncertain.value && preparedId.value && policyReviewed.value && result.value?.status === 'prepared')
const canRollback = computed(() => !busy.value && !activeOperation.value && result.value?.can_rollback !== false && result.value?.rollback_available !== false && (['prepared', 'cutover_complete'].includes(result.value?.status) || result.value?.can_rollback === true) && preparedId.value && rollbackReviewed.value && result.value?.status !== 'rolled_back')
const savedStatus = computed(() => result.value?.status === 'preparing'
  ? ({ queued: 'Replacement preparation queued', installer: 'Installing Cleanuparr', native_api: 'Checking native API and connections', native_verification: 'Checking native API and connections' }[result.value.phase] || 'Preparing the paused replacement')
  : ({ prepare_failed: 'Preparation failed · review retained state', interrupted: 'Preparation interrupted · review retained state', queued: 'Replacement preparation queued', preparing: 'Installing and preparing Cleanuparr', installing: 'Installing Cleanuparr', verifying: 'Checking the native replacement', prepared: 'Prepared · paused', cutover_complete: 'Switched to Cleanuparr', rolled_back: 'NeutArr restored', preview: 'Preview ready' }[result.value?.status]
  || (result.value && result.value.status !== 'not_started' ? 'Migration needs review' : '')))

function resetPlan() { result.value = null; error.value = ''; uncertain.value = false; statusReadFailed.value = false; policyReviewed.value = false; rollbackReviewed.value = false }
function resetSelectionPlan() { resetPlan(); lastFailedRequest.value = null }
function resetTarget() { replacementName.value = source.value; targetMode.value = 'create'; existingTarget.value = ''; resetSelectionPlan() }
function settingText(value) { return value === true ? 'On' : value === false ? 'Off' : value ?? 'Not provided' }
function reviewText(value) {
  if (typeof value === 'string') return value
  if (value?.source_app && value?.source_name) return `${value.source_app}: ${value.source_name} → ${value.target_app || value.source_app} (${value.enabled ? 'enabled' : 'disabled'})`
  return value?.detail || value?.message || value?.label || value?.reason || value?.status || 'Review this setting in Cleanuparr.'
}
function acceptResult(next) {
  if (![1, 2].includes(next?.protocol_version) || next?.source_instance && next.source_instance !== source.value) throw new Error('The saved transition does not match this source instance. Refresh the backend choices.')
  result.value = next
  if (next.target_instance) replacementName.value = next.target_instance
  uncertain.value = false
  statusReadFailed.value = false
}
async function readSaved(requestGeneration = generation) {
  if (!selectedSource.value) return
  try {
    const next = await processService.getCleanuparrTransition(preparedId.value || null, preparedId.value ? null : source.value)
    if (requestGeneration !== generation) return
    if (![1, 2].includes(next?.protocol_version) || next?.source_instance && next.source_instance !== source.value) throw new Error('The saved migration response does not match this source.')
    if (next?.status === 'not_started') {
      if (preparedId.value) throw new Error('The accepted migration could not be found.')
      statusReadFailed.value = false; uncertain.value = false; return true
    }
    acceptResult(next)
    return true
  } catch {
    if (requestGeneration === generation) {
      statusReadFailed.value = true
      error.value = 'Could not read the saved migration. Backend work has not been cancelled. Refresh its status before another operation.'
    }
  }
  return false
}
async function loadChoices() {
  const requestGeneration = ++generation
  stopPolling(); statusPolling.value = false; pollCount = 0; pollFailures = 0; pollingPaused.value = false
  initialized.value = false
  busy.value = 'choices'
  choicesError.value = ''
  choices.value = { sources: [], existing_targets: [] }
  source.value = ''; retainedResult.value = null
  manualOpen.value = false
  panelOpen.value = false
  resetSelectionPlan()
  void preferences.ensureLoaded({ force: true })
  try {
    let next
    if (automaticSupported.value) next = normalizeCleanuparrTransitionOptions(await processService.getCleanuparrTransitionOptions(props.sourceInstance || null, props.processName || null))
    else next = { sources: legacyNeutarrTransitionSources(await configService.getConfig()), existing_targets: [] }
    if (requestGeneration !== generation) return
    choices.value = next
    source.value = resolveCleanuparrTransitionSource(next.sources, props)
    resetTarget()
    if (source.value) {
      if (automaticSupported.value && next.suggested_target?.instance !== source.value) {
        const scoped = normalizeCleanuparrTransitionOptions(await processService.getCleanuparrTransitionOptions(source.value))
        if (requestGeneration !== generation) return
        choices.value = scoped
      }
      await readSaved(requestGeneration)
    }
  } catch (err) {
    if (requestGeneration === generation) choicesError.value = String(err?.response?.data?.detail || err?.message || 'Could not load the configured NeutArr instances.')
  } finally {
    if (requestGeneration === generation) { busy.value = ''; initialized.value = true; schedulePolling() }
  }
}
async function changeSource() {
  manualOpen.value = true; panelOpen.value = true
  const requestGeneration = ++generation
  stopPolling(); statusPolling.value = false; pollCount = 0; pollFailures = 0; pollingPaused.value = false
  resetTarget(); retainedResult.value = null
  busy.value = 'source'
  try {
    if (automaticSupported.value) {
      const next = normalizeCleanuparrTransitionOptions(await processService.getCleanuparrTransitionOptions(source.value))
      if (requestGeneration !== generation) return
      choices.value = next
      if (!selectedSource.value) throw new Error('The selected source no longer exists. Refresh the configured instances.')
    }
    await readSaved(requestGeneration)
  } catch (err) { if (requestGeneration === generation) error.value = String(err?.response?.data?.detail || err?.message || 'Could not check this source.') }
  finally { if (requestGeneration === generation) { busy.value = ''; schedulePolling() } }
}
async function refreshStatus() {
  if (busy.value || statusPolling.value || !selectedSource.value) return
  pollCount = 0; pollFailures = 0; pollingPaused.value = false
  busy.value = 'status'; error.value = ''
  await readSaved()
  busy.value = ''; schedulePolling()
}
function open() {
  manualOpen.value = true; panelOpen.value = true
  void preferences.ensureLoaded({ force: true })
  void refreshStatus()
  void nextTick(() => card.value?.scrollIntoView({ block: 'nearest' }))
}
function disclosure(event) { panelOpen.value = event.target.open; if (!event.target.open) manualOpen.value = false }
defineExpose({ open, status: savedStatus, needsAttention })
async function hideTool() {
  if (!canHide.value) return
  const expectedSource = source.value
  const saved = await preferences.change(noticeKind, subject.value, hideDuration.value === 'forever' ? 'dismiss' : 'snooze',
    hideDuration.value === 'forever' ? {} : { duration_seconds: Number(hideDuration.value) })
  if (saved && source.value === expectedSource) { manualOpen.value = false; panelOpen.value = false }
}
async function restoreInvitation() {
  if (subject.value && preferences.ready) await preferences.change(noticeKind, subject.value, 'restore')
}
async function perform(operation) {
  if (busy.value) return
  const requestGeneration = generation
  busy.value = operation; error.value = ''
  try {
    const payload = operation === 'retry' ? retryPayload.value : operation === 'preview' ? { source_instance: source.value, target_instance: target.value, target_mode: targetMode.value }
      : operation === 'prepare' ? { source_instance: source.value, target_instance: target.value, target_mode: targetMode.value, source_fingerprint: sourceFingerprint.value, target_fingerprint: result.value?.target_fingerprint }
      : operation === 'cutover' ? { prepared_id: preparedId.value, source_fingerprint: sourceFingerprint.value, confirm_policy_review: true }
      : { prepared_id: preparedId.value }
    if (operation === 'retry' && !payload) throw new Error('Retry proofs are no longer available. Refresh saved status.')
    if (operation === 'retry') { pollCount = 0; pollFailures = 0; pollingPaused.value = false }
    const next = await processService.cleanuparrTransition(operation === 'retry' ? 'prepare' : operation, payload)
    if (requestGeneration !== generation) return
    acceptResult(next)
    lastFailedRequest.value = null
    if (['cutover', 'rollback'].includes(operation)) emit('completed', next)
  } catch (err) {
    if (requestGeneration === generation) {
      if (['prepare', 'retry', 'cutover', 'rollback'].includes(operation)) uncertain.value = true
      const status = Number(err?.response?.status)
      lastFailedRequest.value = {
        operation: operation === 'retry' ? 'Retry preparation' : operation === 'prepare' ? 'Prepare' : operation === 'cutover' ? 'Switch' : operation === 'rollback' ? 'Restore NeutArr' : 'Preview',
        httpStatus: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
        message: String(err?.response?.data?.detail || err?.message || 'The migration could not be confirmed. Refresh its saved status before retrying.'),
      }
    }
  } finally { if (requestGeneration === generation) { busy.value = ''; schedulePolling() } }
}
async function reviewRetainedAgain() {
  if (busy.value || !['prepare_failed', 'interrupted'].includes(result.value?.status) || result.value?.fresh_preview_required !== true) return
  const saved = result.value
  const requestGeneration = ++generation
  stopPolling(); busy.value = 'choices'; error.value = ''
  try {
    const next = normalizeCleanuparrTransitionOptions(await processService.getCleanuparrTransitionOptions(source.value))
    if (requestGeneration !== generation) return
    choices.value = next; retainedResult.value = saved; resetPlan()
    const proposal = next.suggested_target?.instance === saved.target_instance ? next.suggested_target : null
    const preservedMode = saved.target_mode || saved.target_creation?.target_mode || saved.retry_payload?.target_mode
      || (proposal?.owned_preparation ? proposal.target_mode : null)
    if (preservedMode === 'create') { targetMode.value = 'create'; replacementName.value = saved.target_instance }
    else if (next.existing_targets.some(target => target.instance === saved.target_instance)) { targetMode.value = 'existing'; existingTarget.value = saved.target_instance }
    else { targetMode.value = 'create'; replacementName.value = saved.target_instance }
    manualOpen.value = true; panelOpen.value = true
  } catch (err) { if (requestGeneration === generation) error.value = String(err?.message || 'Could not refresh the retained replacement choices.') }
  finally { if (requestGeneration === generation) busy.value = '' }
}
function reopenRetained() { if (retainedResult.value) { result.value = retainedResult.value; retainedResult.value = null } }
function scheduleExpiry() {
  if (expiryTimer) clearTimeout(expiryTimer)
  expiryTimer = null
  const record = subject.value ? preferences.record(noticeKind, subject.value) : null
  if (!record || record.dismissed || !record.snoozed_until) return
  const serverNow = (preferences.snapshot?.server_time || 0) + Math.max(0, Date.now() - preferences.observedAt) / 1000
  const remaining = (record.snoozed_until - serverNow) * 1000
  if (remaining <= 0) return
  expiryTimer = setTimeout(() => { noticeClock.value = Date.now(); scheduleExpiry() }, Math.min(remaining + 30, 2147000000))
}
function stopPolling() { if (pollTimer) clearTimeout(pollTimer); pollTimer = null }
function schedulePolling() {
  stopPolling()
  if (!activeOperation.value || busy.value || statusPolling.value || document.hidden) return
  if (pollCount >= 300 || pollFailures >= 3) { pollingPaused.value = true; return }
  const requestGeneration = generation
  pollTimer = setTimeout(async () => {
    pollTimer = null
    if (requestGeneration !== generation || document.hidden || busy.value) return
    statusPolling.value = true
    const ok = await readSaved(requestGeneration)
    if (requestGeneration !== generation) return
    statusPolling.value = false
    pollCount++; pollFailures = ok ? 0 : pollFailures + 1
    schedulePolling()
  }, Math.min(3000 * 2 ** pollFailures, 15000))
}
function visibleAgain() {
  if (document.hidden) { stopPolling(); return }
  noticeClock.value = Date.now(); void preferences.ensureLoaded({ force: true }); schedulePolling()
}
watch(() => [props.processName, props.sourceInstance, automaticSupported.value], loadChoices, { immediate: true })
watch(() => preferences.contextVersion, () => { void loadChoices() })
watch([subject, () => preferences.snapshot, () => preferences.observedAt], scheduleExpiry)
watch([activeOperation, preparedId], schedulePolling)
onMounted(() => document.addEventListener('visibilitychange', visibleAgain))
onBeforeUnmount(() => { generation++; stopPolling(); if (expiryTimer) clearTimeout(expiryTimer); document.removeEventListener('visibilitychange', visibleAgain) })
</script>

<template>
  <section ref="card" v-if="invitationVisible || manualOpen || needsAttention || statusReadFailed" class="mx-4 my-3 rounded border border-cyan-700/60 bg-slate-900 p-4 text-sm" data-cleanuparr-transition>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div><h3 class="font-semibold">Cleanuparr migration</h3><p v-if="savedStatus" class="mt-1 text-xs text-cyan-100" data-cleanuparr-migration-status>{{ savedStatus }}</p></div>
      <button v-if="!panelOpen && needsAttention" class="rounded border border-cyan-600 px-3 py-2" data-cleanuparr-migration-open @click="open">{{ needsAttention ? 'Open migration progress / recovery' : 'Open Cleanuparr migration' }}</button>
    </div>
    <p v-if="!initialized" class="mt-2 text-slate-400" role="status">Loading configured NeutArr instances and saved migration status…</p>
    <p v-if="initialized && !choices.sources.length && !choicesError" class="mt-2 text-amber-100">No configured NeutArr instances were returned. Refresh the backend choices before starting a migration.</p>
    <p v-if="choicesError" class="mt-2 text-amber-100" role="alert">{{ choicesError }} <button class="underline" :disabled="Boolean(busy)" @click="loadChoices">Retry loading instances</button></p>
    <p v-if="needsAttention || statusReadFailed" class="mt-2 rounded border border-amber-600 p-2 text-amber-100" role="alert" data-cleanuparr-migration-attention>Migration status or recovery needs review. Hiding this tool does not stop accepted work. Open progress or refresh the saved status before another operation.</p>
    <p v-if="preferences.error" role="alert" class="mt-2 text-amber-100" data-cleanuparr-migration-preference-error>{{ preferences.error }} <button class="underline" :disabled="preferences.loading || preferences.saving" @click="preferences.ensureLoaded({ force: true })">Retry saving-choice sync</button></p>
    <details v-if="showDetails" :open="panelOpen" class="mt-3" data-cleanuparr-migration-details @toggle="disclosure">
      <summary class="cursor-pointer font-semibold">Move this NeutArr instance to Cleanuparr</summary>
      <div class="mt-4 space-y-4">
        <p>Review the move to Cleanuparr. NeutArr and its data stay unchanged until you explicitly switch.</p>
        <p v-if="!automaticSupported" role="status" class="text-amber-100">Update DUMB to create a replacement automatically. Existing prepared migrations can still be reviewed, switched or rolled back below.</p>
        <label class="block">Source NeutArr instance<select v-model="source" :disabled="Boolean(preparedId) || Boolean(busy)" class="mt-1 block w-full rounded bg-slate-800 p-2" data-cleanuparr-source @change="changeSource"><option value="" disabled>Choose a configured NeutArr instance</option><option v-for="item in choices.sources" :key="item.instance" :value="item.instance">{{ item.process_name }} — {{ item.instance }}</option></select></label>
        <template v-if="selectedSource && !preparedId && automaticSupported">
          <p v-if="targetMode === 'create'" data-cleanuparr-new-target>DUMB will create Cleanuparr named <strong>{{ target || source }}</strong> automatically, with this source's workflow and Arr filters. No separate installation or onboarding is needed.</p>
          <details class="rounded border border-slate-700 p-3" data-cleanuparr-target-options>
            <summary class="cursor-pointer">Optional: rename or reuse an existing instance</summary>
            <div class="mt-3 space-y-3">
              <label class="block">Replacement choice<select v-model="targetMode" class="mt-1 block w-full rounded bg-slate-800 p-2" :disabled="Boolean(busy)" @change="resetSelectionPlan"><option value="create">Create a new replacement</option><option v-if="choices.existing_targets.length" value="existing">Review reuse of an existing Cleanuparr instance</option></select></label>
              <label v-if="targetMode === 'create'" class="block">Replacement name<input v-model="replacementName" :disabled="Boolean(busy)" class="mt-1 block w-full rounded bg-slate-800 p-2" @input="resetSelectionPlan" /></label>
              <label v-else class="block">Existing Cleanuparr instance<select v-model="existingTarget" class="mt-1 block w-full rounded bg-slate-800 p-2" :disabled="Boolean(busy)" @change="resetSelectionPlan"><option value="" disabled>Choose the existing instance to review</option><option v-for="item in choices.existing_targets" :key="item.instance" :value="item.instance">{{ item.process_name }} — {{ item.instance }}</option></select></label>
              <p v-if="targetMode === 'existing'" class="text-xs text-slate-400">Preparing this reviewed existing instance may pause its jobs. Choose it only deliberately; preview checks its state and refuses unsupported or conflicting configuration instead of silently overwriting it.</p>
            </div>
          </details>
          <p v-if="collision" role="alert" class="text-amber-100">That Cleanuparr name already exists. Choose a different replacement name or explicitly review reuse in the optional choices.</p>
          <button data-cleanuparr-preview :disabled="!canPreview || statusReadFailed" class="rounded border border-cyan-600 bg-cyan-800 px-3 py-2 disabled:opacity-50" @click="perform('preview')">Preview migration</button>
        </template>
        <button v-if="preparedId || statusReadFailed || uncertain || result?.status === 'prepare_failed' || result?.status === 'interrupted'" :disabled="Boolean(busy) || statusPolling || !selectedSource" class="rounded border border-slate-500 px-3 py-2 disabled:opacity-50" @click="refreshStatus">{{ statusPolling ? 'Refreshing saved migration status…' : 'Refresh saved migration status' }}</button>
        <p v-if="pollingPaused" role="status" class="text-amber-100">Automatic status refresh is paused. Preparation still runs in the backend; use Refresh saved migration status to resume checks without starting another job.</p>
        <p v-if="busy" role="status">{{ busy === 'choices' || busy === 'source' ? 'Reading configured instances…' : busy === 'preview' ? 'Reading current settings…' : busy === 'prepare' || busy === 'retry' ? 'Creating and preparing the paused replacement…' : busy === 'cutover' ? 'Checking Cleanuparr and switching automation…' : busy === 'rollback' ? 'Restoring NeutArr automation…' : 'Refreshing migration status…' }}</p>
        <p v-if="error" role="alert" class="text-rose-200">{{ error }}</p>
        <p v-if="lastFailedRequest" role="alert" class="text-rose-200" data-cleanuparr-request-error><strong>{{ lastFailedRequest.operation }} request failed<span v-if="lastFailedRequest.httpStatus"> (HTTP {{ lastFailedRequest.httpStatus }})</span>:</strong> {{ lastFailedRequest.message }}</p>
        <div v-if="retainedResult" class="rounded border border-amber-700 p-3" data-cleanuparr-retained-record><p>Earlier preparation retained: {{ retainedResult.target_instance }} — {{ retainedResult.status }}</p><button class="mt-2 underline" @click="reopenRetained">Open the retained preparation record</button></div>
        <div v-if="result && result.status !== 'not_started'" class="space-y-3">
          <p role="status" data-cleanuparr-received-status>Last received migration status: <strong>{{ result.status }}</strong></p>
          <p v-if="result.target_instance">Replacement instance: <strong>{{ result.target_instance }}</strong></p>
          <p v-if="result.progress?.message" role="status">{{ result.progress.message }}</p>
          <p v-if="result.error" role="alert" class="text-rose-200" data-cleanuparr-saved-error><strong>Saved migration error:</strong> <span>{{ reviewText(result.error) }}</span></p>
          <button v-if="retryPayload" :disabled="!canRetry" class="rounded border border-cyan-600 px-3 py-2 disabled:opacity-50" @click="perform('retry')">Retry preparation</button>
          <p v-if="result.fresh_preview_required" class="text-amber-100">The source or owned replacement changed. Retry is unavailable until a new reviewed preview is obtained; the earlier record is retained.</p>
          <button v-if="result.fresh_preview_required && automaticSupported" :disabled="Boolean(busy)" class="rounded border border-slate-500 px-3 py-2 disabled:opacity-50" @click="reviewRetainedAgain">Review this retained replacement again</button>
          <p v-if="activeOperation" class="text-cyan-100">Preparation continues in the backend. You can close this panel or return later; DUMB resumes the same saved job. Switching and rollback stay unavailable while preparation is active.</p>
          <p v-if="result.target_creation" data-cleanuparr-target-proposal>{{ result.target_creation.would_create ? 'A new paused replacement will be created.' : 'The selected existing replacement will be checked before use.' }}</p>
          <div v-if="result.mappings?.length" class="space-y-3">
            <div v-for="(mapping, index) in result.mappings" :key="index" class="rounded border border-slate-700 p-3">
              <p class="font-semibold">{{ reviewText(mapping) }}</p>
              <div class="mt-2 grid gap-3 sm:grid-cols-2">
                <div v-if="mapping.source_policy"><p class="font-medium">NeutArr settings</p><p>Missing per cycle: {{ settingText(mapping.source_policy.missing_count) }}</p><p>Upgrades per cycle: {{ settingText(mapping.source_policy.upgrade_count) }}</p><p>Cycle interval: {{ settingText(mapping.source_policy.sleep_seconds) }} seconds</p></div>
                <div v-if="mapping.proposed_policy"><p class="font-medium">Proposed Cleanuparr settings</p><p>Active download limit: {{ settingText(mapping.proposed_policy.active_download_limit) }}</p><p>Minimum search cycle: {{ settingText(mapping.proposed_policy.min_cycle_days) }} days</p><p>Cutoff upgrades: {{ settingText(mapping.proposed_policy.use_cutoff) }}</p><p>Monitored items only: {{ settingText(mapping.proposed_policy.monitored_only) }}</p></div>
              </div>
              <ul v-if="mapping.unmapped_settings?.length" class="mt-2 list-disc pl-5 text-amber-100"><li v-for="setting in mapping.unmapped_settings" :key="String(setting)">Review: {{ reviewText(setting) }}</li></ul>
            </div>
          </div>
          <ul v-if="result.warnings?.length" class="list-disc space-y-1 pl-5 text-amber-100"><li v-for="(warning, index) in result.warnings" :key="index">{{ reviewText(warning) }}</li></ul>
          <ul v-if="result.checks?.length" class="list-disc space-y-1 pl-5"><li v-for="(check, index) in result.checks" :key="index">{{ check.ok === false ? 'Needs attention: ' : '' }}{{ reviewText(check) }}</li></ul>
          <p>Switching can enable the reviewed Seeker searches. Download-cleanup jobs stay off until you enable them separately in Cleanuparr.</p>
          <p>Search history, strike history and schedules are not assumed to have identical Cleanuparr meanings. Review unmatched settings before switching.</p>
          <button v-if="!preparedId" :disabled="!canPrepare" class="rounded border border-cyan-600 bg-cyan-800 px-3 py-2 disabled:opacity-50" @click="perform('prepare')">Create and prepare paused Cleanuparr</button>
          <template v-else>
            <a v-if="targetServiceUrl && ['prepared', 'cutover_complete'].includes(result.status)" :href="targetServiceUrl" target="_blank" rel="noopener noreferrer" class="inline-block rounded border border-cyan-600 px-3 py-2">Open prepared Cleanuparr in a new tab</a>
            <label class="flex items-start gap-2"><input v-model="policyReviewed" type="checkbox" :disabled="Boolean(busy) || activeOperation" /><span>I have reviewed Cleanuparr's search and cleanup policies and want to stop this NeutArr instance and switch to Cleanuparr.</span></label>
            <div class="flex flex-wrap gap-2"><button :disabled="!canCutover" class="rounded border border-emerald-600 bg-emerald-800 px-3 py-2 disabled:opacity-50" @click="perform('cutover')">Switch to Cleanuparr</button></div>
            <label class="flex items-start gap-2"><input v-model="rollbackReviewed" type="checkbox" :disabled="Boolean(busy) || activeOperation" /><span>Restore the saved NeutArr automation selection and pause the replacement automation. Keep both applications' data; a reused application is not stopped.</span></label>
            <button :disabled="!canRollback" class="rounded border border-amber-600 px-3 py-2 disabled:opacity-50" @click="perform('rollback')">Restore NeutArr automation</button>
          </template>
        </div>
      </div>
    </details>
    <div v-if="preferenceSupported && subject && (invitationVisible || manualOpen)" class="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-700 pt-3" data-cleanuparr-migration-dismiss>
      <label>Hide migration tool<select v-model="hideDuration" :disabled="!canHide" class="ml-2 rounded bg-slate-800 p-2"><option v-for="option in snoozeOptions" :key="option.value" :value="option.value">{{ option.label }}</option></select></label>
      <button :disabled="!canHide" class="rounded border border-slate-500 px-3 py-2 disabled:opacity-50" @click="hideTool">Hide migration tool</button>
      <p class="w-full text-xs text-slate-400">Hiding never cancels accepted work. {{ preferences.snapshot?.principal_scope === 'shared' ? 'This choice syncs through the shared operator profile.' : preferences.snapshot?.principal_scope === 'account' ? 'Saved for your account across browsers.' : 'Saved-choice scope is checked before saving.' }} Restore invitations in Settings → Notifications → In-app notices.</p>
    </div>
    <p v-if="preferences.mode === 'unsupported'" class="mt-2 text-xs text-slate-400">This backend cannot save synced migration invitation choices. No browser-only choice has been substituted.</p>
    <p v-if="preferenceSupported && !preferences.ready && preferences.mode !== 'unsupported' && !preferences.error" class="mt-2 text-xs text-slate-400">Checking your saved migration invitation choice…</p>
  </section>
</template>
