<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import BackupStorageSelector from '~/components/BackupStorageSelector.vue'
import InstallationBackupCompression from '~/components/InstallationBackupCompression.vue'
import { backupArchiveFormat, backupCompressionMode, backupCompressionSupported, backupCompressionValid } from '~/helper/installationBackupCompression.js'
import InstallationVerifiedArchive from '~/components/InstallationVerifiedArchive.vue'
import InstallationBackupJobProgress from '~/components/InstallationBackupJobProgress.vue'
import InstallationBackupProgress from '~/components/InstallationBackupProgress.vue'
import { installationBackupJobProgress } from '~/helper/installationBackupActivity.js'
import { backupPreviewActive, backupPreviewDuration, backupPreviewStatusSupported } from '~/helper/installationBackupProgress.js'
import InstallationBackupDirect from '~/components/InstallationBackupDirect.vue'
import InstallationBackupReview from '~/components/InstallationBackupReview.vue'
import InstallationBackupScope from '~/components/InstallationBackupScope.vue'
import { backupScopeLabel, backupServiceSelectionReady, installationBackupServicesSupported } from '~/helper/installationBackupServices.js'
import { backupStorageSupported } from '~/helper/backupStorage.js'
import { backupBytes as bytes, backupCapacity, backupText as text, backupTime, installationBackupSupported, installationBackupDirectConsent, installationBackupDirectReady, installationBackupCancellationSupported, installationBackupCancelReady, installationBlocked, installationJobActive, installationJobDisplay, installationPreviewReady, installationRestartRequired, installationRestoreInput, installationRollbackAvailable, installationRollbackReady } from '~/helper/installationBackups.js'
import { createInstallationBackupController, initialInstallationBackupState } from '~/helper/installationBackupController.js'
import { installationBackupsRepository } from '~/services/installationBackups.js'

const props = defineProps({ enabled: { type: Boolean, default: true } })
const state = useState('installationBackupState', initialInstallationBackupState)
const toast = useToast()
const controller = createInstallationBackupController({ state, repository: installationBackupsRepository(), notify: ({ type, title, message }) => toast[type]({ title, message }) })
const destination = useState('installationBackupDestination', () => state.value.previewOperation?.destination_id || '')
const compression = useState('installationBackupCompression', () => backupCompressionMode(state.value.previewOperation?.compression ?? state.value.backupPreview?.compression) || 'none')
const backupScope = useState('installationBackupScope', () => state.value.backupPreview?.service_scope?.kind || 'installation')
const backupServiceIds = useState('installationBackupServiceIds', () => state.value.backupPreview?.service_scope?.service_ids || [])
const tab = ref('backup'), restoreMode = ref('catalog'), reference = ref(''), archivePath = ref('')
const allowSharedPermissions = ref(false)
const directReview = ref(false), directConfirmation = ref(''), directAcknowledgements = ref({})
const backupConfirmation = ref(''), restoreConfirmation = ref(''), backupAcknowledgements = ref({}), restoreAcknowledgements = ref({}), rollbackConfirmation = ref('')
const schedule = ref({ enabled: false, destination_id: '', interval_hours: 24, keep_last: 7, compression: 'none', scope: 'installation', service_ids: [] }), scheduleSaved = ref(false)
const selectedDestination = computed({ get: () => tab.value === 'schedule' ? schedule.value.destination_id : destination.value, set: value => { if (tab.value === 'schedule') schedule.value.destination_id = value; else destination.value = value } })
const now = ref(Date.now())
const lookupJobId = ref('')
const supported = computed(() => installationBackupSupported(state.value.capabilities))
const servicesSupported = computed(() => installationBackupServicesSupported(state.value.capabilities))
const serviceChoicesNeeded = computed(() => props.enabled && servicesSupported.value && ((tab.value === 'backup' && backupScope.value === 'services') || (tab.value === 'schedule' && schedule.value.scope === 'services')))
const backupSelectionValid = computed(() => backupScope.value === 'installation' || (servicesSupported.value && backupServiceSelectionReady(state.value.services, backupServiceIds.value)))
const selectionFields = computed(() => servicesSupported.value ? { scope: backupScope.value, service_ids: backupScope.value === 'services' ? backupServiceIds.value : [] } : {})
const selectedArchive = computed(() => state.value.artifacts.find(item => item.reference === reference.value))
const selectedScopeLabel = computed(() => backupScopeLabel({ service_scope: { kind: backupScope.value, service_ids: backupServiceIds.value, services: state.value.services.filter(service => backupServiceIds.value.includes(service.id)) } }))
const blocked = computed(() => installationBlocked(state.value))
const storageKind = computed(() => ['installation_backup', 'symlink_manifest', 'infinidysk_v2_archive'].find(kind => backupStorageSupported(state.value.capabilities, kind)))
const compressionSupported = computed(() => backupCompressionSupported(state.value.capabilities))
const compressionValid = computed(() => backupCompressionValid(state.value.capabilities, compression.value))
const backupDestinationSupported = computed(() => backupStorageSupported(state.value.capabilities, 'installation_backup'))
const jobActive = computed(() => installationJobActive(state.value.job))
const active = computed(() => jobActive.value || Boolean(state.value.status?.preparation))
const showPreviewProgress = computed(() => !active.value && !state.value.startUncertain && !['start_backup', 'start_restore'].includes(state.value.operation) && (state.value.operation === 'preview_backup' || Boolean(state.value.previewOperation) || state.value.previewUncertain))
const jobDisplay = computed(() => installationJobDisplay(state.value.job))
const jobCapacity = computed(() => state.value.job?.job_type === 'installation_backup' && state.value.job.capacity !== undefined ? backupCapacity(state.value.job.capacity) : null)
const jobProgress = computed(() => installationBackupJobProgress(state.value.job, state.value.capabilities))
const directConsent = computed(() => installationBackupDirectConsent(state.value))
const canStartDirect = computed(() => backupSelectionValid.value && installationBackupDirectReady({ state: state.value, destination: destination.value, compression: compression.value, confirmation: directConfirmation.value, acknowledgements: directAcknowledgements.value }))
const startDirect = () => controller.startDirect({ destination_id: destination.value, compression: compression.value, confirmation: directConfirmation.value, acknowledgements: directAcknowledgements.value, ...selectionFields.value })
const cancellationSupported = computed(() => installationBackupCancellationSupported(state.value.capabilities))
const canCancel = computed(() => installationBackupCancelReady(state.value))
const admissionElapsed = computed(() => backupPreviewDuration(Math.max(0, now.value / 1000 - (state.value.operationStartedAt || state.value.status?.preparation?.started_at || now.value / 1000))))
const sharedPermissionsSupported = computed(() => state.value.capabilities?.installation_backup_shared_permissions === true)
const restoreInput = computed(() => installationRestoreInput({ capabilities: state.value.capabilities, mode: restoreMode.value, reference: reference.value, archivePath: archivePath.value, allowSharedPermissions: allowSharedPermissions.value }))
const restoreInputValid = computed(() => restoreMode.value === 'catalog' ? reference.value.startsWith('dumb-backup://') : archivePath.value.trim().startsWith('/') && !archivePath.value.trim().startsWith('//') && !/[\x00-\x1f\x7f]/.test(archivePath.value))
const canStart = mode => installationPreviewReady({ state: state.value, mode, preview: state.value[mode === 'backup' ? 'backupPreview' : 'restorePreview'], confirmation: mode === 'backup' ? backupConfirmation.value : restoreConfirmation.value, acknowledgements: mode === 'backup' ? backupAcknowledgements.value : restoreAcknowledgements.value, now: now.value })
const scheduleValid = computed(() => typeof schedule.value.enabled === 'boolean' && (!schedule.value.enabled || Boolean(schedule.value.destination_id))
  && Number.isInteger(schedule.value.interval_hours) && schedule.value.interval_hours >= 1 && schedule.value.interval_hours <= 8760
  && Number.isInteger(schedule.value.keep_last) && schedule.value.keep_last >= 1 && schedule.value.keep_last <= 100 && backupCompressionValid(state.value.capabilities, schedule.value.compression)
  && (!schedule.value.enabled || schedule.value.scope !== 'services' || (servicesSupported.value && backupServiceSelectionReady(state.value.services, schedule.value.service_ids))))
