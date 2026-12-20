<script setup>
import { onUnmounted } from 'vue'
import useService from "~/services/useService.js";
import { useStatusStore } from "~/stores/status.js";
import { queueInitialStatus } from '~/helper/initialStatus.js'
import {PROCESS_STATUS, SERVICE_ACTIONS} from "~/constants/enums.js";
import {performServiceAction} from "~/composables/serviceActions.js";
import { extractRestartInfo } from "~/helper/restartInfo.js";
import { useConfigStore } from "~/stores/config.js";
import { formatBytes, resourceColorClass } from "~/helper/formatMetrics.js";
import {
  normalizeServiceHealthStatus,
  serviceHealthDotClass,
  serviceHealthTitle,
} from "~/helper/serviceHealth.js";

const { processService } = useService()
const router = useRouter()
const toast = useToast()
const statusStore = useStatusStore()
const configStore = useConfigStore()

const props = defineProps({
  process: { type: Object },
  geekMetrics: { type: Object, default: null },
  databaseHealth: { type: Object, default: null },
  showDragHandle: { type: Boolean, default: false },
  expanded: { type: Boolean, default: false },
  updateStatus: { type: Object, default: null },
  updateLoading: { type: Boolean, default: false },
  uiLaunchUrl: { type: String, default: '' },
})
const emit = defineEmits(['drag-handle-touchstart', 'install-update'])

