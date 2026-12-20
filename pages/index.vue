<script setup>
import { nextTick } from 'vue'
import SetupStatusPanel from '~/components/SetupStatusPanel.vue'
import StartupReadinessAction from '~/components/StartupReadinessAction.vue'
import { useConfigStore } from '~/stores/config.js'
import { useUiStore } from '~/stores/ui.js'
import { useStatusStore } from '~/stores/status.js'
import { useGeekMetricsStore } from '~/stores/geekMetrics.js'
import { useAuthStore } from '~/stores/auth.js'
import { authRepository } from '~/services/auth.js'
import MediaProtectionDecisionModal from '~/components/MediaProtectionDecisionModal.vue'
import { useLocalStorage } from '@vueuse/core'
import {
  mergeServiceOrder,
  moveServiceInOrder,
  orderServicesByPreference,
  saveServiceOrderWithRollback,
} from '~/helper/serviceOrder.js'
import { dashboardInventoryViewState, summarizeDashboardServices } from '~/helper/dashboardStatus.js'
import {
  dashboardInstallableNames,
  dashboardProcessSourceIdentity,
  dashboardProtectionSummary,
  dashboardUpdateCanInstall,
  dashboardUpdateIdentity,
  dashboardUpdateStatus,
  formatDashboardUpdateTiming,
  formatDashboardUpdateStatus,
  installCacheLimitGibFromStatus,
  isDumbFrontendProcess,
  isUpdateTransportInterruption,
  mergeDashboardUpdateResult,
  normalizeInstallCacheLimitGib,
  orderDashboardInstallNames,
  reconcileDashboardUpdateRows,
  runProtectedDashboardUpdate,
  validateDashboardProtection,
  waitForFrontendUpdateResult,
} from '~/helper/dashboardUpdates.js'
import useService from '~/services/useService.js'
import { localServiceUiLaunchUrl, serviceUiMetadataSupported } from '~/helper/serviceUiLaunch.js'

const processesStore = useProcessesStore()
const configStore = useConfigStore()
const uiStore = useUiStore()
const statusStore = useStatusStore()
const geekMetricsStore = useGeekMetricsStore()
const authStore = useAuthStore()
const authService = authRepository()
const { processService, configService } = useService()
const toast = useToast()
const route = useRoute()
const splitViewEnabled = useState('appSplitViewEnabled', () => false)
const splitPanePath = useState('appSplitPanePath', () => '/')
const touchReorderUnlocked = useLocalStorage('dashboard.touchReorderUnlocked', false)
const dashboardTitleRef = ref(null)

const draggedServiceName = ref('')
const touchDraggingServiceName = ref('')
const isReordering = ref(false)
const reorderDirty = ref(false)
const persistInFlight = ref(false)
const backendCapabilities = ref(null)
const serviceUiMetadata = ref(null)
// Keep an in-flight dashboard operation outside the modal/page instance. Closing
// the panel (or briefly navigating away) must not orphan its progress UI while
// the existing API request continues in the background.
const dashboardUpdateRows = useState('dashboardUpdateRows', () => [])
const selectedUpdateNames = useState('dashboardSelectedUpdateNames', () => [])
const updatesPanelOpen = ref(false)
const updateInventoryLoading = ref(false)
const checkingAllUpdates = useState('dashboardCheckingAllUpdates', () => false)
const installingUpdates = useState('dashboardInstallingUpdates', () => false)
const updateProgress = useState('dashboardUpdateProgress', () => '')
const dashboardUpdateRunToken = useState('dashboardUpdateRunToken', () => 0)
const mediaProtectionDecision = ref(null)
const mediaProtectionDialog = ref(null)
let resolveProtectionDecision = null
let protectionReturnFocus = null
let dashboardPageActive = true
const installCacheStatus = ref(null)
const installCacheLoading = ref(false)
const installCacheAction = ref('')
const installCacheCleanupScope = ref('legacy')
const installCacheLimitGib = ref(25)
const installCacheLimitDirty = ref(false)
let dashboardUpdateRefreshTimer = null
const enabledProcesses = computed(() => {
  return orderServicesByPreference(
    processesStore.enabledProcesses || [],
    uiStore.sidebarPreferences?.service_order || []
  )
})
const displayedProcesses = ref([])
const inventoryViewState = computed(() => dashboardInventoryViewState({
  loaded: processesStore.processesLoaded,
  loading: processesStore.processesLoading,
  error: processesStore.processesLoadError,
  enabledCount: enabledProcesses.value.length,
}))
const summaryItems = [
  { key: 'attention', icon: 'warning', label: 'requiring attention' },
  { key: 'stopped', icon: 'stop_circle', label: 'stopped' },
  { key: 'starting', icon: 'autorenew', label: 'starting' },
  { key: 'unknown', icon: 'schedule', label: 'pending' },
]
const stackSummary = computed(() => {
  // Use the same backup and restore overrides as the cards.
  const statuses = new Map(displayedProcesses.value.map(service => [
    service.process_name, statusStore.statusForService(service),
  ]))
  return summarizeDashboardServices(displayedProcesses.value, statuses)
})
const dashboardLiveStatus = computed(() => {
  const connection = statusStore.status || 'disconnected'
  const fallback = statusStore.fallbackStatus || 'idle'
  if (fallback === 'loading') {
    return { state: 'connecting', label: 'Loading service status from the API' }
  }
  if (connection === 'connected' && statusStore.hasSnapshot) {
    return { state: 'connected', label: 'Live service status connected' }
  }
  if (connection === 'connected') {
    return { state: 'connecting', label: 'WebSocket connected; waiting for the first status snapshot' }
  }
  if (connection === 'connecting') {
    return { state: 'connecting', label: 'Connecting to live service status' }
  }
  if (fallback === 'complete') {
    return { state: 'disconnected', label: 'Live feed offline; service status refreshed from the API' }
  }
  if (fallback === 'partial') {
    return { state: 'disconnected', label: 'Live feed offline; some service statuses could not be refreshed' }
  }
  if (fallback === 'error') {
    return { state: 'disconnected', label: 'Service status could not be refreshed' }
  }
  return {
    state: 'disconnected',
    label: fallback === 'waiting' ? 'Waiting for the service list to load' : 'Live service status disconnected',
  }
})
const serviceLaunchUrls = computed(() => new Map(displayedProcesses.value.map(service => [
  service.process_name,
  localServiceUiLaunchUrl(service, serviceUiMetadata.value, import.meta.client ? window.location : null),
])))
const geekModeEnabled = computed(() => !!uiStore.sidebarPreferences?.geek_mode)
const dashboardUpdatesSupported = computed(() => backendCapabilities.value?.dashboard_bulk_updates === true)
const updateTimingSupported = computed(() => backendCapabilities.value?.update_timing_metrics === true)
const dashboardMediaProtectionSupported = computed(() => backendCapabilities.value?.media_library_protection === true)
const installCacheSupported = computed(() => backendCapabilities.value?.install_cache_management === true)
const installCacheCleanupSupported = computed(() => backendCapabilities.value?.install_cache_cleanup === true)
const installCacheLimitSupported = computed(() => backendCapabilities.value?.install_cache_limit_settings === true)
const dashboardUpdateBusy = computed(() => checkingAllUpdates.value || installingUpdates.value)
const updateRowsByProcessName = computed(() => new Map(
  dashboardUpdateRows.value.map((row) => [row.process_name, row])
))
const availableUpdateNames = computed(() => dashboardInstallableNames(dashboardUpdateRows.value))
const availableUpdateCount = computed(() => availableUpdateNames.value.length)
const selectedInstallableNames = computed(() => {
  const available = new Set(availableUpdateNames.value)
  return selectedUpdateNames.value.filter((name) => available.has(name))
})
const installCacheCleanupOptions = [
  { value: 'legacy', label: 'Legacy release caches', scopes: ['legacy'], impact: 'old DUMB package-manager caches only' },
  { value: 'quarantine', label: 'Quarantined entries', scopes: ['quarantine'], impact: 'known invalid entries only' },
  { value: 'artifacts', label: 'Compiled artifacts', scopes: ['artifacts'], impact: 'future reinstalls must rebuild' },
  { value: 'downloads', label: 'Verified downloads', scopes: ['downloads'], impact: 'future installs must download again' },
  { value: 'dependencies', label: 'Dependency caches', scopes: ['dependencies'], impact: 'future builds must restore dependencies again' },
  { value: 'all', label: 'All rebuildable cache', scopes: ['downloads', 'dependencies', 'artifacts', 'quarantine', 'legacy'], impact: 'future installs start with cold caches' },
]
const selectedInstallCacheCleanup = computed(() => (
  installCacheCleanupOptions.find((option) => option.value === installCacheCleanupScope.value)
  || installCacheCleanupOptions[0]
))