const clearDirect = () => { directReview.value = false; directConfirmation.value = ''; directAcknowledgements.value = {} }
const openDirect = () => { if (blocked.value) return; controller.invalidate(); clearDirect(); directReview.value = true }
const previewBackup = () => { clearDirect(); return controller.preview('backup', { destination_id: destination.value, compression: compression.value, ...selectionFields.value }) }
const clearReview = () => { clearDirect(); controller.invalidate(); backupConfirmation.value = ''; restoreConfirmation.value = ''; backupAcknowledgements.value = {}; restoreAcknowledgements.value = {} }
watch(destination, value => { if (state.value.previewOperation?.destination_id !== value) clearReview(); reference.value = ''; if (props.enabled) controller.catalog(value) })
watch(() => state.value.previewOperation?.destination_id, value => { if (value && value !== destination.value) destination.value = value })
watch(compression, value => { if (!state.value.previewOperation || backupCompressionMode(state.value.previewOperation.compression ?? state.value.backupPreview?.compression) !== backupCompressionMode(value)) clearReview() })
let adoptingReviewedScope = false
watch([backupScope, backupServiceIds], () => { if (!adoptingReviewedScope) clearReview() }, { deep: true })
watch(() => state.value.backupPreview?.service_scope, value => {
  if (!servicesSupported.value || !['installation', 'services'].includes(value?.kind)) return
  const ids = value.kind === 'services' && Array.isArray(value.service_ids) ? [...value.service_ids] : []
  if (backupScope.value === value.kind && JSON.stringify([...backupServiceIds.value].sort()) === JSON.stringify([...ids].sort())) return
  adoptingReviewedScope = true
  backupScope.value = value.kind; backupServiceIds.value = ids
  nextTick(() => { adoptingReviewedScope = false })
}, { immediate: true })
watch(() => [state.value.previewOperation?.preview_id, state.value.previewOperation?.compression, state.value.backupPreview?.compression], () => {
  if (!state.value.previewOperation && !state.value.backupPreview) return
  const codec = backupCompressionMode(state.value.previewOperation?.compression ?? state.value.backupPreview?.compression)
  if (codec === null) return
  if (state.value.previewRequestGeneration === state.value.reviewGeneration && state.value.previewRequestedCompression !== null && codec !== state.value.previewRequestedCompression) return
  compression.value = codec
})
watch([restoreMode, reference, archivePath, allowSharedPermissions, sharedPermissionsSupported], clearReview)
watch([restoreMode, archivePath, sharedPermissionsSupported], () => { allowSharedPermissions.value = false })
watch(() => state.value.backupPreview, () => { backupConfirmation.value = ''; backupAcknowledgements.value = {} })
watch(() => state.value.restorePreview, () => { restoreConfirmation.value = ''; restoreAcknowledgements.value = {} })
const savedSchedule = value => ({ ...value, compression: Object.hasOwn(value, 'compression') ? value.compression : 'none', scope: value.scope || 'installation', service_ids: value.service_ids || [] })
let scheduleInitialized = false
watch(() => state.value.status?.schedule, value => { if (value && !scheduleInitialized) { schedule.value = savedSchedule(value); scheduleInitialized = true } })
watch(schedule, () => { scheduleSaved.value = false }, { deep: true })
const refresh = async () => {
  if (!props.enabled) return
  await controller.refresh()
  if (!props.enabled) return
  await Promise.all([controller.catalog(destination.value), serviceChoicesNeeded.value ? controller.services() : Promise.resolve()])
}
watch([backupScope, () => schedule.value.scope, tab], () => { if (serviceChoicesNeeded.value && !state.value.loading) controller.services() })
watch(() => props.enabled, value => { if (value) refresh() })
const saveSchedule = async () => { scheduleSaved.value = false; if (scheduleValid.value) scheduleSaved.value = await controller.saveSchedule({ ...schedule.value }) }
const rollback = async () => { if (await controller.rollback(rollbackConfirmation.value)) { rollbackConfirmation.value = ''; await refresh() } }
let timer, polling = false, disposed = false, lastPollAt = 0
onMounted(async () => {
  timer = setInterval(async () => {
    now.value = Date.now()
    if (polling || now.value - lastPollAt < 2000) return
    const previewPending = state.value.operation === 'preview_backup' || backupPreviewActive(state.value.previewOperation) || state.value.previewUncertain
    const admissionPending = ['start_backup', 'start_restore'].includes(state.value.operation) || state.value.startUncertain || Boolean(state.value.status?.preparation)
    if (!admissionPending && !installationJobActive(state.value.job) && !(backupPreviewStatusSupported(state.value.capabilities) && previewPending)) return
    polling = true; lastPollAt = now.value
    try {
      if (admissionPending) await controller.pollStatus()
      else if (previewPending && !installationJobActive(state.value.job)) await controller.pollPreview()
      else { await controller.poll(); if (!installationJobActive(state.value.job)) await refresh() }
    } finally { polling = false }
  }, 1000)
  if (props.enabled) await refresh()
  if (disposed) clearInterval(timer)
})
onUnmounted(() => { disposed = true; clearInterval(timer) })
</script>

