<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useInfiniDyskV2Polling } from '~/composables/useInfiniDyskV2Polling.js'
import { useInfiniDyskV2State } from '~/composables/useInfiniDyskV2State.js'
import BackupStorageSelector from '~/components/BackupStorageSelector.vue'
import InfiniDyskV2Cleanup from '~/components/InfiniDyskV2Cleanup.vue'
import InfiniDyskVersionInfo from '~/components/InfiniDyskVersionInfo.vue'
import { backupDestinationFields, backupStorageSupported } from '~/helper/backupStorage.js'
import {
  INFINIDYSK_V2_ACKNOWLEDGEMENTS, infinidyskV2AcknowledgementKeys, infinidyskV2AcknowledgementsReady,
  infinidyskCompatibilityAuthRequired,
  infinidyskV2ActivationExposed, infinidyskV2ConsumerRecovery, infinidyskV2ConsumerRecoverySupported, infinidyskV2ConsumerActionReady, infinidyskV2RollbackReady,
  infinidyskV2ErrorText, infinidyskV2MajorReady, infinidyskV2NeedsAttention,
  infinidyskV2PreviewFresh, infinidyskV2RenewedPreview, infinidyskV2Selection, infinidyskV2Support, infinidyskV2LowSpaceSupported, infinidyskV2ExternalBlobStagingSupported, infinidyskV2SourceStorageMatches, infinidyskV2ImportReport, infinidyskV2SkipReviewReady, infinidyskV2CancelReady, infinidyskV2CancelSupported,
  normalizeInfiniDyskV2Job, safeInfiniDyskV2Text as text,
} from '~/helper/infinidyskV2.js'
import { infinidyskV2ActivateReady, infinidyskV2PreparedActivationSupported, infinidyskV2PreparedSession } from '~/helper/infinidyskV2Prepared.js'
import { infinidyskV2StageRetry, infinidyskV2StageRetryReady, infinidyskV2StageRetrySupported } from '~/helper/infinidyskV2StageRetry.js'
import { infinidyskV2QueueOmissionSupported, infinidyskV2QueueFields, infinidyskV2SourceQueueMatches } from '~/helper/infinidyskV2Queue.js'
import InfiniDyskV2Review from '~/components/InfiniDyskV2Review.vue'
import InfiniDyskV2Job from '~/components/InfiniDyskV2Job.vue'
import InfiniDyskV2PreviewTask from '~/components/InfiniDyskV2PreviewTask.vue'
import { infinidyskV2AmbiguousRequest, infinidyskV2RunningBlocker } from '~/helper/infinidyskV2Status.js'
import { infinidyskV2JobPresentation, infinidyskV2PreviewIsLatest } from '~/helper/infinidyskV2Presentation.js'
import { infinidyskV2AsyncPreviewSupported, infinidyskV2ClientError, infinidyskV2PreviewBlocked, infinidyskV2PreviewOptionsMatch, infinidyskV2PreviewTaskActive } from '~/helper/infinidyskV2Preview.js'

const props = defineProps({ open: { type: Boolean, default: false } })
const emit = defineEmits(['close'])
useInfiniDyskV2Polling(computed(() => props.open), { active: true })
const { state, refresh, mutate, update, prepareMajorPreview, pollMajorPreview, cancelMajorPreview, sessionGeneration } = useInfiniDyskV2State()
const preview = ref(null)
const mountBackend = ref('rclone')
const backupDestination = ref('')
const sourceStorageChoice = ref('retain_local')
const omitQueuedDownloads = ref(false)
const reclaimSourceSpace = computed(() => sourceStorageChoice.value !== 'retain_local')
const offloadLegacyBlobs = computed(() => sourceStorageChoice.value === 'offload_blobs')
const confirmation = ref('')
const rollbackConfirmation = ref('')
const activateConfirmation = ref('')
const acknowledgePreparedSkips = ref(false)
const cancelConfirmation = ref('')
const retryConfirmation = ref('')
const finishConfirmation = ref('')
const acknowledgePendingConsumers = ref(false)
const acknowledgeDiscardV2Writes = ref(false)
const error = ref('')
const panelElement = ref(null)
const pendingAction = ref(null)
const previewIntent = ref(null)
let uncertainErrorRequest = null
let intentSequence = 0
let currentIntent = null
let keepIntentInView = true
const releaseIntentViewport = event => {
  if (pendingAction.value && (event.type !== 'keydown' || ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key))) keepIntentInView = false
}
const pendingLabels = computed(() => ({
  preview: [freshInstallation.value ? 'Requesting installation preview' : 'Requesting migration preview', 'Submitting a read-only inspection request. This does not stop your services.'],
  prepare: freshInstallation.value
    ? ['Requesting installation preparation', 'DUMB will prepare and validate the new v2 setup, then keep affected apps stopped until you activate it or restore the previous setup.']
    : ['Requesting migration preparation', 'DUMB will convert and validate once, then keep v1 and affected apps stopped until you activate the candidate or restore v1.'],
  activate: ['Requesting candidate activation', 'DUMB is confirming your decision to activate the same prepared candidate. It will check the runtime and mount before resuming affected apps.'],
  retryStage: ['Requesting this step again', 'DUMB will retry the paused step using the retained completed work. It will not automatically repeat this request if the connection is interrupted.'],
  rehearse: ['Requesting test migration', 'Waiting for DUMB to confirm the test. Affected services may stop while it runs and v1 is restored.'],
  start: [freshInstallation.value ? 'Requesting installation' : 'Requesting migration', 'Waiting for DUMB to confirm the operation. Affected services may stop until validation finishes.'],
}))
const refreshPending = ref(false)
const refreshFeedback = ref('')
const legacyPreviewPending = ref(false)
const previewStartedAt = ref(null)
const ignoredPreviewTaskId = ref(null)
let applyingTask = false
let adoptedTaskId = null
let adoptionGeneration = 0
let catalogLoaded = false
const acknowledgements = reactive(Object.fromEntries(INFINIDYSK_V2_ACKNOWLEDGEMENTS.map(key => [key, false])))
const now = ref(Date.now())
let clockTimer = null
const status = computed(() => state.value.major)
const job = computed(() => state.value.majorJob)
const workflowMode = computed(() => job.value?.mode === 'prepare' && ['fresh', 'migrate'].includes(job.value?.prepare_mode) ? job.value.prepare_mode : ['fresh', 'migrate'].includes(job.value?.mode) ? job.value.mode : preview.value?.mode || status.value?.mode)
const freshInstallation = computed(() => workflowMode.value === 'fresh')
const knownRunning = computed(() => state.value.majorStatusConfirmed && infinidyskV2JobPresentation(job.value)?.active === true)
const eligibilityBlockers = computed(() => (status.value?.eligibility?.blockers || []).filter(blocker => !(knownRunning.value && infinidyskV2RunningBlocker(blocker))))
const runningBlocksNewWork = computed(() => knownRunning.value && (status.value?.eligibility?.blockers || []).some(infinidyskV2RunningBlocker))

