<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import useService from '~/services/useService.js'
import {
  isActivePostgresMigrationJob,
  postgresMigrationStatusTone,
  postgresOrphanQuarantineSummary,
  resolveInfiniDyskPostgresRecovery,
  seerrMediaAddedDateNormalizationCount,
} from '~/helper/postgresMigration.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  processName: { type: String, required: true },
  serviceKey: { type: String, required: true },
  namespaceOrderingBlocked: { type: Boolean, default: false },
  namespaceOrderingReason: { type: String, default: '' }
})
const emit = defineEmits(['close', 'completed', 'job-status'])

const { processService } = useService()
const preflight = ref(null)
const isChaptarr = computed(() => props.serviceKey === 'chaptarr')
const isCleanuparr = computed(() => props.serviceKey === 'cleanuparr')
const cleanuparrPreflightCompatible = computed(() => !isCleanuparr.value || (
  preflight.value?.supports_events_migration === true
  && preflight.value?.supports_users_migration === true
  && preflight.value?.rehearsal_required === true
  && ['main', 'events', 'users'].every(key => typeof preflight.value?.sqlite?.[key]?.path === 'string' && preflight.value.sqlite[key].path.trim())
  && typeof preflight.value?.postgres?.main_database === 'string'
  && preflight.value.postgres.main_database.trim().length > 0
  && ['data', 'events', 'users'].every(schema => preflight.value?.postgres?.schemas?.includes(schema))
))
const chaptarrPreflightCompatible = computed(() => !isChaptarr.value || (
  preflight.value?.supports_cache_migration === true
  && preflight.value?.cache_migration_required === true
  && preflight.value?.rehearsal_required === true
  && typeof preflight.value?.sqlite?.staging?.path === 'string'
  && preflight.value.sqlite.staging.path.trim().length > 0
  && Array.isArray(preflight.value?.preserved_sqlite_stores)
  && preflight.value.preserved_sqlite_stores.includes(preflight.value.sqlite.staging.path)
  && ['main_database', 'log_database', 'cache_database'].every(key => (
    typeof preflight.value?.postgres?.[key] === 'string'
    && preflight.value.postgres[key].trim().length > 0
  ))
))
const showCacheStore = computed(() => isChaptarr.value || preflight.value?.supports_cache_migration === true)
const preservedSqliteStores = computed(() => (
  Array.isArray(preflight.value?.preserved_sqlite_stores)
    ? preflight.value.preserved_sqlite_stores.filter(path => typeof path === 'string' && path.trim())
    : []
))
const sqliteSourceSize = source => source?.exists === false ? 'not present'
  : typeof source?.display_size === 'string' && source.display_size.trim() ? source.display_size : 'unknown'
const job = ref(null)
const loading = ref(false)
const starting = ref(false)
const error = ref('')
const mode = ref('rehearsal')
const includeLogs = ref(false)
const acknowledgeUnsupported = ref(false)
const acknowledgeBackup = ref(false)
const acknowledgeTargetReset = ref(false)
const confirmation = ref('')
const rollbackConfirmation = ref('')
const rollbackLoading = ref(false)
let pollTimer = null

