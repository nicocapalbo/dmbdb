<script setup>
import { provide } from 'vue'
import { useLocalStorage } from '@vueuse/core'
import { useProcessesStore } from "~/stores/processes.js";
import { useMetricsStore } from "~/stores/metrics.js";
import { useStatusStore } from "~/stores/status.js";
import { useAuthStore } from "~/stores/auth.js";
import { useAppearance } from "~/composables/useAppearance.js";
import axios from "axios";
import InstallationBackupActivityBanner from '~/components/InstallationBackupActivityBanner.vue'
import StartupStatusBanner from "~/components/StartupStatusBanner.vue"
import { setupErrorText } from "~/helper/setupArrangements.js"
import { installationActivityJob } from '~/helper/installationServiceStatus.js'
import { initialInstallationBackupActivity } from '~/helper/installationBackupActivity.js'
import { initialInstallationBackupState } from '~/helper/installationBackupController.js'
import { rcloneOptimizerNotificationKind } from '~/helper/rcloneOptimizer.js'
import { STARTUP_READINESS_ACTIONS, shouldPollStartupStatus, shouldShowStartupBanner, startupCanRecheck, startupHistorySubject } from '~/helper/startupStatus.js'
import { useStartupHistoryPreferencesStore } from '~/stores/startupHistoryPreferences.js'
import { useNoticePreferencesStore } from '~/stores/noticePreferences.js'
import { capabilitiesRepository } from '~/services/capabilities.js'
import NoticePreferencesStatus from '~/components/NoticePreferencesStatus.vue'

const processesStore = useProcessesStore()
const metricsStore = useMetricsStore()
const minimalMode = useLocalStorage('dumb.minimalMode', false)
const statusStore = useStatusStore()
const authStore = useAuthStore()
const noticePreferences = useNoticePreferencesStore()
const startupHistoryPreferences = useStartupHistoryPreferencesStore()
const route = useRoute()
const toast = useToast()
const { initAppearance, receiveSharedTheme } = useAppearance()
watch(() => statusStore.appearanceTheme, theme => receiveSharedTheme(theme), { immediate: true })
const backupActivity = useState('installationBackupActivity', initialInstallationBackupActivity)
const backupPanel = useState('installationBackupState', initialInstallationBackupState)
watch(() => [backupActivity.value, backupPanel.value.job, authStore.isAuthenticated, authStore.isAuthEnabled, route.path], () => {
  const allowed = !['/login', '/setup'].includes(route.path) && (!authStore.isAuthEnabled || authStore.isAuthenticated) && !backupActivity.value.authorizationRejected
  // Hidden tabs have no open socket but may still have a resume listener.
  if (!allowed) statusStore.disconnect?.()
  statusStore.setInstallationActivity?.(allowed ? installationActivityJob(backupActivity.value, backupPanel.value) : null, { resume: allowed })
}, { immediate: true })
const metricsPollMs = 15000
let metricsRefreshTimer = null
let startupRefreshTimer = null
let startupStatusMounted = false
let rcloneOptimizerRefreshTimer = null
let rcloneOptimizerPollInitialized = false
const startupStatus = ref(null)
const startupLifecycleSupported = ref(null)
const startupStatusError = ref('')
const startupStatusLoading = ref(false)
const startupCapabilities = ref(null)
const startupRechecking = ref(false)
const startupRecheckQueued = ref(false)
let startupEpoch = 0
let startupRequest = null
let startupRequestFinished = Promise.resolve()
let startupRecheckTask = null
let startupFreshnessTimer = null
const startupProofNow = ref(Date.now())
const startupContext = () => ['/login', '/setup'].includes(route.path) ? null : authStore.isAuthEnabled
  ? authStore.isAuthenticated ? 'account:' + (authStore.authMode || 'local') + ':' + (authStore.user?.username || '') : null : 'shared'