const retryProcessInventory = async () => {
  const loadRequest = processesStore.getProcesses()
  await nextTick()
  dashboardTitleRef.value?.focus()
  try {
    await loadRequest
  } catch {
    // The store exposes a safe, user-facing error state for the dashboard.
  }
}

const errorMessage = (error, fallback) => String(
  error?.response?.data?.detail
  || error?.response?.data?.message
  || error?.message
  || fallback
)

const formatBytes = (value) => {
  const bytes = Number(value || 0)
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / (1024 ** index)).toFixed(index > 1 ? 1 : 0)} ${units[index]}`
}

const refreshInstallCacheStatus = async () => {
  if (!installCacheSupported.value) return
  installCacheLoading.value = true
  try {
    installCacheStatus.value = await processService.getInstallCacheStatus()
    if (!installCacheLimitDirty.value) {
      installCacheLimitGib.value = installCacheLimitGibFromStatus(installCacheStatus.value)
    }
  } catch (error) {
    console.warn('Install cache status is unavailable:', error)
  } finally {
    installCacheLoading.value = false
  }
}

const saveInstallCacheLimit = async () => {
  if (installCacheAction.value || !installCacheLimitSupported.value) return
  const normalized = normalizeInstallCacheLimitGib(installCacheLimitGib.value)
  if (normalized == null) {
    toast.error({ title: 'Invalid cache limit', message: 'Enter a value from 1 through 1024 GiB.' })
    return
  }
  installCacheAction.value = 'limit'
  try {
    await configService.updateGlobalConfig({
      dumb: { install_cache: { max_size_gib: normalized } },
    })
    installCacheLimitGib.value = normalized
    installCacheLimitDirty.value = false
    toast.success({
      title: 'Cache limit saved',
      message: 'The managed install-cache target was updated. Use “Prune to limit” to reclaim excess space now.',
    })
    await refreshInstallCacheStatus()
  } catch (error) {
    toast.error({ title: 'Save failed', message: errorMessage(error, 'Could not save the install-cache limit.') })
  } finally {
    installCacheAction.value = ''
  }
}

const verifyInstallCache = async () => {
  if (installCacheAction.value) return
  installCacheAction.value = 'verify'
  try {
    const result = await processService.verifyInstallCache()
    toast.success({
      title: 'Cache verification complete',
      message: `${result.checked || 0} download objects checked; ${result.quarantined || 0} quarantined.`,
    })
    await refreshInstallCacheStatus()
  } catch (error) {
    toast.error({ title: 'Verification failed', message: errorMessage(error, 'Could not verify the install cache.') })
  } finally {
    installCacheAction.value = ''
  }
}

const pruneInstallCache = async () => {
  if (installCacheAction.value) return
  if (!window.confirm('Prune least-recently-used downloads, dependency-cache buckets, build artifacts, and quarantined entries until the configured cache limit is met? Active runtimes and service data are never removed.')) return
  installCacheAction.value = 'prune'
  try {
    const result = await processService.pruneInstallCache()
    toast.success({ title: 'Install cache pruned', message: `${formatBytes(result.reclaimed_bytes)} reclaimed.` })
    await refreshInstallCacheStatus()
  } catch (error) {
    toast.error({ title: 'Prune failed', message: errorMessage(error, 'Could not prune the install cache.') })
  } finally {
    installCacheAction.value = ''
  }
}

const clearInstallArtifacts = async () => {
  if (installCacheAction.value) return
  if (!window.confirm('Clear cached compiled service artifacts? Dependency and download caches remain available, but the next reinstall must rebuild. Active services are not changed.')) return
  installCacheAction.value = 'clear'
  try {
    const result = await processService.clearInstallArtifacts()
    toast.success({ title: 'Build artifacts cleared', message: `${formatBytes(result.removed_bytes)} removed. The next reinstall will build cleanly.` })
    await refreshInstallCacheStatus()
  } catch (error) {
    toast.error({ title: 'Clear failed', message: errorMessage(error, 'Could not clear build artifacts.') })
  } finally {
    installCacheAction.value = ''
  }
}

const cleanupInstallCache = async () => {
  if (installCacheAction.value || !installCacheCleanupSupported.value) return
  const selection = selectedInstallCacheCleanup.value
  if (!window.confirm(`Clean ${selection.label.toLowerCase()}? This removes ${selection.impact}. Active runtimes, configuration, databases, and media are never removed.`)) return
  installCacheAction.value = 'cleanup'
  try {
    const result = await processService.cleanupInstallCache(selection.scopes)
    const warning = result.errors?.length ? ` ${result.errors.length} entries could not be removed safely.` : ''
    toast.success({
      title: 'Install cache cleanup complete',
      message: `${formatBytes(result.removed_bytes)} reclaimed.${warning}`,
    })
    await refreshInstallCacheStatus()
  } catch (error) {
    toast.error({ title: 'Cleanup failed', message: errorMessage(error, 'Could not clean the selected install cache.') })
  } finally {
    installCacheAction.value = ''
  }
}

const updateStatusClass = (row) => ({
  update_available: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
  updated: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200',
  up_to_date: 'border-sky-500/40 bg-sky-500/10 text-sky-200',
  no_update: 'border-sky-500/40 bg-sky-500/10 text-sky-200',
  blocked: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  deferred: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  error: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
}[["preflight", "awaiting_protection", "deferred"].includes(row?.operation) ? 'deferred' : row?.operation === 'error' ? 'error' : dashboardUpdateStatus(row)]
  || 'border-slate-600/60 bg-slate-800 text-slate-300')

const refreshDashboardUpdateInventory = async (refreshProcesses = false) => {
  if (!dashboardUpdatesSupported.value) return
  const context = dashboardAuthContext()
  updateInventoryLoading.value = true
  try {
    if (refreshProcesses) await processesStore.getProcesses()
    if (!dashboardPageActive || context !== dashboardAuthContext()) return
    dashboardUpdateRows.value = reconcileDashboardUpdateRows(
      processesStore.getProcessesList,
      dashboardUpdateRows.value,
      dashboardUpdateBusy.value,
    )
    const available = new Set(dashboardInstallableNames(dashboardUpdateRows.value))
    selectedUpdateNames.value = selectedUpdateNames.value.filter((name) => available.has(name))
  } catch (error) {
    console.error('Failed to load dashboard update inventory:', error)
    toast.error({ title: 'Updates unavailable', message: 'Could not load service update status.' })
  } finally {
    updateInventoryLoading.value = false
  }
}

const loadDashboardServiceUi = async capabilities => {
  const context = dashboardAuthContext()
  serviceUiMetadata.value = null
  if (!serviceUiMetadataSupported(capabilities)) return
  try {
    const metadata = await configService.getServiceUiStatus({ metadataOnly: true })
    if (dashboardPageActive && context === dashboardAuthContext()) serviceUiMetadata.value = metadata
  } catch {
    // Missing metadata means no launch affordance, never a guessed host/port.
    console.warn('Dashboard service UI launch links are unavailable.')
  }
}

const initializeDashboardUpdates = async () => {
  const context = dashboardAuthContext()
  try {
    const capabilities = await processService.getCapabilities()
    if (!dashboardPageActive || context !== dashboardAuthContext()) return
    backendCapabilities.value = capabilities
    await Promise.all([
      loadDashboardServiceUi(backendCapabilities.value),
      dashboardUpdatesSupported.value ? refreshDashboardUpdateInventory(true) : null,
    ])
  } catch (error) {
    console.warn('Dashboard bulk updates are unavailable on this backend:', error)
  }
}

const setDashboardUpdateResult = (processName, payload, operation = 'idle', error = '') => {
  dashboardUpdateRows.value = mergeDashboardUpdateResult(
    dashboardUpdateRows.value,
    processName,
    payload,
    operation,
    error,
  )
}

const openUpdatesPanel = async () => {
  updatesPanelOpen.value = true
  await Promise.all([
    refreshDashboardUpdateInventory(false),
    refreshInstallCacheStatus(),
  ])
}

const closeUpdatesPanel = () => {
  if (
    dashboardUpdateBusy.value
    && !window.confirm('The update operation will keep running in the background. Reopen Updates at any time to see its current progress. Close the progress panel?')
  ) return
  updatesPanelOpen.value = false
}

const checkAllDashboardUpdates = async () => {
  if (dashboardUpdateBusy.value || !dashboardUpdateRows.value.length) return
  checkingAllUpdates.value = true
  selectedUpdateNames.value = []
  let failures = 0
  try {
    for (const [index, row] of dashboardUpdateRows.value.entries()) {
      updateProgress.value = `Checking ${index + 1} of ${dashboardUpdateRows.value.length}: ${row.display_name || row.process_name}`
      setDashboardUpdateResult(row.process_name, row.update_status, 'checking')
      try {
        const payload = await processService.runUpdateCheck(row.process_name, true)
        setDashboardUpdateResult(row.process_name, payload)
        if (payload?.status === 'error') failures += 1
      } catch (error) {
        failures += 1
        const message = errorMessage(error, 'Update check failed.')
        setDashboardUpdateResult(row.process_name, row.update_status, 'error', message)
      }
    }
    selectedUpdateNames.value = dashboardInstallableNames(dashboardUpdateRows.value)
    const count = availableUpdateCount.value
    toast.success({
      title: 'Update check complete',
      message: `${count} update${count === 1 ? '' : 's'} available${failures ? `; ${failures} check${failures === 1 ? '' : 's'} failed` : ''}.`,
    })
  } finally {
    checkingAllUpdates.value = false
    updateProgress.value = ''
  }
}

const installDashboardUpdates = async (requestedNames) => {
  const names = orderDashboardInstallNames(requestedNames, dashboardUpdateRows.value)
    .filter(name => dashboardUpdateCanInstall(updateRowsByProcessName.value.get(name)))
  if (dashboardUpdateBusy.value || !names.length) return
  const targets = new Map(names.map(name => [name, dashboardUpdateIdentity(updateRowsByProcessName.value.get(name))]))
  const initialLiveVersions = new Map(names.map(name => [name, processesStore.getProcessesList.find(service => service.process_name === name)?.update_status?.available_version || '']))
  const context = dashboardAuthContext()
  const token = ++dashboardUpdateRunToken.value
  const batchCurrent = () => dashboardPageActive && token === dashboardUpdateRunToken.value && context === dashboardAuthContext()
  installingUpdates.value = true
  let updated = 0
  let failed = 0
  let deferred = 0
  let frontendReloadRequired = false
  try {
    for (const [index, processName] of names.entries()) {
      if (!batchCurrent()) break
      const row = updateRowsByProcessName.value.get(processName)
      const currentTarget = () => {
        const live = processesStore.getProcessesList.find(service => service.process_name === processName)
        const liveVersion = live?.update_status?.available_version
        return batchCurrent() && !!live
          && (live?.config?.enabled === true || live?.config?.enabled === 'true'
            || (live?.config?.enabled == null && (live.enabled === true || live.enabled === 'true')))
          && live?.supports_manual_update === true
          && String(live.config_key || live.key || '').trim() === row?.config_key
          && dashboardProcessSourceIdentity(live) === row?.source_identity
          && (!liveVersion || liveVersion === initialLiveVersions.get(processName) || liveVersion === row?.update_status?.available_version)
          && targets.get(processName) === dashboardUpdateIdentity(updateRowsByProcessName.value.get(processName))
      }
      if (!currentTarget()) {
        deferred += 1
        setDashboardUpdateResult(processName, { ...row?.update_status, status: 'deferred', reason: 'consent_changed' }, 'deferred', 'The update target changed. Check this service again before installing.')
        continue
      }
      updateProgress.value = `Installing ${index + 1} of ${names.length}: ${row?.display_name || processName}`
      let dispatched = false
      try {
        const payload = await runProtectedDashboardUpdate({
          processName,
          protectionSupported: dashboardMediaProtectionSupported.value,
          preflight: () => processService.getMediaProtectionPreflight(processName, 'update'),
          choose: preflight => askDashboardProtectionDecision(row, preflight, currentTarget),
          isCurrent: currentTarget,
          install: override => {
            dispatched = true
            return processService.runUpdateInstall(processName, false, null, override)
          },
          onPhase: (phase, preflight) => {
            if (!batchCurrent()) return
            if (preflight) patchDashboardProtection(processName, { protection: preflight, protection_error: '' })
            if (phase === 'protection_changed') patchDashboardProtection(processName, {
              protection_notice: 'Protection activity changed. A fresh decision is required before continuing.',
            })
            if (['preflight', 'awaiting_protection', 'installing'].includes(phase)) {
              setDashboardUpdateResult(processName, row.update_status, phase)
              updateProgress.value = (phase === 'awaiting_protection' ? 'Waiting for your protection decision: ' : phase === 'preflight' ? 'Checking protection: ' : 'Installing: ') + (row.display_name || processName)
            }
          },
        })
        if (!batchCurrent()) break
        if (payload?.status === 'updated') {
          updated += 1
          setDashboardUpdateResult(processName, payload)
          if (isDumbFrontendProcess(processName, row?.config_key)) {
            frontendReloadRequired = true
          }
        } else if (['protection_required', 'deferred', 'blocked'].includes(payload?.status)) {
          deferred += 1
          setDashboardUpdateResult(
            processName,
            {
              ...updateRowsByProcessName.value.get(processName)?.update_status,
              ...payload,
            },
            payload.status === 'blocked' ? 'idle' : 'deferred',
          )
        } else {
          failed += 1
          setDashboardUpdateResult(
            processName,
            payload,
            'error',
            payload?.message || 'The update was not installed.',
          )
        }
      } catch (error) {
        if (!batchCurrent()) break
        if (
          dispatched &&
          error?.code !== 'MEDIA_PROTECTION_PREFLIGHT_FAILED' &&
          isDumbFrontendProcess(processName, row?.config_key)
          && isUpdateTransportInterruption(error)
        ) {
          updateProgress.value = `Reconnecting to the updated DUMB Frontend...`
          try {
            const payload = await waitForFrontendUpdateResult(
              () => processService.getUpdateStatus(processName),
            )
            if (!batchCurrent()) break
            if (payload?.status === 'updated') {
              updated += 1
              frontendReloadRequired = true
              setDashboardUpdateResult(processName, payload)
            } else if (['protection_required', 'deferred', 'blocked'].includes(payload?.status)) {
              deferred += 1
              setDashboardUpdateResult(processName, {
                ...updateRowsByProcessName.value.get(processName)?.update_status,
                ...payload,
              }, payload.status === 'blocked' ? 'idle' : 'deferred')
            } else {
              failed += 1
              const message = payload?.message || 'The frontend update was not installed.'
              setDashboardUpdateResult(processName, payload, 'error', message)
            }
          } catch (confirmationError) {
            if (!batchCurrent()) break
            failed += 1
            const message = errorMessage(
              confirmationError,
              'The frontend restarted, but its update result could not be confirmed yet.',
            )
            setDashboardUpdateResult(processName, row?.update_status, 'error', message)
          }
          continue
        }
        failed += 1
        const message = errorMessage(error, 'Update install failed.')
        if (!dispatched && dashboardMediaProtectionSupported.value) patchDashboardProtection(processName, {
          protection_error: 'Downstream activity could not be verified. No update was started.',
        })
        setDashboardUpdateResult(processName, row?.update_status, 'error', message)
      }
    }
    if (!batchCurrent()) return
    selectedUpdateNames.value = dashboardUpdateRows.value
      .filter(row => row.operation === 'deferred' && dashboardUpdateCanInstall(row))
      .map(row => row.process_name)
    if (updated) {
      toast.success({
        title: 'Updates complete',
        message: `${updated} service${updated === 1 ? '' : 's'} updated${deferred ? `; ${deferred} deferred or blocked` : ''}${failed ? `; ${failed} failed` : ''}. Review each service and verify health before continuing.`,
      })
    } else if (deferred) {
      toast.warning({
        title: 'Updates deferred',
        message: `${deferred} update${deferred === 1 ? ' was' : 's were'} deferred or blocked. Review the per-service feedback before retrying.`,
      })
    } else if (failed) {
      toast.error({ title: 'Updates failed', message: `${failed} service update${failed === 1 ? '' : 's'} failed.` })
    }
  } finally {
    if (token !== dashboardUpdateRunToken.value) return
    closeDashboardProtectionDecision()
    installingUpdates.value = false
    updateProgress.value = ''
    try {
      await refreshDashboardUpdateInventory(true)
    } catch {
      // A DUMB API self-update can briefly interrupt this final refresh.
    }
  }
  if (frontendReloadRequired) {
    window.setTimeout(() => window.location.reload(), 750)
  }
}

const installSelectedDashboardUpdates = async () => {
  const names = selectedInstallableNames.value
  if (!names.length) return
  const includesFrontend = names.some((name) => {
    const row = updateRowsByProcessName.value.get(name)
    return isDumbFrontendProcess(name, row?.config_key)
  })
  const confirmed = window.confirm(
    `Install ${names.length} selected update${names.length === 1 ? '' : 's'} sequentially? Services will restart and may be briefly unavailable.${includesFrontend ? ' The dashboard will reconnect and reload after its frontend replacement is ready.' : ''}`,
  )
  if (!confirmed) return
  await installDashboardUpdates(names)
}

const installDashboardServiceUpdate = async (service) => {
  const processName = String(service?.process_name || '').trim()
  const row = updateRowsByProcessName.value.get(processName)
  if (!processName || !dashboardUpdateCanInstall(row)) return
  const version = String(row?.update_status?.available_version || '').trim()
  const frontendNote = isDumbFrontendProcess(processName, row?.config_key)
    ? ' The dashboard will briefly reconnect and reload after the replacement is ready.'
    : ''
  const confirmed = window.confirm(
    `Install ${version || 'the available update'} for ${row?.display_name || processName}? The service will restart.${frontendNote}`,
  )
  if (!confirmed) return
  await installDashboardUpdates([processName])
}

const selectAllAvailableUpdates = () => {
  selectedUpdateNames.value = [...availableUpdateNames.value]
}

const dashboardAuthContext = () => JSON.stringify([
  authStore.isAuthEnabled, authStore.isAuthenticated, authStore.authMode,
  authStore.user?.username || '', authService.getAccessToken(),
])
const closeDashboardProtectionDecision = (choice = null) => {
  const resolve = resolveProtectionDecision
  resolveProtectionDecision = null
  mediaProtectionDecision.value = null
  resolve?.(choice)
  if (protectionReturnFocus?.isConnected) protectionReturnFocus.focus()
  protectionReturnFocus = null
}
const askDashboardProtectionDecision = (row, preflight, isCurrent) => {
  if (!isCurrent()) return Promise.resolve(null)
  closeDashboardProtectionDecision()
  protectionReturnFocus = document.activeElement
  return new Promise(resolve => {
    resolveProtectionDecision = resolve
    mediaProtectionDecision.value = { processName: row.process_name, preflight, isCurrent }
    nextTick(() => mediaProtectionDialog.value?.querySelector('button')?.focus())
  })
}
const chooseDashboardProtectionDecision = choice => {
  closeDashboardProtectionDecision(mediaProtectionDecision.value?.isCurrent() ? choice : null)
}
const onDashboardProtectionKeydown = event => {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeDashboardProtectionDecision()
  } else if (event.key === 'Tab') {
    const buttons = [...event.currentTarget.querySelectorAll('button:not([disabled])')]
    const first = buttons[0]
    const last = buttons.at(-1)
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }
}
const patchDashboardProtection = (name, patch) => {
  dashboardUpdateRows.value = dashboardUpdateRows.value.map(row => row.process_name === name ? { ...row, ...patch } : row)
}
const inspectDashboardProtection = async row => {
  if (!dashboardMediaProtectionSupported.value || dashboardUpdateBusy.value || row.protection_loading) return
  const context = dashboardAuthContext()
  const target = dashboardUpdateIdentity(row)
  patchDashboardProtection(row.process_name, { protection_loading: true, protection_error: '' })
  try {
    const [preflight, status] = await Promise.all([
      processService.getMediaProtectionPreflight(row.process_name, 'update'),
      processService.getMediaProtectionStatus(row.process_name),
    ])
    if (!dashboardPageActive || context !== dashboardAuthContext()
      || target !== dashboardUpdateIdentity(updateRowsByProcessName.value.get(row.process_name))) return
    patchDashboardProtection(row.process_name, {
      protection: validateDashboardProtection(preflight, row.process_name),
      protection_status: status, protection_details_open: true,
    })
  } catch {
    if (context === dashboardAuthContext()) patchDashboardProtection(row.process_name, {
      protection_error: 'Protection information could not be loaded. No update was started.',
    })
  } finally {
    if (context === dashboardAuthContext()) patchDashboardProtection(row.process_name, { protection_loading: false })
  }
}
watch(() => [
  authStore.isAuthEnabled, authStore.isAuthenticated, authStore.authMode, authStore.user,
], () => {
  dashboardUpdateRunToken.value += 1
  closeDashboardProtectionDecision()
  dashboardUpdateRows.value = []
  selectedUpdateNames.value = []
  checkingAllUpdates.value = false
  installingUpdates.value = false
  updateProgress.value = ''
  backendCapabilities.value = null
  serviceUiMetadata.value = null
  if (dashboardPageActive && (!authStore.isAuthEnabled || authStore.isAuthenticated)) initializeDashboardUpdates()
}, { deep: true })
watch(() => dashboardUpdateRows.value.map(dashboardUpdateIdentity).join('\n'), () => {
  if (mediaProtectionDecision.value && !mediaProtectionDecision.value.isCurrent()) closeDashboardProtectionDecision()
})
watch(() => processesStore.getProcessesList.map(service => [
  service.process_name, service.config?.enabled, service.supports_manual_update,
  service.config_key, service.key,
  service.update_status?.available_version,
  dashboardProcessSourceIdentity(service),
]), () => {
  if (mediaProtectionDecision.value && !mediaProtectionDecision.value.isCurrent()) closeDashboardProtectionDecision()
}, { deep: true })

const toggleSplitView = () => {
  splitViewEnabled.value = !splitViewEnabled.value
  if (splitViewEnabled.value) {
    splitPanePath.value = route.fullPath || '/'
  }
}

const toggleTouchReorderLock = () => {
  touchReorderUnlocked.value = !touchReorderUnlocked.value
}

const persistServiceOrder = async (orderedVisibleServices, previousVisibleOrder) => {
  const visibleOrderedNames = (orderedVisibleServices || [])
    .map((service) => String(service?.process_name || '').trim())
    .filter(Boolean)
  const allServiceNames = (processesStore.getProcessesList || [])
    .map((service) => String(service?.process_name || '').trim())
    .filter(Boolean)
  const existingOrder = uiStore.sidebarPreferences?.service_order || []
  const nextOrder = mergeServiceOrder({ visibleOrderedNames, allServiceNames, existingOrder })
  if (JSON.stringify(nextOrder) === JSON.stringify(existingOrder)) {
    return { saved: true, order: orderedVisibleServices }
  }

  const nextPrefs = {
    ...(uiStore.sidebarPreferences || {}),
    service_order: nextOrder,
  }
  const result = await saveServiceOrderWithRollback({
    nextOrder: orderedVisibleServices,
    previousOrder: previousVisibleOrder,
    save: () => uiStore.saveSidebarPreferences(nextPrefs),
  })
  if (!result.saved) {
    console.error('Failed to save service order:', result.error)
    toast.error({ title: 'Save failed', message: 'Could not persist tile order.' })
  }
  return result
}

const persistDisplayedServiceOrder = async (orderedVisibleServices, previousVisibleOrder) => {
  if (persistInFlight.value) return false
  persistInFlight.value = true
  const rollbackOrder = Array.isArray(previousVisibleOrder)
    ? [...previousVisibleOrder]
    : [...enabledProcesses.value]
  try {
    const result = await persistServiceOrder(orderedVisibleServices, rollbackOrder)
    if (!result.saved) {
      displayedProcesses.value = [...result.order]
      reorderDirty.value = false
    }
    return result.saved
  } catch (error) {
    console.error('Failed to save service order:', error)
    toast.error({ title: 'Save failed', message: 'Could not persist tile order.' })
    displayedProcesses.value = rollbackOrder
    reorderDirty.value = false
    return false
  } finally {
    persistInFlight.value = false
  }
}

const reorderDisplayedByName = (sourceName, targetName) => {
  if (!sourceName || !targetName || sourceName === targetName) return
  const current = [...displayedProcesses.value]
  const sourceIndex = current.findIndex((service) => service?.process_name === sourceName)
  const targetIndex = current.findIndex((service) => service?.process_name === targetName)
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return
  const [moved] = current.splice(sourceIndex, 1)
  current.splice(targetIndex, 0, moved)
  displayedProcesses.value = current
  reorderDirty.value = true
}

const focusReorderControl = (processName, direction) => {
  if (typeof document === 'undefined') return
  const dashboard = document.querySelector('.dashboard-service-grid')
  const card = [...(dashboard?.querySelectorAll('[data-service-name]') || [])]
    .find((element) => element.dataset?.serviceName === processName)
  card?.querySelector(`[data-reorder-direction="${direction}"]`)?.focus()
}

const availableReorderDirection = (orderedServices, processName, requestedDirection) => {
  const index = orderedServices.findIndex((service) => service?.process_name === processName)
  if (requestedDirection === 'up' && index === 0) return 'down'
  if (requestedDirection === 'down' && index === orderedServices.length - 1) return 'up'
  return requestedDirection
}

const moveDisplayedService = async (processName, direction) => {
  if (persistInFlight.value || isReordering.value) return
  const previousOrder = [...displayedProcesses.value]
  const nextOrder = moveServiceInOrder(displayedProcesses.value, processName, direction)
  if (!nextOrder) return

  displayedProcesses.value = nextOrder
  reorderDirty.value = false
  const saveRequest = persistDisplayedServiceOrder(nextOrder, previousOrder)
  const saved = await saveRequest
  await nextTick()
  const settledOrder = saved ? nextOrder : previousOrder
  focusReorderControl(processName, availableReorderDirection(settledOrder, processName, direction))
}

const onTileDragStart = (service, event) => {
  if (persistInFlight.value || event?.target?.closest?.('[data-service-launch]')) {
    if (event?.cancelable) event.preventDefault()
    return
  }
  const name = String(service?.process_name || '').trim()
  if (!name) return
  isReordering.value = true
  draggedServiceName.value = name
  if (event?.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', name)
  }
}

const onTileDragOver = (targetService, event) => {
  if (persistInFlight.value) {
    if (event?.cancelable) event.preventDefault()
    return
  }
  const targetName = String(targetService?.process_name || '').trim()
  if (!targetName || !draggedServiceName.value || targetName === draggedServiceName.value) return
  event.preventDefault()
  if (event?.dataTransfer) event.dataTransfer.dropEffect = 'move'
  reorderDisplayedByName(draggedServiceName.value, targetName)
}

const onTileDrop = async (targetService, event) => {
  if (persistInFlight.value) {
    if (event?.cancelable) event.preventDefault()
    return
  }
  const previousOrder = [...enabledProcesses.value]
  const targetName = String(targetService?.process_name || '').trim()
  const sourceName = draggedServiceName.value
    || String(event?.dataTransfer?.getData('text/plain') || '').trim()
  try {
    if (event?.preventDefault) event.preventDefault()
    if (sourceName && targetName && sourceName !== targetName) {
      reorderDisplayedByName(sourceName, targetName)
    }
    if (reorderDirty.value) {
      await persistDisplayedServiceOrder(displayedProcesses.value, previousOrder)
      reorderDirty.value = false
    }
  } finally {
    draggedServiceName.value = ''
    isReordering.value = false
  }
}

const onTileDragEnd = async () => {
  if (persistInFlight.value) return
  const previousOrder = [...enabledProcesses.value]
  try {
    if (reorderDirty.value) {
      await persistDisplayedServiceOrder(displayedProcesses.value, previousOrder)
      reorderDirty.value = false
    }
  } finally {
    draggedServiceName.value = ''
    isReordering.value = false
  }
}

const onDragHandleTouchStart = (service, event) => {
  if (persistInFlight.value) {
    if (event?.cancelable) event.preventDefault()
    return
  }
  if (!touchReorderUnlocked.value) return
  const name = String(service?.process_name || '').trim()
  if (!name) return
  touchDraggingServiceName.value = name
  draggedServiceName.value = name
  isReordering.value = true
  if (event?.cancelable) event.preventDefault()
}

const onTileTouchMove = (event) => {
  if (persistInFlight.value) {
    if (event?.cancelable) event.preventDefault()
    return
  }
  if (!touchReorderUnlocked.value) return
  if (!touchDraggingServiceName.value) return
  const touch = event?.touches?.[0]
  if (!touch) return
  const target = document.elementFromPoint(touch.clientX, touch.clientY)
  const tile = target?.closest?.('[data-service-name]')
  const targetName = String(tile?.dataset?.serviceName || '').trim()
  if (targetName) {
    reorderDisplayedByName(touchDraggingServiceName.value, targetName)
  }
  if (event?.cancelable) event.preventDefault()
}

const onTileTouchEnd = async () => {
  if (persistInFlight.value) return
  if (!touchReorderUnlocked.value) return
  if (!touchDraggingServiceName.value) return
  const previousOrder = [...enabledProcesses.value]
  try {
    if (reorderDirty.value) {
      await persistDisplayedServiceOrder(displayedProcesses.value, previousOrder)
      reorderDirty.value = false
    }
  } finally {
    touchDraggingServiceName.value = ''
    draggedServiceName.value = ''
    isReordering.value = false
  }
}

watch(enabledProcesses, (next) => {
  if (isReordering.value) return
  displayedProcesses.value = [...(next || [])]
}, { immediate: true })

watch(geekModeEnabled, (enabled) => {
  if (enabled) geekMetricsStore.startPolling(5000)
  else geekMetricsStore.stopPolling()
}, { immediate: true })

onMounted(() => {
  configStore.loadAutoRestartPolicy()
  uiStore.loadSidebarPreferences()
  initializeDashboardUpdates()
  dashboardUpdateRefreshTimer = setInterval(() => {
    if (
      dashboardUpdatesSupported.value
      && !dashboardUpdateBusy.value
      && !updateInventoryLoading.value
    ) {
      refreshDashboardUpdateInventory(true)
    }
  }, 60_000)
})

onUnmounted(() => {
  dashboardPageActive = false
  closeDashboardProtectionDecision()
  geekMetricsStore.stopPolling()
  if (dashboardUpdateRefreshTimer) clearInterval(dashboardUpdateRefreshTimer)
  dashboardUpdateRefreshTimer = null
})
</script>

<template>
  <div class="dashboard-page relative min-h-full flex flex-col gap-5 px-4 py-5 md:gap-6 md:px-8 md:py-7">
    <header class="dashboard-header">
      <h1 ref="dashboardTitleRef" class="dashboard-title" tabindex="-1">Service Dashboard</h1>
      <InfoBar class="dashboard-tools" />
    </header>
    <SetupStatusPanel />
    <div
      v-if="mediaProtectionDecision"
      ref="mediaProtectionDialog"
      class="fixed inset-0 z-[70]"
      role="dialog"
      aria-modal="true"
      :aria-label="'Media protection for ' + mediaProtectionDecision.processName"
      @keydown="onDashboardProtectionKeydown"
    >
      <MediaProtectionDecisionModal
        :preflight="mediaProtectionDecision.preflight"
        :action-label="'install update for ' + mediaProtectionDecision.processName"
        @choose="chooseDashboardProtectionDecision"
        @cancel="closeDashboardProtectionDecision()"
      />
    </div>

    <section v-if="inventoryViewState === 'ready'" class="dashboard-glance" aria-label="Stack overview">
      <BridgeSignal />
      <div
        class="dashboard-live-label"
        :data-live="dashboardLiveStatus.state === 'connected'"
        :data-state="dashboardLiveStatus.state"
        role="status"
        aria-live="polite"
      >
        <span class="dashboard-live-label__dot" aria-hidden="true" />
        {{ dashboardLiveStatus.label }}
      </div>
      <p v-if="stackSummary.unknown === stackSummary.total" class="dashboard-running">
        <strong>{{ stackSummary.total }}</strong> enabled · Waiting for status
      </p>
      <p v-else class="dashboard-running">
        <strong>{{ stackSummary.running }}</strong> of {{ stackSummary.total }} services running
      </p>
      <div class="dashboard-breakdown">
        <span v-for="item in summaryItems" :key="item.key" :data-attention="item.key === 'attention' && stackSummary.attention > 0">
          <span class="material-symbols-rounded" aria-hidden="true">{{ item.icon }}</span>
          <b>{{ stackSummary[item.key] }}</b> {{ item.label }}
        </span>
      </div>
    </section>

    <div v-if="inventoryViewState === 'ready' || dashboardUpdatesSupported" class="dashboard-toolbar">
      <div>
        <h2 class="text-xl font-semibold">Your media stack</h2>
        <p v-if="inventoryViewState === 'ready'" class="dashboard-reorder-hint">
          <span class="hidden md:inline">Drag or use the arrows to reorder services.</span>
          <span class="md:hidden">{{ touchReorderUnlocked ? 'Drag the handles to reorder.' : 'Use the arrows or enable touch reordering.' }}</span>
        </p>
      </div>
      <div class="dashboard-header__actions flex flex-wrap items-center gap-2">
        <StartupReadinessAction />
        <button
          v-if="dashboardUpdatesSupported"
          class="dashboard-action dashboard-action--updates"
          title="Check, review, and install updates for enabled services."
          @click="openUpdatesPanel"
        >
          <span
            aria-hidden="true" class="material-symbols-rounded !text-[18px]"
            :class="dashboardUpdateBusy ? 'animate-spin' : ''"
          >{{ dashboardUpdateBusy ? 'sync' : 'system_update_alt' }}</span>
          <span>{{ dashboardUpdateBusy ? 'Updates running' : 'Updates' }}</span>
          <span
            v-if="availableUpdateCount"
            class="min-w-5 rounded-full bg-emerald-400 px-1.5 py-0.5 text-[10px] font-bold text-emerald-950"
          >
            {{ availableUpdateCount }}
          </span>
        </button>
        <button
          class="dashboard-action md:hidden" :aria-pressed="touchReorderUnlocked"
          :title="touchReorderUnlocked ? 'Lock touch reordering' : 'Unlock touch reordering'"
          @click="toggleTouchReorderLock"
        >
          <span aria-hidden="true" class="material-symbols-rounded !text-[18px]">
            {{ touchReorderUnlocked ? 'lock_open' : 'lock' }}
          </span>
          <span>{{ touchReorderUnlocked ? 'Reorder On' : 'Reorder Off' }}</span>
        </button>
        <button
          class="dashboard-action"
          :aria-pressed="splitViewEnabled" @click="toggleSplitView"
        >
          <span aria-hidden="true" class="material-symbols-rounded !text-[18px]">
            {{ splitViewEnabled ? 'splitscreen' : 'splitscreen_right' }}
          </span>
          <span>{{ splitViewEnabled ? 'Exit Split' : 'Split View' }}</span>
        </button>
      </div>
    </div>

    <button
      v-if="dashboardUpdateBusy && !updatesPanelOpen"
      type="button"
      class="flex w-full items-center gap-3 rounded-lg border border-sky-700/60 bg-sky-950/35 px-4 py-3 text-left text-sm text-sky-100 hover:bg-sky-950/55"
      @click="openUpdatesPanel"
    >
      <span class="material-symbols-rounded animate-spin">sync</span>
      <span class="min-w-0 flex-1">
        <span class="block font-medium">Service updates are continuing in the background</span>
        <span class="block truncate text-xs text-sky-200/80">{{ updateProgress || 'Waiting for the current update request...' }}</span>
      </span>
      <span class="text-xs font-medium">Open progress</span>
    </button>

    <section
      v-if="inventoryViewState === 'loading'"
      class="dashboard-inventory-state"
      role="status"
      aria-live="polite"
    >
      <span class="material-symbols-rounded dashboard-inventory-state__icon animate-spin" aria-hidden="true">progress_activity</span>
      <div class="dashboard-inventory-state__copy">
        <h2>Loading services</h2>
        <p>Reading your enabled services and their current status.</p>
      </div>
    </section>
    <section
      v-else-if="inventoryViewState === 'error'"
      class="dashboard-inventory-state dashboard-inventory-state--error"
      role="alert"
      aria-labelledby="dashboard-inventory-error-title"
    >
      <span class="material-symbols-rounded dashboard-inventory-state__icon" aria-hidden="true">error</span>
      <div class="dashboard-inventory-state__copy">
        <h2 id="dashboard-inventory-error-title">Services could not be loaded</h2>
        <p>Check your connection, then retry. The dashboard will show service counts after the inventory loads.</p>
      </div>
      <button
        type="button"
        class="dashboard-action dashboard-inventory-state__retry"
        :disabled="processesStore.processesLoading"
        @click="retryProcessInventory"
      >
        Retry
      </button>
    </section>
    <section
      v-else-if="processesStore.processesLoaded && processesStore.processesLoading"
      class="dashboard-inventory-state"
      role="status"
      aria-live="polite"
    >
      <span class="material-symbols-rounded dashboard-inventory-state__icon animate-spin" aria-hidden="true">progress_activity</span>
      <div class="dashboard-inventory-state__copy">
        <h2>Refreshing services</h2>
        <p>Keeping the last loaded inventory visible while checking for changes.</p>
      </div>
    </section>
    <section
      v-else-if="processesStore.processesLoaded && processesStore.processesLoadError"
      class="dashboard-inventory-state dashboard-inventory-state--error"
      role="alert"
      aria-labelledby="dashboard-inventory-refresh-error-title"
    >
      <span class="material-symbols-rounded dashboard-inventory-state__icon" aria-hidden="true">error</span>
      <div class="dashboard-inventory-state__copy">
        <h2 id="dashboard-inventory-refresh-error-title">Service list refresh failed</h2>
        <p>Showing the last loaded inventory. Retry to check for changes.</p>
      </div>
      <button type="button" class="dashboard-action dashboard-inventory-state__retry" @click="retryProcessInventory">
        Retry
      </button>
    </section>
    <div
      v-if="inventoryViewState === 'ready' && displayedProcesses?.length"
      class="dashboard-service-grid grid gap-4"
      @touchmove="onTileTouchMove"
      @touchend="onTileTouchEnd"
      @touchcancel="onTileTouchEnd"
    >
      <div
        v-for="(service, serviceIndex) in displayedProcesses"
        :key="service.process_name"
        draggable="true"
        :data-service-name="service.process_name"
        class="dashboard-service-item w-full cursor-grab active:cursor-grabbing"
        :class="draggedServiceName === service.process_name ? 'opacity-75 scale-[0.99]' : ''"
        @dragstart="onTileDragStart(service, $event)"
        @dragover="onTileDragOver(service, $event)"
        @drop="onTileDrop(service, $event)"
        @dragend="onTileDragEnd"
      >
        <ServiceCard
          :process="service"
          :ui-launch-url="serviceLaunchUrls.get(service.process_name) || ''"
          :geek-metrics="geekModeEnabled ? geekMetricsStore.metricsByProcessName[service.process_name] : null"
          :database-health="geekModeEnabled ? geekMetricsStore.databaseHealthByProcessName[service.process_name] : null"
          :show-drag-handle="true"
          :reorder-enabled="true"
          :can-move-up="serviceIndex > 0"
          :can-move-down="serviceIndex < displayedProcesses.length - 1"
          :reorder-busy="persistInFlight"
          :update-status="updateRowsByProcessName.get(service.process_name)?.update_status || null"
          :update-loading="updateRowsByProcessName.get(service.process_name)?.operation === 'installing'"
          @drag-handle-touchstart="onDragHandleTouchStart(service, $event)"
          @move-service-up="moveDisplayedService(service.process_name, 'up')"
          @move-service-down="moveDisplayedService(service.process_name, 'down')"
          @install-update="installDashboardServiceUpdate(service)"
        />
      </div>
    </div>

    <section v-else-if="inventoryViewState === 'empty'" role="status" class="dashboard-empty">
      <span class="material-symbols-rounded dashboard-empty__icon" aria-hidden="true">stacks</span>
      <div>
        <h2>No services are enabled yet</h2>
        <p>Choose the media tools you want to run, then return here to manage their status and updates.</p>
      </div>
      <NuxtLink :to="{ name: 'onboarding' }" class="dashboard-empty__link">Open setup guide</NuxtLink>
    </section>

    <div
      v-if="updatesPanelOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3"
      @click.self="closeUpdatesPanel"
    >
      <section class="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <header class="flex flex-wrap items-start justify-between gap-3 border-b border-slate-700 p-4">
          <div>
            <h2 class="text-lg font-semibold text-white">Service updates</h2>
            <p class="mt-1 text-xs text-slate-400">
              Check enabled services, select ordinary available updates, and install them sequentially.
              Scheduled check-only results remain visible here and in the Updates badge.
              Pinned or custom source targets require review on the service page.
            </p>
          </div>
          <button
            class="material-symbols-rounded rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
            title="Close service updates."
            @click="closeUpdatesPanel"
          >
            close
          </button>
        </header>

        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/70 p-3">
          <div class="flex flex-wrap items-center gap-2">
            <button
              class="button-small border border-slate-500/40 hover:apply !px-3 !py-2 !gap-1"
              :disabled="dashboardUpdateBusy || updateInventoryLoading || !dashboardUpdateRows.length"
              @click="checkAllDashboardUpdates"
            >
              <span aria-hidden="true" class="material-symbols-rounded !text-[18px]" :class="checkingAllUpdates ? 'animate-spin' : ''">sync</span>
              <span>{{ checkingAllUpdates ? 'Checking...' : 'Check all' }}</span>
            </button>
            <button
              class="button-small border border-slate-500/40 hover:apply !px-3 !py-2 !gap-1"
              :disabled="dashboardUpdateBusy || !availableUpdateCount"
              @click="selectAllAvailableUpdates"
            >
              Select available
            </button>
            <button
              class="button-small border border-emerald-500/40 hover:start !px-3 !py-2 !gap-1"
              :disabled="dashboardUpdateBusy || !selectedInstallableNames.length"
              @click="installSelectedDashboardUpdates"
            >
              <span aria-hidden="true" class="material-symbols-rounded !text-[18px]" :class="installingUpdates ? 'animate-spin' : ''">
                {{ installingUpdates ? 'sync' : 'download' }}
              </span>
              <span>{{ installingUpdates ? 'Installation running' : `Install selected (${selectedInstallableNames.length})` }}</span>
            </button>
          </div>
          <div class="text-xs text-slate-400">
            {{ availableUpdateCount }} available · {{ dashboardUpdateRows.length }} update-capable
          </div>
        </div>

        <div v-if="updateProgress" class="border-b border-slate-700/70 bg-sky-950/30 px-4 py-2 text-xs text-sky-200">
          <div>{{ updateProgress }}</div>
          <div class="mt-0.5 text-sky-300/70">Closing this panel does not stop the update; reopen it to resume this progress view.</div>
        </div>

        <details
          v-if="installCacheSupported"
          class="border-b border-slate-700/70 bg-slate-950/30 px-4 py-3"
        >
          <summary class="cursor-pointer text-sm font-medium text-slate-200">
            Install cache
            <span v-if="installCacheStatus" class="ml-2 text-xs font-normal text-slate-400">
              {{ formatBytes(installCacheStatus.total_bytes) }} total
            </span>
          </summary>
          <div class="mt-3 space-y-3 text-xs text-slate-400">
            <p>
              DUMB verifies cached downloads and compiled artifacts before use. Invalid entries are quarantined and rebuilt; active runtimes, configuration, databases, and media are outside this cache.
            </p>
            <div v-if="installCacheLoading" class="text-slate-300">Loading cache status...</div>
            <template v-else-if="installCacheStatus">
              <div
                v-if="installCacheStatus.using_fallback"
                class="rounded border border-amber-600/50 bg-amber-950/30 px-3 py-2 text-amber-100"
              >
                <div class="font-medium">Configured install cache is unavailable</div>
                <div class="mt-1 text-amber-200/80">
                  DUMB could not safely use
                  <span class="break-all">{{ installCacheStatus.configured_path }}</span>
                  and is using the isolated temporary cache
                  <span class="break-all">{{ installCacheStatus.path }}</span>
                  for this process. Active services are unaffected, but this fallback cache will not be reused after DUMB restarts.
                </div>
                <div v-if="installCacheStatus.fallback_reason" class="mt-1 break-all text-amber-300/70">
                  Reason: {{ installCacheStatus.fallback_reason }}
                </div>
              </div>
              <div class="grid gap-2 sm:grid-cols-3">
                <div class="rounded border border-slate-700 bg-slate-900/70 px-3 py-2">
                  <div class="text-slate-200">Managed cache</div>
                  <div>{{ formatBytes(installCacheStatus.managed_bytes ?? installCacheStatus.total_bytes) }} / {{ formatBytes(installCacheStatus.max_size_bytes) }} limit</div>
                </div>
                <div class="rounded border border-slate-700 bg-slate-900/70 px-3 py-2">
                  <div class="text-slate-200">Legacy release caches</div>
                  <div>{{ formatBytes(installCacheStatus.legacy_bytes) }} · {{ installCacheStatus.legacy_files || 0 }} files</div>
                </div>
                <div class="rounded border border-sky-700/60 bg-sky-950/30 px-3 py-2">
                  <div class="text-sky-100">Combined install cache</div>
                  <div>{{ formatBytes(installCacheStatus.total_bytes) }}</div>
                </div>
              </div>
              <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <div
                  v-for="(namespace, name) in installCacheStatus.namespaces"
                  :key="name"
                  class="rounded border border-slate-700 bg-slate-900/70 px-3 py-2"
                >
                  <div class="capitalize text-slate-200">{{ name }}</div>
                  <div>{{ formatBytes(namespace.bytes) }} · {{ namespace.files }} files</div>
                </div>
              </div>
              <details v-if="installCacheStatus.legacy_entries?.length" class="rounded border border-amber-700/40 bg-amber-950/20 px-3 py-2">
                <summary class="cursor-pointer text-amber-200">
                  {{ installCacheStatus.legacy_entries.length }} legacy cache location{{ installCacheStatus.legacy_entries.length === 1 ? '' : 's' }} found
                </summary>
                <div class="mt-2 space-y-1">
                  <div v-for="entry in installCacheStatus.legacy_entries" :key="entry.path" class="break-all">
                    <span class="text-slate-200">{{ entry.label }}</span>
                    · {{ formatBytes(entry.bytes) }} · {{ entry.path }}
                  </div>
                </div>
              </details>
            </template>
            <div
              v-if="installCacheLimitSupported"
              class="flex flex-col gap-2 rounded border border-slate-700 bg-slate-900/50 p-3 sm:flex-row sm:items-center"
            >
              <label for="install-cache-limit-gib" class="text-slate-200">Managed cache limit</label>
              <div class="flex items-center gap-2">
                <input
                  id="install-cache-limit-gib"
                  v-model="installCacheLimitGib"
                  type="number"
                  min="1"
                  max="1024"
                  step="1"
                  class="w-28 rounded border border-slate-600 bg-slate-950 px-3 py-2 text-slate-200"
                  :disabled="!!installCacheAction"
                  @input="installCacheLimitDirty = true"
                />
                <span>GiB</span>
              </div>
              <span class="min-w-0 flex-1 text-slate-400">
                Saving changes the pruning target; it does not remove active runtimes or service data.
              </span>
              <button
                class="button-small border border-sky-500/40 hover:apply !px-3 !py-2"
                :disabled="!!installCacheAction || !installCacheLimitDirty"
                title="Persist dumb.install_cache.max_size_gib. Prune separately to reclaim space immediately."
                @click="saveInstallCacheLimit"
              >
                {{ installCacheAction === 'limit' ? 'Saving...' : 'Save limit' }}
              </button>
            </div>
            <div class="flex flex-wrap gap-2">
              <button
                class="button-small border border-slate-500/40 hover:apply !px-3 !py-2"
                :disabled="!!installCacheAction"
                title="Hash every cached download object and quarantine corrupt entries."
                @click="verifyInstallCache"
              >
                {{ installCacheAction === 'verify' ? 'Verifying...' : 'Verify downloads' }}
              </button>
              <button
                class="button-small border border-slate-500/40 hover:apply !px-3 !py-2"
                :disabled="!!installCacheAction"
                title="Remove least-recently-used entries only when the configured cache limit is exceeded."
                @click="pruneInstallCache"
              >
                {{ installCacheAction === 'prune' ? 'Pruning...' : 'Prune to limit' }}
              </button>
              <button
                class="button-small border border-amber-500/40 hover:stop !px-3 !py-2"
                :disabled="!!installCacheAction"
                title="Force future reinstalls to compile again without touching active service runtimes."
                @click="clearInstallArtifacts"
              >
                {{ installCacheAction === 'clear' ? 'Clearing...' : 'Clear build artifacts' }}
              </button>
            </div>
            <div v-if="installCacheCleanupSupported" class="flex flex-col gap-2 rounded border border-slate-700 bg-slate-900/50 p-3 sm:flex-row sm:items-center">
              <label for="install-cache-cleanup-scope" class="text-slate-200">Cleanup scope</label>
              <select
                id="install-cache-cleanup-scope"
                v-model="installCacheCleanupScope"
                class="min-w-0 rounded border border-slate-600 bg-slate-950 px-3 py-2 text-slate-200 sm:min-w-56"
                :disabled="!!installCacheAction"
              >
                <option v-for="option in installCacheCleanupOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
              <span class="min-w-0 flex-1 text-slate-400">Removes {{ selectedInstallCacheCleanup.impact }}.</span>
              <button
                class="button-small border border-rose-500/40 hover:stop !px-3 !py-2"
                :disabled="!!installCacheAction"
                title="Remove only the selected DUMB-owned cache scope after confirmation."
                @click="cleanupInstallCache"
              >
                {{ installCacheAction === 'cleanup' ? 'Cleaning...' : 'Clean selected cache' }}
              </button>
            </div>
          </div>
        </details>

        <div class="min-h-0 flex-1 overflow-y-auto p-3">
          <div v-if="updateInventoryLoading" class="p-8 text-center text-sm text-slate-400">
            Loading service update status...
          </div>
          <div v-else-if="!dashboardUpdateRows.length" class="p-8 text-center text-sm text-slate-400">
            No enabled services report manual update support.
          </div>
          <div v-else class="space-y-2">
            <article
              v-for="row in dashboardUpdateRows"
              :key="row.process_name"
              :data-update-process="row.process_name"
              class="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-lg border border-slate-700 bg-slate-800/70 p-3 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center"
              style="background-color: var(--app-bg-soft); border-color: var(--app-border); color: var(--app-text)"
            >
              <input
                v-model="selectedUpdateNames"
                type="checkbox"
                :value="row.process_name"
                :disabled="dashboardUpdateBusy || !dashboardUpdateCanInstall(row)"
                :aria-label="'Select update for ' + row.process_name"
                class="mt-1 size-4 accent-emerald-500 md:mt-0"
                :title="dashboardUpdateStatus(row) === 'blocked' ? 'Review the saved source target on this service page.' : 'Select this update.'"
              />
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-medium text-slate-100">{{ row.display_name || row.process_name }}</span>
                  <span class="rounded-full border px-2 py-0.5 text-[10px] font-medium" style="color: var(--app-text)" :class="updateStatusClass(row)">
                    {{ formatDashboardUpdateStatus(row) }}
                  </span>
                </div>
                <div class="mt-1 text-xs text-slate-400">
                  Current: {{ row.update_status?.current_version || row.current_version || 'unknown' }}
                  <template v-if="row.update_status?.available_version">
                    · Available: <span class="text-slate-200">{{ row.update_status.available_version }}</span>
                  </template>
                </div>
                <div v-if="row.error || row.update_status?.message" class="mt-1 text-xs" style="color: var(--app-text)">
                  {{ row.error || row.update_status.message }}
                </div>
                <div v-if="dashboardMediaProtectionSupported" class="mt-2 space-y-1 text-xs text-slate-300" data-update-protection>
                  <div>{{ row.protection_error || dashboardProtectionSummary(row.protection) }}</div>
                  <div v-if="row.protection_notice" style="color: var(--app-text)">{{ row.protection_notice }}</div>
                  <button
                    type="button"
                    class="button-small border border-sky-500/40 !py-1 !px-2"
                    :disabled="dashboardUpdateBusy || row.protection_loading"
                    :aria-label="'Review protection for ' + row.process_name"
                    @click="inspectDashboardProtection(row)"
                  >{{ row.protection_loading ? 'Checking protection...' : 'Review protection' }}</button>
                  <div v-if="row.protection_details_open && row.protection">
                    <p v-for="server in row.protection.media_servers" :key="server.process_name">
                      {{ server.process_name }}: {{ server.activity?.state || 'unknown' }}
                      <span v-if="server.activity?.active_sessions"> · {{ server.activity.active_sessions }} active streams</span>
                    </p>
                    <p v-if="Array.isArray(row.protection_status?.active)">{{ row.protection_status.active.length }} active protection incident(s).</p>
                    <p>Activity will be checked again before this update. Reviewing does not authorize installation.</p>
                  </div>
                </div>
                <div
                  v-if="updateTimingSupported && formatDashboardUpdateTiming(row.update_status)"
                  class="mt-1 text-xs font-medium"
                  :class="row.update_status?.downtime_status === 'ongoing' ? 'text-rose-200' : 'text-emerald-200'"
                  title="Install is the complete update operation. Downtime is measured from stopping the old service until an application readiness probe succeeds."
                >
                  {{ formatDashboardUpdateTiming(row.update_status) }}
                </div>
              </div>
              <NuxtLink
                :to="{ name: 'services-serviceId', params: { serviceId: row.process_name } }"
                class="col-start-2 text-xs text-sky-300 hover:text-sky-200 md:col-start-auto"
                @click="updatesPanelOpen = false"
              >
                Review service
              </NuxtLink>
            </article>
          </div>
        </div>

        <footer class="border-t border-slate-700 px-4 py-3 text-xs text-slate-400">
          Checking does not restart services. Installing does; DUMB Frontend and DUMB API are ordered last so the dashboard can keep reporting progress as long as possible.
        </footer>
      </section>
    </div>

  </div>
</template>