const support = computed(() => infinidyskV2Support(state.value.capabilities))
const preparedActivationSupported = computed(() => infinidyskV2PreparedActivationSupported(state.value.capabilities))
const stageRetry = computed(() => infinidyskV2StageRetry(job.value))
const stageRetrySupported = computed(() => infinidyskV2StageRetrySupported(state.value.capabilities))
const stageRetryPaused = computed(() => job.value?.status === 'stage_retry_required' && job.value?.cancel_requested !== true && !infinidyskV2ActivationExposed(job.value))
const restoreTarget = computed(() => job.value?.mode === 'fresh' || (job.value?.mode === 'prepare' && job.value?.prepare_mode === 'fresh') ? 'the previous setup' : 'v1')
const stageRetryText = computed(() => job.value?.confirmation_texts?.retry_stage || '')
const canRetryStage = computed(() => !pendingAction.value && infinidyskV2StageRetryReady({ capabilities: state.value.capabilities, confirmed: state.value.majorStatusConfirmed, busy: state.value.busy, job: job.value, confirmation: stageRetryText.value }))
const preparedSession = computed(() => infinidyskV2PreparedSession(job.value))
const preparedReport = computed(() => infinidyskV2ImportReport(job.value?.import_report))
const activateText = computed(() => job.value?.activate_confirmation || '')
const canActivate = computed(() => !pendingAction.value && infinidyskV2ActivateReady({ capabilities: state.value.capabilities, confirmed: state.value.majorStatusConfirmed, busy: state.value.busy, job: job.value, confirmation: activateConfirmation.value, acknowledgeSkippedMedia: acknowledgePreparedSkips.value }))
const asyncPreviewSupported = computed(() => infinidyskV2AsyncPreviewSupported(state.value.capabilities))
const previewTask = computed(() => state.value.majorPreviewTask)
const previewBlocked = computed(() => infinidyskV2PreviewBlocked(state.value))
const previewIsLatest = computed(() => infinidyskV2PreviewIsLatest(previewTask.value, job.value, previewIntent.value))
const showPreviewFeedback = computed(() => !pendingAction.value && status.value?.runtime_generation !== '2' && !infinidyskV2NeedsAttention(job.value)
  && (previewIsLatest.value || (!previewTask.value && (state.value.majorPreviewPending || state.value.majorPreviewUncertain || legacyPreviewPending.value))))

const canRetryPreview = computed(() => asyncPreviewSupported.value && state.value.majorPreviewUncertain
  && !state.value.majorPreviewPending && !state.value.busy && !previewTask.value
  && Boolean(state.value.majorPreviewRequest))
const backupStorageAllowed = computed(() => state.value.capabilities?.infinidysk_v2_migration_backup_storage === true && backupStorageSupported(state.value.capabilities, 'infinidysk_v2_archive'))
const lowSpaceAllowed = computed(() => infinidyskV2LowSpaceSupported(state.value.capabilities, status.value))
const externalBlobStagingAllowed = computed(() => infinidyskV2ExternalBlobStagingSupported(state.value.capabilities, status.value))
const queueOmissionAllowed = computed(() => infinidyskV2QueueOmissionSupported(state.value.capabilities, status.value))
const selection = computed(() => ({ ...infinidyskV2QueueFields(state.value.capabilities, status.value, omitQueuedDownloads.value), ...infinidyskV2Selection(status.value, mountBackend.value), ...(backupStorageAllowed.value ? backupDestinationFields(state.value.capabilities, backupDestination.value, 'infinidysk_v2_archive') : {}), ...(reclaimSourceSpace.value ? { reclaim_source_space: true } : {}), ...(offloadLegacyBlobs.value ? { offload_legacy_blobs: true } : {}) }))
const mountChoices = computed(() => (status.value?.supported_mount_backends || []).filter(value => ['rclone', 'fuse'].includes(value)))
const canChoose = computed(() => support.value.migration && state.value.majorStatusConfirmed && status.value?.protocol === 1
  && status.value?.runtime_generation !== '2' && mountChoices.value.includes(mountBackend.value)
  && !state.value.busy && !pendingAction.value && !previewBlocked.value && !infinidyskV2NeedsAttention(job.value))
const canPreview = computed(() => canChoose.value && (!backupDestination.value || backupStorageAllowed.value)
  && (!reclaimSourceSpace.value || (lowSpaceAllowed.value && Boolean(backupDestination.value)))
  && (!offloadLegacyBlobs.value || externalBlobStagingAllowed.value))
const requiredAcknowledgements = computed(() => infinidyskV2AcknowledgementKeys(preview.value))
const fresh = computed(() => infinidyskV2PreviewFresh(preview.value, now.value))
const reviewed = computed(() => fresh.value && confirmation.value === preview.value.confirmation_text
  && infinidyskV2AcknowledgementsReady(preview.value, acknowledgements))
const rehearsal = computed(() => job.value?.mode === 'rehearsal'
  && job.value?.plan_fingerprint === preview.value?.plan_fingerprint ? job.value : null)
const rehearsalReport = computed(() => infinidyskV2ImportReport(rehearsal.value?.import_report))
const canPrepare = computed(() => preparedActivationSupported.value && canPreview.value && reviewed.value)
const canRehearse = computed(() => !preparedActivationSupported.value && canPreview.value && reviewed.value && preview.value.rehearsal_required === true)
const canStart = computed(() => !preparedActivationSupported.value && canPreview.value && (preview.value?.rehearsal_required !== true || infinidyskV2SkipReviewReady(state.value.capabilities, rehearsalReport.value, acknowledgements.skipped_media))
  && infinidyskV2MajorReady({
  preview: preview.value, confirmation: confirmation.value, acknowledgements,
  job: job.value, rehearsalJob: rehearsal.value, now: now.value,
}))
const rollbackText = computed(() => job.value?.rollback_confirmation_text || status.value?.rollback_confirmation_text || '')
const activationExposed = computed(() => infinidyskV2ActivationExposed(job.value))
const consumerRecovery = computed(() => infinidyskV2ConsumerRecovery(job.value))
const consumerRecoverySupported = computed(() => infinidyskV2ConsumerRecoverySupported(state.value.capabilities))
const retryText = computed(() => job.value?.confirmation_texts?.retry_consumers || '')
const finishText = computed(() => job.value?.confirmation_texts?.finish_consumer_recovery || '')
const retryOffered = computed(() => consumerRecoverySupported.value && job.value?.can_retry_consumers === true)
const finishOffered = computed(() => consumerRecoverySupported.value && job.value?.can_finish_consumer_recovery === true)
const canRetryConsumers = computed(() => infinidyskV2ConsumerActionReady({ capabilities: state.value.capabilities, confirmed: state.value.majorStatusConfirmed, busy: state.value.busy, job: job.value, action: 'retry_consumers', confirmation: retryConfirmation.value }))
const canFinishConsumerRecovery = computed(() => infinidyskV2ConsumerActionReady({ capabilities: state.value.capabilities, confirmed: state.value.majorStatusConfirmed, busy: state.value.busy, job: job.value, action: 'finish_consumer_recovery', confirmation: finishConfirmation.value, acknowledgePendingConsumers: acknowledgePendingConsumers.value }))
const cancelSupported = computed(() => infinidyskV2CancelSupported(state.value.capabilities))
const cancelText = computed(() => job.value?.cancel_confirmation_text || '')
const cancelOffered = computed(() => !preparedSession.value && !activationExposed.value && cancelSupported.value && (job.value?.can_cancel === true || job.value?.actions?.cancel === true))
const canCancel = computed(() => infinidyskV2CancelReady({ capabilities: state.value.capabilities, confirmed: state.value.majorStatusConfirmed, busy: state.value.busy, job: job.value, confirmation: cancelConfirmation.value }))
const rollbackOffered = computed(() => (job.value?.can_rollback === true || job.value?.actions?.rollback === true)
  && (!activationExposed.value || (job.value?.status === 'completed' && job.value?.rollback_requires_discard_ack === true)))