const startupHistorySupported = computed(() => startupCapabilities.value?.startup_history_preferences === true && startupCapabilities.value.startup_history_preferences_protocol === 1)
const currentHistorySubject = computed(() => startupHistorySupported.value && !startupStatusError.value ? startupHistorySubject(startupStatus.value, startupProofNow.value) : '')
const startupHistoryHidden = computed(() => !!currentHistorySubject.value && startupHistoryPreferences.ready && startupHistoryPreferences.isHidden('startup_history', currentHistorySubject.value))
const startupRecheckAllowed = computed(() => startupCanRecheck(startupStatus.value, startupCapabilities.value))
const startupPreferenceError = computed(() => currentHistorySubject.value ? startupHistoryPreferences.error : '')
const startupBannerVisible = computed(() => shouldShowStartupBanner(startupStatus.value, {
  error: startupStatusError.value,
  rechecking: startupRechecking.value,
  historyHidden: startupHistoryHidden.value,
  preferenceError: startupPreferenceError.value,
  now: startupProofNow.value,
}))
const changeStartupHistory = async action => {
  const subject = currentHistorySubject.value
  if (!subject || !canPollDashboard() || !startupHistoryPreferences.ready || startupStatusLoading.value || startupStatus.value?.recheck?.state === 'running') return
  await startupHistoryPreferences.change('startup_history', subject, action)
}
const rcloneOptimizerSupported = ref(false)
const rcloneOptimizerStatusKey = 'dumb.rcloneOptimizer.jobStatuses'
const logRequestFailure = (message, error, endpoint) => {
  const status = Number(error?.response?.status)
  const result = Number.isInteger(status) && status >= 100 && status <= 599 ? 'HTTP ' + status : 'no HTTP response'
  console.warn(message + ' (' + result + ' · ' + endpoint + ')')
}

const canPollDashboard = () => startupStatusMounted && import.meta.client
  && document.visibilityState !== 'hidden' && !['/login', '/setup'].includes(route.path)
  && (!authStore.isAuthEnabled || authStore.isAuthenticated)

const syncStartupPolling = () => {
  const enabled = !minimalMode.value && canPollDashboard() && startupLifecycleSupported.value !== false
    && shouldPollStartupStatus(startupStatus.value)
  if (!enabled && startupRefreshTimer) {
    clearInterval(startupRefreshTimer)
    startupRefreshTimer = null
  } else if (enabled && !startupRefreshTimer) {
    startupRefreshTimer = setInterval(refreshStartupStatus, 5000)
  }
}

const handleStartupVisibilityChange = () => {
  syncStartupPolling()
  if (!minimalMode.value && canPollDashboard()) {
    void noticePreferences.ensureLoaded({ force: true })
    if (startupHistorySupported.value) void startupHistoryPreferences.ensureLoaded({ force: true })
  }
  if (!minimalMode.value && canPollDashboard() && shouldPollStartupStatus(startupStatus.value)) void refreshStartupStatus()
}

const refreshRcloneOptimizerJobs = async () => {
  if (!rcloneOptimizerSupported.value || minimalMode.value || !canPollDashboard()) return
  try {
    const { data } = await axios.get('/api/process/rclone-optimizer/jobs', { params: { limit: 20 } })
    const jobs = Array.isArray(data?.jobs) ? data.jobs : []
    let prior = {}
    try { prior = JSON.parse(localStorage.getItem(rcloneOptimizerStatusKey) || '{}') || {} } catch { prior = {} }
    const next = { ...prior }
    for (const job of jobs) {
      const previousStatus = prior[job.job_id]
      next[job.job_id] = job.status
      const notificationKind = rcloneOptimizerNotificationKind(
        previousStatus || (rcloneOptimizerPollInitialized ? 'new' : null),
        job.status
      )
      if (notificationKind === 'success') {
        toast.success({
          title: 'Rclone optimization complete',
          message: `${job.process_name}: the report and recommendation are ready. Nothing was applied automatically.`,
          timeout: 8000
        })
      } else if (notificationKind === 'warning') {
        toast.warning({
          title: 'Rclone optimization stopped',
          message: `${job.process_name}: open the rclone optimizer report for details.`,
          timeout: 8000
        })
      }
    }
    const retained = Object.fromEntries(jobs.map((job) => [job.job_id, next[job.job_id]]))
    localStorage.setItem(rcloneOptimizerStatusKey, JSON.stringify(retained))
    rcloneOptimizerPollInitialized = true
  } catch (err) {
    logRequestFailure('Could not refresh rclone optimizer jobs.', err, '/api/process/rclone-optimizer/jobs')
  }
}