<template>
  <div class="backup-panel" :aria-busy="state.busy || state.loading" data-testid="installation-backups">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div class="max-w-2xl">
        <p class="backup-muted text-sm leading-relaxed">{{ servicesSupported ? 'Protect your DUMB installation or individual supported services.' : 'Protect DUMB settings, accounts and supported application state.' }} Review coverage and downtime before each backup or restore.</p>
        <details class="mt-2 text-xs">
          <summary class="backup-muted cursor-pointer">Coverage and recovery requirements</summary>
          <div class="backup-card mt-3 space-y-3">
            <div class="grid gap-4 sm:grid-cols-2">
              <div><h3 class="font-medium">Included state</h3><ul class="backup-muted mt-2 list-inside list-disc space-y-1"><li v-for="item in state.status?.scope?.includes || []" :key="item">{{ text(item) }}</li></ul></div>
              <div><h3 class="font-medium">Separate backups required</h3><ul class="backup-muted mt-2 list-inside list-disc space-y-1"><li v-for="item in state.status?.scope?.excludes || []" :key="item">{{ text(item) }}</li></ul></div>
            </div>
            <p class="backup-muted">On a replacement container, mount the archive directory and open this section before setup. Active databases stay local; DUMB does not mount NFS or SMB shares.</p>
          </div>
        </details>
      </div>
      <button type="button" class="backup-button backup-secondary shrink-0" :disabled="state.busy || state.loading || state.servicesLoading" data-testid="installation-refresh" @click="refresh"><span class="material-symbols-rounded !text-base" aria-hidden="true">refresh</span>{{ state.loading ? 'Loading backup status…' : state.servicesLoading ? 'Loading service choices…' : 'Refresh backup status' }}</button>
    </header>
    <p v-if="state.error" role="alert" class="backup-notice backup-error" data-testid="installation-error">{{ state.error }}</p>
    <p v-if="state.operation === 'verify_restore'" role="status" class="backup-notice">Verifying the complete archive; large backups can take time. No application is stopped and no restore starts during this preview. Do not repeat the request while verification is running.</p>
    <p v-if="['start_backup', 'start_restore'].includes(state.operation)" role="status" class="backup-notice" data-testid="installation-starting">{{ state.startAttempt?.direct || (state.operation === 'start_backup' && state.capabilities?.installation_backup_direct_start === true) ? 'Waiting for DUMB to confirm the persistent job. Backup inventory and space checks run in that job after applications stop; do not submit another operation.' : 'DUMB is rechecking the reviewed scope and disk capacity before accepting the request. Large source trees can take time. Wait for the persistent job; do not submit another backup or restore.' }}</p>
    <p v-if="state.resolved && !supported" class="backup-notice">This backend does not advertise installation backup and restore. Upgrade DUMB to a version that supports these controls, then refresh. Existing service symlink snapshots remain in service tools.</p>
    <p v-for="(warning, index) in state.status?.warnings || []" :key="index" class="backup-notice">{{ text(warning) }}</p>
    <template v-if="supported">
      <p v-if="state.status?.recovery_required || state.job?.status === 'recovery_required'" role="alert" class="backup-notice backup-warning">{{ state.job?.service_restore_committed === true ? 'The service bundle was restored, but cleanup or application resumption needs attention. Keep the restored data and use Finish service restore below; new operations stay blocked until recovery finishes.' : jobDisplay.archive ? 'The archive was verified and saved. Service resumption needs recovery; preserve the saved archive and finish service recovery below.' : jobDisplay.publicationUncertain ? 'Archive publication is unconfirmed. Inspect the backup catalog and retained recovery details before deciding whether another backup is needed.' : state.job?.job_type === 'installation_backup' ? 'Backup recovery needs attention. The failed or interrupted backup retained your existing application data. Review the backup status below; new operations stay blocked until its recovery is completed.' : 'Recovery is required. New operations are blocked; keep the archives and recovery state, review the job and use only the backend-advertised rollback action.' }}</p>
      <p v-if="!active && ['completed', 'rolled_back'].includes(state.job?.status) && installationRestartRequired(state.job)" role="status" class="backup-notice backup-warning" data-testid="installation-restart-required"><template v-if="state.job?.job_type === 'installation_backup'">Backup recovery completed with applications stopped. Restart the DUMB container to resume applications using the retained installation. This backup recovery did not restore an archive or install services.</template><template v-else-if="state.job?.service_scope?.kind === 'services'">Service recovery completed with applications stopped. Restart the DUMB container normally to resume applications. Your DUMB accounts were preserved. This page does not restart DUMB.</template><template v-else>Restore completed with applications stopped. Restart the DUMB container to load the restored configuration and authentication, then sign in with the restored credentials. This page does not restart DUMB.</template></p>
      <nav class="backup-tabs" aria-label="Backup sections">
        <button v-for="item in ['backup', 'restore', 'schedule', 'jobs']" :key="item" type="button" :aria-pressed="tab === item" :data-testid="`installation-tab-${item}`" @click="tab = item"><span class="material-symbols-rounded !text-lg" aria-hidden="true">{{ ({ backup: 'backup', restore: 'restore', schedule: 'schedule', jobs: 'history' })[item] }}</span>{{ item === 'backup' ? 'Back up now' : item[0].toUpperCase() + item.slice(1) }}</button>
      </nav>
    </template>

    <div v-if="storageKind" :data-testid="tab === 'schedule' ? 'installation-schedule-destination' : 'installation-destination'">
      <BackupStorageSelector v-model="selectedDestination" :active="enabled" :capabilities="state.capabilities" :kind="storageKind" :label="tab === 'schedule' ? 'Schedule destination' : 'Backup destination'" :legacy-label="tab === 'schedule' ? 'Choose a schedule destination' : 'Choose a registered destination'" :disabled="state.busy || active || (supported && !state.confirmed)" @catalog-changed="clearReview(); controller.catalog(destination)" />
    </div>

    <template v-if="supported">
      <section v-if="tab === 'backup'" class="backup-card space-y-4">
        <div><h3 class="backup-heading">Create a backup</h3><p class="backup-muted mt-1 text-sm">{{ directConsent ? 'Preview the included state and estimated space, or skip the preview and confirm an immediate backup below.' : 'Preview the included state, exclusions, space and downtime. No backup starts until you approve the review.' }}</p></div>
        <InstallationBackupScope v-if="servicesSupported" v-model:scope="backupScope" v-model:service-ids="backupServiceIds" :services="state.services" :loading="state.servicesLoading" :error="state.servicesError" :disabled="state.busy || active" @refresh="controller.services" />
        <p class="backup-notice backup-warning" role="note" data-testid="installation-manual-downtime-warning"><strong>Plan for extended downtime.</strong> Large installations or slow backup storage can take hours. <template v-if="backupScope === 'services' && servicesSupported">Selected services and affected dependent apps pause until the archive is verified and applications resume. The review lists which apps may pause.</template><template v-else>All managed applications, including media playback and imports, are unavailable from quiescing until archive verification and service resumption finish.</template> The direct DUMB frontend/API remain available; proxies and tunnels may stop.</p>
        <p v-if="!backupDestinationSupported || !destination" class="backup-muted text-sm">Choose a registered installation-backup destination above. The global default is used only when explicitly selected.</p>
        <InstallationBackupCompression v-model="compression" :capabilities="state.capabilities" :disabled="state.busy || active" test-id="installation-backup-compression" />
        <button type="button" class="backup-button backup-primary" :disabled="blocked || !backupDestinationSupported || !destination || !compressionValid || !backupSelectionValid" data-testid="installation-preview" @click="previewBackup"><span v-if="state.operation === 'preview_backup' && state.busy" class="material-symbols-rounded !text-base animate-spin" aria-hidden="true">sync</span>{{ state.operation === 'preview_backup' && state.busy ? 'Previewing backup…' : 'Preview backup' }}</button>
        <button v-if="directConsent" type="button" class="backup-button backup-secondary" :disabled="blocked || !backupDestinationSupported || !destination || !compressionValid || !backupSelectionValid" data-testid="installation-direct-option" @click="openDirect">Back up without preview</button>
        <template v-if="directReview && directConsent">
          <p class="backup-notice" data-testid="installation-direct-scope"><strong>{{ selectedScopeLabel }}</strong><span v-if="backupScope === 'services'" class="block mt-1 text-xs">This protects only the chosen service bundle, including supported managed databases. DUMB accounts and unrelated apps are excluded. Apps depending on the selected services may still need to pause.</span></p>
          <InstallationBackupDirect :consent="directConsent" v-model:confirmation="directConfirmation" v-model:acknowledgements="directAcknowledgements" :disabled="state.busy || active || state.startUncertain" :service-backup="backupScope === 'services'" />
          <button type="button" class="backup-button backup-primary" :disabled="!canStartDirect" data-testid="installation-direct-start" @click="startDirect">Start backup without preview</button>
        </template>
        <InstallationBackupProgress v-if="showPreviewProgress" :state="state" :now="now" @refresh="controller.pollPreview" @cancel="controller.cancelPreview" />
        <InstallationBackupReview v-if="state.backupPreview" :preview="state.backupPreview" v-model:confirmation="backupConfirmation" v-model:acknowledgements="backupAcknowledgements" :disabled="state.busy || active" />
        <button v-if="state.backupPreview" type="button" class="backup-button backup-primary" :disabled="!canStart('backup')" data-testid="installation-start" @click="controller.start('backup', backupConfirmation, backupAcknowledgements)"><span v-if="state.operation === 'start_backup'" class="material-symbols-rounded !text-base animate-spin" aria-hidden="true">sync</span>{{ state.operation === 'start_backup' ? (state.capabilities?.installation_backup_direct_start === true ? 'Starting backup…' : 'Rechecking backup…') : 'Start reviewed backup' }}</button>
        <p v-if="state.operation === 'start_backup' || state.startUncertain || state.status?.preparation" role="status" class="backup-notice" data-testid="installation-admission-progress"><span class="material-symbols-rounded !text-base animate-spin mr-2" aria-hidden="true">sync</span><template v-if="state.startUncertain">Backup admission has not been confirmed. Elapsed {{ admissionElapsed }}. Monitoring status; no start request will be resubmitted automatically. Keep the container running and do not start another operation.</template><template v-else-if="state.capabilities?.installation_backup_direct_start === true">Waiting for backup job admission… Elapsed {{ admissionElapsed }}. DUMB will stop applications before its single backup inventory and space check; no live-tree capacity scan is required.</template><template v-else>Rechecking backup coverage and space before stopping services… Elapsed {{ admissionElapsed }}. <template v-if="state.status?.preparation">DUMB confirms the capacity check is still running: no archive is being written and services are not stopped by this check.</template><template v-else>The request may advance while its response is pending; wait for DUMB to confirm the current job.</template></template> Backup cancellation becomes available after DUMB accepts a backup job; do not submit another operation.</p>
      </section>

      <section v-if="tab === 'restore'" class="backup-card space-y-4">
        <div><h3 class="backup-heading">Restore a backup</h3><p class="backup-muted mt-1 text-sm">Choose an archive, then preview exactly what it will replace. A service backup restores its saved service bundle; a whole-installation archive restores the installation.</p></div>
        <div class="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <label class="flex items-center gap-2"><input v-model="restoreMode" value="catalog" type="radio" :disabled="state.busy || active"> Registered archive</label>
          <label class="flex items-center gap-2"><input v-model="restoreMode" value="file" type="radio" :disabled="state.busy || active" data-testid="installation-restore-file-mode"> Existing container file</label>
        </div>
        <div v-if="restoreMode === 'catalog'" class="space-y-2">
          <label class="backup-label">Verified archive<select v-model="reference" :disabled="state.busy || active" class="backup-input mt-1" data-testid="installation-archive"><option value="">Choose an archive from the selected destination</option><option v-for="item in state.artifacts" :key="item.reference" :value="item.reference" :disabled="item.verified !== true">{{ backupScopeLabel(item) }} · {{ item.artifact_id }} · {{ backupArchiveFormat(item) }} · {{ backupTime(item.created_at) }} · {{ bytes(item.size_bytes) }}{{ item.verified === true ? '' : ' · not verified' }}</option></select></label>
          <p v-if="selectedArchive" class="backup-notice text-sm" data-testid="installation-restore-scope"><strong>{{ backupScopeLabel(selectedArchive) }}</strong><span v-if="selectedArchive.service_scope?.kind === 'services'" class="block mt-1 text-xs">Restores exactly these saved service instances together. Other apps and DUMB accounts are preserved.</span><span v-else class="block mt-1 text-xs">This archive replaces the installation, including DUMB settings and accounts. Individual services cannot be extracted through this restore flow.</span></p>
          <p v-if="state.catalogError" role="alert" class="backup-notice backup-error">{{ state.catalogError }}</p>
          <p v-else-if="!destination" class="backup-muted text-xs">Choose a destination above to list its archives, or use an existing container file.</p>
          <p v-else-if="!state.artifacts.length" class="backup-muted text-xs">No backup archives were confirmed at this destination.</p>
        </div>
        <label v-else class="backup-label">Existing archive path inside this container<input v-model="archivePath" :disabled="state.busy || active" class="backup-input mt-1" placeholder="/mnt/backups/installation.tar" autocomplete="off" data-testid="installation-archive-path"></label>
        <label v-if="restoreMode === 'file' && sharedPermissionsSupported" class="backup-consent">
          <input v-model="allowSharedPermissions" type="checkbox" :disabled="state.busy || active" class="mt-1 shrink-0" data-testid="installation-restore-shared-permissions">
          <span><strong class="block font-medium">Allow shared archive permissions</strong><span class="backup-muted mt-1 block text-xs leading-relaxed">I trust this storage’s access controls and everyone with access to backups containing credentials and private keys. DUMB does not make this storage private.</span></span>
        </label>
        <p v-if="compressionSupported" class="backup-muted text-xs">Restore detects uncompressed tar and Zstandard archives automatically. No archive-format setting is needed for restore.</p>
        <button type="button" class="backup-button backup-primary" :disabled="blocked || !restoreInputValid" data-testid="installation-restore-preview" @click="controller.preview('restore', restoreInput)">Preview restore</button>
        <InstallationBackupReview v-if="state.restorePreview" :preview="state.restorePreview" v-model:confirmation="restoreConfirmation" v-model:acknowledgements="restoreAcknowledgements" :disabled="state.busy || active" />
        <button v-if="state.restorePreview" type="button" class="backup-button backup-danger" :disabled="!canStart('restore')" data-testid="installation-restore-start" @click="controller.start('restore', restoreConfirmation, restoreAcknowledgements)">Start reviewed restore</button>
      </section>

      <section v-if="tab === 'schedule'" class="backup-card space-y-4">
        <div><h3 class="backup-heading">Scheduled backups</h3><p class="backup-muted mt-1 text-sm">Choose a destination above and what to protect below, then save to opt in. Retention affects only this installation-backup schedule; manual archives and other backup types stay protected.</p></div>
        <InstallationBackupScope v-if="servicesSupported" v-model:scope="schedule.scope" v-model:service-ids="schedule.service_ids" :services="state.services" :loading="state.servicesLoading" :error="state.servicesError" :disabled="blocked" test-id="installation-schedule-scope" @refresh="controller.services" />
        <p class="backup-notice backup-warning" role="note" data-testid="installation-schedule-downtime-warning"><strong>Every scheduled backup stops managed applications.</strong> <template v-if="schedule.scope === 'services' && servicesSupported">Selected services and their affected dependent apps pause until backup verification and service resumption finish.</template><template v-else>Media playback, scans and imports remain unavailable until the complete backup and verification finish and services resume.</template> This can take hours on a large installation or slow storage. Choose an interval that allows the operation to finish and plan for this recurring downtime. Use direct frontend/API access because proxies and tunnels can stop too.</p>
        <label class="flex items-center gap-3 rounded-lg border border-slate-600 p-3 text-sm font-medium"><input v-model="schedule.enabled" type="checkbox" :disabled="blocked" data-testid="installation-schedule-enabled"> Enable scheduled backups</label>
        <p class="backup-muted text-xs">Enabling this schedule authorizes recurring application downtime and archives containing private keys. Review coverage and arrange separate external backups.</p>
        <div class="grid gap-4 sm:grid-cols-2">
          <label class="backup-label">Interval in hours<input v-model.number="schedule.interval_hours" type="number" min="1" max="8760" class="backup-input mt-1" :disabled="blocked" data-testid="installation-schedule-hours"></label>
          <label class="backup-label">Scheduled backups to retain<input v-model.number="schedule.keep_last" type="number" min="1" max="100" class="backup-input mt-1" :disabled="blocked" data-testid="installation-schedule-retention"></label>
        </div>
        <InstallationBackupCompression v-model="schedule.compression" :capabilities="state.capabilities" :disabled="blocked" test-id="installation-schedule-compression" />
        <div class="flex flex-wrap gap-2"><button type="button" class="backup-button backup-primary" :disabled="blocked || !scheduleValid || (schedule.enabled && !backupDestinationSupported)" data-testid="installation-schedule-save" @click="saveSchedule">Save backup schedule</button><button type="button" class="backup-button backup-secondary" :disabled="blocked || !state.status?.schedule" @click="schedule = savedSchedule(state.status.schedule)">Reload saved schedule</button></div>
        <p v-if="scheduleSaved" role="status" class="backup-notice">Backup schedule saved.</p>
        <section v-if="state.status?.schedule_runtime" class="backup-divider space-y-2 text-sm" data-testid="installation-schedule-runtime">
          <h3 class="font-medium">Schedule execution: {{ text(state.status.schedule_runtime.status) }}</h3>
          <div class="backup-muted grid gap-2 text-xs sm:grid-cols-3"><p>Last attempt: {{ backupTime(state.status.schedule_runtime.last_attempt_at) }}</p><p>Last verified scheduled backup: {{ backupTime(state.status.schedule_runtime.last_success_at) }}</p><p>Next due: {{ backupTime(state.status.schedule_runtime.next_due_at) }}</p></div>
          <p v-if="state.status.schedule_runtime.blocker" role="alert" class="backup-notice backup-warning">{{ text(state.status.schedule_runtime.blocker) }}</p>
          <p v-if="state.status.schedule_runtime.error" role="alert" class="backup-notice backup-error">{{ text(state.status.schedule_runtime.error) }}</p>
          <p v-if="state.status.schedule_runtime.job_id" class="flex flex-wrap items-center gap-2">Scheduled job: <code>{{ text(state.status.schedule_runtime.job_id) }}</code><button type="button" class="backup-button backup-secondary" :disabled="state.busy" @click="controller.loadJob(state.status.schedule_runtime.job_id); tab = 'jobs'">View scheduled job</button></p>
          <p class="backup-muted text-xs">DUMB reports execution and retry times. Refreshing does not run a backup; manual backups do not advance schedule success.</p>
        </section>
        <p v-else class="backup-notice">Schedule execution status is not confirmed. A saved schedule alone does not prove that a backup succeeded.</p>
      </section>

      <section v-if="state.job || tab === 'jobs'" class="backup-card space-y-3" data-testid="installation-job">
        <h3 class="backup-heading">{{ state.job ? (state.job.job_type === 'installation_backup' ? 'Backup status and recovery' : 'Restore status and recovery') : 'No backup or restore job recorded' }}</h3>
        <template v-if="state.job">
          <div class="flex flex-wrap items-center gap-2"><span class="backup-badge">{{ jobDisplay.statusLabel }}</span><span class="text-sm">{{ state.job.service_scope?.kind === 'services' ? (state.job.job_type === 'installation_restore' ? 'Service restore' : 'Service backup') : state.job.job_type === 'installation_restore' ? 'Installation restore' : 'Installation backup' }}</span></div>
          <p class="backup-muted text-sm" data-testid="installation-job-scope">{{ backupScopeLabel(state.job) }}</p>
          <code class="backup-muted block break-all text-xs">{{ state.job.job_id }}</code>
          <p class="text-sm">{{ jobDisplay.stageLabel }} {{ jobDisplay.message }}</p>
          <InstallationVerifiedArchive v-if="jobDisplay.archive" :archive="jobDisplay.archive" />
          <p v-else-if="jobDisplay.publicationUncertain" role="alert" class="backup-notice backup-warning" data-testid="installation-archive-publication-uncertain">Archive publication could not be confirmed. Check the installation archive catalog; no verified archive receipt is available for this job.</p>
          <p class="backup-muted text-xs">Last update: {{ backupTime(state.job.updated_at) }}</p>
          <section v-if="jobCapacity" class="backup-divider space-y-3" data-testid="installation-job-capacity">
            <div class="flex flex-wrap items-center justify-between gap-2"><h4 class="font-medium">Backup disk capacity</h4><span class="backup-badge">{{ jobCapacity.status === 'sufficient' ? 'Enough estimated space' : jobCapacity.status === 'insufficient' ? 'Insufficient space' : 'Unavailable' }}</span></div>
            <p v-if="state.job.capacity?.from_census === true" class="backup-muted text-xs">Estimated from the inventory taken after managed applications stopped. Space is not reserved.</p>
            <p v-if="jobCapacity.source" class="backup-muted text-xs">{{ jobCapacity.source.entries.toLocaleString() }} entries · {{ bytes(jobCapacity.source.logical_bytes) }} logical size · {{ jobCapacity.source.root_count }} unique roots.</p>
            <div v-for="(row, index) in jobCapacity.filesystems" :key="index" class="backup-notice space-y-2" :class="{ 'backup-error': row.status === 'insufficient' }">
              <p class="text-sm font-medium">{{ row.label }}<span v-if="row.roles.length" class="backup-muted"> · {{ row.roles.join(' · ') }}</span></p>
              <dl class="grid grid-cols-3 gap-2 text-xs"><div><dt class="backup-muted">Required, including margin</dt><dd>{{ bytes(row.required_bytes) }}</dd></div><div><dt class="backup-muted">Available</dt><dd>{{ bytes(row.free_bytes) }}</dd></div><div><dt class="backup-muted">Additional space needed</dt><dd>{{ bytes(row.shortfall_bytes) }}</dd></div></dl>
            </div>
            <p v-if="jobCapacity.status === 'insufficient'" class="backup-notice backup-warning" role="alert">Free the reported additional space or choose a destination with more space before starting another backup. Check application resumption and any recovery requirements above before retrying.</p>
            <p v-else-if="jobCapacity.status === 'unavailable'" class="backup-muted text-xs">DUMB did not confirm a complete capacity estimate. Review the job error; missing values are not treated as zero.</p>
          </section>
          <InstallationBackupJobProgress v-if="jobProgress" :progress="jobProgress" :active="jobActive" data-testid="installation-job-progress" />
          <div v-if="cancellationSupported && state.job.job_type === 'installation_backup' && jobActive" class="backup-notice space-y-2" data-testid="installation-job-cancellation">
            <p v-if="state.job.can_cancel === true && !state.job.cancel_requested" class="text-sm">Cancel safely to stop this backup, discard its unpublished partial archive and resume the retained applications. This does not restore an archive. Cancellation waits for active filesystem work and cleanup; services remain unavailable until resumption finishes.</p>
            <button type="button" class="backup-button backup-secondary" :disabled="!canCancel" data-testid="installation-cancel" @click="controller.cancel">{{ state.job.cancel_requested || state.cancelPending ? 'Cancelling backup…' : state.job.can_cancel === true ? 'Cancel backup safely' : 'Cancellation unavailable' }}</button>
            <p v-if="state.job.can_cancel !== true && !state.job.cancel_requested && !state.cancelPending" class="text-sm" data-testid="installation-cancel-unavailable">Cancellation is unavailable during this phase. Keep DUMB running while publication or service resumption finishes.</p>
            <p v-if="state.job.cancel_requested" role="status" data-testid="installation-cancel-pending">Cancellation requested. Keep DUMB and the host running while backup cleanup and service resumption finish.</p>
            <p v-else-if="state.cancelUncertain" role="alert">Cancellation is not confirmed. The backup may still be running; status polling will reconcile this job.</p>
          </div>
          <section v-if="jobDisplay.historicalErrors && state.job.errors?.length" class="backup-divider space-y-2" :aria-label="jobDisplay.archive ? 'Previous service recovery issue' : 'Previous backup error'" data-testid="installation-backup-error-history">
            <h4 class="font-medium">{{ jobDisplay.archive ? 'Previous service recovery issue' : 'Backup attempt failed' }}</h4>
            <p class="backup-muted text-xs">{{ jobDisplay.archive ? 'Previous service recovery details are retained for reference. The verified archive receipt is shown above.' : 'Previous backup error, retained for reference. Recovery status is shown above.' }}</p>
            <ul class="backup-muted space-y-2 text-xs"><li v-for="(error, index) in state.job.errors" :key="index" class="break-all">{{ text(error) }}</li></ul>
          </section>
          <template v-else><p v-for="(error, index) in state.job.errors || []" :key="index" role="alert" class="backup-notice backup-error">{{ text(error) }}</p></template>
          <p v-if="state.job.result?.reference" class="backup-muted break-all text-xs">Archive reference: {{ text(state.job.result.reference) }}</p>
          <div v-if="installationRollbackAvailable(state.job) && !active && !state.busy && !state.startUncertain" class="backup-notice backup-warning space-y-3">
            <p v-if="state.job.service_restore_committed === true" data-testid="installation-service-restore-recovery">The restored service data stays in place. Finish cleanup and resume only the affected applications using the confirmation below. This action does not replace the restored data with the previous state.</p>
            <p v-else-if="jobDisplay.archive">Finish service recovery for this backup. The verified archive stays saved. This action does not restore, recreate or delete the archive; DUMB may require a restart before applications resume.</p>
            <p v-else-if="state.job.job_type === 'installation_backup'">Your existing application data remains in place. This action finishes the failed or interrupted backup session and its retained recovery state; it does not restore an archive or install services. DUMB may require a container restart before applications resume. Review the error before confirming.</p>
            <p v-else>Review the job error and retained recovery state before rollback. This page never requests rollback automatically.</p>
            <label class="backup-label">Type exactly: <code class="break-all">{{ text(state.job.rollback_confirmation_text) }}</code><input v-model="rollbackConfirmation" :disabled="state.busy || active" class="backup-input mt-1" autocomplete="off" data-testid="installation-rollback-confirmation"></label>
            <button type="button" class="backup-button backup-secondary" :disabled="!installationRollbackReady(state, rollbackConfirmation)" data-testid="installation-rollback" @click="rollback">{{ state.job.service_restore_committed === true ? 'Finish service restore' : state.job.job_type === 'installation_backup' ? 'Finish backup recovery' : 'Request reviewed rollback' }}</button>
          </div>
        </template>
      </section>

      <section v-if="tab === 'jobs'" class="backup-card space-y-4">
        <label class="backup-label">Look up a retained job ID<span class="mt-1 flex flex-wrap gap-2"><input v-model="lookupJobId" class="backup-input flex-1" autocomplete="off" data-testid="installation-job-id"><button type="button" class="backup-button backup-secondary" :disabled="state.busy || !/^[A-Za-z0-9_-]{1,160}$/.test(lookupJobId)" @click="controller.loadJob(lookupJobId)">Load job</button></span></label>
        <div class="backup-divider flex flex-wrap items-center justify-between gap-2"><h3 class="font-medium">Backup archive catalog</h3><button type="button" class="backup-button backup-secondary" :disabled="state.busy || !destination" @click="controller.catalog(destination)">Refresh archives</button></div>
        <p v-if="state.catalogError" role="alert" class="backup-notice backup-error">{{ state.catalogError }}</p>
        <p v-else-if="!destination" class="backup-muted text-sm">Select a destination above to list its archives. DUMB does not scan other destinations implicitly.</p>
        <p v-else-if="!state.artifacts.length" class="backup-muted text-sm">No backup archives were confirmed at this destination.</p>
        <div v-for="item in state.artifacts" :key="item.reference" class="backup-archive"><div class="flex flex-wrap items-center justify-between gap-2"><p class="font-medium">{{ backupScopeLabel(item) }}</p><span class="backup-badge">{{ item.verified === true ? 'Verified' : 'Unverified' }}</span></div><p class="backup-muted mt-1 text-xs">{{ item.artifact_id }} · {{ backupTime(item.created_at) }} · {{ bytes(item.size_bytes) }}</p><p class="backup-muted mt-1 text-xs">Format: {{ backupArchiveFormat(item) }}</p><code class="backup-muted mt-2 block break-all text-xs">{{ text(item.reference) }}</code></div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.backup-panel { @apply min-w-0 space-y-5; color: var(--app-text); }