const canRollback = computed(() => infinidyskV2RollbackReady({ capabilities: state.value.capabilities, confirmed: state.value.majorStatusConfirmed, busy: state.value.busy, job: job.value, confirmation: rollbackConfirmation.value, confirmationText: rollbackText.value, acknowledgeDiscardV2Writes: acknowledgeDiscardV2Writes.value }))
const ackLabels = computed(() => ({
  backup: freshInstallation.value ? 'I reviewed where recovery files will be kept and backed up any existing settings or library links.' : 'I have a separate, verified backup of v1’s database, settings, keys and library links.',
  downtime: 'I will keep imports, playback and scans stopped until testing, migration and service checks finish.',
  beta: 'I have reviewed the selected InfiniDysk 2 release, its feature differences from v1, and this workflow’s risks.',
  oidc_policy: 'I checked my sign-in settings, including OIDC if used, and have a working recovery login.',
  downstream: 'I checked media and Arr paths, remote mappings, symlinks and STRM origins, and paused external writers and scanners.',
  archive_recovery: 'I allow DUMB to reuse the v1 directory after the recovery archive is verified. I will keep that archive available; restoring v1 takes extra downtime and discards later v2 changes.',
  external_blob_staging: 'I allow DUMB to remove local v1 blobs after verifying the external copy and recovery archive. I will keep this storage connected until testing, migration and any recovery finish.',
  skipped_media: 'I reviewed the listed paths and reasons and accept that these exact items will be missing from my v2 library. Accepting does not retry or repair them.',
}))
const invalidate = () => {
  preview.value = null
  confirmation.value = ''
  for (const key of INFINIDYSK_V2_ACKNOWLEDGEMENTS) acknowledgements[key] = false
}
const invalidateSelection = () => {
  if (!applyingTask && previewTask.value && !infinidyskV2PreviewTaskActive(previewTask.value)) ignoredPreviewTaskId.value = previewTask.value.task_id
  invalidate()
}
const storageCatalogChanged = () => {
  if (catalogLoaded) invalidateSelection()
  else { catalogLoaded = true; invalidate() }
}
watch(omitQueuedDownloads, invalidateSelection, { flush: 'sync' })
watch(queueOmissionAllowed, allowed => { if (!allowed) omitQueuedDownloads.value = false; invalidateSelection() }, { flush: 'sync' })
watch(mountBackend, invalidateSelection, { flush: 'sync' })
watch(backupDestination, invalidateSelection, { flush: 'sync' })
watch(backupStorageAllowed, invalidateSelection, { flush: 'sync' })
watch(lowSpaceAllowed, invalidateSelection, { flush: 'sync' })
watch(sourceStorageChoice, invalidateSelection, { flush: 'sync' })
watch(externalBlobStagingAllowed, invalidateSelection, { flush: 'sync' })
watch(asyncPreviewSupported, invalidateSelection, { flush: 'sync' })
watch(previewTask, task => { applyPreviewTask(task) })
watch(() => JSON.stringify([job.value?.job_id, job.value?.status, job.value?.stage, job.value?.activate_confirmation, job.value?.can_activate, job.value?.import_report?.review_digest, preparedActivationSupported.value]), () => { activateConfirmation.value = ''; acknowledgePreparedSkips.value = false })
watch(() => rehearsalReport.value?.review_digest, () => { acknowledgements.skipped_media = false })
watch(() => state.value.capabilities?.infinidysk_v2_reviewed_skips, () => { acknowledgements.skipped_media = false })
watch(() => job.value?.job_id, () => { cancelConfirmation.value = ''; rollbackConfirmation.value = ''; previewIntent.value = null })
const consumerReviewAuthority = computed(() => {
  const value = job.value?.consumer_recovery
  return value && typeof value === 'object' && !Array.isArray(value)
    ? [value.schema, value.ready, value.pending, value.failed, value.resumed, value.settled, value.resolution]
    : value
})
watch(() => JSON.stringify([job.value?.job_id, job.value?.status, job.value?.recovery_kind, job.value?.activation_exposed, job.value?.activation_committed, consumerReviewAuthority.value, job.value?.confirmation_texts, job.value?.can_retry_consumers, job.value?.can_finish_consumer_recovery, job.value?.rollback_requires_discard_ack, state.value.capabilities?.infinidysk_v2_consumer_recovery, state.value.capabilities?.infinidysk_v2_consumer_recovery_protocol]), () => {
  retryConfirmation.value = ''; finishConfirmation.value = ''; acknowledgePendingConsumers.value = false; acknowledgeDiscardV2Writes.value = false
})
watch(() => state.value.majorMutation, request => {
  if (!request) {
    if (currentIntent && currentIntent.session !== sessionGeneration()) { intentSequence++; currentIntent = null; pendingAction.value = null }
    if (uncertainErrorRequest) error.value = ''
    uncertainErrorRequest = null
    return
  }
  if (request.status !== 'confirmed') return
  if (uncertainErrorRequest === request.request_id) { error.value = ''; uncertainErrorRequest = null }
  if (pendingAction.value === request.action && job.value?.job_id === request.job_id
    && currentIntent?.session === sessionGeneration() && request.request_id !== currentIntent.previousMutationId) finishIntent(request.action, currentIntent.id)
}, { flush: 'post' })
watch(job, current => { preview.value = infinidyskV2RenewedPreview(preview.value, current) })
watch(() => props.open, async open => {
  if (clockTimer) clearInterval(clockTimer)
  if (!open) return
  now.value = Date.now()
  clockTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    now.value = Date.now()
    if (asyncPreviewSupported.value && previewBlocked.value) pollMajorPreview()
  }, 2000)
  await refresh({ force: true })
  const requestedMount = state.value.majorRequestedMountBackend
  update({ majorRequestedMountBackend: null })
  if (previewTask.value && asyncPreviewSupported.value && !infinidyskV2NeedsAttention(job.value)) await applyPreviewTask(previewTask.value)
  else mountBackend.value = !infinidyskV2NeedsAttention(job.value) && mountChoices.value.includes(requestedMount)
    ? requestedMount : infinidyskV2Selection(status.value).mount_backend
}, { immediate: true })
onBeforeUnmount(() => { intentSequence++; if (clockTimer) clearInterval(clockTimer) })