const loadStartupStatus = async ({ recheck = false } = {}) => {
  const requestAllowed = () => recheck
    ? startupStatusMounted && import.meta.client && !!startupContext()
    : canPollDashboard()
  if (!requestAllowed() || startupLifecycleSupported.value === false || startupStatusLoading.value) return
  if (recheck && !startupRecheckAllowed.value) return
  const generation = startupEpoch, origin = startupContext()
  const request = new AbortController()
  startupRequest = request
  let finishRequest
  startupRequestFinished = new Promise(resolve => { finishRequest = resolve })
  const current = () => startupStatusMounted && generation === startupEpoch && origin === startupContext()
  startupStatusLoading.value = true
  let endpoint = '/api/process/startup-status'
  try {
    if (startupLifecycleSupported.value === null) {
      endpoint = '/api/process/capabilities'
      const { data } = await axios.get(endpoint, { timeout: 15000, signal: request.signal })
      if (!current()) return
      startupCapabilities.value = data
      startupLifecycleSupported.value = data?.startup_lifecycle === true
      if (!startupLifecycleSupported.value) { startupStatusError.value = ''; return }
      endpoint = '/api/process/startup-status'
    }
    if (!requestAllowed() || !current()) return
    let response
    if (recheck) {
      endpoint += '/recheck'
      response = await axios.post(endpoint, { expected_startup_id: startupStatus.value.startup_id }, { timeout: 15000, signal: request.signal })
    } else response = await axios.get(endpoint, { timeout: 15000, signal: request.signal })
    if (!current()) return
    startupProofNow.value = Date.now()
    startupStatus.value = response.data
    startupStatusError.value = ''
    if (startupHistorySupported.value) void startupHistoryPreferences.ensureLoaded()
  } catch (error) {
    if (current() && !request.signal.aborted) startupStatusError.value = setupErrorText(error, recheck ? 'Could not recheck startup readiness. Refresh the result before retrying.' : 'Could not load startup readiness. Retry to check the controller.', endpoint)
  } finally {
    if (startupRequest === request) {
      startupRequest = null
      startupStatusLoading.value = false
      syncStartupPolling()
    }
    finishRequest()
  }
}

// Background reads never own the user action. An explicit request joins the
// current read, then submits once against the same startup/account identity.
const refreshStartupStatus = () => startupRechecking.value
  ? startupRecheckTask?.promise : loadStartupStatus()
const requestStartupReadiness = () => {
  if (startupRecheckTask) return startupRecheckTask.promise
  if (!canPollDashboard() || !startupRecheckAllowed.value || startupStatus.value?.recheck?.state === 'running') return
  const task = { generation: startupEpoch, origin: startupContext(), startupId: startupStatus.value.startup_id }
  const pendingRead = startupRequestFinished
  const current = () => startupStatusMounted && startupRecheckTask === task
    && task.generation === startupEpoch && task.origin === startupContext()
  startupRecheckTask = task
  startupRechecking.value = true
  startupRecheckQueued.value = !!startupRequest
  task.promise = (async () => {
    await pendingRead
    if (!current()) return
    if (task.startupId !== startupStatus.value?.startup_id || !startupRecheckAllowed.value) {
      startupStatusError.value = 'The startup state changed before the requested readiness check could begin. Review the current status, then recheck.'
      return
    }
    startupRecheckQueued.value = false
    // Another operator's accepted check is already the same work; follow it.
    if (startupStatus.value?.recheck?.state === 'running') return
    await loadStartupStatus({ recheck: true })
  })().finally(() => {
    if (startupRecheckTask === task) {
      startupRecheckTask = null
      startupRechecking.value = false
      startupRecheckQueued.value = false
      syncStartupPolling()
    }
  })
  return task.promise
}

provide(STARTUP_READINESS_ACTIONS, {
  available: computed(() => !!startupContext() && startupRecheckAllowed.value),
  busy: computed(() => startupRechecking.value || startupStatus.value?.recheck?.state === 'running'),
  disabled: computed(() => startupRechecking.value || startupStatus.value?.recheck?.state === 'running'),
  queued: computed(() => startupRecheckQueued.value),
  request: requestStartupReadiness,
})