const status = ref(PROCESS_STATUS.UNKNOWN) // Process status
const health = ref(null)
const healthStatus = ref(null)
const healthReason = ref(null)
const healthDetails = ref(null)
const restartInfo = ref(null)
const autoRestartAllowed = ref(false)
const loading = ref(false) // Loading state
const liveStatusEntry = computed(() => statusStore.statusForService?.(props.process) ?? statusStore.statusByName?.get(props.process?.process_name))
const displayStatus = computed(() => liveStatusEntry.value?.status ?? status.value)
const liveField = (key, fallback) => liveStatusEntry.value && Object.hasOwn(liveStatusEntry.value, key) ? liveStatusEntry.value[key] : fallback
const displayHealth = computed(() => liveField('healthy', health.value))
const displayHealthStatus = computed(() => normalizeServiceHealthStatus(
  liveField('health_status', healthStatus.value),
  displayHealth.value,
))
const displayHealthReason = computed(() => liveField('health_reason', healthReason.value))
const displayHealthDetails = computed(() => liveField('health_details', healthDetails.value))
const displayRestart = computed(() => liveField('restart', restartInfo.value))
const normalizeName = (value) => String(value || '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '')
const isApiService = computed(() => {
  const name = normalizeName(props.process?.process_name)
  return name === 'dumbapi' || name === 'dmbapi'
})
const showServiceControls = computed(() => !isApiService.value)
const statusDotClass = computed(() => {
  if (displayStatus.value === PROCESS_STATUS.RUNNING) {
    return displayHealthStatus.value
      ? serviceHealthDotClass(displayHealthStatus.value)
      : 'bg-green-400'
  }
  if (displayStatus.value === PROCESS_STATUS.STOPPED) return 'bg-slate-500'
  return 'bg-blue-400'
})
const statusTitle = computed(() => {
  if (displayStatus.value === PROCESS_STATUS.RUNNING && displayHealthStatus.value) {
    return serviceHealthTitle(
      displayHealthStatus.value,
      displayHealthReason.value,
      displayHealthDetails.value,
    )
  }
  return `Status: ${displayStatus.value}`
})
const showUpdateAction = computed(() => props.updateStatus?.status === 'update_available')
const updateActionTitle = computed(() => {
  const version = String(props.updateStatus?.available_version || '').trim()
  return version ? `Install update ${version}` : 'Install available update'
})

const pickRestartStat = (stats, keys) => {
  if (!stats || typeof stats !== 'object') return null
  for (const key of keys) {
    if (stats[key] != null) return stats[key]
  }
  return null
}

const toNumber = (value) => {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim().length) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

const formatRestartTime = (value) => {
  if (value == null) return null
  if (typeof value === 'string' && !value.trim()) return null
  const numeric = typeof value === 'number' || typeof value === 'string' ? Number(value) : null
  if (Number.isFinite(numeric)) {
    const ts = numeric < 1e12 ? numeric * 1000 : numeric
    return new Date(ts).toLocaleString()
  }
  const parsed = new Date(value)
  if (!Number.isNaN(parsed.getTime())) return parsed.toLocaleString()
  return null
}

const restartStats = computed(() => {
  const info = displayRestart.value
  if (!info || typeof info !== 'object') return null
  return info.stats || info.restart_stats || info.counters || null
})

const restartEnabledFlag = computed(() => {
  const info = displayRestart.value
  if (!info || typeof info !== 'object') return null
  if (typeof info.enabled === 'boolean') return info.enabled
  if (typeof info.disabled === 'boolean') return !info.disabled
  return null
})

const restartCount = computed(() => {
  const value = pickRestartStat(restartStats.value, [
    'total_restarts',
    'total',
    'count',
    'restarts',
    'restart_attempts',
    'restart_successes',
  ])
  const number = toNumber(value)
  return Number.isFinite(number) ? number : null
})

const restartWindow = computed(() => {
  const value = pickRestartStat(restartStats.value, [
    'window_restarts',
    'window',
    'recent',
    'window_count',
    'recent_restart_attempts',
  ])
  const number = toNumber(value)
  return Number.isFinite(number) ? number : null
})

const unhealthyCount = computed(() => {
  const value = pickRestartStat(restartStats.value, ['unhealthy_count', 'unhealthy'])
  const number = toNumber(value)
  return Number.isFinite(number) ? number : null
})

const unhealthyThreshold = computed(() => {
  const value = pickRestartStat(restartStats.value, ['unhealthy_threshold', 'unhealthy_limit', 'unhealthy_max'])
  const number = toNumber(value)
  return Number.isFinite(number) ? number : null
})

const restartTitle = computed(() => {
  if (restartCount.value == null) return null
  const parts = [`Restarts: ${restartCount.value}`]
  if (restartWindow.value != null) parts.push(`Window: ${restartWindow.value}`)
  if (unhealthyCount.value != null && unhealthyThreshold.value != null) {
    parts.push(`Unhealthy: ${unhealthyCount.value}/${unhealthyThreshold.value}`)
  }
  const last = formatRestartTime(
    pickRestartStat(restartStats.value, ['last_restart', 'last_restart_at', 'last_restart_ts', 'last_restart_time'])
  )
  if (last) parts.push(`Last: ${last}`)
  const reason = pickRestartStat(restartStats.value, [
    'last_exit_reason',
    'last_failure_reason',
    'last_reason',
    'last_trigger',
  ])
  if (reason) parts.push(`Reason: ${reason}`)
  return parts.join(' • ')
})

const showRestartBadge = computed(() => {
  if (restartCount.value == null) return false
  return autoRestartAllowed.value === true
})

const cpuBadgeClass = computed(() => resourceColorClass(props.geekMetrics?.cpu_percent))
const databaseHealthBadgeClass = computed(() => ({
  healthy: 'border-emerald-600/40 bg-emerald-900/30 text-emerald-200',
  observing: 'border-sky-600/40 bg-sky-900/30 text-sky-200',
  collecting: 'border-sky-600/40 bg-sky-900/30 text-sky-200',
  moderate: 'border-amber-600/40 bg-amber-900/30 text-amber-200',
  high: 'border-orange-600/40 bg-orange-900/30 text-orange-200',
  critical: 'border-rose-600/40 bg-rose-900/30 text-rose-200',
  unavailable: 'border-slate-600/50 bg-slate-800 text-slate-300',
}[props.databaseHealth?.pressure] || 'border-slate-600/60 bg-slate-700/40 text-slate-200'))
const databaseHealthBadgeLabel = computed(() => {
  const pressure = String(props.databaseHealth?.pressure || 'unknown')
  const label = pressure.charAt(0).toUpperCase() + pressure.slice(1)
  const score = props.databaseHealth?.score == null ? NaN : Number(props.databaseHealth.score)
  return `DB ${label}${Number.isFinite(score) ? ` ${score}` : ''}`
})
const databaseHealthTitle = computed(() => {
  if (!props.databaseHealth) return ''
  const parts = [
    `Database Health: ${props.databaseHealth.pressure || 'unknown'}`,
    `Score: ${props.databaseHealth.score != null && Number.isFinite(Number(props.databaseHealth.score)) ? Number(props.databaseHealth.score) : '-'}/100`,
  ]
  if (props.databaseHealth.provider) parts.push(`Provider: ${props.databaseHealth.provider}`)
  if (props.databaseHealth.mode) parts.push(`Mode: ${props.databaseHealth.mode}`)
  if (props.databaseHealth.recommendation) parts.push(props.databaseHealth.recommendation)
  return parts.join(' • ')
})

const resolveAutoRestartAllowed = async () => {
  const policy = await configStore.getAutoRestartPolicy()
  const name = props.process?.process_name
  if (!policy || policy.enabled !== true || !name) {
    autoRestartAllowed.value = false
    return
  }
  const services = Array.isArray(policy.services) ? policy.services : []
  autoRestartAllowed.value = services.some((entry) => entry?.process_name === name)
}

const updateStatus = async () => {
  try {
    const data = statusStore.refreshService
      ? await statusStore.refreshService(props.process.process_name)
      : await processService.fetchProcessStatusDetails(props.process.process_name, { includeHealth: true, timeout: 10000 })
    status.value = data.status
    health.value = data.healthy
    healthStatus.value = data.health_status
    healthReason.value = data.health_reason
    healthDetails.value = data.health_details
    restartInfo.value = extractRestartInfo(data)
  } catch (e) {
    console.error("Failed to get process status:", e);
  }
}
const executeAction = async (selectedAction) => {
  loading.value = true; // Start loading spinner
  status.value = PROCESS_STATUS.UNKNOWN
  try {

    await performServiceAction(props.process.process_name, selectedAction, (processResponse) => {
      if (processResponse?.status === 'protection_required') {
        toast.error({ title: 'Playback protected', message: 'Open the service to review active playback and confirm.' })
        return
      }
      updateStatus()
      toast.success({ title: 'Success!', message: `${processResponse.process_name} ${processResponse.status}` })
    })
  } catch (err) {
    console.error(`Failed to execute action: ${err.message}`);
    toast.error({ title: 'Error!', message: err.message })
  } finally {
    loading.value = false; // Stop loading spinner
  }
}

const goToService = () => {
  router.push({name: 'services-serviceId', params: { serviceId: props.process.process_name}})
}

let mounted = false
onMounted(() => {
  mounted = true
  queueInitialStatus(() => {
    if (!mounted || statusStore.installationPaused || loading.value) return
    if (statusStore.status === 'connected' && liveStatusEntry.value?.status) return
    return updateStatus()
  })
  resolveAutoRestartAllowed();
})
onUnmounted(() => { mounted = false })

watch(() => props.process?.process_name, () => {
  resolveAutoRestartAllowed();
})
</script>

<template>
  <div
    class="w-full bg-gray-800 rounded-lg shadow-md p-2.5 md:p-3 flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between hover:bg-gray-800/70 min-w-0 text-left"
    @click="goToService"
  >
    <span class="flex flex-col gap-1 min-w-0 flex-1 sm:flex-row sm:items-center sm:gap-2">
      <span class="flex items-center gap-1.5 md:gap-2 min-w-0">
        <span v-if="expanded" aria-hidden="true" class="material-symbols-rounded opacity-70">{{ /postgres|database|redis/i.test(process.process_name) ? 'database' : /plex|emby|jellyfin/i.test(process.process_name) ? 'movie' : 'dns' }}</span>
        <span
          :class="statusDotClass"
          :data-service-status="displayStatus"
          :title="statusTitle"
          class="w-3 h-3 md:w-4 md:h-4 rounded-full flex-none"
        />
        <button type="button" class="text-sm md:text-lg font-bold leading-tight break-words min-w-0 text-left" @click.stop="goToService">{{ process.process_name }}</button>
        <span v-if="loading" class="material-symbols-rounded !text-[22px] animate-spin shrink-0">cached</span>
      </span>
      <span class="flex items-center gap-1.5 flex-wrap min-w-0">
        <span v-if="expanded" class="text-xs break-words">
          {{ displayStatus }} · {{ displayHealthStatus || 'No health report' }}
          <span v-if="displayHealthReason" class="block opacity-80">{{ displayHealthReason }}</span>
        </span>
        <span
          v-if="showRestartBadge"
          class="text-[10px] md:text-[11px] px-1.5 py-0.5 rounded-full border border-slate-600/60 bg-slate-700/40 text-slate-200 shrink-0"
          :title="restartTitle || ''"
        >
          R {{ restartCount }}
        </span>
        <template v-if="geekMetrics">
          <span
            class="text-[10px] font-mono px-1.5 py-0.5 rounded-full border"
            :class="cpuBadgeClass"
            :title="`CPU: ${geekMetrics.cpu_percent?.toFixed(1) ?? '-'}%`"
          >
            {{ Math.round(geekMetrics.cpu_percent ?? 0) }}%
          </span>
          <span
            v-if="geekMetrics.rss != null"
            class="text-[10px] font-mono px-1.5 py-0.5 rounded-full border border-slate-600/60 bg-slate-700/40 text-slate-200 shrink-0"
            :title="`Memory RSS: ${formatBytes(geekMetrics.rss)}`"
          >
            {{ formatBytes(geekMetrics.rss) }}
          </span>
        </template>
        <span
          v-if="databaseHealth"
          class="text-[10px] font-mono px-1.5 py-0.5 rounded-full border shrink-0"
          :class="databaseHealthBadgeClass"
          :title="databaseHealthTitle"
        >
          {{ databaseHealthBadgeLabel }}
        </span>
      </span>
    </span>

    <span class="flex items-center gap-2 self-end sm:self-center shrink-0">
      <span
        v-if="showDragHandle"
        class="material-symbols-rounded !text-[18px] text-slate-400"
        title="Drag to reorder tiles"
        @click.stop.prevent
        @touchstart.stop.prevent="emit('drag-handle-touchstart', $event)"
      >
        drag_indicator
      </span>

      <!--ACTION BUTTONS-->
      <VTooltip v-if="uiLaunchUrl">
        <a
          :href="uiLaunchUrl"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="`Open ${process.process_name} in New Tab`"
          :title="`Open ${process.process_name} in New Tab`"
          class="px-2 py-1.5 rounded bg-white/10 hover:bg-white/20"
          draggable="false"
          data-service-launch
          @click.stop
          @pointerdown.stop
          @touchstart.stop
          @dragstart.stop.prevent
        >
          <span class="material-symbols-rounded !text-[22px]" aria-hidden="true">open_in_new</span>
        </a>
        <template #popper>Open in New Tab</template>
      </VTooltip>
      <template v-if="showServiceControls">
        <VTooltip>
          <button class="px-2 py-1.5 rounded bg-white/10 hover:bg-white/20" :disabled="displayStatus === PROCESS_STATUS.RUNNING || loading" @click.stop="executeAction(SERVICE_ACTIONS.START)">
            <span class="material-symbols-rounded !text-[22px] font-fill">play_arrow</span>
          </button>

          <template #popper>
            Start service
          </template>
        </VTooltip>
        <VTooltip>
          <button class="px-2 py-1.5 rounded bg-white/10 hover:bg-white/20" :disabled="displayStatus === PROCESS_STATUS.STOPPED || loading" @click.stop="executeAction(SERVICE_ACTIONS.STOP)">
            <span class="material-symbols-rounded !text-[22px] font-fill">stop</span>
          </button>

          <template #popper>
            Stop service
          </template>
        </VTooltip>
        <VTooltip>
          <button class="px-2 py-1.5 rounded bg-white/10 hover:bg-white/20" :disabled="loading" @click.stop="executeAction(SERVICE_ACTIONS.RESTART)">
            <span class="material-symbols-rounded !text-[22px] font-fill">refresh</span>
          </button>

          <template #popper>
            Restart service
          </template>
        </VTooltip>
      </template>
      <VTooltip v-if="showUpdateAction">
        <button
          class="px-2 py-1.5 rounded bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-60"
          :disabled="loading || updateLoading"
          @click.stop="emit('install-update')"
        >
          <span
            class="material-symbols-rounded !text-[22px]"
            :class="updateLoading ? 'animate-spin' : 'font-fill'"
          >
            {{ updateLoading ? 'sync' : 'download' }}
          </span>
        </button>

        <template #popper>
          {{ updateActionTitle }}
        </template>
      </VTooltip>
    </span>
  </div>
</template>