function validatedPreview(result) {
  if (result?.protocol !== 1) throw infinidyskV2ClientError('Unsupported preview protocol. Refresh backend capabilities before retrying.')
  if (result?.target?.mount_backend !== mountBackend.value
    || (selection.value.mode === 'migrate' && result?.current?.mount_path !== result?.target?.mount_path)) {
    throw infinidyskV2ClientError('The preview does not preserve the selected mount and exact existing path. Refresh status.')
  }
  if (!infinidyskV2SourceStorageMatches(result, reclaimSourceSpace.value, offloadLegacyBlobs.value)) {
    throw infinidyskV2ClientError('The preview did not confirm the selected local-space and archive-recovery policy. Refresh status and review again.')
  }
  if (!infinidyskV2SourceQueueMatches(result, selection.value.omit_queued_downloads === true)) {
    throw infinidyskV2ClientError('The preview did not confirm the selected queued-download policy. Generate a fresh preview before continuing.')
  }
  return result
}
async function applyPreviewTask(task) {
  if (!props.open || !asyncPreviewSupported.value || !task || task.task_id === ignoredPreviewTaskId.value
    || infinidyskV2NeedsAttention(job.value)) return
  if (task.options.omit_queued_downloads === true && !queueOmissionAllowed.value) {
    invalidate(); error.value = 'This backend cannot confirm excluding queued downloads. Refresh capabilities before generating another preview.'; return
  }
  const current = ++adoptionGeneration
  if (adoptedTaskId !== task.task_id) { invalidate(); adoptedTaskId = task.task_id }
  applyingTask = true
  omitQueuedDownloads.value = task.options.omit_queued_downloads === true
  mountBackend.value = task.options.mount_backend
  backupDestination.value = task.options.backup_destination_id
  sourceStorageChoice.value = task.options.offload_legacy_blobs ? 'offload_blobs' : task.options.reclaim_source_space ? 'reuse_local' : 'retain_local'
  applyingTask = false
  await nextTick()
  if (current !== adoptionGeneration || task.task_id !== previewTask.value?.task_id || task.task_id === ignoredPreviewTaskId.value) return
  if (task.status !== 'completed' || !task.preview_available) { preview.value = null; return }
  try {
    if (!infinidyskV2PreviewOptionsMatch(task.options, selection.value)) throw infinidyskV2ClientError('The retained preview does not match the current selection. Generate a fresh preview.')
    preview.value = infinidyskV2RenewedPreview(validatedPreview(task.preview), job.value)
    error.value = ''
  } catch (value) { invalidate(); error.value = infinidyskV2ErrorText(value) }
}
function revealIntentHeading(heading) {
  const container = panelElement.value
  if (!container || !heading) return
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  const top = container.scrollTop + heading.getBoundingClientRect().top - container.getBoundingClientRect().top - 16
  container.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'auto' : 'smooth' })
}
async function beginIntent(action, intent) {
  currentIntent = intent
  pendingAction.value = action
  keepIntentInView = true
  await nextTick()
  if (!props.open || intent.id !== intentSequence || intent.session !== sessionGeneration()) return
  const heading = panelElement.value?.querySelector('[data-testid="v2-request-pending-heading"]')
  if (!heading) return
  heading.focus({ preventScroll: true })
  revealIntentHeading(heading)
}
async function finishIntent(action, id) {
  if (id !== intentSequence || currentIntent?.session !== sessionGeneration()) return
  const session = currentIntent.session
  const heading = panelElement.value?.querySelector('[data-testid="v2-request-pending-heading"]')
  const keepFocus = heading && document.activeElement === heading
  const reveal = keepFocus && keepIntentInView
  pendingAction.value = null
  await nextTick()
  if (!keepFocus || !props.open || id !== intentSequence || session !== sessionGeneration()) return
  const selector = error.value || state.value.error ? '[data-testid="v2-request-error"]'
    : action === 'preview' ? '[data-testid="v2-preview-heading"]' : '[data-testid="v2-job-heading"]'
  const target = panelElement.value?.querySelector(selector)
  target?.focus({ preventScroll: true })
  if (reveal) revealIntentHeading(target)
}
const makePreview = async () => {
  if (!canPreview.value) return
  invalidate()
  error.value = ''
  refreshFeedback.value = ''
  previewStartedAt.value = Date.now()
  previewIntent.value = { job_id: job.value?.job_id || null, previous_task_id: previewTask.value?.task_id || null }
  const intent = { id: ++intentSequence, session: sessionGeneration(), previousMutationId: state.value.majorMutation?.request_id }
  const feedback = beginIntent('preview', intent)
  try {
    if (asyncPreviewSupported.value) {
      const [, task] = await Promise.all([feedback, prepareMajorPreview(selection.value)])
      if (intent.session !== sessionGeneration()) return
      await applyPreviewTask(task)
    } else {
      legacyPreviewPending.value = true
      const [, result] = await Promise.all([feedback, mutate('major', 'preview', selection.value)])
      if (intent.session !== sessionGeneration()) return
      preview.value = validatedPreview(result)
    }
  } catch (value) { if (intent.session === sessionGeneration()) error.value = infinidyskV2ErrorText(value) }
  finally { if (intent.id === intentSequence) legacyPreviewPending.value = false; await finishIntent('preview', intent.id) }
}
const refreshPanel = async () => {
  if (refreshPending.value) return
  refreshPending.value = true
  refreshFeedback.value = 'Refreshing migration status…'
  try {
    await refresh({ force: true })
    if (asyncPreviewSupported.value) {
      await pollMajorPreview()
      await applyPreviewTask(previewTask.value)
    }
    if (state.value.majorStatusConfirmed && !state.value.majorPreviewUncertain) {
      error.value = ''
      refreshFeedback.value = 'Status refreshed at ' + new Date().toLocaleTimeString() + '. '
        + (preview.value ? 'Preview ready for review.' : infinidyskV2PreviewTaskActive(previewTask.value) ? 'The read-only preview is still running.' : 'Current migration status is confirmed.')
    } else refreshFeedback.value = 'Status is still unconfirmed. Keep the current request and check again before starting another scan.'
  } catch (value) { error.value = infinidyskV2ErrorText(value); refreshFeedback.value = 'Could not confirm the latest migration status.' }
  finally { refreshPending.value = false }
}
const retryPreview = async () => {
  if (!canRetryPreview.value) return
  try {
    error.value = ''
    const task = await prepareMajorPreview(state.value.majorPreviewRequest.options, { retry: true })
    await applyPreviewTask(task)
  } catch (value) { error.value = infinidyskV2ErrorText(value) }
}
const run = async action => {
  if (pendingAction.value) return
  if (action === 'prepare' ? !canPrepare.value : action === 'rehearse' ? !canRehearse.value : !canStart.value) return
  error.value = ''
  const token = preview.value.preview_token
  const reviewedPlan = preview.value.plan_fingerprint
  const session = sessionGeneration()
  uncertainErrorRequest = null
  const intent = { id: ++intentSequence, session, previousMutationId: state.value.majorMutation?.request_id }
  const feedback = beginIntent(action, intent)
  try {
    const request = mutate('major', action, {
      preview_token: token, confirmation: confirmation.value,
      acknowledgements: Object.fromEntries([...requiredAcknowledgements.value, ...(action === 'start' && rehearsalReport.value?.review_required ? ['skipped_media'] : [])].map(key => [key, acknowledgements[key] === true])),
      ...(action === 'start' && rehearsal.value ? { rehearsal_job_id: rehearsal.value.job_id } : {}),
      ...(action === 'start' && rehearsalReport.value?.status === 'review_required' ? { skip_review_digest: rehearsalReport.value.review_digest } : {}),
    }, { plan_fingerprint: reviewedPlan })
    const [, response] = await Promise.all([feedback, request])
    if (session !== sessionGeneration()) return
    const started = normalizeInfiniDyskV2Job(response)
    if (!started) throw { data: { detail: 'The backend did not confirm a migration job. Refresh status before retrying.' } }
    if (action === 'start' || action === 'prepare') invalidate()
  } catch (value) {
    if (session !== sessionGeneration()) return
    invalidate()
    uncertainErrorRequest = infinidyskV2AmbiguousRequest(value) ? state.value.majorMutation?.request_id : null
    error.value = infinidyskV2ErrorText(value)
  }
  finally { await finishIntent(action, intent.id) }
}
const activate = async () => {
  if (!canActivate.value) return
  error.value = ''
  uncertainErrorRequest = null
  const intent = { id: ++intentSequence, session: sessionGeneration(), previousMutationId: state.value.majorMutation?.request_id }
  const feedback = beginIntent('activate', intent)
  try {
    const request = mutate('major', 'activate', {
      job_id: job.value.job_id, confirmation: activateConfirmation.value,
      ...(preparedReport.value?.status === 'review_required' ? {
        acknowledgements: { skipped_media: acknowledgePreparedSkips.value === true },
        skip_review_digest: preparedReport.value.review_digest,
      } : {}),
    })
    await Promise.all([feedback, request])
    if (intent.session === sessionGeneration()) { activateConfirmation.value = ''; acknowledgePreparedSkips.value = false; invalidate() }
  } catch (value) {
    if (intent.session !== sessionGeneration()) return
    uncertainErrorRequest = infinidyskV2AmbiguousRequest(value) ? state.value.majorMutation?.request_id : null
    activateConfirmation.value = ''; acknowledgePreparedSkips.value = false
    error.value = infinidyskV2ErrorText(value)
  } finally { await finishIntent('activate', intent.id) }
}
const rollback = async () => {
  if (!canRollback.value) return
  error.value = ''
  try {
    await mutate('major', 'rollback', { job_id: job.value.job_id, confirmation: rollbackConfirmation.value, ...(job.value.rollback_requires_discard_ack === true ? { acknowledge_discard_v2_writes: acknowledgeDiscardV2Writes.value } : {}) })
    rollbackConfirmation.value = ''
    invalidate()
  } catch (value) { error.value = infinidyskV2ErrorText(value) }
}
const cancel = async () => {
  if (!canCancel.value) return
  error.value = ''
  try {
    await mutate('major', 'cancel', { job_id: job.value.job_id, confirmation: cancelConfirmation.value })
    cancelConfirmation.value = ''
    invalidate()
  } catch (value) { error.value = infinidyskV2ErrorText(value) }
}
const retryStage = async () => {
  if (!canRetryStage.value) return
  error.value = ''; uncertainErrorRequest = null
  const intent = { id: ++intentSequence, session: sessionGeneration(), previousMutationId: state.value.majorMutation?.request_id }
  const payload = { job_id: job.value.job_id, confirmation: stageRetryText.value }
  const feedback = beginIntent('retryStage', intent)
  try {
    await Promise.all([feedback, mutate('major', 'retryStage', payload)])
  } catch (value) {
    if (intent.session !== sessionGeneration()) return
    uncertainErrorRequest = infinidyskV2AmbiguousRequest(value) ? state.value.majorMutation?.request_id : null
    error.value = infinidyskV2ErrorText(value)
  } finally { await finishIntent('retryStage', intent.id) }
}
const recoverConsumers = async action => {
  const retry = action === 'retryConsumers'
  if (retry ? !canRetryConsumers.value : !canFinishConsumerRecovery.value) return
  error.value = ''
  try {
    await mutate('major', action, { job_id: job.value.job_id, confirmation: retry ? retryConfirmation.value : finishConfirmation.value, ...(!retry ? { acknowledge_pending_consumers: acknowledgePendingConsumers.value } : {}) })
    retryConfirmation.value = ''; finishConfirmation.value = ''; acknowledgePendingConsumers.value = false
    invalidate()
  } catch (value) { error.value = infinidyskV2ErrorText(value) }
}
</script>