watch(startupContext, () => {
  startupEpoch++
  startupRequest?.abort()
  startupRequest = null
  startupRequestFinished = Promise.resolve()
  startupRecheckTask = null
  startupRecheckQueued.value = false
  startupStatus.value = null
  startupCapabilities.value = null
  startupLifecycleSupported.value = null
  startupStatusError.value = ''
  startupStatusLoading.value = false
  startupRechecking.value = false
  if (!startupStatusMounted) return
  syncStartupPolling()
  if (canPollDashboard()) void refreshStartupStatus()
}, { flush: 'sync' })
watch(() => route.path, () => {
  if (!startupStatusMounted) return
  syncStartupPolling()
  if (canPollDashboard() && shouldPollStartupStatus(startupStatus.value)) void refreshStartupStatus()
})

// Let the Metrics page resume its live socket before deciding on a REST fallback.
const resumeMetricsPolling = () => queueMicrotask(refreshMetricsSnapshot)
let metricsPending = false
const metricsAllowed = computed(() => !minimalMode.value && !['/login', '/setup'].includes(route.path)
  && (!authStore.isAuthEnabled || authStore.isAuthenticated) && !backupActivity.value.authorizationRejected)
const needsMetricsPoll = () => startupStatusMounted && !minimalMode.value && metricsAllowed.value && document.visibilityState !== 'hidden'
  && metricsStore.status !== 'connected' && metricsStore.status !== 'connecting'

const refreshMetricsSnapshot = async () => {
  if (metricsPending || !needsMetricsPoll()) return
  metricsPending = true
  const previous = metricsStore.latestSnapshot
  try {
    const response = await axios.get('/api/metrics', { timeout: metricsPollMs })
    if (response?.data && needsMetricsPoll() && metricsStore.latestSnapshot === previous) {
      metricsStore.latestSnapshot = response.data
    }
  } catch (err) {
    logRequestFailure('Could not load metrics.', err, '/api/metrics')
  } finally {
    metricsPending = false
  }
}


watch(metricsAllowed, allowed => {
  if (allowed && startupStatusMounted) resumeMetricsPolling()
})

onMounted(async () => {
  startupStatusMounted = true
  watch(minimalMode, enabled => {
    const appDataAllowed = !['/login', '/setup'].includes(route.path)
      && (!authStore.isAuthEnabled || authStore.isAuthenticated)
    if (enabled) {
      // Service health is essential for the dashboard; keep it at a low rate.
      if (appDataAllowed) statusStore.resume({ interval: 30, health: false })
      metricsStore.disconnect()
      clearInterval(metricsRefreshTimer)
      metricsRefreshTimer = null
      clearInterval(rcloneOptimizerRefreshTimer)
      rcloneOptimizerRefreshTimer = null
      clearInterval(startupRefreshTimer)
      startupRefreshTimer = null
      clearInterval(startupFreshnessTimer)
      startupFreshnessTimer = null
    } else {
      if (appDataAllowed) statusStore.resume({ interval: 2, health: true })
      if (startupStatusMounted) {
        startupFreshnessTimer = setInterval(() => { startupProofNow.value = Date.now() }, 1000)
        void refreshMetricsSnapshot()
        metricsRefreshTimer = setInterval(refreshMetricsSnapshot, metricsPollMs)
        if (rcloneOptimizerSupported.value) rcloneOptimizerRefreshTimer = setInterval(refreshRcloneOptimizerJobs, 5000)
        syncStartupPolling()
      }
    }
  }, { immediate: true })
  if (!minimalMode.value) startupFreshnessTimer = setInterval(() => { startupProofNow.value = Date.now() }, 1000)
  document.addEventListener('visibilitychange', resumeMetricsPolling)
  document.addEventListener('visibilitychange', handleStartupVisibilityChange)
  initAppearance()

  // Note: Auth initialization is handled by the middleware, not here
  // Only load app data if we're authenticated and past the setup/login flow

  // Don't load data if:
  // 1. We're on the setup page (no users exist yet)
  // 2. We're on the login page (not authenticated yet)
  // 3. Auth is enabled but user isn't authenticated
  const isAuthPage = route.path === '/setup' || route.path === '/login'

  if (isAuthPage) {
    console.log('Skipping data load on auth page:', route.path)
    return
  }

  // If auth is enabled, wait until user is authenticated
  if (authStore.isAuthEnabled && !authStore.isAuthenticated) {
    console.log('Skipping data load - auth required but not authenticated')
    return
  }

  // Start the shared stream early so dashboard cards do not each fetch their
  // own copy of service health while the rest of the shell loads.
  statusStore.resume({ interval: minimalMode.value ? 30 : 2, health: !minimalMode.value })
  void noticePreferences.ensureLoaded()

  try {
    await processesStore.getProcesses()
  } catch (err) {
    logRequestFailure('Could not load services.', err, '/api/process')
  }

  if (!minimalMode.value) await refreshStartupStatus()
  try {
    const capabilities = await capabilitiesRepository.getCapabilities(15000)
    rcloneOptimizerSupported.value = capabilities?.rclone_optimizer_infinidysk === true
      || capabilities?.rclone_optimizer_nzbdav === true
    if (rcloneOptimizerSupported.value && !minimalMode.value) {
      await refreshRcloneOptimizerJobs()
      rcloneOptimizerRefreshTimer = setInterval(refreshRcloneOptimizerJobs, 5000)
    }
  } catch (err) {
    logRequestFailure('Could not check optional background features.', err, '/api/process/capabilities')
  }

  syncStartupPolling()

  // Keep app-level alert context without a global metrics websocket.
  if (!minimalMode.value) await refreshMetricsSnapshot()
  if (!minimalMode.value && !metricsRefreshTimer) {
    metricsRefreshTimer = setInterval(() => {
      refreshMetricsSnapshot()
    }, metricsPollMs)
  }

});

