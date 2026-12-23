<script setup>
import { onUnmounted } from 'vue'
import { queueInitialStatus } from '~/helper/initialStatus.js'
import useService from "~/services/useService.js";
import { useStatusStore } from "~/stores/status.js";
import {PROCESS_STATUS, SERVICE_ACTIONS} from "~/constants/enums.js";
import {performServiceAction} from "~/composables/serviceActions.js";
import { extractRestartInfo } from "~/helper/restartInfo.js";
import { useConfigStore } from "~/stores/config.js";
import { serviceBrandUrl, serviceSymbol, serviceSymbolColor } from '~/helper/serviceBrands.js'
import { serviceDisplayName } from '~/helper/cliDebridIdentity.js'
import { cardUpdate } from '~/helper/cardPolicies.js'
import { formatBytes, resourceColorClass } from "~/helper/formatMetrics.js";
import {
  normalizeServiceHealthStatus,
  serviceHealthLabel,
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
  reorderEnabled: { type: Boolean, default: false },
  canMoveUp: { type: Boolean, default: false },
  canMoveDown: { type: Boolean, default: false },
  reorderBusy: { type: Boolean, default: false },
  touchReorderUnlocked: { type: Boolean, default: false },
  protectionLabel: { type: String, default: null },
  expanded: { type: Boolean, default: false },
  updateStatus: { type: Object, default: null },
  updateLoading: { type: Boolean, default: false },
  uiLaunchUrl: { type: String, default: '' },
})
const emit = defineEmits(['drag-handle-touchstart', 'install-update', 'move-service-up', 'move-service-down'])