const isActive = computed(() => isActivePostgresMigrationJob(job.value))
const namespaceOrderingBlocked = computed(() => (
  props.serviceKey === 'infinidysk' && props.namespaceOrderingBlocked
))
const startControlsDisabled = computed(() => isActive.value || namespaceOrderingBlocked.value)
const hasSuccessfulRehearsal = computed(() =>
  job.value?.status === 'completed' && job.value?.mode === 'rehearsal' && job.value?.result?.validated === true
)
const hasSuccessfulCutover = computed(() =>
  job.value?.status === 'completed' && job.value?.mode === 'cutover' && job.value?.result?.validated === true
)
const canStart = computed(() =>
  preflight.value?.ready === true &&
  chaptarrPreflightCompatible.value &&
  cleanuparrPreflightCompatible.value &&
  !isActive.value &&
  !namespaceOrderingBlocked.value &&
  acknowledgeUnsupported.value &&
  acknowledgeBackup.value &&
  acknowledgeTargetReset.value &&
  confirmation.value === preflight.value?.confirmation_text &&
  (mode.value !== 'cutover' || hasSuccessfulRehearsal.value)
)
const progressPercent = computed(() => Number(job.value?.progress?.percent || 0))
const jobStatusLabel = computed(() => {
  if (hasSuccessfulRehearsal.value) return 'rehearsal passed'
  if (job.value?.status === 'completed' && job.value?.mode === 'cutover') return 'cutover complete'
  return job.value?.status || 'unknown'
})
const checks = computed(() => Array.isArray(preflight.value?.checks) ? preflight.value.checks : [])
const events = computed(() => Array.isArray(job.value?.events) ? [...job.value.events].reverse() : [])
const normalizedMediaAddedDates = computed(() => (
  props.serviceKey === 'seerr' ? seerrMediaAddedDateNormalizationCount(job.value) : 0
))
const quarantinedOrphans = computed(() => postgresOrphanQuarantineSummary(job.value))
const rollbackText = computed(() => `ROLLBACK ${props.processName}`)
const isServarr = computed(() => ['sonarr', 'radarr', 'lidarr', 'prowlarr', 'whisparr'].includes(props.serviceKey))
const isInfiniDysk = computed(() => props.serviceKey === 'infinidysk')
const infinidyskRecovery = computed(() => (
  isInfiniDysk.value ? resolveInfiniDyskPostgresRecovery(job.value) : null
))
const jobMatchesPanel = (candidate) =>
  !candidate || (
    candidate.process_name === props.processName &&
    (!candidate.service_key || candidate.service_key === props.serviceKey)
  )

const errorText = (value) => value?.response?.data?.detail || value?.data?.detail || value?.message || 'Request failed.'
const formatTime = (value) => {
  if (!value) return ''
  return new Date(Number(value) * 1000).toLocaleString()
}
const statusClass = (status) => {
  const tone = postgresMigrationStatusTone(status)
  if (tone === 'success') return 'border-emerald-600/40 bg-emerald-900/25 text-emerald-200'
  if (tone === 'warning') return 'border-amber-600/40 bg-amber-900/25 text-amber-200'
  if (tone === 'danger') return 'border-rose-600/40 bg-rose-900/25 text-rose-200'
  return 'border-sky-600/40 bg-sky-900/25 text-sky-200'
}

const stopPolling = () => {
  if (pollTimer) window.clearTimeout(pollTimer)
  pollTimer = null
}

const requestClose = () => {
  if (
    isActive.value &&
    !window.confirm(
      `${props.processName} migration is still running. Closing this panel will not cancel it; the job will continue in the background and remain visible on the service page. Close the panel?`
    )
  ) return
  emit('close')
}

const pollJob = async () => {
  if (!job.value?.job_id) return
  try {
    const response = await processService.getPostgresMigrationStatus(job.value.job_id, props.processName)
    if (!jobMatchesPanel(response)) throw new Error('The migration job belongs to a different service.')
    job.value = response
    if (isActive.value && props.open) {
      pollTimer = window.setTimeout(pollJob, 2000)
    } else {
      stopPolling()
      if (job.value?.status === 'completed') emit('completed', job.value)
      await refreshPreflight(false)
    }
  } catch (value) {
    error.value = errorText(value)
    stopPolling()
  }
}

const loadLatestJob = async () => {
  try {
    const response = await processService.getLatestPostgresMigration(props.processName)
    const latest = response?.job || null
    job.value = jobMatchesPanel(latest) ? latest : null
    if (latest && !job.value) throw new Error('The latest migration job belongs to a different service.')
    if (isActive.value) {
      stopPolling()
      pollTimer = window.setTimeout(pollJob, 300)
    }
  } catch (value) {
    error.value = errorText(value)
  }
}

const refreshPreflight = async (showLoading = true) => {
  if (!props.processName) return
  if (showLoading) loading.value = true
  error.value = ''
  try {
    preflight.value = await processService.getPostgresMigrationPreflight(props.processName)
    if (!preflight.value?.supports_log_migration) includeLogs.value = false
  } catch (value) {
    error.value = errorText(value)
  } finally {
    loading.value = false
  }
}