<template>
  <div v-if="open" ref="panelElement" @pointerdown.capture="releaseIntentViewport" @wheel.passive="releaseIntentViewport" @touchmove.passive="releaseIntentViewport" @keydown="releaseIntentViewport" class="fixed inset-0 z-[1100] overflow-y-auto bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="infinidysk-v2-title" data-testid="v2-panel">
    <div class="mx-auto max-w-4xl space-y-4 rounded-lg border border-slate-600 bg-slate-900 p-5 text-slate-100">
      <div class="flex items-center justify-between gap-3"><h2 id="infinidysk-v2-title" class="text-xl font-semibold">{{ freshInstallation ? 'InfiniDysk 2 installation' : 'InfiniDysk 2 migration' }}</h2><button class="button-small" aria-label="Close InfiniDysk 2 wizard" @click="emit('close')">Close</button></div>
      <p>{{ freshInstallation ? 'Prepare and validate a new InfiniDysk 2 installation, review the retained result, then activate that same setup.' : preparedActivationSupported ? 'Prepare and validate the migration once, review the retained result, then activate that same InfiniDysk 2 installation. Your existing library paths are preserved.' : 'Choose where to keep the v1 recovery copy and how v2 will mount your library. Test the migration before upgrading; your existing library paths are preserved.' }}</p>
      <InfiniDyskVersionInfo :mode="workflowMode" :installed="status?.runtime_generation === '2'" />
      <p v-if="!support.migration" class="text-amber-200">Starting or changing a migration requires DUMB API 2.24.0 or newer and the explicit protocol 1 capabilities. Retained recovery information stays visible.</p>
      <p v-if="status?.runtime_generation === '2'" class="text-emerald-200">{{ job?.status === 'rolling_back' ? 'The requested rollback is restoring the previous installation. Wait for its final result before changing the database provider.' : 'InfiniDysk 2 is already selected. ' + (consumerRecovery && job?.status !== 'completed' ? 'Resolve the current service recovery before changing its database provider.' : 'Use its separate database tool for a provider conversion.') }}</p>
      <p v-if="status?.mode === 'fresh'" class="text-blue-200">Fresh installation: the backend must verify that no existing library data will be replaced.</p>
      <p v-for="(blocker, index) in eligibilityBlockers" :key="index" class="text-rose-200">{{ text(typeof blocker === 'string' ? blocker : blocker.message) }}</p>
      <p v-if="runningBlocksNewWork" class="text-sm text-slate-300" data-testid="v2-running-admission">{{ stageRetryPaused ? 'This migration is paused for your decision. Retry this step or restore ' + restoreTarget + ' before starting another operation.' : preparedSession ? 'This prepared session owns the paused services. Activate it or restore v1 before starting another operation.' : 'Another migration cannot start while this operation is running. Its status updates automatically.' }}</p>
      <p v-if="error || state.error" tabindex="-1" data-testid="v2-request-error" role="alert" class="text-rose-200">{{ error || state.error }}</p>
      <section v-if="pendingAction" class="space-y-2 rounded border border-blue-400 p-3 text-sm" role="status" aria-live="polite" aria-busy="true" data-testid="v2-request-pending">
        <h3 tabindex="-1" class="font-semibold focus:outline-none" data-testid="v2-request-pending-heading">{{ pendingLabels[pendingAction][0] }}</h3>
        <p>{{ pendingLabels[pendingAction][1] }}</p>
        <p>Closing this panel does not cancel the request. Check status before retrying if the connection is interrupted.</p>
        <progress class="w-full" max="100" aria-label="Submitting migration request" />
      </section>
      <InfiniDyskV2PreviewTask v-if="showPreviewFeedback"  :task="previewTask" :pending="state.majorPreviewPending" :uncertain="state.majorPreviewUncertain"
        :confirmed="state.majorPreviewConfirmed" :cancel-pending="state.majorPreviewCancelPending" :can-retry="canRetryPreview"
        :legacy-busy="legacyPreviewPending" :started-at="previewStartedAt" :now="now"
        @refresh="refreshPanel" @cancel="cancelMajorPreview" @retry="retryPreview" />
      <p v-if="showPreviewFeedback && state.majorPreviewError" role="alert" class="text-rose-200" data-testid="v2-preview-error">{{ state.majorPreviewError }}</p>
      <details v-if="!pendingAction && showPreviewFeedback && job" class="rounded border border-slate-600 p-3 text-sm" data-testid="v2-previous-job">
        <summary class="cursor-pointer font-medium">Previous migration attempt</summary>
        <InfiniDyskV2Job :job="job" :runtime-generation="status?.runtime_generation" :current-mode="status?.mode" :observed-at="state.majorObservedAt" :confirmed="state.majorStatusConfirmed" :now="now" />
      </details>
      <InfiniDyskV2Job v-else-if="!pendingAction" :job="job" :runtime-generation="status?.runtime_generation" :current-mode="status?.mode" :observed-at="state.majorObservedAt" :confirmed="state.majorStatusConfirmed" :now="now" />
      <section v-if="preparedSession && !pendingAction" class="space-y-3 rounded border border-blue-400 p-4" aria-label="Review and activate prepared InfiniDysk 2" data-testid="v2-prepared-review">
        <h3 class="font-semibold">Review the prepared installation</h3>
        <p>{{ job.prepare_mode === 'fresh' ? 'The fresh installation is prepared.' : 'The native conversion is complete.' }} Activation uses this same candidate and does not repeat preparation. DUMB still checks its integrity, configuration, runtime and mount before resuming affected apps.</p>
        <p class="rounded border border-amber-500 p-3 text-amber-200" data-testid="v2-prepared-downtime">{{ job.prepare_mode === 'fresh' ? 'Affected apps remain stopped while you decide.' : 'v1 and affected apps remain stopped while you decide.' }} Keep DUMB, the host and migration storage running. Closing this panel does not resume services. Choose Activate prepared InfiniDysk 2 or {{ job.prepare_mode === 'fresh' ? 'Restore previous setup' : 'Restore v1' }} below.</p>
        <p v-if="!preparedActivationSupported" class="text-amber-200" data-testid="v2-activate-unsupported">This backend has not advertised prepared activation. Refresh capabilities and keep the retained candidate and recovery files; no activation request will be sent.</p>
        <p v-else-if="!state.majorStatusConfirmed" class="text-amber-200">The latest prepared state is unconfirmed. Automatic status checks continue; activation stays disabled until DUMB confirms this exact candidate.</p>
        <p v-else-if="(job.prepare_mode !== 'fresh' || job.import_report != null) && (!preparedReport?.valid || preparedReport.status === 'blocked')" class="text-rose-200">The retained import report does not authorize activation. Review its details and refresh status; do not discard the recovery files.</p>
        <section v-if="preparedReport?.status === 'review_required'" class="space-y-2 rounded border border-amber-500 p-3 text-sm text-amber-200" data-testid="v2-prepared-omissions">
          <p class="font-semibold">{{ preparedReport.skipped_files.toLocaleString('en-US') }} {{ preparedReport.skipped_files === 1 ? 'item is' : 'items are' }} missing from the prepared v2 library</p>
          <p>You can activate this result after accepting the missing items, or restore v1 below. To try recovering items affected by provider or connection problems, restore v1, resolve those problems and prepare again.</p>
          <label class="flex items-start gap-2"><input v-model="acknowledgePreparedSkips" type="checkbox" :disabled="!preparedReport.valid || state.capabilities?.infinidysk_v2_reviewed_skips !== true" data-testid="v2-activate-skipped-media">{{ ackLabels.skipped_media }}</label>
        </section>
        <label class="block text-sm">Type <strong>{{ text(activateText) || 'Awaiting backend activation authorization' }}</strong><input v-model="activateConfirmation" class="mt-1 block w-full rounded bg-slate-800 p-2" autocomplete="off" data-testid="v2-activate-confirmation"></label>
        <button class="button-small border border-blue-500 disabled:opacity-40" :disabled="!canActivate" data-testid="v2-activate" @click="activate">Activate prepared InfiniDysk 2</button>
      </section>
      <section v-if="stageRetryPaused" class="space-y-3 rounded border border-amber-500 p-3" aria-label="Retry the paused migration step" data-testid="v2-stage-retry">
        <h3 class="font-semibold">Retry this DUMB step</h3>
        <p v-if="stageRetry" class="text-sm" data-testid="v2-stage-retry-details"><strong>{{ text(stageRetry.label) }}</strong> · Pause {{ stageRetry.attempt.toLocaleString('en-US') }}<span class="mt-1 block">{{ text(stageRetry.message) }}</span></p>
        <p>Resolve the reported problem, then retry this step using the completed work already retained. Affected apps stay stopped. You can restore {{ restoreTarget }} below instead.</p>
        <p v-if="!stageRetrySupported" class="text-amber-200" data-testid="v2-stage-retry-unsupported">The backend has not advertised the supported step retry controls. Keep the retained data and refresh status; no retry request will be sent.</p>
        <p v-else-if="!state.majorStatusConfirmed" class="text-amber-200" data-testid="v2-stage-retry-unconfirmed">The latest paused state is unconfirmed. Automatic status checks continue; retry stays disabled until DUMB confirms this step.</p>
        <p v-else-if="!stageRetry || job.can_retry_stage !== true || job.actions?.retry_stage !== true" class="text-amber-200" data-testid="v2-stage-retry-unavailable">DUMB has not authorized retry of this step. Keep the retained files and review the current recovery controls.</p>
        <button class="button-small border border-blue-500 disabled:opacity-40" :disabled="!canRetryStage" data-testid="v2-retry-stage" @click="retryStage">Retry this DUMB step</button>
      </section>
      <section v-if="consumerRecovery && job?.status !== 'rolling_back'" class="space-y-3 rounded border border-amber-500 p-3" aria-label="InfiniDysk 2 service recovery" data-testid="v2-consumer-recovery">
        <h3 class="font-semibold">{{ job?.status === 'completed' ? 'Service recovery results' : 'Continue InfiniDysk 2 service recovery' }}</h3>
        <p v-if="job?.status === 'completed'">These are the retained results from this operation. Check current app connections and playback separately. Keep the v2 data and retained v1 evidence.</p>
        <p v-else>Keep the v2 data and retained v1 evidence. Retry verifies the owned v2 runtime and mount before resuming only the retained pending services. It does not repeat the import or restore v1.</p>
        <p v-if="!consumerRecoverySupported" class="text-amber-200" data-testid="v2-consumer-recovery-unsupported">This backend has not advertised the supported service recovery controls. Refresh status and keep the retained data; no recovery request will be sent.</p>
        <div v-if="retryOffered" class="space-y-2">
          <label class="block">Type <strong>{{ text(retryText) || 'Awaiting backend retry authorization' }}</strong><input v-model="retryConfirmation" class="block w-full rounded bg-slate-800 p-2" autocomplete="off" data-testid="v2-retry-consumers-confirmation"></label>
          <button class="button-small border border-blue-500 disabled:opacity-40" :disabled="!canRetryConsumers" data-testid="v2-retry-consumers" @click="recoverConsumers('retryConsumers')">{{ job?.activation_committed === true ? 'Retry pending consumers' : 'Verify/restart v2 and retry consumers' }}</button>
        </div>
        <div v-if="finishOffered" class="space-y-2 border-t border-slate-600 pt-3">
          <p>Finish only after reviewing every pending service above. Those services remain stopped, and their warnings remain available after completion.</p>
          <label class="flex items-start gap-2 text-sm"><input v-model="acknowledgePendingConsumers" type="checkbox" data-testid="v2-finish-consumers-ack">I accept that the listed pending services remain stopped and will review their errors before starting them later.</label>
          <label class="block">Type <strong>{{ text(finishText) || 'Awaiting backend finish authorization' }}</strong><input v-model="finishConfirmation" class="block w-full rounded bg-slate-800 p-2" autocomplete="off" data-testid="v2-finish-consumers-confirmation"></label>
          <button class="button-small border border-amber-500 disabled:opacity-40" :disabled="!canFinishConsumerRecovery" data-testid="v2-finish-consumers" @click="recoverConsumers('finishConsumerRecovery')">Finish with pending services stopped</button>
        </div>
      </section>
      <div v-if="cancelOffered && job?.cancel_requested !== true" class="space-y-2 rounded border border-amber-600 p-3" data-testid="v2-cancel-review">
        <p>Stop the migration safely and restore {{ restoreTarget }} and its affected apps. Keep DUMB and the selected recovery storage running until restoration is verified.</p>
        <label class="block">Type <strong>{{ cancelText || 'Awaiting backend cancellation authorization' }}</strong><input v-model="cancelConfirmation" class="block w-full rounded bg-slate-800 p-2" autocomplete="off" data-testid="v2-cancel-confirmation"></label>
        <button class="button-small border border-amber-500 disabled:opacity-40" :disabled="!canCancel" data-testid="v2-cancel" @click="cancel">Stop migration and restore {{ restoreTarget }}</button>
      </div>
      <p v-else-if="job && !consumerRecovery && job.cancel_requested !== true && job.status !== 'rolling_back' && !knownRunning && !rollbackOffered && infinidyskV2NeedsAttention(job)" class="text-sm text-amber-200" data-testid="v2-recovery-unavailable">{{ activationExposed ? 'The v2 target may contain new writes. Refresh its current recovery authorization and keep both v2 data and retained v1 evidence.' : cancelSupported ? 'DUMB has not authorized cancellation or rollback at this stage. Refresh status to reconcile the worker and recovery state; keep the retained job files and archives.' : 'This backend has not authorized a recovery action for the current job and does not advertise cooperative migration cancellation. Refresh status to reconcile its worker state; keep the retained job files and archives.' }}</p>
      <details v-if="infinidyskCompatibilityAuthRequired(status?.current) && !infinidyskCompatibilityAuthRequired(preview?.target)" class="rounded border border-slate-600 p-3 text-sm" data-testid="v2-compatibility-auth-current">
        <summary class="cursor-pointer text-slate-300">Backend sign-in policy</summary>
        <p class="mt-2 text-slate-300">Native authentication remains required for the compatibility listener after sign-in. This describes the launch policy; service recovery uses the backend's current authorization. Your stored policy is unchanged. Using the same backend and frontend port disables that compatibility listener.</p>
      </details>
      <template v-if="!preparedSession">
      <section v-if="status?.runtime_generation !== '2'" class="space-y-3 rounded border border-slate-600 p-3" data-testid="v2-migration-backup">
        <h3 class="font-semibold">{{ freshInstallation ? 'Recovery file location' : 'Migration backup location' }}</h3>
        <p class="text-sm">{{ status?.mode === 'fresh' ? 'Choose where to keep this installation’s recovery files. The active v2 database stays local.' : 'DUMB saves a v1 recovery copy here before preparation. If migration fails or you choose to restore v1, this copy is used for recovery.' }}</p>
        <BackupStorageSelector v-if="backupStorageAllowed" v-model="backupDestination" :capabilities="state.capabilities" kind="infinidysk_v2_archive" label="Migration backup location" legacy-label="Use the local migration recovery folder (default)" :compact-management="true" :disabled="!canChoose" @catalog-changed="storageCatalogChanged" />
        <p v-else class="text-sm text-slate-300">This backend uses its existing local recovery folder. A newer backend can also use registered mounted backup storage.</p>
        <p v-if="backupDestination && !backupStorageAllowed" role="alert" class="text-rose-200">The selected backup location cannot be confirmed by this backend. Refresh capabilities before making another preview.</p>
      </section>
      <fieldset v-if="lowSpaceAllowed || reclaimSourceSpace" :disabled="!canChoose" class="space-y-3 rounded border border-slate-600 p-3 text-sm" data-testid="v2-low-space">
        <legend class="px-1 font-semibold">Local disk space</legend>
        <p class="text-slate-300">Reusing v1 saves a working copy, but requires extra recovery-archive checks. A slow network archive can make it take longer. When available, preview also shows the planned stages and compares the extra file work for each storage choice.</p>
        <label class="flex items-start gap-2"><input v-model="sourceStorageChoice" type="radio" value="retain_local" data-testid="v2-retain-source-space"><span><strong>Keep v1 data locally (default)</strong><span class="block mt-1 text-slate-300">Keep the original v1 files while DUMB creates a separate v2 working copy. This uses the most local disk space.</span></span></label>
        <label class="flex items-start gap-2"><input v-model="sourceStorageChoice" type="radio" value="reuse_local" :disabled="!lowSpaceAllowed" data-testid="v2-reclaim-source-space"><span><strong>Reuse the v1 directory</strong><span class="block mt-1 text-slate-300">Avoid a second full copy by reusing the local v1 files after the recovery archive is verified. The legacy blobs still occupy local space during import.</span></span></label>
        <label v-if="externalBlobStagingAllowed || offloadLegacyBlobs" class="flex items-start gap-2"><input v-model="sourceStorageChoice" type="radio" value="offload_blobs" :disabled="!externalBlobStagingAllowed" data-testid="v2-offload-legacy-blobs"><span><strong>Move v1 blobs to external storage</strong><span class="block mt-1 text-slate-300">Copy and verify the legacy import files on the selected migration storage, then remove their local copies to free space for v2. The v2 working database stays local.</span></span></label>
        <p v-if="offloadLegacyBlobs" class="text-slate-300" data-testid="v2-offload-storage-explanation">The migration location needs room for both the v1 recovery archive and a temporary expanded copy of the v1 blob files. Keep it connected throughout testing, migration and recovery.</p>
        <p v-if="reclaimSourceSpace" class="rounded border border-amber-600 p-3 text-amber-200">Restoring v1 requires the selected recovery archive and additional downtime. Later v2 changes are discarded.</p>
        <p v-if="reclaimSourceSpace && !backupDestination" class="text-rose-200" role="alert">Choose a registered external migration backup location above before generating a preview.</p>
        <p v-if="reclaimSourceSpace && !lowSpaceAllowed" class="text-rose-200" role="alert">This backend cannot confirm the selected storage-reuse option. Refresh status or choose “Keep v1 data locally” before generating another preview.</p>
        <p v-else-if="offloadLegacyBlobs && !externalBlobStagingAllowed" class="text-rose-200" role="alert">This backend cannot confirm moving the legacy blobs to external storage. Refresh status or select another storage choice.</p>
      </fieldset>
      <fieldset v-if="queueOmissionAllowed" :disabled="!canChoose" class="space-y-2 rounded border border-slate-600 p-3 text-sm" data-testid="v2-queue-choice">
        <legend class="px-1 font-semibold">Queued downloads</legend>
        <label class="flex items-start gap-2"><input v-model="omitQueuedDownloads" type="checkbox" data-testid="v2-omit-queued-downloads"><span><strong>Continue without queued downloads</strong><span class="mt-1 block text-slate-300">Pending jobs will not carry into v2. They remain in the v1 recovery copy and return if v1 is restored. Completed and failed history is preserved.</span></span></label>
        <p class="text-slate-300">This applies to the whole pending queue; DUMB does not delete the live v1 queue. Leave it unchecked to require an empty queue.</p>
      </fieldset>
      <fieldset :disabled="!canChoose" class="space-y-2 rounded border border-slate-600 p-3">
        <legend class="px-1 font-semibold">{{ freshInstallation ? 'Library mount' : 'Mount after migration' }}</legend>
        <label class="block"><input v-model="mountBackend" type="radio" value="rclone" :disabled="!mountChoices.includes('rclone')"> Keep rclone over WebDAV (default)</label>
        <label class="block"><input v-model="mountBackend" type="radio" value="fuse" :disabled="!mountChoices.includes('fuse')"> Use InfiniDysk native FUSE</label>
        <p class="text-sm text-slate-300">Existing library path: <span class="break-all">{{ text(status?.current?.mount_path) || 'Backend preview required' }}</span></p>
        <details class="text-sm text-slate-300"><summary class="cursor-pointer">FUSE requirements</summary><p class="mt-2">DUMB must verify device access, permissions, mount ownership and visibility to every app that uses the library.</p></details>
      </fieldset>
      <details class="rounded border border-slate-600 p-3 text-sm text-slate-300"><summary class="cursor-pointer font-semibold">What stays the same</summary><p class="mt-2">Existing library paths, symlinks and STRM files are preserved. Signed stream links still need the original identity keys and reachable URLs. Check external apps and playback before resuming their imports and scans.</p><p class="mt-2">Migration first creates the InfiniDysk 2 SQLite database locally. A later switch to PostgreSQL uses the separate database tool.</p></details>
      <button class="button-small border border-blue-500 disabled:opacity-40" :disabled="!canPreview" data-testid="v2-preview" @click="makePreview">Preview {{ status?.mode === 'fresh' ? 'fresh installation' : 'migration' }}</button>
      <InfiniDyskV2Review :preview="preview" :prepared="preparedActivationSupported" :mode="workflowMode" />
      <InfiniDyskV2Cleanup v-if="status?.runtime_generation === '2' && !(consumerRecovery && job?.status !== 'completed')" />
      <div v-if="preview" class="space-y-3">
        <p v-if="!fresh" class="text-amber-200">{{ preview.ready === false ? 'Resolve the blockers above, then generate a new preview.' : 'This preview has expired. Generate and review a fresh preview.' }}</p>
        <label v-for="key in requiredAcknowledgements" :key="key" class="flex items-start gap-2 text-sm"><input v-model="acknowledgements[key]" type="checkbox" :data-testid="`v2-ack-${key}`">{{ ackLabels[key] }}</label>
        <label v-if="rehearsalReport?.review_required" class="flex items-start gap-2 text-sm text-amber-200"><input v-model="acknowledgements.skipped_media" type="checkbox" :disabled="!rehearsalReport.valid || state.capabilities?.infinidysk_v2_reviewed_skips !== true" data-testid="v2-ack-skipped_media">{{ ackLabels.skipped_media }}</label>
        <label class="block text-sm">Type <strong>{{ preview.confirmation_text }}</strong><input v-model="confirmation" class="mt-1 block w-full rounded bg-slate-800 p-2" autocomplete="off" data-testid="v2-confirmation"></label>
        <div class="flex flex-wrap gap-3">
          <button v-if="preparedActivationSupported" class="button-small border border-blue-500 disabled:opacity-40" :disabled="!canPrepare" data-testid="v2-prepare" @click="run('prepare')">Prepare {{ status?.mode === 'fresh' ? 'InfiniDysk 2' : 'migration' }}</button>
          <button v-else-if="preview.rehearsal_required" class="button-small border border-blue-500 disabled:opacity-40" :disabled="!canRehearse" data-testid="v2-rehearse" @click="run('rehearse')">Test migration</button>
          <button v-if="!preparedActivationSupported" class="button-small border border-amber-500 disabled:opacity-40" :disabled="!canStart" data-testid="v2-start" @click="run('start')">{{ status?.mode === 'fresh' ? 'Install InfiniDysk 2' : 'Start migration' }}</button>
        </div>
        <p v-if="preparedActivationSupported" class="rounded border border-amber-600 p-3 text-sm text-amber-200" data-testid="v2-prepare-downtime">{{ freshInstallation ? 'Affected apps remain stopped while DUMB prepares the new installation and you review it. Activation is a separate explicit choice. Restore the previous setup if you decide not to continue.' : 'Preparation can take hours for a large library. Affected services stop for conversion and stay stopped while you review the prepared result. Activation is a separate explicit choice; it reuses the same converted data. Restore v1 if you decide not to continue.' }}</p>
        <p v-else-if="preview.rehearsal_required" class="text-xs text-slate-400">A successful test migration is required for this exact preview. Changing a choice or letting the preview expire requires another review and test.</p>
      </div>
      </template>
      <div v-if="rollbackOffered" class="space-y-2 rounded border border-amber-600 p-3">
        <template v-if="job?.rollback_requires_discard_ack === true">
          <p class="text-amber-200">Returning to retained v1 discards writes accepted by v2. Preserve any v2 data you need before requesting this rollback.</p>
          <label class="flex items-start gap-2 text-sm"><input v-model="acknowledgeDiscardV2Writes" type="checkbox" data-testid="v2-rollback-discard-ack">I accept discarding v2 writes when returning to the retained v1 state.</label>
        </template>
        <p>{{ preparedSession ? 'Choose this to end the prepared session and restore v1 and affected apps. Restoring from the recovery archive can take a long time; keep its storage connected.' : 'Rollback restores retained original state; later writes may be lost. Follow the backend recovery checks before resuming imports or scans.' }}</p>
        <label class="block">Type <strong>{{ rollbackText || 'Awaiting backend recovery authorization' }}</strong><input v-model="rollbackConfirmation" class="block w-full rounded bg-slate-800 p-2" autocomplete="off" data-testid="v2-rollback-confirmation"></label>
        <button class="button-small border border-amber-500 disabled:opacity-40" :disabled="!canRollback" data-testid="v2-rollback" @click="rollback">{{ preparedSession && job.prepare_mode === 'fresh' ? 'Restore previous setup' : 'Restore v1' }}</button>
      </div>
      <button class="button-small disabled:opacity-40" :disabled="refreshPending" data-testid="v2-refresh-status" @click="refreshPanel">{{ refreshPending ? 'Refreshing status…' : 'Refresh status' }}</button>
      <p v-if="refreshFeedback" class="text-sm" role="status" data-testid="v2-refresh-feedback">{{ refreshFeedback }}</p>
    </div>
  </div>
</template>

<style scoped>
[data-appearance-mode='light'] .text-amber-200 {
  @apply text-amber-800;
}

[data-appearance-mode='light'] .text-rose-200 {
  @apply text-rose-800;
}

[data-appearance-mode='light'] .text-emerald-200 {
  @apply text-emerald-800;
}

[data-appearance-mode='light'] .text-blue-200 {
  @apply text-blue-800;
}
</style>
