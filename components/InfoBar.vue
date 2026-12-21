<script setup>
import { useLocalStorage } from '@vueuse/core'
import { useMetricsStore } from "~/stores/metrics.js"

const router = useRouter()
const route = useRoute()
const metricsStore = useMetricsStore()
const cpuWarnThreshold = useLocalStorage('metrics.cpuWarnThreshold', 85)
const memWarnThreshold = useLocalStorage('metrics.memWarnThreshold', 85)
const diskWarnThreshold = useLocalStorage('metrics.diskWarnThreshold', 90)
const alertsEnabled = useLocalStorage('metrics.alertsEnabled', true)
const databaseHealthAlertsEnabled = useLocalStorage('metrics.databaseHealthAlertsEnabled', false)
const databaseHealthAlertLevel = useLocalStorage('metrics.databaseHealthAlertLevel', 'high')
const databasePressureRank = { moderate: 1, high: 2, critical: 3 }

const metricsAvailable = computed(() => Boolean(metricsStore.latestSnapshot))

const toggleSettingsPage = () => {
  if (route.path === "/settings") {
    router.push({ name: 'index' })
  } else {
    router.push({ name: 'settings' })
  }
}

const toggleMetricsPage = () => {
  if (route.path === "/metrics") {
    router.push({ name: 'index' })
  } else {
    router.push({ name: 'metrics' })
  }
}

const alerts = computed(() => {
  if (!alertsEnabled.value) return []
  const snapshot = metricsStore.latestSnapshot
  if (!snapshot?.system) return []
  const list = []
  if (snapshot.system.cpu_percent != null && snapshot.system.cpu_percent >= cpuWarnThreshold.value) {
    list.push('CPU')
  }
  if (snapshot.system.mem?.percent != null && snapshot.system.mem.percent >= memWarnThreshold.value) {
    list.push('Memory')
  }
  const filesystems = snapshot.system.filesystems?.length
    ? snapshot.system.filesystems
    : [{ ...snapshot.system.disk, path: snapshot.system.disk?.path || '/' }]
  filesystems.forEach((filesystem) => {
    if (filesystem?.percent != null && filesystem.percent >= diskWarnThreshold.value) {
      list.push(`Disk: ${filesystem.path || '/'}`)
    }
  })
  if (databaseHealthAlertsEnabled.value) {
    const minimum = databasePressureRank[databaseHealthAlertLevel.value] ?? databasePressureRank.high
    const databaseServices = snapshot.database_health?.services || []
    databaseServices.forEach((service) => {
      if (!service?.monitoring_enabled) return
      const rank = databasePressureRank[service.pressure] ?? 0
      if (rank >= minimum) list.push(`DB: ${service.process_name}`)
    })
  }
  return list
})

</script>

<template>
  <nav class="quick-app-actions w-full flex gap-2 items-center justify-end" aria-label="Quick navigation">

    <button
      v-if="metricsAvailable"
      class="dumb-button quick-app-action group relative"
      :aria-current="route.path === '/metrics' ? 'page' : undefined"
      :aria-label="alerts.length ? `Metrics, alerts for ${alerts.join(', ')}` : 'Metrics'"
      @click="toggleMetricsPage()"
      :title="alerts.length ? `Alerts: ${alerts.join(', ')}` : 'Metrics'"
    >
      <span
        class="material-symbols-rounded !text-[16px] rotate-0 group-hover:-rotate-12 transform transition ease-in-out duration-200">monitoring</span>
      <span
        v-if="alerts.length"
        class="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 border border-gray-900"
        aria-hidden="true"
      ></span>
    </button>
    <button class="dumb-button quick-app-action group" :aria-current="route.path === '/settings' ? 'page' : undefined" aria-label="Settings" title="Settings" @click="toggleSettingsPage()">
      <span
        class="material-symbols-rounded !text-[16px] rotate-0 group-hover:rotate-90 transform transition ease-in-out duration-200">settings</span>
    </button>
  </nav>
</template>

<style scoped>
.quick-app-actions { min-height: 2.6rem; }
.quick-app-action { width: 2.55rem; min-height: 2.55rem; padding: .45rem; border-color: var(--app-border-soft); background: color-mix(in srgb, var(--app-surface) 85%, transparent); color: var(--app-text-muted); }
.quick-app-action:hover, .quick-app-action[aria-current='page'] { border-color: color-mix(in srgb, var(--dashboard-signal) 50%, var(--app-border)); background: color-mix(in srgb, var(--dashboard-signal) 10%, var(--app-surface)); color: var(--dashboard-signal); }
.quick-app-action .material-symbols-rounded { transition: transform 180ms ease; }
.quick-app-action[aria-current='page'] .material-symbols-rounded { transform: scale(1.06); }
@media (prefers-reduced-motion: reduce) { .quick-app-action .material-symbols-rounded { transition: none; } }
</style>