const openPanel = async () => {
  stopPolling()
  loading.value = true
  error.value = ''
  try {
    await Promise.all([refreshPreflight(false), loadLatestJob()])
    if (hasSuccessfulRehearsal.value) mode.value = 'cutover'
  } finally {
    loading.value = false
  }
}

const startMigration = async () => {
  if (namespaceOrderingBlocked.value) {
    error.value = props.namespaceOrderingReason || 'Complete InfiniDysk namespace migration before starting PostgreSQL migration.'
    return
  }
  if (!canStart.value) return
  starting.value = true
  error.value = ''
  try {
    const queued = await processService.startPostgresMigration({
      process_name: props.processName,
      mode: mode.value,
      include_logs: isCleanuparr.value || includeLogs.value,
      confirmation: confirmation.value,
      acknowledge_unsupported: acknowledgeUnsupported.value,
      acknowledge_backup: acknowledgeBackup.value,
      acknowledge_target_reset: acknowledgeTargetReset.value,
      ...(isChaptarr.value && chaptarrPreflightCompatible.value ? { acknowledge_chaptarr_scope: true } : {}),
      ...(isCleanuparr.value && cleanuparrPreflightCompatible.value ? { acknowledge_cleanuparr_scope: true } : {})
    })
    job.value = { ...queued, status: 'queued', progress: { stage: 'queued', percent: 0, message: 'Migration queued.' } }
    confirmation.value = ''
    stopPolling()
    pollTimer = window.setTimeout(pollJob, 300)
  } catch (value) {
    error.value = errorText(value)
  } finally {
    starting.value = false
  }
}

const rollback = async () => {
  if (!job.value?.job_id || rollbackConfirmation.value !== rollbackText.value) return
  rollbackLoading.value = true
  error.value = ''
  try {
    job.value = await processService.rollbackPostgresMigration(job.value.job_id, rollbackConfirmation.value)
    rollbackConfirmation.value = ''
    emit('completed', job.value)
    await refreshPreflight(false)
  } catch (value) {
    error.value = errorText(value)
    await loadLatestJob()
  } finally {
    rollbackLoading.value = false
  }
}