.backup-card { @apply min-w-0 rounded-xl border p-4 sm:p-5; background: var(--app-surface); border-color: var(--app-border-soft); }
.backup-heading { @apply text-base font-semibold; }
.backup-muted { color: var(--app-text-muted); }
.backup-label { @apply block text-sm font-medium; }
.backup-input { @apply block w-full min-w-0 rounded-lg border px-3 py-2 text-sm outline-none transition focus:ring-2 focus:ring-blue-500/40 disabled:opacity-50; background: var(--app-panel-deep); border-color: var(--app-border); color: var(--app-text); }
.backup-button { @apply inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40; }
.backup-primary { background: var(--app-accent); color: var(--app-accent-contrast); }
.backup-primary:not(:disabled):hover { background: var(--app-accent-hover); }
.backup-secondary { @apply border; border-color: var(--app-border); }
.backup-secondary:not(:disabled):hover { background: var(--app-bg-soft); }
.backup-danger { background: var(--app-danger); color: #fff; }
.backup-tabs { @apply grid grid-cols-2 gap-1 rounded-xl border p-1 sm:flex; background: var(--app-panel-deep); border-color: var(--app-border-soft); }
.backup-tabs button { @apply min-w-0 flex-1 rounded-lg px-3 py-2.5 text-sm font-medium transition; color: var(--app-text-muted); }
.backup-tabs button[aria-pressed='true'] { background: var(--app-accent); color: var(--app-accent-contrast); }
.backup-tabs button:not([aria-pressed='true']):hover { background: var(--app-surface); color: var(--app-text); }
.backup-notice { @apply rounded-lg border px-3 py-2.5 text-sm leading-relaxed; border-color: var(--app-border); }
.backup-warning, .backup-consent { border-color: var(--app-warning); }
.backup-error { border-color: var(--app-danger); }
.backup-consent { @apply flex items-start gap-3 rounded-lg border p-3 text-sm; }
.backup-divider { @apply border-t pt-4; border-color: var(--app-border-soft); }
.backup-badge { @apply inline-block rounded-full px-2.5 py-1 text-xs font-medium; background: var(--app-bg-soft); }
.backup-archive { @apply rounded-lg border p-3 text-sm; border-color: var(--app-border-soft); }
</style>