const status = ref(PROCESS_STATUS.UNKNOWN) // Process status
const health = ref(null)
const healthStatus = ref(null)
const healthReason = ref(null)
const healthDetails = ref(null)
const restartInfo = ref(null)
const autoRestartAllowed = ref(false)
const loading = ref(false) // Loading state
const liveStatusEntry = computed(() => statusStore.statusForService?.(props.process) ?? statusStore.statusByName?.get(props.process?.process_name))
const updatePolicy = computed(() => cardUpdate(props.process?.config, props.updateStatus ?? props.process?.update_status))
const displayStatus = computed(() => liveStatusEntry.value?.status ?? status.value)
const liveField = (key, fallback) => liveStatusEntry.value && Object.hasOwn(liveStatusEntry.value, key) ? liveStatusEntry.value[key] : fallback
const displayHealth = computed(() => liveField('healthy', health.value))
const displayHealthStatus = computed(() => normalizeServiceHealthStatus(
  liveField('health_status', healthStatus.value),
  displayHealth.value,
))
const displayHealthLabel = computed(() => serviceHealthLabel(displayHealthStatus.value))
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
const serviceIcon = computed(() => serviceSymbol(props.process))
const serviceLogoFailed = ref(false)
const serviceName = computed(() => serviceDisplayName(props.process))
const serviceLogoUrl = computed(() => serviceLogoFailed.value ? '' : serviceBrandUrl(props.process))
const serviceMotionKey = computed(() => normalizeName(props.process?.config_key || props.process?.process_name))
const serviceMotionAccents = Object.freeze({
  jellyfin: '#00a4dc', plex: '#e5a00d', emby: '#52b54b', silo: '#48d597',
  audiobookshelf: '#f19b38', kavita: '#6650e8', navidrome: '#c945f3', kometa: '#e04a70',
  pulsarr: '#ff4d8d', tautulli: '#ff6c5c', mediastorm: '#66d5f3',
  sonarr: '#35c759', radarr: '#f18a32', sportarr: '#f43f5e', lidarr: '#00b4f0', readarr: '#5eae53',
  whisparr: '#f45e9a', prowlarr: '#e2b50e', bazarr: '#44a5f5', chaptarr: '#d975e8',
  cleanuparr: '#84cc16', neutarr: '#38bdf8', seerr: '#9b7bf7', overseerr: '#9b7bf7',
  zilean: '#e34d59', jackett: '#efb348', flaresolverr: '#f26836',
  sabnzbd: '#198f50', qbittorrent: '#2f67ba', transmission: '#d84c3f', deluge: '#d5853c',
  slskd: '#8f6df2', rclone: '#3f8cff',
  riven: '#4f80ff', decypharr: '#19b9d1', infinidysk: '#38bdf8', altmount: '#35c5d6',
  clidebrid: '#52bfff', clyde: '#52bfff', aiostreams: '#9b7bf7', zurg: '#4f80ff', dumb: '#38bdf8',
  dumbapi: '#38bdf8', dumbapiservice: '#38bdf8', dumbfrontend: '#22d3ee',
  postgresql: '#336791', postgres: '#336791', redis: '#dc514a', mariadb: '#365d96',
  mysql: '#00758f', pgadmin: '#e3523b', traefik: '#24a1c1', traefikproxyadmin: '#24a1c1',
  cloudflare: '#f38020', cloudflared: '#f38020', authelia: '#ec6c2c', profilarr: '#a78bfa',
  maintainerr: '#a78bfa',
})
const serviceMotionFamily = computed(() => {
  const key = serviceMotionKey.value
  if (/^(dumb|dmb)(api|frontend)?(service)?$/.test(key)) return 'bridge'
  if (/^(jellyfin|plex|emby|silo|audiobookshelf|kavita|navidrome|kometa|pulsarr|tautulli|mediastorm)/.test(key)) return 'library'
  if (/^(sonarr|radarr|lidarr|sportarr|readarr|whisparr|bazarr|chaptarr|cleanuparr|neutarr|seerr|overseerr|jellyseerr|maintainerr|profilarr)/.test(key)) return 'catalog'
  if (/^(prowlarr|zilean|flaresolverr|jackett)/.test(key)) return 'discovery'
  if (/^(sabnzbd|qbittorrent|transmission|deluge|aria2|slskd|rclone)/.test(key)) return 'transfer'
  if (/^(riven|decypharr|altmount|infinidysk|clidebrid|clyde|aiostreams|zurg)/.test(key)) return 'bridge'
  if (/^(postgres|redis|mariadb|mysql|sqlite|pgadmin)/.test(key)) return 'data'
  return 'platform'
})
const serviceMotionStyle = computed(() => {
  // Give each tile its own phase so the dashboard does not pulse in lockstep.
  const key = serviceMotionKey.value
  let hash = 0
  for (const char of key) hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0
  const accent = Object.entries(serviceMotionAccents)
    .sort(([a], [b]) => b.length - a.length)
    .find(([name]) => key.startsWith(name))?.[1]
  const familyAccents = {
    library: '#38d7d0', catalog: '#8b8bff', discovery: '#38d7d0',
    transfer: '#48d597', bridge: '#52bfff', data: '#f0b968', platform: '#a78bfa',
  }
  return {
    '--service-motion-delay': `${-(Math.abs(hash) % 18) / 10}s`,
    '--service-motion-accent': accent || familyAccents[serviceMotionFamily.value] || familyAccents.platform,
  }
})
const showServiceControls = computed(() => !isApiService.value)
const statusDotClass = computed(() => {
  if (displayStatus.value === PROCESS_STATUS.RUNNING) {
    return displayHealthStatus.value
      ? serviceHealthDotClass(displayHealthStatus.value)
      : 'bg-green-400'
  }
  if (displayStatus.value === PROCESS_STATUS.STOPPED) return 'bg-red-400'
  return 'bg-yellow-400'
})
const statusTitle = computed(() => {
  if (displayHealthStatus.value) {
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
const updateAvailableLabel = computed(() => {
  const version = String(props.updateStatus?.available_version || '').trim()
  return version ? `Update available: ${version}` : 'Update available'
})
const serviceOpenLabel = computed(() => {
  const base = `Open ${serviceName.value}; status ${displayStatus.value}; health ${displayHealthLabel.value}`
  return showUpdateAction.value ? `${base}; ${updateAvailableLabel.value}` : base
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
  const score = props.databaseHealth.score == null ? NaN : Number(props.databaseHealth.score)
  const parts = [
    `Database Health: ${props.databaseHealth.pressure || 'unknown'}`,
    `Score: ${Number.isFinite(score) ? score : '-'}/100`,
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
    statusStore.setStatusForService?.({
      ...data,
      process_name: data?.process_name || props.process.process_name,
    })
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
      updateStatus()
      toast.success({ title: 'Success!', message: `${processResponse.process_name} ${processResponse.status}` })
    })
  } catch (err) {
    console.error(`Failed to execute action: ${err.message}`);
    toast.error({ title: 'Error!', message: err?.message || 'An error occurred while performing the action.' })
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
  <article
    class="service-tile"
    :data-service-status="displayStatus"
    :data-health-status="displayHealthStatus || 'unknown'"
    :data-service-motion="serviceMotionFamily"
    :data-service-motion-key="serviceMotionKey"
    :style="serviceMotionStyle"
  >
    <button
      type="button"
      class="service-tile__open"
      :aria-label="serviceOpenLabel"
      @click="goToService"
    >
      <span class="service-tile__identity">
        <span class="service-tile__symbol" aria-hidden="true">
          <span class="service-tile__motion" />
          <img v-if="serviceLogoUrl" :src="serviceLogoUrl" alt="" loading="lazy" decoding="async" @error="serviceLogoFailed = true" />
          <span v-else class="material-symbols-rounded" :style="{ color: serviceSymbolColor(props.process) }">{{ serviceIcon }}</span>
        </span>
        <span class="service-tile__name">{{ serviceName }}</span>
        <span
          v-if="showUpdateAction"
          class="service-tile__update-indicator"
          :title="updateAvailableLabel"
          :aria-label="updateAvailableLabel"
        >
          <span class="material-symbols-rounded" aria-hidden="true">north</span>
        </span>
        <span v-if="loading" class="material-symbols-rounded service-tile__loading animate-spin" aria-label="Refreshing status">cached</span>
      </span>
      <span class="service-tile__badges">
        <span class="service-tile__status" :data-service-status="displayStatus" :title="statusTitle">
          <span :class="statusDotClass" class="service-tile__status-dot" aria-hidden="true" />
          {{ displayStatus }}
        </span>
        <span
          class="service-tile__badge service-tile__badge--health"
          :data-health-status="displayHealthStatus || 'unknown'"
        >
          Health: {{ displayHealthLabel }}
        </span>
        <span
          v-if="!expanded && showRestartBadge && restartCount > 0"
          class="service-tile__badge"
          :title="restartTitle || ''"
        >
          {{ restartCount }} restarts
        </span>
        <template v-if="geekMetrics">
          <span
            class="service-tile__badge service-tile__badge--metric"
            v-if="Number.isFinite(geekMetrics.cpu_percent)"
            :class="cpuBadgeClass"
            :title="`CPU: ${geekMetrics.cpu_percent?.toFixed(1) ?? '-'}%`"
          >
            {{ expanded ? geekMetrics.cpu_percent.toFixed(1) : Math.round(geekMetrics.cpu_percent) }}% CPU
          </span>
          <span
            v-if="geekMetrics.rss != null"
            class="service-tile__badge service-tile__badge--metric"
            :title="`Memory RSS: ${formatBytes(geekMetrics.rss)}`"
          >
            {{ formatBytes(geekMetrics.rss) }} memory
          </span>
          <span v-if="expanded && geekMetrics.threads != null" class="service-tile__badge service-tile__badge--metric">
            {{ geekMetrics.threads }} threads
          </span>
        </template>
        <span
          v-if="databaseHealth"
          class="service-tile__badge service-tile__badge--metric"
          :class="databaseHealthBadgeClass"
          :title="databaseHealthTitle"
        >
          {{ databaseHealthBadgeLabel }}
        </span>
      </span>
      <span v-if="expanded" class="service-tile__details">
        <span><small>Version</small>{{ process?.version || 'Unknown' }}</span>
        <span><small>Auto-restart</small>{{ autoRestartAllowed ? 'Enabled' : 'Off' }}</span>
        <span v-if="restartCount != null"><small>Restarts</small>{{ restartCount }}</span>
        <span v-if="process?.config?.port"><small>Port</small>{{ process.config.port }}</span>
        <span v-if="updatePolicy"><small>Auto-update</small>{{ updatePolicy.label }}</span>
        <span v-if="updatePolicy?.next"><small>Next check</small>{{ updatePolicy.next }}</span>
        <span v-if="protectionLabel" class="service-tile__protection">
          <span class="material-symbols-rounded" aria-hidden="true">shield</span>
          <span>Media protection · {{ protectionLabel }}</span>
        </span>
        <span v-if="displayHealthReason" class="service-tile__reason">{{ displayHealthReason }}</span>
      </span>
      <span class="material-symbols-rounded service-tile__open-icon" aria-hidden="true">arrow_outward</span>
    </button>

    <div
      class="service-tile__controls"
      role="group"
      :aria-label="`${serviceName} controls`"
      :aria-busy="reorderBusy ? 'true' : undefined"
    >
      <span
        v-if="showDragHandle && touchReorderUnlocked"
        class="material-symbols-rounded service-tile__drag-handle"
        title="Drag to reorder tiles"
        aria-hidden="true"
        @click.stop.prevent
        @touchstart.stop.prevent="emit('drag-handle-touchstart', $event)"
      >
        drag_indicator
      </span>

      <template v-if="reorderEnabled">
        <VTooltip>
          <button
            type="button"
            class="service-tile__action service-tile__reorder-action"
            :aria-label="`Move ${serviceName} up`"
            :aria-disabled="!canMoveUp || reorderBusy ? 'true' : undefined"
            :disabled="!canMoveUp || reorderBusy"
            :data-reorder-direction="'up'"
            title="Move up"
            @dragstart.stop.prevent
            @click.stop="!reorderBusy && emit('move-service-up')"
          >
            <span class="material-symbols-rounded !text-[20px]" aria-hidden="true">arrow_upward</span>
          </button>
          <template #popper>Move up</template>
        </VTooltip>
        <VTooltip>
          <button
            type="button"
            class="service-tile__action service-tile__reorder-action"
            :aria-label="`Move ${serviceName} down`"
            :aria-disabled="!canMoveDown || reorderBusy ? 'true' : undefined"
            :disabled="!canMoveDown || reorderBusy"
            :data-reorder-direction="'down'"
            title="Move down"
            @dragstart.stop.prevent
            @click.stop="!reorderBusy && emit('move-service-down')"
          >
            <span class="material-symbols-rounded !text-[20px]" aria-hidden="true">arrow_downward</span>
          </button>
          <template #popper>Move down</template>
        </VTooltip>
      </template>

      <span class="flex-1" />
      <VTooltip v-if="uiLaunchUrl">
        <a
          :href="uiLaunchUrl"
          target="_blank"
          rel="noopener noreferrer"
          :aria-label="`Open ${serviceName} in New Tab`"
          :title="`Open ${serviceName} in New Tab`"
          class="service-tile__action"
          draggable="false"
          data-service-launch
          @click.stop
          @pointerdown.stop
          @touchstart.stop
          @dragstart.stop.prevent
        >
          <span class="material-symbols-rounded !text-[20px]" aria-hidden="true">open_in_new</span>
        </a>
        <template #popper>Open in New Tab</template>
      </VTooltip>
      <template v-if="showServiceControls">
        <VTooltip>
          <button type="button" class="service-tile__action" :aria-label="`Start ${serviceName}`" :disabled="displayStatus === PROCESS_STATUS.RUNNING || loading" @click="executeAction(SERVICE_ACTIONS.START)">
            <span class="material-symbols-rounded !text-[20px] font-fill" aria-hidden="true">play_arrow</span>
          </button>
          <template #popper>Start service</template>
        </VTooltip>
        <VTooltip>
          <button type="button" class="service-tile__action" :aria-label="`Stop ${serviceName}`" :disabled="displayStatus === PROCESS_STATUS.STOPPED || loading" @click="executeAction(SERVICE_ACTIONS.STOP)">
            <span class="material-symbols-rounded !text-[20px] font-fill" aria-hidden="true">stop</span>
          </button>
          <template #popper>Stop service</template>
        </VTooltip>
        <VTooltip>
          <button type="button" class="service-tile__action" :aria-label="`Restart ${serviceName}`" :disabled="loading" @click="executeAction(SERVICE_ACTIONS.RESTART)">
            <span class="material-symbols-rounded !text-[20px] font-fill" aria-hidden="true">refresh</span>
          </button>
          <template #popper>Restart service</template>
        </VTooltip>
      </template>

      <VTooltip v-if="showUpdateAction">
        <button
          type="button"
          class="service-tile__action service-tile__action--update"
          :aria-label="updateActionTitle"
          :disabled="loading || updateLoading"
          @click="emit('install-update')"
        >
          <span
            class="material-symbols-rounded !text-[20px]"
            :class="updateLoading ? 'animate-spin' : 'font-fill'"
            aria-hidden="true"
          >{{ updateLoading ? 'sync' : 'download' }}</span>
        </button>
        <template #popper>{{ updateActionTitle }}</template>
      </VTooltip>
    </div>
  </article>
</template>
