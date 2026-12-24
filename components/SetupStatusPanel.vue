<script setup>
import { computed, onMounted, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useSetupArrangementsStore } from '~/stores/setupArrangements.js'
import { useProcessesStore } from '~/stores/processes.js'
import { useSetupChecklistVisibilityStore } from '~/stores/setupChecklistVisibility.js'
import { setupChecklistRunId } from '~/helper/setupChecklistVisibility.js'
import { initialInstallationBackupActivity } from '~/helper/installationBackupActivity.js'
import SetupChecklist from '~/components/SetupChecklist.vue'
import SetupActionForm from '~/components/SetupActionForm.vue'
import { setupActionDraftValues } from '~/helper/setupActionConsent.js'
import SetupWalkthrough from '~/components/SetupWalkthrough.vue'
import { setupWalkthroughActions, setupDraftAfterApply, setupRunVerificationLabel } from '~/helper/setupWalkthrough.js'
import { setupChecklistSummary } from '~/helper/setupChecklistPresentation.js'
import { editableSetupChoices, setupRunErrorMessages, setupActionFields, setupLookupRefreshDelay, setupInstallationHoldReason, setupInstallationHoldText } from '~/helper/setupArrangements.js'
import { setupReviewServiceGroups, setupReviewServiceName } from '~/helper/setupReviewPresentation.js'
import { compareSetupRunInventory } from '~/helper/setupRunInventorySync.js'
const props = defineProps({ serviceKey: { type: String, default: '' }, instanceKey: { type: String, default: '' }, processName: { type: String, default: '' }, always: Boolean, guidedEntry: Boolean, startGuided: Boolean, checklistInitially: Boolean, walkthroughHandoff: Boolean })
const emit = defineEmits(['walkthrough'])
const setup = useSetupArrangementsStore()
const processes = useProcessesStore()
const visibility = useSetupChecklistVisibilityStore()
const backupActivity = useState('installationBackupActivity', initialInstallationBackupActivity)
const knownInstallationHold = computed(() => setupInstallationHoldReason(backupActivity.value))
const installationPaused = computed(() => Boolean(knownInstallationHold.value || setup.installationHold))
const installationHoldMessage = computed(() => setupInstallationHoldText(knownInstallationHold.value || setup.installationHold))
const explicitEntry = computed(() => props.always || props.guidedEntry || props.startGuided || props.checklistInitially)
const allowAutomaticHistoricalRecheck = ref(explicitEntry.value)
const runErrors = computed(() => setupRunErrorMessages(setup.run))
const selectedServices = computed(() => setupReviewServiceGroups(Array.isArray(setup.run?.services) ? setup.run.services : []).chosen)
const protectedStatus = computed(() => setup.running || Boolean(setup.actionBusy) || installationPaused.value || Boolean(setup.error) || runErrors.value.length > 0 || setup.lookupState === 'unavailable' || Boolean(visibility.error || visibility.syncError || visibility.positionError))
const preferenceResolved = computed(() => visibility.ready || protectedStatus.value || explicitEntry.value)
const dismissed = computed(() => !explicitEntry.value && !protectedStatus.value && visibility.hidden(setup.run))
const canDismiss = computed(() => visibility.ready && !explicitEntry.value && !protectedStatus.value && !setup.loading && Boolean(setupChecklistRunId(setup.run)))
const resource = computed(() => props.processName ? (setup.run?.services || []).find(service => service.process_name === props.processName) : null)
const resolvedServiceKey = computed(() => resource.value?.service_key || props.serviceKey)
const resolvedInstanceKey = computed(() => resource.value?.instance_key || props.instanceKey)
const fields = computed(() => setup.run?.arrangement_schema?.fields || [])
const draft = ref({})
const panelOpen = ref(props.guidedEntry || props.startGuided || props.checklistInitially)
const panelBodyId = useId()
const walkthroughOpen = ref(false)
const fullChecklistOpen = ref(props.checklistInitially)
const walkthroughStarted = ref(false)
const autoGuideStarted = ref(false)
const walkthroughPositionReady = ref(false)
let mounted = false
let disposed = false
const scopedActions = computed(() => setupWalkthroughActions(setup.run || {}, { serviceKey: resolvedServiceKey.value, instanceKey: resolvedInstanceKey.value, includeOptionalChecks: true }))
const summary = computed(() => setupChecklistSummary(scopedActions.value))
const inventoryComparison = computed(() => compareSetupRunInventory(setup.run, processes.inventoryState, processes.processesList))
const inventoryStatus = computed(() => {
  if (!setup.run) return 'unknown'
  if (setup.loading || setup.running || processes.inventoryState === 'idle' || processes.inventoryState === 'loading') return 'checking'
  if (setup.lookupState !== 'ready') return 'unknown'
  if (processes.inventoryState !== 'ready' || processes.processesLoadError) return 'unknown'
  return inventoryComparison.value.state
})
const historicalRecheckState = computed(() => setup.run?.run_id ? setup.autoRecheckResults[setup.run.run_id] || 'idle' : 'idle')
const inventoryChanges = computed(() => [...inventoryComparison.value.missing.map(name => `${name} (missing)`), ...inventoryComparison.value.disabled.map(name => `${name} (disabled)`)])
watch(() => [props.guidedEntry, props.startGuided, props.checklistInitially], () => {
  if (props.guidedEntry || props.startGuided || props.checklistInitially) panelOpen.value = true
  if (explicitEntry.value) allowAutomaticHistoricalRecheck.value = true
  if (props.checklistInitially) { walkthroughOpen.value = false; fullChecklistOpen.value = true }
  if (props.startGuided) autoGuideStarted.value = false
})
watch([() => setup.run?.run_id, () => visibility.contextVersion], () => {
  walkthroughOpen.value = false
  fullChecklistOpen.value = props.checklistInitially
  walkthroughStarted.value = false
  walkthroughPositionReady.value = false
  if (mounted) void loadWalkthroughState()
}, { immediate: true })
async function loadWalkthroughState() {
  const run = setup.run
  const id = run?.run_id
  const context = visibility.contextVersion
  if (!id) return
  await visibility.load(run)
  if (disposed || setup.run?.run_id !== id || context !== visibility.contextVersion) return
  walkthroughStarted.value = Boolean(visibility.walkthroughPosition(run).activeActionId)
  walkthroughPositionReady.value = true
}
function startWalkthrough() {
  if (setup.running || installationPaused.value || setup.actionBusy || runErrors.value.length || !setup.run) return
  if (props.walkthroughHandoff) { emit('walkthrough', 'guided'); return }
  allowAutomaticHistoricalRecheck.value = true
  walkthroughStarted.value = true
  panelOpen.value = true
  walkthroughOpen.value = true
}
function openFullChecklist() {
  if (props.walkthroughHandoff) { emit('walkthrough', 'checklist'); return }
  allowAutomaticHistoricalRecheck.value = true
  if (visibility.ready) void visibility.saveWalkthrough(setup.run || {}, { ...visibility.walkthroughPosition(setup.run || {}), paused: true })
  walkthroughOpen.value = false
  panelOpen.value = true
  fullChecklistOpen.value = true
}
function togglePanel() {
  const opening = !panelOpen.value
  panelOpen.value = opening
  if (opening) allowAutomaticHistoricalRecheck.value = true
}
watch(() => [setup.run?.run_id, setup.running, setup.actionBusy, installationPaused.value, props.startGuided, runErrors.value.length, walkthroughPositionReady.value], () => {
  if (runErrors.value.length) { walkthroughOpen.value = false; return }
  if (props.startGuided && walkthroughPositionReady.value && !autoGuideStarted.value && setup.run && !setup.running && !setup.actionBusy && !installationPaused.value) {
    autoGuideStarted.value = true
    const paused = visibility.walkthroughPosition(setup.run).paused
    if (!paused) startWalkthrough()
  }
}, { immediate: true })
async function refreshWalkthrough(action) {
  if (installationPaused.value || setup.running || setup.actionBusy) return
  if (action?.id) await operate({ action, operation: 'recheck', values: {} })
  else { await setup.operate('recheck'); scheduleRefresh() }
}
watch(() => setup.run?.run_id, () => { draft.value = editableSetupChoices(setup.run?.values || {}) }, { immediate: true })
let timer
let stopVisibilityListener
const inventoryRetrying = ref(false)
function scheduleRefresh() {
  clearTimeout(timer)
  if (knownInstallationHold.value) return
  const delay = setupLookupRefreshDelay(setup)
  if (!disposed && delay !== null) timer = setTimeout(refresh, delay)
}
async function refresh(latest = false) {
  clearTimeout(timer)
  if (disposed) return
  if (knownInstallationHold.value) {
    setup.suspendForInstallation(knownInstallationHold.value)
    return
  }
  await setup.refresh({ latest: latest === true })
  scheduleRefresh()
}
async function refreshInventory() {
  if (processes.inventoryState === 'loading') return
  inventoryRetrying.value = true
  try { await processes.getProcesses() } catch { /* The saved setup remains available as historical data. */ }
  finally { inventoryRetrying.value = false }
}
watch(() => [setup.run?.run_id, setup.run?.status, setup.loading, setup.actionBusy, processes.inventoryState, processes.processesLoaded, inventoryStatus.value, allowAutomaticHistoricalRecheck.value], async () => {
  const runId = setup.run?.run_id
  if (!runId || !allowAutomaticHistoricalRecheck.value || inventoryStatus.value !== 'matches' || setup.loading || setup.running || setup.actionBusy || installationPaused.value) return
  if (historicalRecheckState.value !== 'idle') return
  await setup.recheckHistoricalOnce(runId)
}, { immediate: true })
onMounted(() => {
  mounted = true
  void visibility.load(setup.run).then(loadWalkthroughState)
  stopVisibilityListener = visibility.listen()
  refresh()
  if (processes.inventoryState !== 'loading') void refreshInventory()
})
watch(knownInstallationHold, (current, previous) => {
  if (!mounted || disposed) return
  clearTimeout(timer)
  if (current) setup.suspendForInstallation(current)
  else if (previous) refresh()
})
watch(() => [setup.run?.run_id, setup.run?.status, setup.run?.next_retry_at, setup.run?.cancel_requested, setup.lookupState, setup.loading], scheduleRefresh)
onBeforeUnmount(() => { disposed = true; clearTimeout(timer); stopVisibilityListener?.(); draft.value = {} })
const actionFields = action => setupActionFields(action, fields.value)
async function operate({ action, operation, values: suppliedValues }) {
  if (installationPaused.value) return
  const values = suppliedValues || (operation === 'apply' ? setupActionDraftValues(action, fields.value, draft.value) : {})
  const run = await setup.operate(operation, action.id, values)
  if (run && operation === 'apply') {
    draft.value = setupDraftAfterApply(draft.value, run, action, fields.value)
  }
  scheduleRefresh()
}
</script>