onBeforeUnmount(() => {
  startupStatusMounted = false
  startupRecheckTask = null
  startupRecheckQueued.value = false
  clearInterval(startupFreshnessTimer)
  startupFreshnessTimer = null
  startupEpoch++
  startupRequest?.abort()
  startupRequest = null
  document.removeEventListener('visibilitychange', handleStartupVisibilityChange)
  document.removeEventListener('visibilitychange', resumeMetricsPolling)
  if (metricsRefreshTimer) {
    clearInterval(metricsRefreshTimer)
    metricsRefreshTimer = null
  }
  if (startupRefreshTimer) {
    clearInterval(startupRefreshTimer)
    startupRefreshTimer = null
  }
  if (rcloneOptimizerRefreshTimer) {
    clearInterval(rcloneOptimizerRefreshTimer)
    rcloneOptimizerRefreshTimer = null
  }
})

watchEffect(() => {
  useHead({
    titleTemplate: `${processesStore.projectName} Dashboard`,
  });
});
</script>

<template>
  <NuxtLayout>
    <StartupStatusBanner
      v-if="startupContext() && startupLifecycleSupported !== false && startupBannerVisible"
      :status="startupStatus" :error="startupStatusError" :loading="startupStatusLoading"
      :can-recheck="startupRecheckAllowed" :rechecking="startupRechecking" :recheck-queued="startupRecheckQueued"
      :history-sync-pending="!!currentHistorySubject && !startupHistoryPreferences.ready && !startupHistoryPreferences.error"
      :can-dismiss="!!currentHistorySubject && startupHistoryPreferences.ready"
      :preference-loading="startupHistoryPreferences.loading" :preference-saving="startupHistoryPreferences.saving"
      :preference-error="startupPreferenceError"
      @refresh="refreshStartupStatus" @recheck="requestStartupReadiness"
      @dismiss="changeStartupHistory('dismiss')"
      @sync-preferences="startupHistoryPreferences.ensureLoaded({ force: true })"
    />
    <InstallationBackupActivityBanner />
    <NoticePreferencesStatus v-if="!['/login', '/setup'].includes(route.path) && (!authStore.isAuthEnabled || authStore.isAuthenticated)" />
    <NuxtPage />
    <InfiniDyskMigrationNotice />
    <InfiniDyskV2Notice />
  </NuxtLayout>
</template>