watch(() => props.open, (open) => {
  if (open) openPanel()
  else stopPolling()
}, { immediate: true })
watch(() => props.processName, () => {
  preflight.value = null
  job.value = null
  if (props.open) openPanel()
})
watch(hasSuccessfulRehearsal, (passed) => {
  if (passed && !isActive.value) mode.value = 'cutover'
}, { immediate: true })
watch(job, (currentJob) => emit('job-status', currentJob))
onBeforeUnmount(stopPolling)
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-3"
    @click.self="requestClose"
  >
    <section class="relative flex max-h-[94vh] w-full max-w-[1100px] flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
      <header class="flex items-start justify-between gap-3 border-b border-slate-700 p-4">
        <div>
          <h2 class="text-lg font-semibold text-slate-100">SQLite → PostgreSQL migration</h2>
          <p class="text-sm text-slate-400">{{ processName }} · guided rehearsal, cutover, validation, and rollback</p>
        </div>
        <button class="material-symbols-rounded text-slate-300 hover:text-white" title="Close migration panel" @click="requestClose">close</button>
      </header>

      <div class="space-y-4 overflow-y-auto p-4 text-sm text-slate-300">
        <div class="rounded border border-amber-600/40 bg-amber-900/20 p-3 text-amber-100">
          {{ preflight?.migration_notice || (isChaptarr ? 'Chaptarr preserves cold recovery state. A failure before PostgreSQL launch may restore SQLite automatically; after a launch attempt, the service is held stopped for review and explicit guarded rollback.' : 'This workflow keeps the original SQLite data, validates every imported table, and automatically restores SQLite configuration when cutover fails.') }}
        </div>

        <div v-if="isChaptarr" class="rounded border border-sky-600/40 bg-sky-950/25 p-3 text-sky-100">
          <div class="font-semibold">Chaptarr database scope</div>
          <p class="mt-1 text-xs text-sky-200/90">
            All three PostgreSQL target databases must be absent, even if an existing database is empty. Chaptarr creates new owned targets; it does not reset or drop existing databases. Main and cache data move to separate PostgreSQL databases. Cache migration is required, not an optional discard; application log history is optional. Chaptarr still uses local SQLite <code>staging.db</code> after cutover. DUMB preserves its cold backup for guarded rollback because PostgreSQL startup can change staging cache state. Keep an independent backup of the complete native configuration directory and retain PostgreSQL backup coverage after cutover.
          </p>
        </div>

        <div v-if="isInfiniDysk" class="rounded border border-sky-600/40 bg-sky-950/25 p-3 text-sky-100">
          <div class="font-semibold">InfiniDysk database scope</div>
          <p class="mt-1 text-xs text-sky-200/90">
            InfiniDysk v1.2.0+ supports selecting PostgreSQL for a fresh install, but upstream does not provide an in-place SQLite migration. DUMB allows an official stable v1.2.0-or-newer runtime for migration only when the source SQLite database and the migration-only staged PostgreSQL database exactly match DUMB's supported schema contract; missing, extra, or changed schema objects fail preflight until DUMB is updated. After cutover, DUMB records the exact runtime commit and permits official releases, branches, or exact commits only when their resolved commit is that cutover commit or one of its descendants. It rehearses and validates the move before cutover. Rehearsal runs only InfiniDysk's migration maintenance command and leaves the production SQLite runtime unchanged; cutover requires that runtime to be running and healthy. Only the main <code>db.sqlite</code> store moves; <code>metrics.sqlite</code>, <code>warden.db</code>, and <code>usenet-migration.db</code> remain local SQLite files. After cutover, protect the main PostgreSQL database with a separate tested logical backup.
          </p>
          <p class="mt-2 text-xs font-medium text-amber-200">
            If this legacy installation still needs either InfiniDysk identity migration or the optional full namespace migration, complete that first. DUMB blocks namespace migration once PostgreSQL is selected so its preserved SQLite rollback remains discoverable and safe.
          </p>
        </div>

        <div v-if="isInfiniDysk" class="rounded border border-amber-500/60 bg-amber-950/35 p-3 text-amber-100">
          <div class="flex items-start gap-2">
            <span class="material-symbols-rounded text-amber-300">lock</span>
            <div>
              <div class="font-semibold">PostgreSQL sets a minimum InfiniDysk revision</div>
              <p class="mt-1 text-xs text-amber-200/90">
                Cutover records the exact currently installed commit<span v-if="preflight?.service_source_commit"> (<code>{{ preflight.service_source_commit.slice(0, 12) }}</code>)</span> as the permanent PostgreSQL compatibility floor. After cutover, DUMB will not install any release, branch head, or exact commit that predates or diverges from that commit. To run an older revision, first use the guarded migration rollback to restore SQLite; PostgreSQL writes made after cutover are not copied back.
              </p>
            </div>
          </div>
        </div>

        <div
          v-if="namespaceOrderingBlocked"
          class="rounded border border-amber-500/50 bg-amber-950/30 p-3 text-amber-100"
        >
          <div class="font-semibold">Complete InfiniDysk namespace migration first</div>
          <p class="mt-1 text-xs text-amber-200/90">
            {{ namespaceOrderingReason || 'DUMB must verify a completed InfiniDysk identity or namespace state before it can start PostgreSQL rehearsal or cutover.' }}
          </p>
        </div>

        <div v-if="error" class="rounded border border-rose-600/40 bg-rose-900/25 p-3 text-rose-200">{{ error }}</div>
        <div v-if="loading" class="flex items-center gap-2 text-slate-400">
          <span class="material-symbols-rounded animate-spin">progress_activity</span>
          Running preflight checks…
        </div>

        <template v-else-if="preflight">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div class="font-semibold text-slate-100">1. Preflight</div>
              <div class="text-xs text-slate-400">No configuration is changed during preflight.</div>
            </div>
            <button class="button-small border border-slate-50/20 hover:apply !px-2 !py-1" :disabled="startControlsDisabled" @click="refreshPreflight()">
              <span class="material-symbols-rounded !text-[16px]">refresh</span>
              Refresh
            </button>
          </div>

          <div v-if="isCleanuparr && !cleanuparrPreflightCompatible" role="alert" class="rounded border border-rose-600/40 bg-rose-900/25 p-3 text-rose-200">This backend has not confirmed all three Cleanuparr stores, the data/events/users schemas and a mandatory rehearsal. A partial database plan cannot start.</div>
          <div v-if="isChaptarr && !chaptarrPreflightCompatible" role="alert" class="rounded border border-rose-600/40 bg-rose-900/25 p-3 text-rose-200">
            This backend has not confirmed Chaptarr's required cache migration, rehearsal, all three PostgreSQL targets, and retained local staging path. Refresh preflight or update DUMB; a partial database plan cannot start.
          </div>

          <div class="grid gap-2 md:grid-cols-2">
            <div v-for="check in checks" :key="check.id" class="rounded border p-2" :class="statusClass(check.status)">
              <div class="flex items-center justify-between gap-2">
                <span class="font-medium">{{ check.id.replaceAll('_', ' ') }}</span>
                <span class="text-[10px] uppercase tracking-wide">{{ check.status }}</span>
              </div>
              <div class="mt-1 text-xs opacity-90">{{ check.message }}</div>
            </div>
          </div>

          <div class="grid gap-2 rounded border border-slate-700/70 bg-slate-950/30 p-3 md:grid-cols-2">
            <div>
              <div class="text-xs uppercase tracking-wide text-slate-500">SQLite source</div>
              <div>{{ isCleanuparr ? 'Data' : 'Main' }}: {{ preflight.sqlite?.main?.display_size || 'unknown' }}</div>
              <template v-if="isCleanuparr"><div>Events (required): {{ sqliteSourceSize(preflight.sqlite?.events) }}</div><div>Users and authentication (required): {{ sqliteSourceSize(preflight.sqlite?.users) }}</div></template>
              <div v-if="preflight.supports_log_migration">Logs: {{ preflight.sqlite?.log?.display_size || 'not present' }}</div>
              <div v-if="showCacheStore">Cache<span v-if="isChaptarr || preflight.cache_migration_required === true"> (required)</span>: {{ sqliteSourceSize(preflight.sqlite?.cache) }}</div>
              <div v-if="showCacheStore && preflight.sqlite?.cache?.path" class="break-all font-mono text-xs text-slate-500">{{ preflight.sqlite.cache.path }}</div>
            </div>
            <div>
              <div class="text-xs uppercase tracking-wide text-slate-500">PostgreSQL targets</div>
              <div class="font-mono text-xs"><span v-if="isChaptarr">Main: </span>{{ preflight.postgres?.main_database }}</div>
              <div v-if="isCleanuparr" class="text-xs">Required schemas: data, events, users. All stores move together into this one database.</div>
              <div v-if="isChaptarr || preflight.supports_log_migration" class="font-mono text-xs"><span v-if="isChaptarr">Logs: </span>{{ preflight.postgres?.log_database }}</div>
              <div v-if="showCacheStore" class="font-mono text-xs">Cache<span v-if="isChaptarr || preflight.cache_migration_required === true"> (required)</span>: {{ preflight.postgres?.cache_database || 'unknown' }}</div>
              <div v-if="isChaptarr && !includeLogs" class="mt-1 text-xs text-slate-500">The log target starts fresh unless log migration is selected.</div>
            </div>
          </div>

          <div v-if="isChaptarr && preservedSqliteStores.length" class="rounded border border-slate-700/70 bg-slate-950/30 p-3">
            <div class="font-semibold text-slate-100">Local SQLite retained after cutover</div>
            <div v-for="path in preservedSqliteStores" :key="path" class="mt-1 break-all font-mono text-xs">{{ path }}</div>
            <p class="mt-1 text-xs text-slate-400">These stores are not converted to PostgreSQL. Keep them with the native configuration and use the guarded rollback to restore their preserved cold state when required.</p>
          </div>

          <div v-if="hasSuccessfulRehearsal" class="flex flex-wrap items-start justify-between gap-3 rounded border border-emerald-500/50 bg-emerald-950/35 p-3 text-emerald-100">
            <div class="flex min-w-0 items-start gap-2">
              <span class="material-symbols-rounded text-emerald-300">check_circle</span>
              <div>
                <div class="font-semibold">Rehearsal passed — ready for PostgreSQL cutover</div>
                <p class="mt-1 text-xs text-emerald-200/90">
                  The snapshot imported and validated successfully, and {{ processName }} remains on SQLite. Cutover is selected below; review the safeguards, type the confirmation again, then click <strong>Start guarded cutover</strong>.
                  <span v-if="isChaptarr"> This rehearsal applies only to the same runtime, SQLite schemas, and all three PostgreSQL target names; changed inputs require a fresh rehearsal.</span>
                </p>
              </div>
            </div>
            <button v-if="mode !== 'cutover'" class="button-small border border-emerald-400/50 !px-3 !py-2" :disabled="startControlsDisabled" @click="mode = 'cutover'">
              Select cutover
            </button>
          </div>

          <div v-if="hasSuccessfulCutover" class="flex items-start gap-2 rounded border border-emerald-500/50 bg-emerald-950/35 p-3 text-emerald-100">
            <span class="material-symbols-rounded text-emerald-300">task_alt</span>
            <div>
              <div class="font-semibold">Migration completed successfully — PostgreSQL cutover is complete</div>
              <p class="mt-1 text-xs text-emerald-200/90">
                <template v-if="isInfiniDysk">
                  DUMB imported and validated the main SQLite snapshot, switched {{ processName }} to PostgreSQL, preserved the rollback backup, and recorded the cutover runtime as the minimum installable InfiniDysk commit. Verify the InfiniDysk UI, provider/queue/history state, WebDAV or rclone access, Arr categories and download client, plus sample playback and seeking. The auxiliary SQLite stores remain file-backed and still need normal backup coverage.
                </template>
                <template v-else-if="isCleanuparr">DUMB imported and validated the data, events and users stores into one PostgreSQL database. The original SQLite files and configuration backup are retained. Verify sign-in, connections, schedules, history and new writes before accepting the cutover.</template>
                <template v-else-if="isChaptarr">
                  DUMB imported and validated Chaptarr's main and required cache stores, switched their provider to PostgreSQL, and preserved the SQLite recovery backup. Log history moves only when selected; <code>staging.db</code> still uses local SQLite. Verify books, files, profiles, queue/conversion state, and the Audiobookshelf connection before accepting the cutover. Continue backing up both PostgreSQL and the remaining local state.
                </template>
                <template v-else>
                  DUMB imported and validated the SQLite snapshot, switched {{ processName }} to PostgreSQL, and preserved the SQLite rollback backup. Next, verify the service is healthy and confirm its data and integrations in the application UI.
                </template>
              </p>
            </div>
          </div>

          <div v-if="job" class="space-y-3 rounded border border-slate-700 bg-slate-950/25 p-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="font-semibold text-slate-100">Latest migration job</div>
                <div class="font-mono text-[11px] text-slate-500">{{ job.job_id }}</div>
                <div class="text-[11px] text-slate-500">{{ job.process_name }} · started {{ formatTime(job.created_at) }}</div>
              </div>
              <span class="rounded border px-2 py-1 text-xs" :class="statusClass(job.status)">{{ jobStatusLabel }}</span>
            </div>
            <div class="h-2 overflow-hidden rounded bg-slate-700">
              <div class="h-full bg-sky-500 transition-all" :style="{ width: `${progressPercent}%` }" />
            </div>
            <div v-if="job.progress" class="text-sm">
              <span class="font-medium text-slate-200">{{ job.progress.stage }}:</span> {{ job.progress.message }}
            </div>
            <div v-if="job.error?.message" class="rounded border border-rose-600/40 bg-rose-900/20 p-2 text-rose-200">{{ job.error.message }}</div>
            <div v-if="infinidyskRecovery" class="rounded border border-rose-500/50 bg-rose-950/30 p-3 text-rose-100">
              <div class="font-semibold">{{ infinidyskRecovery.title }}</div>
              <p class="mt-1 text-xs leading-5 text-rose-200/90">{{ infinidyskRecovery.message }}</p>
            </div>
            <div v-if="job.result?.key_row_counts" class="flex flex-wrap gap-2 text-xs">
              <span v-for="(count, table) in job.result.key_row_counts" :key="table" class="rounded border border-slate-600 px-2 py-1">
                {{ table }}: {{ Number(count).toLocaleString() }}
              </span>
            </div>
            <div v-if="normalizedMediaAddedDates" role="status" class="rounded border border-amber-600/40 bg-amber-900/20 p-2 text-amber-100">
              {{ normalizedMediaAddedDates.toLocaleString() }} unavailable media-added {{ normalizedMediaAddedDates === 1 ? 'date was' : 'dates were' }} imported as empty. SQLite source and backups were not changed.
            </div>
            <div v-if="quarantinedOrphans.count" role="status" data-testid="orphan-quarantine-summary" class="space-y-1 rounded border border-amber-600/40 bg-amber-900/20 p-2 text-amber-100">
              <p>{{ quarantinedOrphans.count.toLocaleString() }} {{ quarantinedOrphans.count === 1 ? 'row with a broken relationship was' : 'rows with broken relationships were' }} excluded only from the imported copy. Original SQLite data and complete backups are retained for recovery. DUMB handled this automatically; no manual source repair was needed.</p>
              <ul class="list-inside list-disc text-xs">
                <li v-for="item in quarantinedOrphans.tables" :key="item.table">{{ item.table }}: {{ item.count.toLocaleString() }}</li>
              </ul>
            </div>
            <details v-if="events.length" class="rounded border border-slate-700/70 p-2">
              <summary class="cursor-pointer text-xs text-slate-300">Detailed progress ({{ events.length }} events)</summary>
              <div class="mt-2 max-h-52 space-y-1 overflow-y-auto font-mono text-[11px] text-slate-400">
                <div v-for="(event, index) in events" :key="`${event.at}-${index}`">
                  {{ formatTime(event.at) }} · {{ event.percent }}% · {{ event.message }}
                </div>
              </div>
            </details>
          </div>

          <div class="space-y-3 rounded border border-slate-700 p-3">
            <div>
              <div class="font-semibold text-slate-100">2. Choose the operation</div>
              <p class="text-xs text-slate-400">Run a rehearsal first. It imports a consistent snapshot into temporary PostgreSQL databases and returns the service to SQLite.</p>
            </div>
            <label class="flex items-start gap-2 rounded border border-slate-700 p-2" :class="mode === 'rehearsal' ? 'bg-sky-900/20' : ''">
              <input v-model="mode" type="radio" value="rehearsal" class="mt-1 accent-sky-400" :disabled="startControlsDisabled" />
              <span><strong class="text-slate-100">Rehearsal</strong><span class="block text-xs text-slate-400">Snapshot, schema bootstrap, temporary import, full count validation, cleanup. No cutover.</span></span>
            </label>
            <label class="flex items-start gap-2 rounded border border-slate-700 p-2" :class="mode === 'cutover' ? 'bg-amber-900/20' : ''">
              <input v-model="mode" type="radio" value="cutover" class="mt-1 accent-amber-400" :disabled="startControlsDisabled || !hasSuccessfulRehearsal" />
              <span><strong class="text-slate-100">Cut over to PostgreSQL</strong><span class="block text-xs text-slate-400">Stops the service, takes a cold backup, imports and validates, then switches the backend. Available after a successful rehearsal.</span></span>
            </label>
            <p v-if="isCleanuparr" class="text-xs text-sky-200">The data, events and users stores are included in every rehearsal and cutover. No store is discarded.</p>
            <p v-if="isChaptarr" class="text-xs text-sky-200">The cache store is included in every rehearsal and cutover. There is no cache-discard option.</p>
            <label v-if="preflight.supports_log_migration && !isCleanuparr" class="flex items-start gap-2">
              <input v-model="includeLogs" type="checkbox" class="mt-1 accent-sky-400" :disabled="startControlsDisabled" />
              <span>Migrate the service log database too <span class="block text-xs text-slate-500">Usually unnecessary; leaving this off starts fresh PostgreSQL application logs and shortens downtime.</span></span>
            </label>
          </div>

          <div class="space-y-2 rounded border border-amber-600/30 bg-amber-950/15 p-3">
            <div class="font-semibold text-slate-100">3. Confirm safeguards</div>
            <label class="flex items-start gap-2"><input v-model="acknowledgeUnsupported" type="checkbox" class="mt-1 accent-amber-400" :disabled="startControlsDisabled" /><span>{{ isServarr ? 'I understand Servarr does not support assistance for this migration.' : isInfiniDysk ? 'I understand this DUMB-managed migration requires downtime and validation, and that the installed cutover commit becomes the minimum InfiniDysk revision I can use with PostgreSQL.' : 'I understand this migration requires downtime and application-level validation.' }}</span></label>
            <label class="flex items-start gap-2"><input v-model="acknowledgeBackup" type="checkbox" class="mt-1 accent-amber-400" :disabled="startControlsDisabled" /><span>I understand DUMB will preserve SQLite and configuration backups under <code>{{ preflight.backup_root || '/config/arr-postgres-migration' }}</code><template v-if="isInfiniDysk">, and that I still need a verified independent backup of the InfiniDysk configuration directory</template><template v-else-if="isCleanuparr">, including all three SQLite stores, and that I still need a verified independent backup of Cleanuparr's complete configuration directory</template><template v-else-if="isChaptarr">, including the cold local SQLite staging store, and that I still need a verified independent backup of Chaptarr's complete native configuration directory</template>.</span></label>
            <label class="flex items-start gap-2"><input v-model="acknowledgeTargetReset" type="checkbox" class="mt-1 accent-amber-400" :disabled="startControlsDisabled" /><span>{{ isCleanuparr ? 'I authorize DUMB to create the named PostgreSQL database with data, events and users schemas; an existing target will not be reset or dropped.' : isChaptarr ? 'I authorize DUMB to create the three named PostgreSQL target databases; existing databases will not be reset or dropped.' : 'I authorize DUMB to reset the named PostgreSQL target databases during import.' }}</span></label>
            <label class="block text-xs text-slate-400">
              Type <code class="text-amber-200">{{ preflight.confirmation_text }}</code>
              <input v-model="confirmation" class="mt-1 w-full rounded border border-slate-600 bg-slate-950 px-3 py-2 font-mono text-slate-100" :disabled="startControlsDisabled" autocomplete="off" />
            </label>
            <button class="button-small border border-amber-500/50 hover:restart !px-3 !py-2" :disabled="!canStart || starting" @click="startMigration">
              <span class="material-symbols-rounded !text-[18px]">database</span>
              <span>{{ starting ? 'Starting…' : mode === 'rehearsal' ? 'Run rehearsal' : 'Start guarded cutover' }}</span>
            </button>
            <div v-if="mode === 'cutover' && !hasSuccessfulRehearsal" class="text-xs text-amber-300">Complete a rehearsal in this panel before cutover is enabled.</div>
          </div>

          <div v-if="job?.rollback_available && job?.mode === 'cutover' && !isActive" class="space-y-2 rounded border border-rose-600/40 bg-rose-950/20 p-3">
            <div class="font-semibold text-rose-100">Rollback to preserved SQLite</div>
            <p class="text-xs text-rose-200">
              <template v-if="isInfiniDysk">Rollback restores the preserved main SQLite configuration; the auxiliary SQLite stores never moved. Changes made in PostgreSQL after cutover are not copied back into SQLite.</template>
              <template v-else-if="isCleanuparr">Rollback restores the preserved SQLite/configuration state for all three stores. Changes made in PostgreSQL after cutover are not merged back. Download removals, searches and other external application actions are not undone.</template>
              <template v-else-if="isChaptarr">Rollback restores the preserved cold SQLite/configuration state. PostgreSQL writes and local queue/staging writes made since the launch attempt are not merged back; restoring cold local state discards those later changes. Media imports, renames, tags, and other file operations are not undone. Review the retained PostgreSQL copies and local state before confirming.</template>
              <template v-else>Rollback restores the pre-cutover SQLite configuration. Changes made after cutover are not copied back into SQLite.</template>
            </p>
            <label class="block text-xs text-slate-400">
              Type <code class="text-rose-200">{{ rollbackText }}</code>
              <input v-model="rollbackConfirmation" class="mt-1 w-full rounded border border-rose-700/60 bg-slate-950 px-3 py-2 font-mono text-slate-100" autocomplete="off" />
            </label>
            <button class="button-small border border-rose-500/50 hover:stop !px-3 !py-2" :disabled="rollbackConfirmation !== rollbackText || rollbackLoading" @click="rollback">
              Restore SQLite
            </button>
          </div>
        </template>
      </div>
    </section>
  </div>
</template>