<template>
  <section v-if="preferenceResolved && !dismissed && setup.supported !== false && (setup.run || setup.error || installationPaused || always)" class="dumb-page dumb-panel space-y-4 p-5" data-setup-status>
    <div class="dumb-panel-heading">
      <h2 class="w-full min-w-0 text-xl font-semibold sm:w-auto sm:flex-1">
        <button type="button" class="flex w-full items-center justify-start gap-3 rounded text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300" :aria-expanded="panelOpen" :aria-controls="panelBodyId" data-setup-toggle @click="togglePanel">
          <span aria-hidden="true" class="text-sm text-cyan-200">{{ panelOpen ? '▾' : '▸' }}</span>
          <span>Setup checklist</span>
          <span class="text-sm font-normal text-cyan-200">{{ panelOpen ? 'Hide' : 'Show' }}</span>
        </button>
      </h2>
      <button v-if="setup.run && summary.remaining && !panelOpen" type="button" class="dumb-button text-sm" data-setup-recheck-collapsed :disabled="setup.loading || setup.running || !!setup.actionBusy || installationPaused" title="Read-only check of saved setup against current services" @click="refreshWalkthrough()">
        {{ setup.actionBusy === 'recheck' ? 'Checking setup…' : 'Recheck setup' }}
      </button>
      <span v-if="setup.run" class="dumb-badge dumb-badge--signal" role="status">{{ setupRunVerificationLabel(setup.run) }}</span>
      <button v-if="canDismiss && visibility.mode === 'server'" type="button" class="dumb-button text-sm" :disabled="visibility.saving" data-setup-snooze @click="visibility.snooze(setup.run)">Remind me tomorrow</button>
      <button v-if="canDismiss" type="button" class="dumb-button text-sm" :disabled="visibility.saving" :title="visibility.mode === 'server' ? `Hide this saved checklist for ${visibility.scopeLabel}. Reopen it in Settings → Onboarding.` : 'Hide this saved checklist in this browser. Reopen it in Settings → Onboarding.'" data-setup-dismiss @click="visibility.dismiss(setup.run)">{{ visibility.mode === 'server' ? "Don't show this checklist again" : "Don't show again on this browser" }}</button>
    </div>
    <p v-if="visibility.error" role="alert" class="text-sm text-amber-200">{{ visibility.error }}</p>
    <p v-else-if="visibility.syncError" role="alert" class="text-sm text-amber-200">Saved checklist visibility settings could not sync. {{ visibility.syncError }} The checklist and task progress remain available; retry only affects saved hide or reminder choices.</p>
    <p v-if="visibility.positionError" role="alert" class="text-sm text-amber-200">{{ visibility.positionError }}</p>
      <button v-if="visibility.syncError" type="button" class="dumb-button" :disabled="visibility.saving" @click="visibility.load(setup.run, { force: true })">Retry checklist preferences</button>
    <p v-if="setup.run" class="flex flex-wrap gap-x-3 gap-y-1 text-sm text-gray-200" data-setup-summary>
      <span>
      <template v-if="runErrors.length">The saved setup needs attention before it can finish.</template>
      <template v-else-if="summary.remaining">{{ summary.required }} required · {{ summary.optional }} optional {{ summary.remaining === 1 ? 'task needs' : 'tasks need' }} attention.</template>
      <template v-else-if="summary.total">No unfinished tasks in this checklist.</template>
      <template v-else>No setup tasks are recorded for this selection.</template>
      </span>
      <span v-if="summary.verified" class="dumb-badge">{{ summary.verified }} checked.</span>
      <span v-if="summary.manual" class="dumb-badge">{{ summary.manual }} confirmed by you.</span>
      <span v-if="summary.unverified" class="dumb-badge">{{ summary.unverified }} configured, not verified.</span>
    </p>
    <div v-if="setup.run && !installationPaused" class="dumb-panel dumb-panel--quiet space-y-2 p-3 text-sm" :data-setup-inventory-state="inventoryStatus" role="region" aria-label="Saved setup inventory comparison" aria-live="polite">
      <p v-if="inventoryStatus === 'checking'">{{ setup.running ? 'The setup run is active. Inventory comparison and task recheck will wait until it finishes.' : 'Checking the saved setup against the current service inventory…' }}</p>
      <template v-else-if="inventoryStatus === 'matches'">
        <p v-if="historicalRecheckState === 'checking'">The service inventory matches this saved setup. DUMB is checking the saved tasks; task statuses change only from that read-only response.</p>
        <template v-else-if="historicalRecheckState === 'failed'">
          <p>The service inventory matches, but the task recheck did not complete. This saved task list remains historical.</p>
          <button type="button" class="dumb-button" :disabled="!!setup.actionBusy || setup.running || installationPaused" @click="setup.retryHistoricalRecheck(setup.run.run_id)">Retry task check</button>
        </template>
        <p v-else-if="historicalRecheckState === 'complete'">The service inventory matches. Task statuses below reflect DUMB’s read-only recheck response.</p>
        <p v-else>The service inventory matches this saved setup. This does not verify its connection tasks.</p>
      </template>
      <template v-else-if="inventoryStatus === 'changed'">
        <p>This saved setup is historical for the current service inventory. Review the current setup to create a fresh plan.</p>
        <ul class="list-inside list-disc" data-setup-inventory-changes><li v-for="name in inventoryChanges" :key="name">{{ name }}</li></ul>
      </template>
      <p v-else>This saved setup is historical because the current service inventory could not be compared. Your run and task results are retained.</p>
      <div v-if="inventoryStatus === 'changed'" class="flex flex-wrap gap-2">
        <button type="button" class="dumb-button" :disabled="processes.inventoryState === 'loading' || inventoryRetrying" @click="refreshInventory">{{ inventoryRetrying ? 'Checking inventory…' : 'Retry comparison' }}</button>
        <NuxtLink to="/onboarding" class="dumb-button dumb-button--primary">Review current setup</NuxtLink>
      </div>
      <button v-else-if="inventoryStatus === 'unknown'" type="button" class="dumb-button" :disabled="processes.inventoryState === 'loading' || inventoryRetrying" @click="refreshInventory">{{ inventoryRetrying ? 'Checking inventory…' : 'Retry comparison' }}</button>
    </div>
    <p v-if="canDismiss" class="text-xs text-gray-300">Reopen this checklist in Settings → Onboarding. {{ visibility.mode === 'server' ? `Visibility choices are saved for ${visibility.scopeLabel}.` : 'This backend does not synchronize these choices; they apply only in this browser.' }}</p>
    <div v-if="installationPaused" class="dumb-panel dumb-panel--quiet space-y-2 p-3" role="status" data-setup-installation-hold>
      <p>{{ installationHoldMessage }}</p>
      <NuxtLink to="/settings#backups" class="text-cyan-200 underline">Open Backup and restore for status</NuxtLink>
    </div>
    <p v-if="setup.error && !installationPaused" role="alert" class="text-amber-200" data-setup-error>{{ setup.error }}</p>
    <div v-if="runErrors.length && !installationPaused" role="alert" class="dumb-panel dumb-panel--quiet space-y-3 border-amber-500 bg-amber-950/30 p-4 text-amber-100" data-setup-run-error>
      <p class="font-semibold">Setup could not finish</p>
      <p v-for="message in runErrors" :key="message">{{ message }}</p>
      <p v-if="selectedServices.length" class="text-sm">Saved selections: {{ selectedServices.map(setupReviewServiceName).join(', ') }}</p>
      <p class="text-sm">Your selected apps and setup request are retained. Resolve the reported blocking requirement, then retry this saved setup.</p>
      <button type="button" class="dumb-button" :disabled="!!setup.actionBusy || setup.running || installationPaused" @click="setup.operate('retry')">Retry saved setup</button>
    </div>
    <p v-if="!setup.run && setup.lookupState === 'empty'" class="text-gray-300">No saved setup run is available.</p>
    <p v-else-if="!setup.run && !setup.error && !installationPaused" role="status" class="text-gray-300">Loading saved setup results…</p>
    <p v-if="setup.run && setup.lookupState === 'unavailable'" class="text-gray-300">Showing the last saved result while a fresh response is unavailable.</p>
    <button v-if="setup.error && !installationPaused" type="button" class="dumb-button dumb-button--primary" :disabled="setup.loading || installationPaused" @click="refresh()">Retry loading checklist</button>
    <div v-show="panelOpen" :id="panelBodyId" class="space-y-4" data-setup-panel-content>
    <template v-if="setup.run">
      <p v-if="setup.run.status !== 'complete' && !installationPaused && !runErrors.length" class="text-sm text-gray-300">Finish connecting your apps when you are ready. Your progress is saved.</p>
      <section v-if="scopedActions.length && !walkthroughOpen && !runErrors.length" class="dumb-panel dumb-panel--quiet flex flex-wrap items-center justify-between gap-3 p-4" data-setup-walkthrough-offer>
        <div class="space-y-1">
        <h3 class="font-semibold">Prefer step-by-step help?</h3>
        <p v-if="setup.running" role="status" class="text-sm text-gray-200">DUMB is preparing or checking your apps. Guided configuration becomes available when this operation finishes.</p>
        <p v-else class="text-sm text-gray-300">The optional guide explains one task at a time.</p>
        </div>
        <div class="flex flex-wrap gap-3">
          <button v-if="!walkthroughOpen" type="button" class="dumb-button dumb-button--primary" :disabled="setup.running || !!setup.actionBusy || installationPaused" @click="startWalkthrough">{{ walkthroughStarted ? 'Resume guided setup' : 'Walk me through setup' }}</button>
          <button v-if="guidedEntry || walkthroughOpen" type="button" class="dumb-button" @click="openFullChecklist">Show full checklist</button>
        </div>
      </section>
      <div v-if="walkthroughOpen" class="flex justify-end"><button type="button" class="dumb-button" @click="openFullChecklist">Show full checklist</button></div>
      <SetupWalkthrough v-if="walkthroughOpen" v-model="draft" :run="setup.run" :capabilities="setup.capabilities || {}" :service-key="resolvedServiceKey" :instance-key="resolvedInstanceKey" :busy="!!setup.actionBusy || setup.running || installationPaused" :request-error="setup.error" @operate="operate" @refresh="refreshWalkthrough" @pause="walkthroughOpen = false" />
      <div v-if="!walkthroughOpen && (!guidedEntry || fullChecklistOpen)" class="space-y-4" data-setup-full-checklist>
      <div class="flex flex-wrap gap-3">
        <button type="button" class="dumb-button dumb-button--primary" :disabled="!!setup.actionBusy || setup.running || installationPaused" @click="setup.operate('recheck')">Recheck connections</button>
        <button type="button" class="dumb-button" :disabled="!!setup.actionBusy || setup.running || installationPaused" @click="setup.operate('retry')">Retry incomplete automatic steps</button>
        <button type="button" class="dumb-button" :disabled="setup.loading || installationPaused" @click="refresh()">Refresh</button>
        <button type="button" class="dumb-button" :disabled="setup.loading || installationPaused" @click="refresh(true)">View latest setup</button>
      </div>
      <SetupChecklist :data="setup.run" :capabilities="setup.capabilities || {}" :service-key="resolvedServiceKey" :instance-key="resolvedInstanceKey" :busy="!!setup.actionBusy || setup.running || installationPaused" @action="operate">
        <template #action="{ action }">
          <SetupActionForm v-if="action.kind !== 'native_transition' && (actionFields(action).length || action.previewable || action.explicit_only)" :key="setup.run?.run_id + ':' + action.id" v-model="draft" :action="action" :fields="actionFields(action)" :busy="!!setup.actionBusy || setup.running || installationPaused" :request-error="setup.error" @operate="operate" />
        </template>
      </SetupChecklist>
      </div>
    </template>
    </div>
  </section>
</template>
