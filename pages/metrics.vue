<script setup>
import { shallowRef, triggerRef, toRaw } from 'vue'
import { useLocalStorage, useSessionStorage } from '@vueuse/core'
import { configRepository } from '~/services/config.js'
import { capabilitiesRepository } from '~/services/capabilities.js'
import axios from 'axios'
import {
  databaseProbeLatency,
  databaseSignalCount,
  databaseSize,
  databaseWalSize,
  nextDatabaseHealthSort,
  sortDatabaseHealthServices,
} from '~/helper/databaseHealthSort.js'
const metricsStore = useMetricsStore()
const minimalMode = useLocalStorage('dumb.minimalMode', false)
const metrics = ref(null)
const history = shallowRef([])
const historyTruncated = ref(false)
import { useStatusStore } from '~/stores/status.js'
const liveServices = useStatusStore()
const managedStatus = name => liveServices.statusForService({ process_name: name })
const connectionStatus = ref('disconnected')
const errorMessage = ref(null)
const lastUpdated = ref(null)
const intervalSeconds = 2
const historyEnabled = useLocalStorage('metrics.historyEnabled', true)
const historyHours = useLocalStorage('metrics.historyHours', 6)
const historyLimit = useLocalStorage('metrics.historyLimit', 5000)
const historyBucketSeconds = useLocalStorage('metrics.historyBucketSeconds', 5)
const historyMaxPoints = useLocalStorage('metrics.historyMaxPoints', 600)
const alertsEnabled = useLocalStorage('metrics.alertsEnabled', true)
const databaseHealthAlertsEnabled = useLocalStorage('metrics.databaseHealthAlertsEnabled', false)
const databaseHealthAlertLevel = useLocalStorage('metrics.databaseHealthAlertLevel', 'high')
const expandedDatabaseServices = useLocalStorage('metrics.databaseHealthExpanded', [])
const databaseHealthSortKey = useLocalStorage('metrics.databaseHealthSortKey', 'service')
const databaseHealthSortDir = useLocalStorage('metrics.databaseHealthSortDir', 'asc')
const metricsSettingsOpen = ref(false)
const metricsConfigLoading = ref(false)
const metricsConfigError = ref('')
const metricsConfigSaved = ref(false)
const metricsStorageSupported = ref(false)
const metricsStorageHotActivationSupported = ref(false)
const metricsFilesystemSelectionSupported = ref(false)
const metricsNetworkInterfaceSelectionSupported = ref(false)
const plexStatusMetricSupported = ref(false)
const filesystemCandidates = ref([])
const filesystemCandidatesLoading = ref(false)
const filesystemCandidatesError = ref('')
const customFilesystemPath = ref('')
const networkInterfaceCandidates = ref([])
const networkInterfaceCandidatesLoading = ref(false)
const networkInterfaceCandidatesError = ref('')
const customNetworkInterface = ref('')
const metricsStorageStatus = ref(null)
const metricsStorageLoading = ref(false)
const metricsStorageActivating = ref(false)
const metricsStorageMessage = ref('')
const cloneJson = (value) => JSON.parse(JSON.stringify(value))
const metricsStorageDefaults = {
  provider: 'sqlite',
  sqlite_path: '/config/metrics/metrics.sqlite',
  migrate_jsonl: true,
  postgresql: {
    database: 'dumb_metrics',
    schema: 'public',
    local_retention_days: 7,
    retry_interval_sec: 60,
  },
}
const metricsConfig = reactive({
  filesystem_paths: ['/'],
  network_interfaces: ['all'],
  history_enabled: true,
  history_interval_sec: 5,
  history_retention_days: 1,
  history_max_file_mb: 50,
  history_max_total_mb: 100,
  history_dir: '/config/metrics',
  storage: cloneJson(metricsStorageDefaults),
})
const metricsConfigDraft = reactive(cloneJson(metricsConfig))
const databaseHealthDefaults = {
  enabled: false,
  interval_sec: 60,
  log_tail_bytes: 262144,
  services: {},
}
const replaceReactiveObject = (target, value) => {
  Object.keys(target).forEach((key) => delete target[key])
  Object.assign(target, cloneJson(value))
}
const databaseHealthConfig = reactive(cloneJson(databaseHealthDefaults))
const databaseHealthDraft = reactive(cloneJson(databaseHealthDefaults))
const plexStatusDefaults = {
  enabled: false,
  interval_sec: 300,
}
const plexStatusConfig = reactive(cloneJson(plexStatusDefaults))
const plexStatusDraft = reactive(cloneJson(plexStatusDefaults))
const postgresDraftSelected = computed(() => metricsConfigDraft.storage.provider === 'postgresql')
const postgresCutoverComplete = computed(() => (
  metricsStorageStatus.value?.configured_provider === 'postgresql'
  && metricsStorageStatus.value?.active_provider === 'postgresql'
  && !metricsStorageStatus.value?.fallback_active
))
const postgresTargetChanged = computed(() => (
  metricsConfig.storage.provider !== 'postgresql'
  || metricsConfig.storage.postgresql?.database !== metricsConfigDraft.storage.postgresql?.database
  || metricsConfig.storage.postgresql?.schema !== metricsConfigDraft.storage.postgresql?.schema
))
const postgresActivationPending = computed(() => (
  postgresDraftSelected.value
  && (postgresTargetChanged.value || !postgresCutoverComplete.value)
))
const historyCache = useSessionStorage('metrics.historyCache', {
  hours: null,
  limit: null,
  bucket_seconds: null,
  max_points: null,
  items: [],
  truncated: false,
  stats: null,
  bucket_seconds_effective: null,
  updated_at: null,
})
const historySource = ref('')
const selectedProcess = ref(null)
const selectedProcessKind = ref('managed')
const cpuMode = useLocalStorage('metrics.cpuMode', 'total')
const historyPresets = [1, 6, 12, 24, 72]
const historyPreset = useLocalStorage('metrics.historyPreset', '6')
const historySeriesOverride = shallowRef(null)
const historyTimestampsOverride = shallowRef([])
const historyStatsOverride = ref(null)
const historyBucketEffective = ref(null)
const effectiveBucketSeconds = computed(() => (
  historyBucketEffective.value
  || historyBucketSeconds.value
))
const headerTooltip = ref(null)
const headerTooltipPos = reactive({ x: 0, y: 0 })
const hoverState = reactive({
  cpu: null,
  mem: null,
  disk: null,
  inode: null,
  diskIo: null,
  net: null,
  procCpu: null,
  procRss: null,
  procIo: null,
})
const zoomChart = ref(null)
const zoomHover = ref(null)
const managedSortKey = ref('name')
const managedSortDir = ref('asc')
const externalSortKey = ref('cpu_percent')
const externalSortDir = ref('desc')
const managedTopCount = useLocalStorage('metrics.managedTopCount', 0)
const externalTopCount = useLocalStorage('metrics.externalTopCount', 0)
const managedPinned = useLocalStorage('metrics.managedPinned', [])
const externalPinned = useLocalStorage('metrics.externalPinned', [])
const cpuWarnThreshold = useLocalStorage('metrics.cpuWarnThreshold', 85)
const memWarnThreshold = useLocalStorage('metrics.memWarnThreshold', 85)
const diskWarnThreshold = useLocalStorage('metrics.diskWarnThreshold', 90)
const inodeWarnThreshold = useLocalStorage('metrics.inodeWarnThreshold', 90)
const managedTableRef = ref(null)
const externalTableRef = ref(null)
const managedScrollTop = ref(0)
const externalScrollTop = ref(0)
const rowHeight = 28
const visibleRowCount = 12
const overscanRows = 5

let isUnmounted = false
let historyRequest = 0
let headerPressTimer = null
let headerTooltipTimer = null
let suppressHeaderClickOnce = false
let headerLongPressActive = false
let settingsSaveTimer = null

const metricsConfigKeys = [
  'filesystem_paths',
  'network_interfaces',
  'history_enabled',
  'history_interval_sec',
  'history_retention_days',
  'history_max_file_mb',
  'history_max_total_mb',
  'history_dir',
  'storage',
]

function normalizeProcessCpu(value) {
  if (value == null || Number.isNaN(value)) return null
  if (cpuMode.value === 'per-core') return value
  const cores = system.value?.cpu_count || 0
  if (!cores) return value
  return value / cores
}

function lastValid(values) {
  if (!Array.isArray(values)) return null
  for (let index = values.length - 1; index >= 0; index -= 1) {
    const value = values[index]
    if (value != null && !Number.isNaN(value)) return value
  }
  return null
}

const applyPinned = (items, pinnedList) => {
  if (!pinnedList.length) return items
  const pinned = []
  const rest = []
  items.forEach((item) => {
    if (pinnedList.includes(item?.name)) pinned.push(item)
    else rest.push(item)
  })
  return [...pinned, ...rest]
}

const buildProcessHistoryMap = (items, kind, cpuCount, namesOverride = null) => {
  const snapshots = Array.isArray(items) ? items : []
  const names = new Set()
  if (Array.isArray(namesOverride) && namesOverride.length) {
    namesOverride.forEach((name) => {
      if (name) names.add(name)
    })
  } else {
    const latestList = kind === 'external' ? externalProcesses.value : managedProcesses.value
    latestList.forEach((proc) => names.add(proc.name))
  }
  const result = {}
  names.forEach((name) => {
    result[name] = { cpu: [], rss: [] }
  })
  if (!names.size || !snapshots.length) return result
  snapshots.forEach((snapshot) => {
    const list = kind === 'external' ? (snapshot.external || []) : (snapshot.dumb_managed || [])
    const lookup = new Map(list.map((proc) => [proc.name, proc]))
    names.forEach((name) => {
      const entry = lookup.get(name)
      const cpuValue = entry?.cpu_percent ?? null
      const normalized = cpuMode.value === 'per-core' || !cpuCount ? cpuValue : (cpuValue / cpuCount)
      result[name].cpu.push(normalized)
      result[name].rss.push(entry?.rss ?? null)
    })
  })
  const networkInterfaceNames = []
  items.forEach((item) => {
    ;(item.system?.network_interfaces || []).forEach((interfaceEntry) => {
      if (interfaceEntry?.name && !networkInterfaceNames.includes(interfaceEntry.name)) {
        networkInterfaceNames.push(interfaceEntry.name)
      }
    })
  })
  const networkRateAt = (index, name, key) => {
    const current = (items[index]?.system?.network_interfaces || []).find((entry) => entry?.name === name)
    const currentValue = current?.[key]
    const currentTimestamp = items[index]?.timestamp
    if (currentValue == null || currentTimestamp == null) return ''
    for (let previousIndex = index - 1; previousIndex >= 0; previousIndex -= 1) {
      const previous = (items[previousIndex]?.system?.network_interfaces || []).find((entry) => entry?.name === name)
      const previousValue = previous?.[key]
      const previousTimestamp = items[previousIndex]?.timestamp
      if (previousValue == null || previousTimestamp == null) continue
      const seconds = currentTimestamp - previousTimestamp
      const delta = currentValue - previousValue
      return seconds > 0 && delta >= 0 ? (delta / seconds) * 8 : ''
    }
    return ''
  }
  return result
}

function isPinned(list, name) {
  return list.includes(name)
}

function togglePinned(listRef, name) {
  if (!name) return
  const next = listRef.value.slice()
  const index = next.indexOf(name)
  if (index >= 0) next.splice(index, 1)
  else next.unshift(name)
  listRef.value = next
}

const system = computed(() => metrics.value?.system || null)
const monitoredFilesystems = computed(() => {
  if (Array.isArray(system.value?.filesystems) && system.value.filesystems.length) {
    return system.value.filesystems
  }
  if (!system.value?.disk && !system.value?.inode) return []
  return [{
    ...(system.value.disk || {}),
    path: system.value.disk?.path || '/',
    available: system.value.disk?.percent != null,
    inode: system.value.inode || null,
  }]
})
const monitoredNetworkInterfaces = computed(() => {
  if (Array.isArray(system.value?.network_interfaces) && system.value.network_interfaces.length) {
    return system.value.network_interfaces
  }
  if (!system.value?.net_io) return []
  return [{
    name: 'all',
    available: true,
    is_up: null,
    ...(system.value.net_io || {}),
  }]
})
const managedProcesses = computed(() => metrics.value?.dumb_managed || [])
const externalProcesses = computed(() => metrics.value?.external || [])
const databaseHealth = computed(() => metrics.value?.database_health || null)
const plexStatus = computed(() => metrics.value?.plex_status || null)
const databaseHealthServices = computed(() => databaseHealth.value?.services || [])
const monitoredDatabaseServices = computed(() => (
  databaseHealthServices.value.filter((service) => service.monitoring_enabled)
))
const sortedMonitoredDatabaseServices = computed(() => sortDatabaseHealthServices(
  monitoredDatabaseServices.value,
  databaseHealthSortKey.value,
  databaseHealthSortDir.value,
))
const databasePressureRank = {
  healthy: 0,
  observing: 0,
  collecting: 0,
  moderate: 1,
  high: 2,
  critical: 3,
}
const databaseAlertThresholdRank = computed(() => (
  databasePressureRank[databaseHealthAlertLevel.value] ?? databasePressureRank.high
))
const sortedManagedProcesses = computed(() => {
  const sorted = sortRows(managedProcesses.value, managedSortKey.value, managedSortDir.value)
  return applyPinned(sorted, managedPinned.value)
})
const sortedExternalProcesses = computed(() => {
  const sorted = sortRows(externalProcesses.value, externalSortKey.value, externalSortDir.value)
  return applyPinned(sorted, externalPinned.value)
})
const visibleManagedProcesses = computed(() => {
  if (!managedTopCount.value) return sortedManagedProcesses.value
  return sortedManagedProcesses.value.slice(0, managedTopCount.value)
})
const visibleExternalProcesses = computed(() => {
  if (!externalTopCount.value) return sortedExternalProcesses.value
  return sortedExternalProcesses.value.slice(0, externalTopCount.value)
})
const managedVirtual = computed(() => {
  const items = visibleManagedProcesses.value
  const start = Math.max(0, Math.floor(managedScrollTop.value / rowHeight) - overscanRows)
  const end = Math.min(items.length, start + visibleRowCount + overscanRows * 2)
  return {
    items: items.slice(start, end),
    topPad: start * rowHeight,
    bottomPad: (items.length - end) * rowHeight,
    startIndex: start,
    total: items.length,
  }
})
const externalVirtual = computed(() => {
  const items = visibleExternalProcesses.value
  const start = Math.max(0, Math.floor(externalScrollTop.value / rowHeight) - overscanRows)
  const end = Math.min(items.length, start + visibleRowCount + overscanRows * 2)
  return {
    items: items.slice(start, end),
    topPad: start * rowHeight,
    bottomPad: (items.length - end) * rowHeight,
    startIndex: start,
    total: items.length,
  }
})
const rangeEnd = computed(() => (metrics.value?.timestamp ?? Date.now() / 1000))
const rangeStart = computed(() => rangeEnd.value - historyHours.value * 60 * 60)
const filteredHistory = computed(() => {
  if (!history.value.length) return []
  const start = rangeStart.value
  const end = rangeEnd.value
  return history.value
    .filter((item) => (item.timestamp || 0) >= start && (item.timestamp || 0) <= end)
})
const historySeriesPayload = computed(() => {
  const series = historySeriesOverride.value
  const timestamps = historyTimestampsOverride.value
  if (series && Array.isArray(timestamps) && timestamps.length) {
    const filtered = filterSeriesPayload(series, timestamps, rangeStart.value, rangeEnd.value)
    return insertGapMarkers(filtered.series, filtered.timestamps)
  }
  const built = {
    series: buildHistorySeries(filteredHistory.value),
    timestamps: filteredHistory.value.map((item) => item.timestamp),
  }
  return insertGapMarkers(built.series, built.timestamps)
})
const historySeries = computed(() => historySeriesPayload.value.series)
const historyTimestamps = computed(() => historySeriesPayload.value.timestamps)
const cpuChart = computed(() => padSeriesToRange(historySeries.value.cpu, historyTimestamps.value, rangeStart.value, rangeEnd.value, null))
const memChart = computed(() => padSeriesToRange(historySeries.value.mem, historyTimestamps.value, rangeStart.value, rangeEnd.value, null))
const inodeChart = computed(() => padSeriesToRange(historySeries.value.inode, historyTimestamps.value, rangeStart.value, rangeEnd.value, null))
const diskIoRates = computed(() => {
  if (historySeries.value?.diskReadRate?.length || historySeries.value?.diskWriteRate?.length) {
    return {
      read: historySeries.value.diskReadRate || [],
      write: historySeries.value.diskWriteRate || [],
    }
  }
  if (!filteredHistory.value.length) {
    return { read: [], write: [] }
  }
  const readValues = filteredHistory.value.map((item) => item.system?.disk_io?.read_bytes ?? null)
  const writeValues = filteredHistory.value.map((item) => item.system?.disk_io?.write_bytes ?? null)
  const timestamps = historyTimestamps.value
  return {
    read: buildRateSeriesFromTimestamps(readValues, timestamps),
    write: buildRateSeriesFromTimestamps(writeValues, timestamps),
  }
})
const diskIoChart = computed(() => padSeriesPairToRange(
  diskIoRates.value.read,
  diskIoRates.value.write,
  historyTimestamps.value,
  rangeStart.value,
  rangeEnd.value,
  null
))
const diskIoStats = computed(() => {
  const combined = [...diskIoChart.value.seriesA, ...diskIoChart.value.seriesB].filter((value) => value != null)
  if (!combined.length) return null
  return {
    min: Math.min(...combined),
    max: Math.max(...combined),
  }
})
const netChart = computed(() => padSeriesPairToRange(
  historySeries.value.netSentRate,
  historySeries.value.netRecvRate,
  historyTimestamps.value,
  rangeStart.value,
  rangeEnd.value,
  null
))
const netRateStats = computed(() => {
  const combined = [...netChart.value.seriesA, ...netChart.value.seriesB].filter((value) => value != null)
  if (!combined.length) return null
  return {
    min: Math.min(...combined),
    max: Math.max(...combined),
  }
})
const netLatestRates = computed(() => ({
  sent: lastValid(netChart.value.seriesA),
  recv: lastValid(netChart.value.seriesB),
}))
const netIntervalTotals = computed(() => {
  const items = filteredHistory.value
  if (!items.length) return { sent: null, recv: null }
  let first = null
  let last = null
  items.forEach((item) => {
    if (item?.system?.net_io) {
      if (!first) first = item
      last = item
    }
  })
  const firstSent = first?.system?.net_io?.sent_bytes
  const firstRecv = first?.system?.net_io?.recv_bytes
  const lastSent = last?.system?.net_io?.sent_bytes
  const lastRecv = last?.system?.net_io?.recv_bytes
  if (firstSent == null || lastSent == null || firstRecv == null || lastRecv == null) {
    return { sent: null, recv: null }
  }
  const sent = lastSent - firstSent
  const recv = lastRecv - firstRecv
  return {
    sent: sent >= 0 ? sent : null,
    recv: recv >= 0 ? recv : null,
  }
})
const networkInterfaceRates = computed(() => {
  const result = {}
  monitoredNetworkInterfaces.value.forEach((interfaceEntry) => {
    const name = interfaceEntry.name
    if (!name || name === 'all') return
    const samples = []
    for (let index = filteredHistory.value.length - 1; index >= 0 && samples.length < 2; index -= 1) {
      const item = filteredHistory.value[index]
      const match = (item.system?.network_interfaces || []).find((entry) => entry?.name === name)
      if (match?.sent_bytes == null || match?.recv_bytes == null || item.timestamp == null) continue
      samples.push({ timestamp: item.timestamp, sent: match.sent_bytes, recv: match.recv_bytes })
    }
    if (samples.length < 2) {
      result[name] = { sent: null, recv: null }
      return
    }
    const [latest, previous] = samples
    const seconds = latest.timestamp - previous.timestamp
    const sent = latest.sent - previous.sent
    const recv = latest.recv - previous.recv
    result[name] = {
      sent: seconds > 0 && sent >= 0 ? sent / seconds : null,
      recv: seconds > 0 && recv >= 0 ? recv / seconds : null,
    }
  })
  return result
})
const managedHistoryNames = computed(() => managedVirtual.value.items.map((proc) => proc.name))
const externalHistoryNames = computed(() => externalVirtual.value.items.map((proc) => proc.name))
const managedHistoryMap = computed(() => buildProcessHistoryMap(filteredHistory.value, 'managed', system.value?.cpu_count, managedHistoryNames.value))
const externalHistoryMap = computed(() => buildProcessHistoryMap(filteredHistory.value, 'external', system.value?.cpu_count, externalHistoryNames.value))
const alerts = computed(() => {
  if (!alertsEnabled.value) return []
  const list = []
  if (system.value?.cpu_percent != null && system.value.cpu_percent >= cpuWarnThreshold.value) {
    list.push(`CPU at ${formatPercent(system.value.cpu_percent)}`)
  }
  if (system.value?.mem?.percent != null && system.value.mem.percent >= memWarnThreshold.value) {
    list.push(`Memory at ${formatPercent(system.value.mem.percent)}`)
  }
  monitoredFilesystems.value.forEach((filesystem) => {
    const path = filesystem.path || '/'
    if (filesystem.percent != null && filesystem.percent >= diskWarnThreshold.value) {
      list.push(`Disk ${path} at ${formatPercent(filesystem.percent)}`)
    }
    if (filesystem.inode?.percent != null && filesystem.inode.percent >= inodeWarnThreshold.value) {
      list.push(`Inodes ${path} at ${formatPercent(filesystem.inode.percent)}`)
    }
  })
  if (databaseHealthAlertsEnabled.value) {
    monitoredDatabaseServices.value.forEach((service) => {
      const rank = databasePressureRank[service.pressure] ?? 0
      if (rank >= databaseAlertThresholdRank.value) {
        list.push(`Database ${service.process_name}: ${service.pressure} (${service.score})`)
      }
    })
  }
  if (
    plexStatus.value?.enabled
    && plexStatus.value?.available
    && !plexStatus.value?.operational
  ) {
    list.push(`Plex cloud: ${plexStatus.value.description || 'service disruption reported'}`)
  }
  return list
})
const selectedProcessHistory = computed(() => {
  if (!selectedProcess.value) return []
  return filteredHistory.value.map((item) => {
    const list = selectedProcessKind.value === 'external'
      ? (item.external || [])
      : (item.dumb_managed || [])
    const entry = list.find((proc) => proc.name === selectedProcess.value)
    return {
      timestamp: item.timestamp,
      cpu: normalizeProcessCpu(entry?.cpu_percent ?? null),
      rss: entry?.rss ?? null,
      ioRead: entry?.disk_io?.read_bytes ?? null,
      ioWrite: entry?.disk_io?.write_bytes ?? null,
    }
  })
})
const selectedProcessTimestamps = computed(() => selectedProcessHistory.value.map((item) => item.timestamp))
const selectedProcessIoRates = computed(() => {
  if (!selectedProcessHistory.value.length) {
    return { read: [], write: [] }
  }
  const readValues = selectedProcessHistory.value.map((item) => item.ioRead)
  const writeValues = selectedProcessHistory.value.map((item) => item.ioWrite)
  const timestamps = selectedProcessTimestamps.value
  return {
    read: buildRateSeriesFromTimestamps(readValues, timestamps),
    write: buildRateSeriesFromTimestamps(writeValues, timestamps),
  }
})
const selectedCpuChart = computed(() => padSeriesToRange(selectedProcessHistory.value.map((item) => item.cpu), selectedProcessTimestamps.value, rangeStart.value, rangeEnd.value, null))
const selectedRssChart = computed(() => padSeriesToRange(selectedProcessHistory.value.map((item) => item.rss), selectedProcessTimestamps.value, rangeStart.value, rangeEnd.value, null))
const selectedIoChart = computed(() => padSeriesPairToRange(
  selectedProcessIoRates.value.read,
  selectedProcessIoRates.value.write,
  selectedProcessTimestamps.value,
  rangeStart.value,
  rangeEnd.value,
  null
))

const cpuStats = computed(() => seriesStats(historySeries.value.cpu))
const memStats = computed(() => seriesStats(historySeries.value.mem))
const inodeStats = computed(() => seriesStats(historySeries.value.inode))
const selectedCpuStats = computed(() => seriesStats(selectedProcessHistory.value.map((item) => item.cpu)))
const selectedRssStats = computed(() => seriesStats(selectedProcessHistory.value.map((item) => item.rss)))
const selectedIoReadStats = computed(() => seriesStats(selectedProcessIoRates.value.read))
const selectedIoWriteStats = computed(() => seriesStats(selectedProcessIoRates.value.write))

const statusClass = computed(() => {
  if (connectionStatus.value === 'connected') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
  if (connectionStatus.value === 'connecting') return 'bg-amber-500/20 text-amber-300 border-amber-500/40'
  return 'bg-rose-500/20 text-rose-300 border-rose-500/40'
})

const formatBytes = (value) => {
  if (value == null || Number.isNaN(value)) return '-'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let size = Number(value)
  let unitIndex = 0
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024
    unitIndex += 1
  }
  const precision = size >= 10 || unitIndex === 0 ? 0 : 1
  return `${size.toFixed(precision)} ${units[unitIndex]}`
}

const formatBits = (value) => {
  if (value == null || Number.isNaN(value)) return '-'
  const units = ['b', 'Kb', 'Mb', 'Gb', 'Tb']
  let size = Number(value)
  let unitIndex = 0
  while (size >= 1000 && unitIndex < units.length - 1) {
    size /= 1000
    unitIndex += 1
  }
  const precision = size >= 10 || unitIndex === 0 ? 0 : 1
  return `${size.toFixed(precision)} ${units[unitIndex]}`
}

const formatRate = (value) => {
  if (value == null || Number.isNaN(value)) return '-'
  return `${formatBits(value * 8)}/s`
}

const formatPercent = (value) => {
  if (value == null || Number.isNaN(value)) return '-'
  return `${Number(value).toFixed(1)}%`
}

const formatTimestamp = (value) => {
  if (!value) return '-'
  const date = new Date(value)
  return date.toLocaleTimeString()
}

const formatTooltipTime = (timestamp) => {
  if (!timestamp) return ''
  return new Date(timestamp * 1000).toLocaleString()
}

const formatDateShort = (timestamp) => {
  if (!timestamp) return ''
  return new Date(timestamp * 1000).toLocaleTimeString()
}

const formatBucketRange = (timestamps, index) => {
  if (!timestamps?.length || index == null) return ''
  const current = timestamps[index]
  if (!current) return ''
  const prev = timestamps[index - 1] ?? current
  const next = timestamps[index + 1] ?? current
  const start = (prev + current) / 2
  const end = (current + next) / 2
  return `${formatTooltipTime(start)} → ${formatTooltipTime(end)}`
}

const rangeLabel = computed(() => {
  if (!historyEnabled.value) return 'History disabled'
  const start = rangeStart.value
  const end = rangeEnd.value
  if (!start || !end) return 'No history range'
  return `${formatTooltipTime(start)} → ${formatTooltipTime(end)}`
})

let metricsPageActive = false
const connect = () => {
  if (minimalMode.value || !metricsPageActive || document.visibilityState === 'hidden') {
    metricsStore.disconnect()
    connectionStatus.value = 'disconnected'
    return
  }
  connectionStatus.value = metricsStore.status
  errorMessage.value = metricsStore.error
  metricsStore.resume()
}

const disconnect = () => {
  historyRequest++
  metricsStore.disconnect()
  connectionStatus.value = 'disconnected'
}

const normalizeSeriesPayload = (series) => {
  if (!series || typeof series !== 'object') return null
  return {
    cpu: Array.isArray(series.cpu) ? series.cpu : [],
    mem: Array.isArray(series.mem) ? series.mem : [],
    disk: Array.isArray(series.disk) ? series.disk : [],
    inode: Array.isArray(series.inode) ? series.inode : [],
    netSentRate: Array.isArray(series.net_sent_rate) ? series.net_sent_rate : [],
    netRecvRate: Array.isArray(series.net_recv_rate) ? series.net_recv_rate : [],
    diskReadRate: Array.isArray(series.disk_read_rate) ? series.disk_read_rate : [],
    diskWriteRate: Array.isArray(series.disk_write_rate) ? series.disk_write_rate : [],
  }
}

const normalizeStatsPayload = (stats) => {
  if (!stats || typeof stats !== 'object') return null
  const toStats = (value) => {
    if (!value || typeof value !== 'object') return null
    const min = value.min
    const max = value.max
    if (min == null || max == null) return null
    return { min, max }
  }
  return {
    cpu: toStats(stats.cpu),
    mem: toStats(stats.mem),
    disk: toStats(stats.disk),
    inode: toStats(stats.inode),
    diskReadRate: toStats(stats.disk_read_rate),
    diskWriteRate: toStats(stats.disk_write_rate),
    netSentRate: toStats(stats.net_sent_rate),
    netRecvRate: toStats(stats.net_recv_rate),
  }
}

const applyHistoryPayload = (payload, source) => {
  history.value = Array.isArray(payload.items) ? payload.items : []
  historyTruncated.value = Boolean(payload.truncated)
  historySource.value = source
  const normalizedSeries = normalizeSeriesPayload(payload.series)
  historySeriesOverride.value = normalizedSeries
  historyTimestampsOverride.value = normalizedSeries && Array.isArray(payload.timestamps)
    ? payload.timestamps
    : history.value.map((item) => item.timestamp)
  historyStatsOverride.value = normalizeStatsPayload(payload.stats)
  historyBucketEffective.value = payload.bucket_seconds ?? null
  if (history.value.length && (!metrics.value || history.value.at(-1)?.timestamp > metrics.value.timestamp)) {
    metrics.value = history.value.at(-1)
    lastUpdated.value = metrics.value?.timestamp ? metrics.value.timestamp * 1000 : Date.now()
  }
}

const manualReconnect = () => {
  if (minimalMode.value) return
  pendingHistoryRefresh = false
  reconnectAttempts.value = 0
  disconnect()
  connect()
}

const loadSnapshot = async () => {
  try {
    const response = await axios.get('/api/metrics')
    const payload = response.data
    if (payload) {
      metrics.value = payload
      lastUpdated.value = payload?.timestamp ? payload.timestamp * 1000 : Date.now()
    }
  } catch (error) {
    return
  }
}

const loadHistory = async (force = false) => {
  const request = ++historyRequest
  if (minimalMode.value || !metricsPageActive || document.visibilityState === 'hidden') return
  if (!historyEnabled.value) {
    history.value = []
    historyTruncated.value = false
    historySeriesOverride.value = null
    historyTimestampsOverride.value = []
    historyStatsOverride.value = null
    historyBucketEffective.value = null
    return
  }
  const params = new URLSearchParams()
  const since = Date.now() / 1000 - historyHours.value * 60 * 60
  params.set('since', `${since}`)
  params.set('limit', `${historyLimit.value}`)
  params.set('max_points', `${historyMaxPoints.value}`)
  params.set('bucket_seconds', `${historyBucketSeconds.value}`)
  const cacheIsValid = !force && historyCache.value
    && historyCache.value.hours === historyHours.value
    && historyCache.value.limit === historyLimit.value
    && historyCache.value.bucket_seconds === historyBucketSeconds.value
    && historyCache.value.max_points === historyMaxPoints.value
    && Array.isArray(historyCache.value.items)
    && historyCache.value.items.length
    && historyCache.value.updated_at
    && (Date.now() - historyCache.value.updated_at) < 5 * 60 * 1000
  if (cacheIsValid) {
    applyHistoryPayload(
      {
        items: historyCache.value.items,
        truncated: historyCache.value.truncated,
        stats: historyCache.value.stats,
        bucket_seconds: historyCache.value.bucket_seconds_effective,
      },
      'cache'
    )
    if ((Date.now() - historyCache.value.updated_at) < 60 * 1000) {
      return
    }
  }
  try {
    const response = await axios.get(`/api/metrics/history_series?${params.toString()}`)
    if (isUnmounted || request !== historyRequest) return
    const payload = response.data
    applyHistoryPayload(payload, 'server')
    try {
      historyCache.value = {
        hours: historyHours.value,
        limit: historyLimit.value,
        bucket_seconds: historyBucketSeconds.value,
        max_points: historyMaxPoints.value,
        items: compactHistoryItems(history.value, Math.min(historyLimit.value || 600, 600)),
        truncated: historyTruncated.value,
        stats: historyStatsOverride.value,
        bucket_seconds_effective: historyBucketEffective.value,
        updated_at: Date.now(),
      }
    } catch (error) {
      historyCache.value = {
        hours: null,
        limit: null,
        bucket_seconds: null,
        max_points: null,
        items: [],
        truncated: false,
        stats: null,
        updated_at: null,
      }
    }
  } catch (error) {
    if (request === historyRequest) errorMessage.value = 'Failed to load history.'
  }
}

const loadMetricsConfig = async () => {
  metricsConfigLoading.value = true
  metricsConfigError.value = ''
  try {
    const repo = configRepository()
    const config = await repo.getConfig()
    const metrics = config?.dumb?.metrics || {}
    metricsConfigKeys.forEach((key) => {
      if (metrics[key] != null) {
        const value = key === 'storage'
          ? {
              ...cloneJson(metricsStorageDefaults),
              ...cloneJson(metrics.storage || {}),
              postgresql: {
                ...cloneJson(metricsStorageDefaults.postgresql),
                ...cloneJson(metrics.storage?.postgresql || {}),
              },
            }
          : metrics[key]
        metricsConfig[key] = cloneJson(value)
        metricsConfigDraft[key] = cloneJson(value)
      }
    })
    const databaseHealth = metrics.database_health || databaseHealthDefaults
    const mergedDatabaseHealth = { ...cloneJson(databaseHealthDefaults), ...cloneJson(databaseHealth) }
    replaceReactiveObject(databaseHealthConfig, mergedDatabaseHealth)
    replaceReactiveObject(databaseHealthDraft, mergedDatabaseHealth)
    const plexStatus = metrics.plex_status || plexStatusDefaults
    const mergedPlexStatus = { ...cloneJson(plexStatusDefaults), ...cloneJson(plexStatus) }
    replaceReactiveObject(plexStatusConfig, mergedPlexStatus)
    replaceReactiveObject(plexStatusDraft, mergedPlexStatus)
  } catch (error) {
    metricsConfigError.value = 'Failed to load metrics settings.'
  } finally {
    metricsConfigLoading.value = false
  }
}

const saveMetricsConfig = async (updates) => {
  metricsConfigLoading.value = true
  metricsConfigError.value = ''
  metricsConfigSaved.value = false
  try {
    const repo = configRepository()
    await repo.updateGlobalConfig({ dumb: { metrics: updates } })
    metricsConfigKeys.forEach((key) => {
      if (updates[key] != null) {
        metricsConfig[key] = cloneJson(updates[key])
      }
    })
    metricsConfigSaved.value = true
    if (settingsSaveTimer) clearTimeout(settingsSaveTimer)
    settingsSaveTimer = setTimeout(() => {
      metricsConfigSaved.value = false
    }, 2000)
    return true
  } catch (error) {
    metricsConfigError.value = 'Failed to save metrics settings.'
    return false
  } finally {
    metricsConfigLoading.value = false
  }
}

const normalizedFilesystemPaths = (values) => {
  const paths = []
  ;(Array.isArray(values) ? values : []).forEach((value) => {
    const path = `${value || ''}`.trim().replace(/\/+$/, '') || '/'
    if (!path.startsWith('/') || paths.includes(path)) return
    paths.push(path)
  })
  return paths.slice(0, 32)
}

const addFilesystemPath = (value) => {
  const paths = normalizedFilesystemPaths([
    ...(metricsConfigDraft.filesystem_paths || []),
    value,
  ])
  if (!paths.length) return
  metricsConfigDraft.filesystem_paths = paths
  customFilesystemPath.value = ''
}

const removeFilesystemPath = (index) => {
  if ((metricsConfigDraft.filesystem_paths || []).length <= 1) return
  metricsConfigDraft.filesystem_paths.splice(index, 1)
}

const moveFilesystemPath = (index, direction) => {
  const target = index + direction
  const paths = metricsConfigDraft.filesystem_paths || []
  if (target < 0 || target >= paths.length) return
  const next = paths.slice()
  ;[next[index], next[target]] = [next[target], next[index]]
  metricsConfigDraft.filesystem_paths = next
}

const filesystemPathSelected = (path) => (
  (metricsConfigDraft.filesystem_paths || []).includes(path)
)

const loadFilesystemCandidates = async () => {
  if (!metricsFilesystemSelectionSupported.value) return
  filesystemCandidatesLoading.value = true
  filesystemCandidatesError.value = ''
  try {
    const { data } = await axios.get('/api/metrics/filesystems')
    filesystemCandidates.value = Array.isArray(data?.candidates) ? data.candidates : []
  } catch (error) {
    filesystemCandidatesError.value = 'Unable to discover container-visible filesystems. You can still add a path manually.'
  } finally {
    filesystemCandidatesLoading.value = false
  }
}

const normalizedNetworkInterfaces = (values) => {
  const names = []
  ;(Array.isArray(values) ? values : []).forEach((value) => {
    const name = `${value || ''}`.trim()
    if (!name || names.includes(name)) return
    if (name.toLowerCase() === 'all') {
      names.splice(0, names.length, 'all')
      return
    }
    if (!names.includes('all')) names.push(name)
  })
  return (names.length ? names : ['all']).slice(0, 32)
}

const networkInterfaceSelected = (name) => (
  (metricsConfigDraft.network_interfaces || []).includes(name)
)

const selectAllNetworkInterfaces = () => {
  metricsConfigDraft.network_interfaces = ['all']
}

const toggleNetworkInterface = (name) => {
  const current = normalizedNetworkInterfaces(metricsConfigDraft.network_interfaces)
  const specific = current.includes('all') ? [] : current.slice()
  const index = specific.indexOf(name)
  if (index >= 0) specific.splice(index, 1)
  else specific.push(name)
  metricsConfigDraft.network_interfaces = normalizedNetworkInterfaces(specific)
}

const addNetworkInterface = (name) => {
  const value = `${name || ''}`.trim()
  if (!value) return
  const current = normalizedNetworkInterfaces(metricsConfigDraft.network_interfaces)
  const specific = current.includes('all') ? [] : current.slice()
  metricsConfigDraft.network_interfaces = normalizedNetworkInterfaces([...specific, value])
  customNetworkInterface.value = ''
}

const loadNetworkInterfaceCandidates = async () => {
  if (!metricsNetworkInterfaceSelectionSupported.value) return
  networkInterfaceCandidatesLoading.value = true
  networkInterfaceCandidatesError.value = ''
  try {
    const { data } = await axios.get('/api/metrics/network-interfaces')
    networkInterfaceCandidates.value = Array.isArray(data?.candidates) ? data.candidates : []
  } catch (error) {
    networkInterfaceCandidatesError.value = 'Unable to discover network interfaces. You can still enter an interface name manually.'
  } finally {
    networkInterfaceCandidatesLoading.value = false
  }
}

const applyMetricsConfig = async () => {
  const shouldActivatePostgres = postgresActivationPending.value
  const updates = {}
  metricsConfigKeys.forEach((key) => {
    if (key === 'storage' && !metricsStorageSupported.value) return
    if (key === 'filesystem_paths' && !metricsFilesystemSelectionSupported.value) return
    if (key === 'network_interfaces' && !metricsNetworkInterfaceSelectionSupported.value) return
    updates[key] = cloneJson(metricsConfigDraft[key])
  })
  if (metricsFilesystemSelectionSupported.value) {
    const filesystemPaths = normalizedFilesystemPaths(updates.filesystem_paths)
    if (!filesystemPaths.length) {
      metricsConfigError.value = 'Add at least one absolute container path to monitor.'
      return
    }
    updates.filesystem_paths = filesystemPaths
    metricsConfigDraft.filesystem_paths = cloneJson(filesystemPaths)
  }
  if (metricsNetworkInterfaceSelectionSupported.value) {
    const networkInterfaces = normalizedNetworkInterfaces(updates.network_interfaces)
    updates.network_interfaces = networkInterfaces
    metricsConfigDraft.network_interfaces = cloneJson(networkInterfaces)
  }
  updates.database_health = cloneJson(databaseHealthDraft)
  if (plexStatusMetricSupported.value) {
    updates.plex_status = {
      enabled: plexStatusDraft.enabled === true,
      interval_sec: Math.max(60, Math.min(3600, Number(plexStatusDraft.interval_sec) || 300)),
    }
    replaceReactiveObject(plexStatusDraft, updates.plex_status)
  }
  const saved = await saveMetricsConfig(updates)
  if (saved) {
    replaceReactiveObject(databaseHealthConfig, databaseHealthDraft)
    if (plexStatusMetricSupported.value) {
      replaceReactiveObject(plexStatusConfig, plexStatusDraft)
    }
    if (shouldActivatePostgres && metricsStorageHotActivationSupported.value) {
      await activateMetricsPostgresql()
    } else {
      await loadMetricsStorageStatus(true)
      if (shouldActivatePostgres) {
        metricsStorageMessage.value = 'Settings saved. This DUMB backend requires a restart before PostgreSQL can be provisioned.'
      }
    }
  }
}

const resetMetricsConfigDraft = () => {
  metricsConfigKeys.forEach((key) => {
    metricsConfigDraft[key] = cloneJson(metricsConfig[key])
  })
  replaceReactiveObject(databaseHealthDraft, databaseHealthConfig)
  replaceReactiveObject(plexStatusDraft, plexStatusConfig)
}

const loadMetricsStorageStatus = async (probePostgresql = false) => {
  if (!metricsStorageSupported.value) return
  metricsStorageLoading.value = true
  metricsStorageMessage.value = ''
  try {
    const { data } = await axios.get('/api/metrics/history/storage', {
      params: { probe_postgresql: probePostgresql },
    })
    metricsStorageStatus.value = data || null
  } catch (error) {
    metricsStorageMessage.value = 'Unable to load metrics storage status.'
  } finally {
    metricsStorageLoading.value = false
  }
}

const detectMetricsStorageSupport = async () => {
  try {
    const data = await capabilitiesRepository.getCapabilities()
    metricsStorageSupported.value = Boolean(data?.metrics_history_storage)
    metricsStorageHotActivationSupported.value = Boolean(data?.metrics_history_hot_activation)
    metricsFilesystemSelectionSupported.value = Boolean(data?.metrics_filesystem_selection)
    metricsNetworkInterfaceSelectionSupported.value = Boolean(data?.metrics_network_interface_selection)
    plexStatusMetricSupported.value = Boolean(data?.plex_status_metric)
    if (metricsFilesystemSelectionSupported.value) {
      await loadFilesystemCandidates()
    }
    if (metricsNetworkInterfaceSelectionSupported.value) {
      await loadNetworkInterfaceCandidates()
    }
  } catch (error) {
    metricsStorageSupported.value = false
    metricsFilesystemSelectionSupported.value = false
    metricsNetworkInterfaceSelectionSupported.value = false
    plexStatusMetricSupported.value = false
    metricsStorageHotActivationSupported.value = false
  }
  if (metricsStorageSupported.value) await loadMetricsStorageStatus()
}

const activateMetricsPostgresql = async () => {
  metricsStorageActivating.value = true
  metricsStorageMessage.value = 'Enabling PostgreSQL, creating the Metrics database, and synchronizing the SQLite continuity buffer…'
  try {
    const { data } = await axios.post('/api/metrics/history/storage/activate-postgresql')
    await loadMetricsStorageStatus(true)
    metricsStorageMessage.value = `PostgreSQL is active. Synchronized ${data?.synced_samples ?? 0} local sample(s).`
    return true
  } catch (error) {
    await loadMetricsStorageStatus(true)
    metricsStorageMessage.value = error?.response?.data?.detail
      || 'PostgreSQL activation failed. SQLite remains active; check the DUMB logs and retry Apply.'
    return false
  } finally {
    metricsStorageActivating.value = false
  }
}

const migrateLegacyMetrics = async () => {
  if (!metricsStorageSupported.value) return
  metricsStorageLoading.value = true
  metricsStorageMessage.value = ''
  try {
    const { data } = await axios.post('/api/metrics/history/migrate?force=true')
    await loadMetricsStorageStatus()
    if (data?.completed === false) {
      metricsStorageMessage.value = `JSONL import incomplete: ${data?.samples ?? 0} samples imported and ${data?.skipped ?? 0} skipped. Source files were preserved; retry Import JSONL now after resolving the storage error.`
    } else {
      metricsStorageMessage.value = `JSONL import complete: ${data?.samples ?? 0} samples from ${data?.files ?? 0} files.`
    }
  } catch (error) {
    metricsStorageMessage.value = 'JSONL history import failed. Check the DUMB logs.'
  } finally {
    metricsStorageLoading.value = false
  }
}

const databaseServiceDraft = (serviceId) => {
  if (!databaseHealthDraft.services[serviceId]) {
    databaseHealthDraft.services[serviceId] = {
      enabled: false,
      mode: 'standard',
      ignore_network_storage: false,
    }
  }
  return databaseHealthDraft.services[serviceId]
}

const setDatabaseServiceEnabled = (serviceId, enabled) => {
  databaseServiceDraft(serviceId).enabled = enabled
  if (enabled) databaseHealthDraft.enabled = true
}

const databasePressureClass = (pressure) => ({
  healthy: 'border-emerald-600/40 bg-emerald-900/30 text-emerald-200',
  observing: 'border-sky-600/40 bg-sky-900/30 text-sky-200',
  collecting: 'border-sky-600/40 bg-sky-900/30 text-sky-200',
  moderate: 'border-amber-600/40 bg-amber-900/30 text-amber-200',
  high: 'border-orange-600/40 bg-orange-900/30 text-orange-200',
  critical: 'border-rose-600/40 bg-rose-900/30 text-rose-200',
  unavailable: 'border-slate-600/50 bg-slate-800 text-slate-300',
  disabled: 'border-slate-700 bg-slate-900/40 text-slate-400',
}[pressure] || 'border-slate-700 bg-slate-900/40 text-slate-300')

const databaseServiceExpanded = (serviceId) => expandedDatabaseServices.value.includes(serviceId)
const toggleDatabaseService = (serviceId) => {
  const next = expandedDatabaseServices.value.slice()
  const index = next.indexOf(serviceId)
  if (index >= 0) next.splice(index, 1)
  else next.push(serviceId)
  expandedDatabaseServices.value = next
}

const formatDatabaseBytes = (value) => value == null ? '-' : formatBytes(value)

const toggleDatabaseHealthSort = (key) => {
  const next = nextDatabaseHealthSort(
    databaseHealthSortKey.value,
    databaseHealthSortDir.value,
    key,
  )
  databaseHealthSortKey.value = next.key
  databaseHealthSortDir.value = next.direction
}

const databaseHealthAriaSort = (key) => {
  if (databaseHealthSortKey.value !== key) return 'none'
  return databaseHealthSortDir.value === 'asc' ? 'ascending' : 'descending'
}

const applyHistorySettings = () => loadHistory(true)

const handleTableScroll = (kind, event) => {
  const value = event.target.scrollTop || 0
  if (kind === 'managed') managedScrollTop.value = value
  else externalScrollTop.value = value
}

const isVisibleSparkline = (index, kind) => {
  const scrollTop = kind === 'managed' ? managedScrollTop.value : externalScrollTop.value
  const start = Math.floor(scrollTop / rowHeight)
  const end = start + visibleRowCount
  return index >= start && index <= end
}

const selectProcess = (name, kind = 'managed') => {
  selectedProcess.value = selectedProcess.value === name && selectedProcessKind.value === kind ? null : name
  selectedProcessKind.value = kind
}

const downloadFile = (content, filename, type) => {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

const exportHistory = (format) => {
  const items = filteredHistory.value
  if (!items.length) return
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  if (format === 'json') {
    const payload = {
      range_start: rangeStart.value,
      range_end: rangeEnd.value,
      items,
    }
    downloadFile(JSON.stringify(payload, null, 2), `metrics-history-${stamp}.json`, 'application/json')
    return
  }
  const filesystemPaths = []
  items.forEach((item) => {
    ;(item.system?.filesystems || []).forEach((filesystem) => {
      if (filesystem?.path && !filesystemPaths.includes(filesystem.path)) {
        filesystemPaths.push(filesystem.path)
      }
    })
  })
  const rows = [
    [
      'timestamp',
      'cpu_percent',
      'mem_percent',
      'disk_percent',
      'inode_percent',
      'net_sent_bits_per_sec',
      'net_recv_bits_per_sec',
      ...filesystemPaths.flatMap((path) => [
        `filesystem:${path}:disk_percent`,
        `filesystem:${path}:inode_percent`,
      ]),
      ...networkInterfaceNames.flatMap((name) => [
        `network:${name}:sent_bits_per_sec`,
        `network:${name}:recv_bits_per_sec`,
      ]),
    ],
  ]
  items.forEach((item, index) => {
    const filesystemLookup = new Map(
      (item.system?.filesystems || []).map((filesystem) => [filesystem.path, filesystem])
    )
    rows.push([
      item.timestamp ?? '',
      item.system?.cpu_percent ?? '',
      item.system?.mem?.percent ?? '',
      item.system?.disk?.percent ?? '',
      item.system?.inode?.percent ?? '',
      historySeries.value.netSentRate?.[index] != null ? historySeries.value.netSentRate[index] * 8 : '',
      historySeries.value.netRecvRate?.[index] != null ? historySeries.value.netRecvRate[index] * 8 : '',
      ...filesystemPaths.flatMap((path) => {
        const filesystem = filesystemLookup.get(path)
        return [filesystem?.percent ?? '', filesystem?.inode?.percent ?? '']
      }),
      ...networkInterfaceNames.flatMap((name) => [
        networkRateAt(index, name, 'sent_bytes'),
        networkRateAt(index, name, 'recv_bytes'),
      ]),
    ])
  })
  const csvCell = (value) => {
    const text = `${value}`
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n')
  downloadFile(csv, `metrics-history-${stamp}.csv`, 'text/csv')
}

const compactHistoryItems = (items, limit = 600) => {
  const trimmed = items.slice(-limit)
  return trimmed.map((item) => ({
    timestamp: item.timestamp,
    system: {
      cpu_percent: item.system?.cpu_percent ?? null,
      cpu_count: item.system?.cpu_count ?? null,
      mem: item.system?.mem ? { percent: item.system.mem.percent } : null,
      disk: item.system?.disk ? { percent: item.system.disk.percent } : null,
      inode: item.system?.inode ? { percent: item.system.inode.percent } : null,
      filesystems: Array.isArray(item.system?.filesystems)
        ? item.system.filesystems.map((filesystem) => ({
            path: filesystem.path,
            mount_point: filesystem.mount_point,
            fs_type: filesystem.fs_type,
            available: filesystem.available,
            percent: filesystem.percent,
            inode: filesystem.inode ? { percent: filesystem.inode.percent } : null,
          }))
        : [],
      disk_io: item.system?.disk_io
        ? {
            read_bytes: item.system.disk_io.read_bytes,
            write_bytes: item.system.disk_io.write_bytes,
          }
        : null,
      net_io: item.system?.net_io
        ? {
            sent_bytes: item.system.net_io.sent_bytes,
            recv_bytes: item.system.net_io.recv_bytes,
          }
        : null,
      network_interfaces: Array.isArray(item.system?.network_interfaces)
        ? item.system.network_interfaces.map((interfaceEntry) => ({
            name: interfaceEntry.name,
            available: interfaceEntry.available,
            is_up: interfaceEntry.is_up,
            speed_mbps: interfaceEntry.speed_mbps,
            mtu: interfaceEntry.mtu,
            sent_bytes: interfaceEntry.sent_bytes,
            recv_bytes: interfaceEntry.recv_bytes,
            sent_packets: interfaceEntry.sent_packets,
            recv_packets: interfaceEntry.recv_packets,
            errors_in: interfaceEntry.errors_in,
            errors_out: interfaceEntry.errors_out,
            drops_in: interfaceEntry.drops_in,
            drops_out: interfaceEntry.drops_out,
          }))
        : [],
    },
    dumb_managed: Array.isArray(item.dumb_managed)
      ? item.dumb_managed.map((proc) => ({
          name: proc.name,
          pid: proc.pid,
          cpu_percent: proc.cpu_percent ?? null,
          rss: proc.rss ?? null,
          disk_io: proc.disk_io
            ? {
                read_bytes: proc.disk_io.read_bytes,
                write_bytes: proc.disk_io.write_bytes,
              }
            : null,
        }))
      : [],
    external: Array.isArray(item.external)
      ? item.external.map((proc) => ({
          name: proc.name,
          pid: proc.pid,
          cpu_percent: proc.cpu_percent ?? null,
          rss: proc.rss ?? null,
          disk_io: proc.disk_io
            ? {
                read_bytes: proc.disk_io.read_bytes,
                write_bytes: proc.disk_io.write_bytes,
              }
            : null,
        }))
      : [],
  }))
}

const updateSelectedProcess = (name) => {
  selectedProcess.value = selectedProcess.value === name ? null : name
}

const findClosestIndex = (timestamps, target) => {
  let bestIndex = 0
  let bestDistance = Number.POSITIVE_INFINITY
  for (let i = 0; i < timestamps.length; i += 1) {
    const ts = timestamps[i]
    if (ts == null) continue
    const distance = Math.abs(ts - target)
    if (distance < bestDistance) {
      bestDistance = distance
      bestIndex = i
    }
  }
  return bestIndex
}

const readClientX = (event) => {
  if (event?.touches?.length) return event.touches[0].clientX
  if (event?.changedTouches?.length) return event.changedTouches[0].clientX
  return event?.clientX
}

const handleHover = (key, event, series, timestamps, start, end) => {
  if (!series?.length) {
    hoverState[key] = null
    return
  }
  const rect = event.currentTarget.getBoundingClientRect()
  const clientX = readClientX(event)
  const rawX = clientX == null ? 0 : (clientX - rect.left)
  const x = Math.max(0, Math.min(rawX, rect.width))
  let index = 0
  if (timestamps?.length && start != null && end != null) {
    const target = start + (end - start) * (rect.width ? x / rect.width : 0)
    index = findClosestIndex(timestamps, target)
  } else {
    index = rect.width ? Math.round((x / rect.width) * (series.length - 1)) : 0
  }
  const value = series[index]
  const timestamp = timestamps?.[index]
  hoverState[key] = { index, x, value, timestamp, xRatio: rect.width ? x / rect.width : 0 }
}

const handleHoverDual = (key, event, seriesA, seriesB, timestamps, start, end) => {
  if (!seriesA?.length) {
    hoverState[key] = null
    return
  }
  const rect = event.currentTarget.getBoundingClientRect()
  const clientX = readClientX(event)
  const rawX = clientX == null ? 0 : (clientX - rect.left)
  const x = Math.max(0, Math.min(rawX, rect.width))
  let index = 0
  if (timestamps?.length && start != null && end != null) {
    const target = start + (end - start) * (rect.width ? x / rect.width : 0)
    index = findClosestIndex(timestamps, target)
  } else {
    index = rect.width ? Math.round((x / rect.width) * (seriesA.length - 1)) : 0
  }
  hoverState[key] = {
    index,
    x,
    valueA: seriesA[index],
    valueB: seriesB?.[index],
    timestamp: timestamps?.[index],
    xRatio: rect.width ? x / rect.width : 0,
  }
}

const clearHover = (key) => {
  hoverState[key] = null
}

const handleHeaderClick = (action) => {
  if (suppressHeaderClickOnce) {
    suppressHeaderClickOnce = false
    return
  }
  action()
}

const onHeaderTouchStart = (event, text) => {
  if (headerPressTimer) clearTimeout(headerPressTimer)
  if (headerTooltipTimer) clearTimeout(headerTooltipTimer)
  headerLongPressActive = false
  headerPressTimer = setTimeout(() => {
    headerLongPressActive = true
    suppressHeaderClickOnce = true
    const touch = event?.touches?.[0] || event?.changedTouches?.[0]
    headerTooltipPos.x = touch?.clientX ?? 0
    headerTooltipPos.y = touch?.clientY ?? 0
    headerTooltip.value = text
  }, 500)
}

const onHeaderTouchEnd = () => {
  if (headerPressTimer) {
    clearTimeout(headerPressTimer)
    headerPressTimer = null
  }
  if (!headerLongPressActive) return
  if (headerTooltipTimer) clearTimeout(headerTooltipTimer)
  headerTooltipTimer = setTimeout(() => {
    headerTooltip.value = null
    headerTooltipTimer = null
  }, 1500)
}

const openZoom = (payload) => {
  zoomChart.value = payload
}

const closeZoom = () => {
  zoomChart.value = null
}

const buildChartSegments = (series, timestamps, start, end, dims) => {
  if (!series?.length || !timestamps?.length) return []
  const values = series.filter((value) => value != null && !Number.isNaN(value))
  if (!values.length) return []
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const span = end - start || 1
  const segments = []
  let current = []
  series.forEach((value, index) => {
    if (value == null || Number.isNaN(Number(value))) {
      if (current.length > 1) segments.push(current.join(' '))
      current = []
      return
    }
    const ts = timestamps[index]
    const normalized = Number(value)
    const x = dims.left + ((ts - start) / span) * dims.width
    const y = dims.top + (1 - (normalized - min) / range) * dims.height
    current.push(`${x.toFixed(2)},${y.toFixed(2)}`)
  })
  if (current.length > 1) segments.push(current.join(' '))
  return segments
}

const buildAxisTicks = (min, max) => {
  if (min == null || max == null) return []
  const mid = (min + max) / 2
  return [max, mid, min]
}

const zoomDims = {
  width: 640,
  height: 260,
  left: 56,
  right: 20,
  top: 20,
  bottom: 32,
}

const zoomPlot = computed(() => ({
  left: zoomDims.left,
  top: zoomDims.top,
  width: zoomDims.width - zoomDims.left - zoomDims.right,
  height: zoomDims.height - zoomDims.top - zoomDims.bottom,
  bottom: zoomDims.height - zoomDims.bottom,
  right: zoomDims.width - zoomDims.right,
}))

const zoomStart = computed(() => rangeStart.value)
const zoomEnd = computed(() => rangeEnd.value)
const zoomTicks = computed(() => {
  if (!zoomChart.value) return []
  const series = zoomChart.value.series ?? []
  const values = series.filter((value) => value != null && !Number.isNaN(value))
  if (!values.length) return []
  const min = Math.min(...values)
  const max = Math.max(...values)
  return buildAxisTicks(min, max)
})

const handleZoomKey = (event) => {
  if (event.key === 'Escape') closeZoom()
}

const handleZoomHover = (event) => {
  if (!zoomChart.value?.series?.length) {
    zoomHover.value = null
    return
  }
  const rect = event.currentTarget.getBoundingClientRect()
  const clientX = readClientX(event)
  const rawX = clientX == null ? 0 : (clientX - rect.left)
  const x = Math.max(0, Math.min(rawX, rect.width))
  const ratio = rect.width ? x / rect.width : 0
  const target = zoomStart.value + (zoomEnd.value - zoomStart.value) * ratio
  const index = findClosestIndex(zoomChart.value.timestamps || [], target)
  zoomHover.value = {
    x,
    xRatio: ratio,
    index,
    value: zoomChart.value.series[index],
    valueB: zoomChart.value.seriesB ? zoomChart.value.seriesB[index] : null,
    timestamp: zoomChart.value.timestamps?.[index],
  }
}

const clearZoomHover = () => {
  zoomHover.value = null
}

watch(zoomChart, (value) => {
  if (!process.client) return
  if (value) window.addEventListener('keydown', handleZoomKey)
  else window.removeEventListener('keydown', handleZoomKey)
})
const buildPolylineSegments = (series, timestamps = null, start = null, end = null, width = 100, height = 32) => {
  if (!series?.length) return []
  const values = series.map((value) => (value == null ? null : Number(value))).filter((value) => value != null)
  if (!values.length) return []
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  const hasTimestamps = Array.isArray(timestamps) && timestamps.length === series.length
  const startTs = hasTimestamps ? (start ?? timestamps[0]) : null
  const endTs = hasTimestamps ? (end ?? (timestamps[timestamps.length - 1] || startTs)) : null
  const span = hasTimestamps ? (endTs - startTs || 1) : null
  const step = width / Math.max(series.length - 1, 1)
  const segments = []
  let current = []
  series.forEach((value, index) => {
    if (value == null || Number.isNaN(Number(value))) {
      if (current.length > 1) segments.push(current.join(' '))
      current = []
      return
    }
    const normalized = Number(value)
    const xRaw = hasTimestamps ? ((timestamps[index] - startTs) / span) * width : index * step
    const x = Math.min(width, Math.max(0, xRaw))
    const y = height - ((normalized - min) / range) * height
    current.push(`${x.toFixed(2)},${y.toFixed(2)}`)
  })
  if (current.length > 1) segments.push(current.join(' '))
  return segments
}

const buildHistorySeries = (items) => {
  if (!Array.isArray(items)) return { cpu: [], mem: [], disk: [], inode: [] }
  const netSent = items.map((item) => item.system?.net_io?.sent_bytes ?? null)
  const netRecv = items.map((item) => item.system?.net_io?.recv_bytes ?? null)
  const diskRead = items.map((item) => item.system?.disk_io?.read_bytes ?? null)
  const diskWrite = items.map((item) => item.system?.disk_io?.write_bytes ?? null)
  return {
    cpu: items.map((item) => item.system?.cpu_percent ?? null),
    mem: items.map((item) => item.system?.mem?.percent ?? null),
    disk: items.map((item) => item.system?.disk?.percent ?? null),
    inode: items.map((item) => item.system?.inode?.percent ?? null),
    diskReadRate: buildRateSeries(diskRead, items),
    diskWriteRate: buildRateSeries(diskWrite, items),
    netSentRate: buildRateSeries(netSent, items),
    netRecvRate: buildRateSeries(netRecv, items),
  }
}

const buildRateSeries = (values, items) => {
  let prevValue = null
  let prevTs = null
  return items.map((item, index) => {
    const ts = item.timestamp
    const value = values[index]
    if (prevValue == null || value == null || ts == null || prevTs == null) {
      prevValue = value
      prevTs = ts
      return null
    }
    const delta = value - prevValue
    const dt = ts - prevTs
    prevValue = value
    prevTs = ts
    if (dt <= 0 || delta < 0) return null
    return delta / dt
  })
}

const buildRateSeriesFromTimestamps = (values, timestamps) => {
  let prevValue = null
  let prevTs = null
  return values.map((value, index) => {
    const ts = timestamps[index]
    if (prevValue == null || value == null || ts == null || prevTs == null) {
      prevValue = value
      prevTs = ts
      return null
    }
    const delta = value - prevValue
    const dt = ts - prevTs
    prevValue = value
    prevTs = ts
    if (dt <= 0 || delta < 0) return null
    return delta / dt
  })
}

const insertGapMarkers = (series, timestamps) => {
  if (!Array.isArray(timestamps) || !timestamps.length || !series || typeof series !== 'object') {
    return { series, timestamps }
  }
  const deltas = []
  for (let i = 1; i < timestamps.length; i += 1) {
    const prev = timestamps[i - 1]
    const next = timestamps[i]
    if (prev != null && next != null && next > prev) deltas.push(next - prev)
  }
  if (!deltas.length) return { series, timestamps }
  deltas.sort((a, b) => a - b)
  const median = deltas[Math.floor(deltas.length / 2)] || 0
  const baseBucket = Number(historyBucketSeconds.value) || 0
  const threshold = Math.max(baseBucket * 2, median * 2)
  if (!threshold) return { series, timestamps }
  const keys = Object.keys(series)
  if (!keys.length) return { series, timestamps }
  const outSeries = {}
  keys.forEach((key) => {
    outSeries[key] = []
  })
  const outTimestamps = []
  let prevTs = null
  timestamps.forEach((ts, index) => {
    if (prevTs != null && ts != null && (ts - prevTs) > threshold) {
      const gapTs = prevTs + 0.0001
      outTimestamps.push(gapTs)
      keys.forEach((key) => outSeries[key].push(null))
    }
    outTimestamps.push(ts)
    keys.forEach((key) => {
      const values = Array.isArray(series[key]) ? series[key] : []
      outSeries[key].push(values[index] ?? null)
    })
    prevTs = ts
  })
  return { series: outSeries, timestamps: outTimestamps }
}

const filterSeriesPayload = (series, timestamps, start, end) => {
  if (!Array.isArray(timestamps) || !timestamps.length) {
    return { series, timestamps: [] }
  }
  if (start == null || end == null) {
    return { series, timestamps }
  }
  const indexes = []
  timestamps.forEach((ts, index) => {
    if (ts == null) return
    if (ts >= start && ts <= end) indexes.push(index)
  })
  if (indexes.length === timestamps.length) {
    return { series, timestamps }
  }
  const pick = (values) => (Array.isArray(values) ? indexes.map((i) => values[i]) : [])
  return {
    series: {
      cpu: pick(series?.cpu),
      mem: pick(series?.mem),
      disk: pick(series?.disk),
      inode: pick(series?.inode),
      diskReadRate: pick(series?.diskReadRate),
      diskWriteRate: pick(series?.diskWriteRate),
      netSentRate: pick(series?.netSentRate),
      netRecvRate: pick(series?.netRecvRate),
    },
    timestamps: indexes.map((i) => timestamps[i]),
  }
}

const seriesStats = (series) => {
  if (!Array.isArray(series)) return null
  const values = series.filter((value) => value != null && !Number.isNaN(value))
  if (!values.length) return null
  return {
    min: Math.min(...values),
    max: Math.max(...values),
  }
}

const displayPorts = (proc) => {
  const detected = Array.isArray(proc?.ports) ? proc.ports : []
  const configured = Array.isArray(proc?.ports_config) ? proc.ports_config : []
  if (!detected.length && !configured.length) return '-'
  if (detected.length && configured.length) {
    return `${detected.join(', ')} (cfg ${configured.join(', ')})`
  }
  return detected.length ? detected.join(', ') : `cfg ${configured.join(', ')}`
}

const sortRows = (rows, key, direction) => {
  const dir = direction === 'desc' ? -1 : 1
  return rows.slice().sort((a, b) => {
    const aVal = getSortValue(a, key)
    const bVal = getSortValue(b, key)
    if (aVal == null && bVal == null) return 0
    if (aVal == null) return 1
    if (bVal == null) return -1
    if (typeof aVal === 'string' || typeof bVal === 'string') {
      return aVal.toString().localeCompare(bVal.toString()) * dir
    }
    return (aVal - bVal) * dir
  })
}

const getSortValue = (row, key) => {
  const toNumber = (value) => {
    const parsed = Number(value)
    return Number.isNaN(parsed) ? null : parsed
  }
  if (key === 'name') return row?.name ?? ''
  if (key === 'pid') return toNumber(row?.pid)
  if (key === 'cpu_percent') return toNumber(normalizeProcessCpu(row?.cpu_percent))
  if (key === 'rss') return toNumber(row?.rss)
  if (key === 'threads') return toNumber(row?.threads)
  if (key === 'container_id') return row?.container_id ?? ''
  if (key === 'ports') {
    const detected = Array.isArray(row?.ports) ? row.ports : []
    const configured = Array.isArray(row?.ports_config) ? row.ports_config : []
    const combined = [...detected, ...configured]
    return combined.length ? toNumber(combined[0]) : null
  }
  return row?.[key] ?? null
}

const toggleManagedSort = (key) => {
  if (managedSortKey.value === key) {
    managedSortDir.value = managedSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    managedSortKey.value = key
    managedSortDir.value = key === 'name' ? 'asc' : 'desc'
  }
}

const toggleExternalSort = (key) => {
  if (externalSortKey.value === key) {
    externalSortDir.value = externalSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    externalSortKey.value = key
    externalSortDir.value = key === 'name' ? 'asc' : 'desc'
  }
}

const setManagedSort = (key, dir = 'desc') => {
  managedSortKey.value = key
  managedSortDir.value = dir
}

const setExternalSort = (key, dir = 'desc') => {
  externalSortKey.value = key
  externalSortDir.value = dir
}

const sortIndicator = (key, sortKey, sortDir) => {
  if (sortKey !== key) return ''
  return sortDir === 'asc' ? '↑' : '↓'
}

const padSeriesToRange = (series, timestamps, start, end, fillValue = null) => {
  if (!Array.isArray(series) || !Array.isArray(timestamps) || series.length !== timestamps.length) {
    return { series, timestamps }
  }
  if (start == null || end == null || start >= end) {
    return { series, timestamps }
  }
  const paddedSeries = series.slice()
  const paddedTimestamps = timestamps.slice()
  if (paddedTimestamps.length && paddedTimestamps[0] > start) {
    paddedSeries.unshift(fillValue)
    paddedTimestamps.unshift(start)
  }
  if (paddedTimestamps.length && paddedTimestamps[paddedTimestamps.length - 1] < end) {
    paddedSeries.push(fillValue)
    paddedTimestamps.push(end)
  }
  return { series: paddedSeries, timestamps: paddedTimestamps }
}

const padSeriesPairToRange = (seriesA, seriesB, timestamps, start, end, fillValue = null) => {
  const padded = padSeriesToRange(seriesA, timestamps, start, end, fillValue)
  const paddedB = padSeriesToRange(seriesB, timestamps, start, end, fillValue)
  return {
    seriesA: padded.series,
    seriesB: paddedB.series,
    timestamps: padded.timestamps,
  }
}

const syncMetricsVisibility = () => {
  if (document.visibilityState === 'hidden') disconnect()
  else {
    connect()
    if (!history.value.length) loadHistory()
  }
}

const activateMetrics = () => {
  if (metricsPageActive) return
  metricsPageActive = true
  document.addEventListener('visibilitychange', syncMetricsVisibility)
  connect()
}

const deactivateMetrics = () => {
  if (!metricsPageActive) return
  metricsPageActive = false
  document.removeEventListener('visibilitychange', syncMetricsVisibility)
  disconnect()
}

onMounted(() => {
  if (!metrics.value && metricsStore.latestSnapshot) {
    metrics.value = metricsStore.latestSnapshot
  } else if (!metrics.value && !minimalMode.value) {
    loadSnapshot()
  }
  activateMetrics()
  if (!minimalMode.value && document.visibilityState !== 'hidden') loadHistory()
  loadMetricsConfig()
  detectMetricsStorageSupport()
})

watch(minimalMode, enabled => {
  if (enabled) {
    disconnect()
  } else {
    connect()
    loadHistory()
  }
})

onActivated(() => {
  activateMetrics()
})

onDeactivated(deactivateMetrics)
onBeforeUnmount(() => {
  isUnmounted = true
  deactivateMetrics()
})

// History rows are immutable. Avoid proxying every process and copying all
// chart arrays twice per tick; notify shallow refs once per complete sample.
const appendSample = (rows, value, limit) => {
  rows.push(value)
  if (limit > 0 && rows.length > limit) rows.splice(0, rows.length - limit)
}

watch(
  () => metricsStore.latestSnapshot,
  (snapshot) => {
    if (snapshot) {
      metrics.value = snapshot
      lastUpdated.value = snapshot?.timestamp ? snapshot.timestamp * 1000 : Date.now()
      if (historyEnabled.value && snapshot.timestamp > (history.value.at(-1)?.timestamp ?? 0)) {
        const limit = historyLimit.value || 5000
        appendSample(history.value, toRaw(snapshot), limit)
        triggerRef(history)
        if (historySeriesOverride.value && historyTimestampsOverride.value) {
          const prev = history.value.length > 1 ? history.value[history.value.length - 2] : null
          const ts = snapshot?.timestamp ?? null
          appendSample(historyTimestampsOverride.value, ts, limit)
          triggerRef(historyTimestampsOverride)
          const series = historySeriesOverride.value
          appendSample(series.cpu, snapshot?.system?.cpu_percent ?? null, limit)
          appendSample(series.mem, snapshot?.system?.mem?.percent ?? null, limit)
          appendSample(series.disk, snapshot?.system?.disk?.percent ?? null, limit)
          appendSample(series.inode, snapshot?.system?.inode?.percent ?? null, limit)
          const prevTs = prev?.timestamp ?? null
          const diskReadPrev = prev?.system?.disk_io?.read_bytes ?? null
          const diskWritePrev = prev?.system?.disk_io?.write_bytes ?? null
          const netSentPrev = prev?.system?.net_io?.sent_bytes ?? null
          const netRecvPrev = prev?.system?.net_io?.recv_bytes ?? null
          const diskRead = snapshot?.system?.disk_io?.read_bytes ?? null
          const diskWrite = snapshot?.system?.disk_io?.write_bytes ?? null
          const netSent = snapshot?.system?.net_io?.sent_bytes ?? null
          const netRecv = snapshot?.system?.net_io?.recv_bytes ?? null
          const rateFor = (value, prevValue) => {
            if (value == null || prevValue == null || ts == null || prevTs == null) return null
            const delta = value - prevValue
            const dt = ts - prevTs
            if (dt <= 0 || delta < 0) return null
            return delta / dt
          }
          appendSample(series.diskReadRate, rateFor(diskRead, diskReadPrev), limit)
          appendSample(series.diskWriteRate, rateFor(diskWrite, diskWritePrev), limit)
          appendSample(series.netSentRate, rateFor(netSent, netSentPrev), limit)
          appendSample(series.netRecvRate, rateFor(netRecv, netRecvPrev), limit)
          triggerRef(historySeriesOverride)
        }
      }
    }
  }
)

watch(
  () => metricsStore.status,
  (status) => {
    connectionStatus.value = status
  }
)

watch(
  () => metricsStore.error,
  (error) => {
    errorMessage.value = error
  }
)

watch(historyPreset, (value) => {
  if (value === 'custom') return
  const parsed = Number(value)
  if (!Number.isNaN(parsed)) historyHours.value = parsed
})

watch(historyHours, (value) => {
  const presetMatch = historyPresets.find((preset) => preset === value)
  historyPreset.value = presetMatch ? `${presetMatch}` : 'custom'
})
</script>

<template>
  <div class="dumb-page relative min-h-full flex flex-col gap-6 px-4 py-4 md:px-8 pb-12">
    <InfoBar />
    <div v-if="minimalMode" class="dumb-panel dumb-panel--quiet px-4 py-3 text-sm" role="status">
      Minimal mode is active. Live metrics and history requests are paused to reduce resource use.
    </div>

    <header class="dumb-page-head">
      <div class="dumb-page-head__copy">
        <div class="flex flex-wrap items-center gap-3">
        <h1 class="dumb-page-title">Metrics</h1>
        <span class="px-2.5 py-1 rounded-full border text-xs uppercase tracking-wide" :class="statusClass">
          {{ connectionStatus }}
        </span>
        <span
          v-if="system?.scope"
          class="dumb-badge uppercase tracking-wide"
          title="Metrics scope (set in dumb.metrics.system_scope). host=host totals, cgroup=container limits, auto=use cgroup if available."
          @touchstart.prevent="onHeaderTouchStart($event, 'Metrics scope (set in dumb.metrics.system_scope). host=host totals, cgroup=container limits, auto=use cgroup if available.')"
          @touchend="onHeaderTouchEnd"
          @touchcancel="onHeaderTouchEnd"
        >
          {{ system.scope }}
        </span>
        <span class="dumb-badge" v-if="lastUpdated">
          Updated {{ formatTimestamp(lastUpdated) }}
        </span>
        </div>
        <p class="dumb-page-description">Live resource usage, system health, and retained service metrics.</p>
      </div>
      <div class="dumb-page-actions w-full lg:w-auto lg:justify-end">
        <div class="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-300">
          <label class="flex items-center gap-1" title="Toggle history usage (historical range for charts)">
            <input type="checkbox" v-model="historyEnabled" class="accent-emerald-400" />
            History
          </label>
          <span v-if="historySource" class="text-[11px] text-slate-400">
            {{ historySource === 'cache' ? 'cached' : 'live' }}
          </span>
          <label class="flex items-center gap-1" title="CPU display mode for process percentages">
            <span>CPU</span>
            <select v-model="cpuMode" class="rounded bg-slate-800 border border-slate-700 px-2 py-0.5 text-[11px] dumb-control !min-h-8 !px-2 !py-1">
              <option value="total">Total</option>
              <option value="per-core">Per-core</option>
            </select>
          </label>
          <label class="flex items-center gap-1" title="Toggle alert banners">
            <input type="checkbox" v-model="alertsEnabled" class="accent-emerald-400" />
            Alerts
          </label>
          <label
            v-if="alertsEnabled"
            class="flex items-center gap-1"
            title="Include monitored Database Health services in the alert banner and global Metrics alert indicator."
          >
            <input type="checkbox" v-model="databaseHealthAlertsEnabled" class="accent-emerald-400" />
            DB health
          </label>
          <label
            v-if="alertsEnabled && databaseHealthAlertsEnabled"
            class="flex items-center gap-1"
            title="Minimum Database Health pressure classification that creates an alert."
          >
            <span>DB warn</span>
            <select
              v-model="databaseHealthAlertLevel"
              class="rounded bg-slate-800 border border-slate-700 px-2 py-0.5 text-[11px] dumb-control !min-h-8 !px-2 !py-1"
              aria-label="Database Health alert threshold"
            >
              <option value="moderate">Moderate</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </label>
          <div class="flex items-center gap-1" title="Alert thresholds for CPU, memory, disk, and inode usage (%)">
            <span>Warn</span>
            <input
              type="number"
              min="1"
              max="100"
              v-model.number="cpuWarnThreshold"
              class="w-11 rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[11px] dumb-control !min-h-8 !px-1.5 !py-1"
              title="CPU warning threshold (%)"
              aria-label="CPU warning threshold"
              placeholder="CPU"
            />
            <input
              type="number"
              min="1"
              max="100"
              v-model.number="memWarnThreshold"
              class="w-11 rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[11px] dumb-control !min-h-8 !px-1.5 !py-1"
              title="Memory warning threshold (%)"
              aria-label="Memory warning threshold"
              placeholder="Mem"
            />
            <input
              type="number"
              min="1"
              max="100"
              v-model.number="diskWarnThreshold"
              class="w-11 rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[11px] dumb-control !min-h-8 !px-1.5 !py-1"
              title="Disk warning threshold (%)"
              aria-label="Disk warning threshold"
              placeholder="Disk"
            />
            <input
              type="number"
              min="1"
              max="100"
              v-model.number="inodeWarnThreshold"
              class="w-11 rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[11px] dumb-control !min-h-8 !px-1.5 !py-1"
              title="Inode usage warning threshold (%)"
              aria-label="Inode warning threshold"
              placeholder="Inode"
            />
          </div>
          <label class="flex items-center gap-1" title="Quick presets for history range">
            <span>Preset</span>
            <select
              v-model="historyPreset"
              :disabled="!historyEnabled"
              class="rounded bg-slate-800 border border-slate-700 px-2 py-0.5 text-[11px] disabled:opacity-60 dumb-control !min-h-8 !px-2 !py-1"
            >
              <option v-for="preset in historyPresets" :key="preset" :value="`${preset}`">
                {{ preset }}h
              </option>
              <option value="custom">Custom</option>
            </select>
          </label>
          <label class="flex items-center gap-1" title="History range in hours">
            <span>Hours</span>
            <input
              type="number"
              min="0.5"
              step="0.5"
              v-model.lazy.number="historyHours"
              :disabled="!historyEnabled"
              class="w-16 rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[11px] disabled:opacity-60 dumb-control !min-h-8 !px-1.5 !py-1"
            />
          </label>
          <label class="flex items-center gap-1" title="History resolution (bucket size in seconds)">
            <span>Resolution</span>
            <select
              v-model.number="historyBucketSeconds"
              :disabled="!historyEnabled"
              class="w-20 rounded bg-slate-800 border border-slate-700 px-2 py-0.5 text-[11px] disabled:opacity-60 dumb-control !min-h-8 !px-2 !py-1"
            >
              <option :value="1">1s</option>
              <option :value="2">2s</option>
              <option :value="5">5s</option>
              <option :value="10">10s</option>
              <option :value="30">30s</option>
              <option :value="60">60s</option>
            </select>
            <span class="text-[10px] text-slate-400" title="Effective bucket after backend clamping to keep total points under the limit.">
              Effective {{ effectiveBucketSeconds }}s
            </span>
          </label>
        </div>
        <span v-if="errorMessage" class="text-xs text-rose-300 basis-full lg:basis-auto">{{ errorMessage }}</span>
        <button
          class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium dumb-button !min-h-8 !px-2 !py-1"
          title="Apply history range and limit"
          @click="applyHistorySettings"
        >
          Apply
        </button>
        <button
          class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium dumb-button !min-h-8 !px-2 !py-1"
          title="Export history as JSON"
          @click="exportHistory('json')"
        >
          Export JSON
        </button>
        <button
          class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium dumb-button !min-h-8 !px-2 !py-1"
          title="Export history as CSV"
          @click="exportHistory('csv')"
        >
          Export CSV
        </button>
        <button
          class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium dumb-button !min-h-8 !px-2 !py-1"
          title="Reconnect metrics websocket"
          @click="manualReconnect"
        >
          Reconnect
        </button>
        <button
          class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium dumb-button dumb-button--primary !min-h-8 !px-2 !py-1"
          title="Configure backend metrics retention and history settings"
          @click="metricsSettingsOpen = true"
        >
          Settings
        </button>
      </div>
    </header>

    <div v-if="metricsSettingsOpen" class="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/80">
      <div class="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-xl dumb-panel">
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-semibold">Metrics Settings</h2>
          <button
            class="text-slate-400 hover:text-slate-200 dumb-button"
            title="Close"
            @click="metricsSettingsOpen = false"
          >
            ✕
          </button>
        </div>
        <div class="mt-4 grid gap-3 text-sm">
          <div v-if="metricsFilesystemSelectionSupported" class="rounded-lg border border-slate-700 bg-slate-800/30 p-4 space-y-3 dumb-panel">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 class="font-semibold">Monitored Filesystems</h3>
                <p class="mt-1 text-[11px] text-slate-400">
                  Choose paths visible inside the DUMB container. Bind-mounted host storage can be monitored through its container path, such as <code>/config</code> or <code>/data</code>; DUMB cannot inspect a host path that was not mounted into the container. The first path is primary for the existing disk/inode history charts and compatibility API fields.
                </p>
              </div>
              <button
                type="button"
                class="rounded bg-slate-700 px-2 py-1 text-[11px] hover:bg-slate-600 disabled:opacity-50 dumb-button !min-h-8 !px-2 !py-1"
                :disabled="filesystemCandidatesLoading"
                @click="loadFilesystemCandidates"
              >
                {{ filesystemCandidatesLoading ? 'Scanning…' : 'Rescan mounts' }}
              </button>
            </div>
            <div class="space-y-2">
              <div
                v-for="(path, index) in metricsConfigDraft.filesystem_paths"
                :key="path"
                class="flex items-center gap-2 rounded border border-slate-700/70 bg-slate-900/40 px-2 py-1.5 dumb-panel"
              >
                <span v-if="index === 0" class="rounded bg-sky-900/50 px-1.5 py-0.5 text-[10px] uppercase text-sky-200">Primary</span>
                <code class="min-w-0 flex-1 break-all text-xs">{{ path }}</code>
                <button type="button" class="rounded px-1.5 py-0.5 text-xs hover:bg-slate-700 disabled:opacity-30 dumb-button" title="Move up" :disabled="index === 0" @click="moveFilesystemPath(index, -1)">↑</button>
                <button type="button" class="rounded px-1.5 py-0.5 text-xs hover:bg-slate-700 disabled:opacity-30 dumb-button" title="Move down" :disabled="index === metricsConfigDraft.filesystem_paths.length - 1" @click="moveFilesystemPath(index, 1)">↓</button>
                <button type="button" class="rounded px-1.5 py-0.5 text-xs text-rose-300 hover:bg-rose-900/30 disabled:opacity-30 dumb-button dumb-button--danger" title="Stop monitoring this path" :disabled="metricsConfigDraft.filesystem_paths.length <= 1" @click="removeFilesystemPath(index)">Remove</button>
              </div>
            </div>
            <div v-if="filesystemCandidates.length" class="space-y-1">
              <p class="text-[11px] font-medium text-slate-300">Discovered container mounts</p>
              <div class="max-h-40 space-y-1 overflow-y-auto pr-1">
                <button
                  v-for="candidate in filesystemCandidates"
                  :key="candidate.path"
                  type="button"
                  class="flex w-full items-center justify-between gap-3 rounded border border-slate-700/70 px-2 py-1.5 text-left text-xs hover:bg-slate-700/50 disabled:cursor-default disabled:opacity-60 dumb-button"
                  :disabled="filesystemPathSelected(candidate.path)"
                  @click="addFilesystemPath(candidate.path)"
                >
                  <span class="min-w-0 break-all"><code>{{ candidate.path }}</code> <span v-if="candidate.fs_type" class="text-slate-500">({{ candidate.fs_type }})</span></span>
                  <span class="shrink-0 text-slate-400">{{ filesystemPathSelected(candidate.path) ? 'Selected' : `${formatPercent(candidate.percent)} used · Add` }}</span>
                </button>
              </div>
            </div>
            <div class="flex flex-col gap-2 sm:flex-row">
              <input
                v-model="customFilesystemPath"
                type="text"
                placeholder="Custom container path, e.g. /mnt/storage"
                class="min-w-0 flex-1 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs dumb-control"
                @keydown.enter.prevent="addFilesystemPath(customFilesystemPath)"
              />
              <button type="button" class="rounded bg-slate-700 px-3 py-1 text-xs hover:bg-slate-600 dumb-button" @click="addFilesystemPath(customFilesystemPath)">Add path</button>
            </div>
            <p v-if="filesystemCandidatesError" class="text-[11px] text-amber-300">{{ filesystemCandidatesError }}</p>
          </div>
          <div v-if="metricsNetworkInterfaceSelectionSupported" class="rounded-lg border border-slate-700 bg-slate-800/30 p-4 space-y-3 dumb-panel">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 class="font-semibold">Monitored Network Interfaces</h3>
                <p class="mt-1 text-[11px] text-slate-400">
                  Choose interfaces visible in DUMB's network namespace. Normal Docker networking usually exposes container interfaces such as <code>eth0</code>; host interfaces are selectable only when DUMB shares the host network namespace. <code>all</code> preserves the existing aggregate behavior.
                </p>
              </div>
              <button
                type="button"
                class="rounded bg-slate-700 px-2 py-1 text-[11px] hover:bg-slate-600 disabled:opacity-50 dumb-button !min-h-8 !px-2 !py-1"
                :disabled="networkInterfaceCandidatesLoading"
                @click="loadNetworkInterfaceCandidates"
              >
                {{ networkInterfaceCandidatesLoading ? 'Scanning…' : 'Rescan interfaces' }}
              </button>
            </div>
            <button
              type="button"
              class="flex w-full items-center justify-between rounded border px-2 py-1.5 text-left text-xs dumb-button"
              :class="networkInterfaceSelected('all') ? 'border-sky-500/60 bg-sky-900/30 text-sky-100' : 'border-slate-700 hover:bg-slate-700/50'"
              @click="selectAllNetworkInterfaces"
            >
              <span><code>all</code> · aggregate every visible interface</span>
              <span>{{ networkInterfaceSelected('all') ? 'Selected' : 'Select' }}</span>
            </button>
            <div v-if="networkInterfaceCandidates.length" class="max-h-44 space-y-1 overflow-y-auto pr-1">
              <button
                v-for="candidate in networkInterfaceCandidates"
                :key="candidate.name"
                type="button"
                class="flex w-full items-center justify-between gap-3 rounded border px-2 py-1.5 text-left text-xs dumb-button"
                :class="networkInterfaceSelected(candidate.name) ? 'border-sky-500/60 bg-sky-900/30 text-sky-100' : 'border-slate-700 hover:bg-slate-700/50'"
                @click="toggleNetworkInterface(candidate.name)"
              >
                <span class="min-w-0">
                  <code>{{ candidate.name }}</code>
                  <span class="text-slate-500"> · {{ candidate.is_up ? 'up' : 'down' }}<template v-if="candidate.speed_mbps"> · {{ candidate.speed_mbps }} Mbps</template></span>
                </span>
                <span class="shrink-0">{{ networkInterfaceSelected(candidate.name) ? 'Selected' : 'Select' }}</span>
              </button>
            </div>
            <div v-if="!networkInterfaceSelected('all')" class="flex flex-wrap gap-1.5">
              <button
                v-for="name in metricsConfigDraft.network_interfaces"
                :key="name"
                type="button"
                class="rounded-full border border-slate-600 px-2 py-0.5 text-[11px] hover:border-rose-500 hover:text-rose-300"
                :title="`Stop monitoring ${name}`"
                @click="toggleNetworkInterface(name)"
              >
                {{ name }} ✕
              </button>
            </div>
            <div class="flex flex-col gap-2 sm:flex-row">
              <input
                v-model="customNetworkInterface"
                type="text"
                placeholder="Custom interface name, e.g. eth1"
                class="min-w-0 flex-1 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs"
                @keydown.enter.prevent="addNetworkInterface(customNetworkInterface)"
              />
              <button type="button" class="rounded bg-slate-700 px-3 py-1 text-xs hover:bg-slate-600" @click="addNetworkInterface(customNetworkInterface)">Add interface</button>
            </div>
            <p v-if="networkInterfaceCandidatesError" class="text-[11px] text-amber-300">{{ networkInterfaceCandidatesError }}</p>
          </div>
          <label class="flex items-center gap-2">
            <input type="checkbox" v-model="metricsConfigDraft.history_enabled" />
            <span>Enable history logging</span>
          </label>
          <div v-if="metricsStorageSupported" class="rounded-lg border border-slate-700 bg-slate-800/30 p-4 space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div class="flex flex-wrap items-center gap-2">
                  <h3 class="font-semibold">History Storage</h3>
                  <a
                    href="https://dumbarr.com/features/metrics/#metrics-history-storage"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-xs text-sky-300 hover:text-sky-200"
                    title="Open the metrics history storage documentation."
                  >Docs ↗</a>
                </div>
                <p class="mt-1 text-[11px] text-slate-400">
                  SQLite is the durable local continuity buffer. When PostgreSQL is selected and healthy, DUMB synchronizes each buffered sample to it and serves history reads from PostgreSQL; SQLite automatically serves reads during an outage.
                </p>
              </div>
              <span
                v-if="metricsStorageStatus"
                class="rounded-full border border-slate-600 px-2 py-0.5 text-[10px] uppercase"
                :class="metricsStorageStatus.fallback_active ? 'text-amber-300' : 'text-emerald-300'"
                title="The provider currently serving Metrics history reads."
              >
                Active: {{ metricsStorageStatus.active_provider }}
              </span>
            </div>
            <label class="flex items-center justify-between gap-3" title="Choose the backend that serves history reads. PostgreSQL is not merely a backup: when healthy, it receives synchronized samples and becomes the active history query backend. Notification delivery remains in its separate local SQLite database.">
              <span>History read backend</span>
              <select
                v-model="metricsConfigDraft.storage.provider"
                class="rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs"
              >
                <option value="sqlite">SQLite (recommended)</option>
                <option value="postgresql">PostgreSQL</option>
              </select>
            </label>
            <p
              v-if="postgresActivationPending"
              class="rounded border border-amber-600/40 bg-amber-900/20 px-3 py-2 text-[11px] text-amber-200"
            >
              <strong>PostgreSQL is selected but is not active for these settings yet.</strong>
              <template v-if="metricsStorageHotActivationSupported">
                Click <strong>Apply &amp; activate PostgreSQL</strong> to save the settings, enable or reuse PostgreSQL, synchronize retained history, and complete the cutover.
              </template>
              <template v-else>
                Click <strong>Apply</strong> to save the settings, then restart DUMB so this older backend can provision PostgreSQL.
              </template>
            </p>
            <p
              v-else-if="postgresDraftSelected && postgresCutoverComplete"
              class="rounded border border-emerald-600/40 bg-emerald-900/20 px-3 py-2 text-[11px] text-emerald-200"
            >
              <strong>PostgreSQL cutover complete.</strong>
              History reads are being served by PostgreSQL. SQLite remains active as the local continuity buffer and outage fallback.
            </p>
            <label class="flex items-center justify-between gap-3" title="Persistent local SQLite database used as the default history store or as the write-ahead continuity buffer and outage fallback for PostgreSQL.">
              <span>SQLite continuity path</span>
              <input
                v-model="metricsConfigDraft.storage.sqlite_path"
                type="text"
                class="min-w-0 flex-1 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs"
              />
            </label>
            <label class="flex items-center gap-2" title="Import existing rotating JSONL files into SQLite once. Source files are preserved for rollback.">
              <input v-model="metricsConfigDraft.storage.migrate_jsonl" type="checkbox" />
              <span>Automatically import existing JSONL history</span>
            </label>
            <div v-if="metricsConfigDraft.storage.provider === 'postgresql'" class="rounded border border-slate-700/70 bg-slate-900/40 p-3 space-y-3">
              <p v-if="postgresActivationPending" class="text-[11px] text-amber-200">
                <template v-if="metricsStorageHotActivationSupported">
                  Apply enables or reuses DUMB PostgreSQL, creates the Metrics database, replays retained SQLite samples, and switches history reads without restarting DUMB.
                </template>
                <template v-else>
                  This older DUMB backend registers and enables the PostgreSQL Metrics database on the next restart.
                </template>
                Metrics continues from SQLite until PostgreSQL is ready.
              </p>
              <label class="flex items-center justify-between gap-3" title="Dedicated PostgreSQL database created for DUMB metrics history.">
                <span>Database</span>
                <input v-model="metricsConfigDraft.storage.postgresql.database" type="text" class="w-44 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs" />
              </label>
              <label class="flex items-center justify-between gap-3" title="PostgreSQL schema containing the metrics_snapshots table.">
                <span>Schema</span>
                <input v-model="metricsConfigDraft.storage.postgresql.schema" type="text" class="w-44 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs" />
              </label>
              <label class="flex items-center justify-between gap-3" title="Days retained in the SQLite continuity buffer for PostgreSQL replay and outage reads.">
                <span>Local continuity retention</span>
                <input v-model.number="metricsConfigDraft.storage.postgresql.local_retention_days" type="number" min="1" max="3650" class="w-24 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs" />
              </label>
              <label class="flex items-center justify-between gap-3" title="Minimum time between PostgreSQL reconnect attempts after a failure.">
                <span>Retry interval (seconds)</span>
                <input v-model.number="metricsConfigDraft.storage.postgresql.retry_interval_sec" type="number" min="15" max="3600" class="w-24 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs" />
              </label>
            </div>
            <div v-if="metricsStorageStatus" class="grid gap-2 sm:grid-cols-2 text-[11px] text-slate-300">
              <div class="rounded border border-slate-700/70 p-2" title="Compressed samples retained in the local SQLite write-ahead continuity buffer.">
                <div class="font-medium">SQLite continuity buffer</div>
                <div>{{ metricsStorageStatus.sqlite?.samples ?? 0 }} samples · {{ formatBytes(metricsStorageStatus.sqlite?.file_bytes) }}</div>
                <div v-if="metricsStorageStatus.sqlite?.compression_ratio != null" class="text-slate-400">
                  Stored payload is {{ Math.round(metricsStorageStatus.sqlite.compression_ratio * 100) }}% of original JSON
                </div>
              </div>
              <div class="rounded border border-slate-700/70 p-2" title="PostgreSQL status is populated when it is configured and reachable.">
                <div class="font-medium">PostgreSQL</div>
                <div v-if="metricsStorageStatus.postgresql">
                  {{ metricsStorageStatus.postgresql.samples ?? 0 }} samples · {{ formatBytes(metricsStorageStatus.postgresql.relation_bytes) }}
                </div>
                <div v-else class="text-slate-400">Not configured, not probed, or unavailable</div>
              </div>
              <div class="rounded border border-slate-700/70 p-2 sm:col-span-2">
                Legacy JSONL: {{ metricsStorageStatus.legacy_jsonl?.files ?? 0 }} files · {{ formatBytes(metricsStorageStatus.legacy_jsonl?.bytes) }}.
                Files are preserved after import for rollback.
              </div>
            </div>
            <p v-if="metricsStorageStatus?.last_error" class="text-[11px] text-amber-300">
              PostgreSQL unavailable; SQLite fallback active. {{ metricsStorageStatus.last_error }}
            </p>
            <p v-if="metricsStorageActivating" class="rounded border border-sky-600/40 bg-sky-900/20 px-2 py-1.5 text-[11px] text-sky-200">
              PostgreSQL activation is running. Keep this panel open; Metrics remains available from SQLite.
            </p>
            <p v-if="metricsStorageMessage" class="text-[11px] text-slate-300">{{ metricsStorageMessage }}</p>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="rounded bg-slate-700 px-2 py-1 text-[11px] hover:bg-slate-600 disabled:opacity-50" :disabled="metricsStorageLoading" @click="loadMetricsStorageStatus(true)">
                Refresh / probe
              </button>
              <button type="button" class="rounded bg-slate-700 px-2 py-1 text-[11px] hover:bg-slate-600 disabled:opacity-50" :disabled="metricsStorageLoading" @click="migrateLegacyMetrics">
                Import JSONL now
              </button>
            </div>
          </div>
          <label class="flex items-center justify-between gap-2">
            <span>History interval (seconds)</span>
            <input
              type="number"
              min="0.5"
              step="0.5"
              class="w-24 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs"
              v-model.number="metricsConfigDraft.history_interval_sec"
            />
          </label>
          <label class="flex items-center justify-between gap-2">
            <span>Retention days</span>
            <input
              type="number"
              min="0"
              step="1"
              class="w-24 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs"
              v-model.number="metricsConfigDraft.history_retention_days"
            />
          </label>
          <label v-if="!metricsStorageSupported" class="flex items-center justify-between gap-2">
            <span>Max file size (MB)</span>
            <input
              type="number"
              min="1"
              step="1"
              class="w-24 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs"
              v-model.number="metricsConfigDraft.history_max_file_mb"
            />
          </label>
          <label class="flex items-center justify-between gap-2">
            <span>{{ metricsStorageSupported ? 'Max local compressed payload (MB)' : 'Max total size (MB)' }}</span>
            <input
              type="number"
              min="10"
              step="10"
              class="w-24 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs"
              v-model.number="metricsConfigDraft.history_max_total_mb"
            />
          </label>
          <label class="flex items-center justify-between gap-2">
            <span>{{ metricsStorageSupported ? 'Legacy JSONL directory' : 'History directory' }}</span>
            <input
              type="text"
              class="flex-1 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs"
              v-model="metricsConfigDraft.history_dir"
            />
          </label>
          <div class="mt-2 border-t border-slate-700 pt-4 space-y-3">
            <div>
              <div class="flex flex-wrap items-center gap-3">
                <h3 class="font-semibold">Database Health Monitoring</h3>
                <a
                  href="https://dumbarr.com/features/metrics/#database-health-monitoring"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-xs text-sky-300 hover:text-sky-200"
                  title="Open the Database Health documentation in a new tab."
                >
                  Docs ↗
                </a>
              </div>
              <p class="mt-1 text-[11px] text-slate-400">
                Opt-in, read-only pressure indicators. Standard mode observes files, storage, and logs. Enhanced mode adds bounded metadata queries; it never runs VACUUM, checkpoints, integrity checks, or repairs.
              </p>
            </div>
            <DatabaseHealthGuide />
            <label class="flex items-center gap-2" title="Enable the collector globally. Each service must also be selected below.">
              <input type="checkbox" v-model="databaseHealthDraft.enabled" />
              <span>Enable database health collection</span>
            </label>
            <label class="flex items-center justify-between gap-2" title="How often DUMB refreshes the slower database and filesystem inspection results.">
              <span>Collection interval (seconds)</span>
              <input
                v-model.number="databaseHealthDraft.interval_sec"
                type="number"
                min="15"
                max="3600"
                step="15"
                class="w-24 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs"
              />
            </label>
            <div class="flex flex-wrap items-center justify-between gap-3 rounded border border-slate-700/60 bg-slate-800/20 p-3">
              <label
                class="flex items-center gap-2"
                title="Add monitored services meeting the selected pressure level to this browser's Metrics alerts."
              >
                <input v-model="databaseHealthAlertsEnabled" type="checkbox" />
                <span>Include Database Health in alerts</span>
              </label>
              <label
                class="flex items-center gap-2 text-xs text-slate-400"
                title="Minimum Database Health pressure classification that creates an alert."
              >
                <span>Minimum pressure</span>
                <select
                  v-model="databaseHealthAlertLevel"
                  :disabled="!databaseHealthAlertsEnabled"
                  class="rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs disabled:opacity-50"
                >
                  <option value="moderate">Moderate</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
            </div>
            <div v-if="databaseHealthServices.length" class="rounded border border-slate-700/70 divide-y divide-slate-700/70">
              <div
                v-for="serviceEntry in databaseHealthServices"
                :key="`database-setting-${serviceEntry.id}`"
                class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3"
              >
                <label class="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    :checked="databaseServiceDraft(serviceEntry.id).enabled"
                    @change="setDatabaseServiceEnabled(serviceEntry.id, $event.target.checked)"
                    :title="`Enable read-only Database Health collection for ${serviceEntry.process_name}.`"
                  />
                  <span class="font-medium truncate">{{ serviceEntry.process_name }}</span>
                  <span class="text-[10px] uppercase text-slate-500">{{ serviceEntry.provider }}</span>
                </label>
                <div class="flex flex-wrap items-center gap-3">
                  <label
                    class="flex items-center gap-1 text-[11px] text-slate-400"
                    title="Keep reporting the detected filesystem but exclude network storage from this service's pressure score."
                  >
                    <input
                      v-model="databaseServiceDraft(serviceEntry.id).ignore_network_storage"
                      type="checkbox"
                      :disabled="!databaseServiceDraft(serviceEntry.id).enabled"
                    />
                    <span>Ignore network storage score</span>
                  </label>
                  <select
                    v-model="databaseServiceDraft(serviceEntry.id).mode"
                    :disabled="!databaseServiceDraft(serviceEntry.id).enabled"
                    class="rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs disabled:opacity-50"
                    title="Standard is passive. Enhanced adds bounded, read-only SQL metadata probes when available; custom stores remain passive-only."
                  >
                    <option value="standard">Standard / passive</option>
                    <option value="enhanced">Enhanced / read-only probes</option>
                  </select>
                </div>
              </div>
            </div>
            <p v-else class="text-[11px] text-slate-500">
              Supported services appear here after they are enabled in DUMB.
            </p>
          </div>
          <div v-if="plexStatusMetricSupported" class="mt-2 border-t border-slate-700 pt-4 space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div class="flex flex-wrap items-center gap-3">
                  <h3 class="font-semibold">Plex Cloud Status</h3>
                  <a
                    href="https://dumbarr.com/features/metrics/#plex-cloud-status"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-xs text-sky-300 hover:text-sky-200"
                  >Docs ↗</a>
                  <a
                    href="https://status.plex.tv/"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-xs text-sky-300 hover:text-sky-200"
                  >Official status ↗</a>
                </div>
                <p class="mt-1 text-[11px] text-slate-400">
                  Optionally cache Plex's public cloud-service status inside DUMB. This is separate from local Plex process health and sends no Plex token or local service data.
                </p>
              </div>
            </div>
            <label class="flex items-center gap-2">
              <input v-model="plexStatusDraft.enabled" type="checkbox" />
              <span>Enable Plex cloud status metric</span>
            </label>
            <label class="flex items-center justify-between gap-2" title="DUMB reuses the cached sample between polls and when the status feed is temporarily unavailable.">
              <span>Poll interval (seconds)</span>
              <input
                v-model.number="plexStatusDraft.interval_sec"
                type="number"
                min="60"
                max="3600"
                step="60"
                :disabled="!plexStatusDraft.enabled"
                class="w-24 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs disabled:opacity-50"
              />
            </label>
          </div>
        </div>
        <div class="mt-4 flex items-center justify-between">
          <div class="text-xs text-slate-400">
            <span v-if="metricsConfigLoading">Saving...</span>
            <span v-else-if="metricsConfigSaved" class="text-emerald-300">Saved</span>
            <span v-else-if="metricsConfigError" class="text-rose-300">{{ metricsConfigError }}</span>
          </div>
          <div class="flex items-center gap-2">
            <button
              class="px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-xs"
              @click="resetMetricsConfigDraft"
            >
              Reset
            </button>
            <button
              class="px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs text-white"
              :disabled="metricsConfigLoading || metricsStorageActivating"
              :class="(metricsConfigLoading || metricsStorageActivating) ? 'cursor-not-allowed opacity-50' : ''"
              @click="applyMetricsConfig"
            >
              {{ metricsStorageActivating
                ? 'Activating PostgreSQL…'
                : (postgresActivationPending && metricsStorageHotActivationSupported
                    ? 'Apply & activate PostgreSQL'
                    : 'Apply')
              }}
            </button>
          </div>
        </div>
        <p class="mt-3 text-[11px] text-slate-400">
          Collection and SQLite changes apply to the running history worker.
          <template v-if="metricsStorageHotActivationSupported">
            Selecting PostgreSQL provisions and starts it in place; no DUMB restart is required.
          </template>
          <template v-else>
            Older DUMB backends require a restart to provision PostgreSQL.
          </template>
          PostgreSQL becomes the history read backend only after synchronization; SQLite remains the durable continuity buffer throughout the transition.
        </p>
      </div>
    </div>

    <div v-if="alerts.length" class="rounded border border-amber-600/50 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
      <span class="font-semibold">Alerts:</span>
      <span>{{ alerts.join(' · ') }}</span>
    </div>

    <div v-if="!metrics" class="text-slate-300 text-sm">
      Waiting for metrics stream...
    </div>

    <div v-if="metrics" class="grid grid-cols-1 lg:grid-cols-4 gap-4">
      <div class="bg-slate-800/60 border border-slate-700 rounded-lg p-4 flex flex-col gap-3 h-full">
        <div class="flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <p
              class="text-lg font-semibold"
              title="CPU usage from the selected scope. In cgroup mode, values reflect container CPU limits."
              @touchstart.prevent="onHeaderTouchStart($event, 'CPU usage from the selected scope. In cgroup mode, values reflect container CPU limits.')"
              @touchend="onHeaderTouchEnd"
              @touchcancel="onHeaderTouchEnd"
            >
              CPU
            </p>
            <span class="text-xs text-slate-400" v-if="historyTruncated">History truncated</span>
          </div>
          <div class="text-3xl font-bold">{{ formatPercent(system?.cpu_percent) }}</div>
          <div class="text-xs text-slate-300">Cores: {{ system?.cpu_count ?? '-' }}</div>
          <div class="text-xs text-slate-300">
            Load Avg: {{ system?.load_avg ? system.load_avg.map((n) => n.toFixed(2)).join(' / ') : '-' }}
          </div>
        </div>
        <div class="mt-auto flex flex-col gap-3">
          <div
            class="relative cursor-pointer"
            @mousemove="handleHover('cpu', $event, cpuChart.series, cpuChart.timestamps, rangeStart, rangeEnd)"
            @touchstart.prevent="handleHover('cpu', $event, cpuChart.series, cpuChart.timestamps, rangeStart, rangeEnd)"
            @touchend="clearHover('cpu')"
            @mouseleave="clearHover('cpu')"
            @click="openZoom({ title: 'CPU %', series: cpuChart.series, timestamps: cpuChart.timestamps, color: 'text-emerald-400', format: formatPercent })"
          >
            <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="w-full h-12">
              <polyline
                v-for="(segment, index) in buildPolylineSegments(cpuChart.series, cpuChart.timestamps, rangeStart, rangeEnd)"
                :key="`cpu-${index}`"
                :points="segment"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class="text-emerald-400 chart-line"
              />
              <line
                v-if="hoverState.cpu"
                :x1="(hoverState.cpu.xRatio || 0) * 100"
                :x2="(hoverState.cpu.xRatio || 0) * 100"
                y1="0"
                y2="32"
                stroke="currentColor"
                stroke-width="1"
                class="text-emerald-200/60"
              />
            </svg>
            <div
              v-if="hoverState.cpu"
              class="absolute top-0 -translate-y-full -translate-x-1/2 text-xs bg-slate-900/90 border border-slate-700 rounded px-2 py-1 pointer-events-none whitespace-nowrap"
              :style="{ left: `${hoverState.cpu.x}px` }"
            >
              <div>{{ formatPercent(hoverState.cpu.value) }}</div>
              <div class="text-slate-400">{{ formatTooltipTime(hoverState.cpu.timestamp) }}</div>
              <div class="text-slate-400">{{ formatBucketRange(cpuChart.timestamps, hoverState.cpu.index) }}</div>
            </div>
          </div>
          <div class="flex justify-between text-xs text-slate-400">
            <span>Min {{ cpuStats ? formatPercent(cpuStats.min) : '-' }}</span>
            <span>Max {{ cpuStats ? formatPercent(cpuStats.max) : '-' }}</span>
          </div>
          <div class="text-[11px] text-slate-500">{{ rangeLabel }}</div>
        </div>
      </div>

      <div class="bg-slate-800/60 border border-slate-700 rounded-lg p-4 flex flex-col gap-3 h-full">
        <div class="flex flex-col gap-3">
          <p
            class="text-lg font-semibold"
            title="Memory usage from the selected scope. If the container has no memory limit, totals may reflect the host."
            @touchstart.prevent="onHeaderTouchStart($event, 'Memory usage from the selected scope. If the container has no memory limit, totals may reflect the host.')"
            @touchend="onHeaderTouchEnd"
            @touchcancel="onHeaderTouchEnd"
          >
            Memory
          </p>
          <div class="text-3xl font-bold">{{ formatPercent(system?.mem?.percent) }}</div>
          <div class="text-xs text-slate-300">
            {{ formatBytes(system?.mem?.used) }} / {{ formatBytes(system?.mem?.total) }}
          </div>
          <div class="text-xs text-slate-300">
            Swap: {{ formatPercent(system?.swap?.percent) }} ({{ formatBytes(system?.swap?.used) }})
          </div>
        </div>
        <div class="mt-auto flex flex-col gap-3">
          <div
            class="relative cursor-pointer"
            @mousemove="handleHover('mem', $event, memChart.series, memChart.timestamps, rangeStart, rangeEnd)"
            @touchstart.prevent="handleHover('mem', $event, memChart.series, memChart.timestamps, rangeStart, rangeEnd)"
            @touchend="clearHover('mem')"
            @mouseleave="clearHover('mem')"
            @click="openZoom({ title: 'Memory %', series: memChart.series, timestamps: memChart.timestamps, color: 'text-sky-400', format: formatPercent })"
          >
            <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="w-full h-12">
              <polyline
                v-for="(segment, index) in buildPolylineSegments(memChart.series, memChart.timestamps, rangeStart, rangeEnd)"
                :key="`mem-${index}`"
                :points="segment"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class="text-sky-400 chart-line"
              />
              <line
                v-if="hoverState.mem"
                :x1="(hoverState.mem.xRatio || 0) * 100"
                :x2="(hoverState.mem.xRatio || 0) * 100"
                y1="0"
                y2="32"
                stroke="currentColor"
                stroke-width="1"
                class="text-sky-200/60"
              />
            </svg>
            <div
              v-if="hoverState.mem"
              class="absolute top-0 -translate-y-full -translate-x-1/2 text-xs bg-slate-900/90 border border-slate-700 rounded px-2 py-1 pointer-events-none whitespace-nowrap"
              :style="{ left: `${hoverState.mem.x}px` }"
            >
              <div>{{ formatPercent(hoverState.mem.value) }}</div>
              <div class="text-slate-400">{{ formatTooltipTime(hoverState.mem.timestamp) }}</div>
              <div class="text-slate-400">{{ formatBucketRange(memChart.timestamps, hoverState.mem.index) }}</div>
            </div>
          </div>
          <div class="flex justify-between text-xs text-slate-400">
            <span>Min {{ memStats ? formatPercent(memStats.min) : '-' }}</span>
            <span>Max {{ memStats ? formatPercent(memStats.max) : '-' }}</span>
          </div>
          <div class="text-[11px] text-slate-500">{{ rangeLabel }}</div>
        </div>
      </div>

      <div class="bg-slate-800/60 border border-slate-700 rounded-lg p-4 flex flex-col gap-3 h-full">
        <div class="flex flex-col gap-3">
          <p
            class="text-lg font-semibold"
            title="Disk and inode usage is collected for the container-visible paths selected in Metrics Settings."
            @touchstart.prevent="onHeaderTouchStart($event, 'Disk and inode usage is collected for the container-visible paths selected in Metrics Settings.')"
            @touchend="onHeaderTouchEnd"
            @touchcancel="onHeaderTouchEnd"
          >
            Filesystems
          </p>
          <div class="space-y-2">
            <div
              v-for="(filesystem, index) in monitoredFilesystems"
              :key="filesystem.path || index"
              class="rounded border border-slate-700/70 bg-slate-900/30 p-2"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <code class="break-all text-xs font-semibold text-slate-200">{{ filesystem.path || '/' }}</code>
                    <span v-if="index === 0" class="rounded bg-sky-900/50 px-1.5 py-0.5 text-[9px] uppercase text-sky-200">Primary</span>
                  </div>
                  <div class="text-[10px] text-slate-500">
                    <template v-if="filesystem.mount_point && filesystem.mount_point !== filesystem.path">mount {{ filesystem.mount_point }} · </template>{{ filesystem.fs_type || 'filesystem' }}
                  </div>
                </div>
                <div class="text-xl font-bold" :class="filesystem.available === false ? 'text-amber-300' : ''">
                  {{ filesystem.available === false ? 'Unavailable' : formatPercent(filesystem.percent) }}
                </div>
              </div>
              <div v-if="filesystem.available !== false" class="mt-1 grid gap-1 text-[11px] text-slate-300 sm:grid-cols-2">
                <span>{{ formatBytes(filesystem.used) }} / {{ formatBytes(filesystem.total) }}</span>
                <span title="Inodes are filesystem entries used by files and directories. A filesystem can run out of inodes even when byte capacity remains.">
                  Inodes: {{ formatPercent(filesystem.inode?.percent) }}
                  <template v-if="filesystem.inode?.free != null"> · {{ Number(filesystem.inode.free).toLocaleString() }} free</template>
                </span>
              </div>
            </div>
          </div>
          <div class="text-xs text-slate-300">
            IO: {{ formatRate(diskIoRates.read[diskIoRates.read.length - 1]) }} read / {{ formatRate(diskIoRates.write[diskIoRates.write.length - 1]) }} write
          </div>
        </div>
        <div class="mt-auto flex flex-col gap-3">
          <div
            class="relative cursor-pointer"
            :title="`Historical inode usage percentage for the primary path ${system?.disk?.path || '/'}`"
            @mousemove="handleHover('inode', $event, inodeChart.series, inodeChart.timestamps, rangeStart, rangeEnd)"
            @touchstart.prevent="handleHover('inode', $event, inodeChart.series, inodeChart.timestamps, rangeStart, rangeEnd)"
            @touchend="clearHover('inode')"
            @mouseleave="clearHover('inode')"
            @click="openZoom({ title: 'Inode usage %', series: inodeChart.series, timestamps: inodeChart.timestamps, color: 'text-violet-400', format: formatPercent })"
          >
            <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="w-full h-8">
              <polyline
                v-for="(segment, index) in buildPolylineSegments(inodeChart.series, inodeChart.timestamps, rangeStart, rangeEnd)"
                :key="`inode-${index}`"
                :points="segment"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class="text-violet-400 chart-line"
              />
              <line
                v-if="hoverState.inode"
                :x1="(hoverState.inode.xRatio || 0) * 100"
                :x2="(hoverState.inode.xRatio || 0) * 100"
                y1="0"
                y2="32"
                stroke="currentColor"
                stroke-width="1"
                class="text-violet-200/60"
              />
            </svg>
            <div
              v-if="hoverState.inode"
              class="absolute top-0 -translate-y-full -translate-x-1/2 text-xs bg-slate-900/90 border border-slate-700 rounded px-2 py-1 pointer-events-none whitespace-nowrap"
              :style="{ left: `${hoverState.inode.x}px` }"
            >
              <div>{{ formatPercent(hoverState.inode.value) }}</div>
              <div class="text-slate-400">{{ formatTooltipTime(hoverState.inode.timestamp) }}</div>
            </div>
            <div class="flex justify-between text-[11px] text-slate-400">
              <span>Primary inode min {{ inodeStats ? formatPercent(inodeStats.min) : '-' }}</span>
              <span>max {{ inodeStats ? formatPercent(inodeStats.max) : '-' }}</span>
            </div>
          </div>
          <div
            class="relative cursor-pointer"
            @mousemove="handleHoverDual('diskIo', $event, diskIoChart.seriesA, diskIoChart.seriesB, diskIoChart.timestamps, rangeStart, rangeEnd)"
            @touchstart.prevent="handleHoverDual('diskIo', $event, diskIoChart.seriesA, diskIoChart.seriesB, diskIoChart.timestamps, rangeStart, rangeEnd)"
            @touchend="clearHover('diskIo')"
            @mouseleave="clearHover('diskIo')"
            @click="openZoom({ title: 'Disk IO (Rate)', series: diskIoChart.seriesA, seriesB: diskIoChart.seriesB, timestamps: diskIoChart.timestamps, color: 'text-emerald-400', colorB: 'text-amber-400', format: formatRate, dual: true, labelA: 'Read', labelB: 'Write' })"
          >
            <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="w-full h-12">
              <polyline
                v-for="(segment, index) in buildPolylineSegments(diskIoChart.seriesA, diskIoChart.timestamps, rangeStart, rangeEnd)"
                :key="`disk-io-read-${index}`"
                :points="segment"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class="text-emerald-400 chart-line"
              />
              <polyline
                v-for="(segment, index) in buildPolylineSegments(diskIoChart.seriesB, diskIoChart.timestamps, rangeStart, rangeEnd)"
                :key="`disk-io-write-${index}`"
                :points="segment"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class="text-amber-400 chart-line"
              />
              <line
                v-if="hoverState.diskIo"
                :x1="(hoverState.diskIo.xRatio || 0) * 100"
                :x2="(hoverState.diskIo.xRatio || 0) * 100"
                y1="0"
                y2="32"
                stroke="currentColor"
                stroke-width="1"
                class="text-slate-200/60"
              />
            </svg>
            <div
              v-if="hoverState.diskIo"
              class="absolute top-0 -translate-y-full -translate-x-1/2 text-xs bg-slate-900/90 border border-slate-700 rounded px-2 py-1 pointer-events-none whitespace-nowrap"
              :style="{ left: `${hoverState.diskIo.x}px` }"
            >
              <div>Read {{ formatRate(hoverState.diskIo.valueA) }}</div>
              <div>Write {{ formatRate(hoverState.diskIo.valueB) }}</div>
              <div class="text-slate-400">{{ formatTooltipTime(hoverState.diskIo.timestamp) }}</div>
            </div>
          </div>
          <div class="flex justify-between text-xs text-slate-400">
            <span>Min {{ diskIoStats ? formatRate(diskIoStats.min) : '-' }}</span>
            <span>Max {{ diskIoStats ? formatRate(diskIoStats.max) : '-' }}</span>
          </div>
          <div class="text-[11px] text-slate-500">{{ rangeLabel }}</div>
        </div>
      </div>

      <div class="bg-slate-800/60 border border-slate-700 rounded-lg p-4 flex flex-col gap-3 h-full">
        <div class="flex flex-col gap-3">
          <p
            class="text-lg font-semibold"
            title="Network IO aggregates the interfaces selected in Metrics Settings. Only interfaces visible in the DUMB network namespace can be monitored."
            @touchstart.prevent="onHeaderTouchStart($event, 'Network IO aggregates the interfaces selected in Metrics Settings. Only interfaces visible in the DUMB network namespace can be monitored.')"
            @touchend="onHeaderTouchEnd"
            @touchcancel="onHeaderTouchEnd"
          >
            Network
          </p>
          <div class="flex flex-wrap items-center gap-3 text-xs text-slate-300">
            <span>Selected total sent {{ formatBytes(netIntervalTotals.sent) }}</span>
            <span>recv {{ formatBytes(netIntervalTotals.recv) }}</span>
          </div>
          <div class="text-xs text-slate-300">
            Now {{ formatRate(netLatestRates.sent) }} sent · {{ formatRate(netLatestRates.recv) }} recv
          </div>
          <div class="space-y-2">
            <div
              v-for="interfaceEntry in monitoredNetworkInterfaces"
              :key="interfaceEntry.name"
              class="rounded border border-slate-700/70 bg-slate-900/30 p-2 text-[11px]"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <code class="font-semibold text-slate-200">{{ interfaceEntry.name }}</code>
                  <span
                    class="rounded-full px-1.5 py-0.5 text-[9px] uppercase"
                    :class="interfaceEntry.available === false ? 'bg-amber-900/40 text-amber-300' : interfaceEntry.is_up === false ? 'bg-rose-900/40 text-rose-300' : 'bg-emerald-900/40 text-emerald-300'"
                  >
                    {{ interfaceEntry.available === false ? 'Unavailable' : interfaceEntry.is_up === false ? 'Down' : interfaceEntry.is_up === true ? 'Up' : 'Visible' }}
                  </span>
                </div>
                <span v-if="interfaceEntry.speed_mbps" class="text-slate-500">{{ interfaceEntry.speed_mbps }} Mbps · MTU {{ interfaceEntry.mtu || '-' }}</span>
              </div>
              <div v-if="interfaceEntry.available !== false" class="mt-1 grid gap-1 text-slate-300 sm:grid-cols-2">
                <span>Now {{ formatRate(networkInterfaceRates[interfaceEntry.name]?.sent) }} sent · {{ formatRate(networkInterfaceRates[interfaceEntry.name]?.recv) }} recv</span>
                <span>Counters {{ formatBytes(interfaceEntry.sent_bytes) }} sent · {{ formatBytes(interfaceEntry.recv_bytes) }} recv</span>
                <span v-if="Number(interfaceEntry.errors_in || 0) + Number(interfaceEntry.errors_out || 0) + Number(interfaceEntry.drops_in || 0) + Number(interfaceEntry.drops_out || 0) > 0" class="text-amber-300 sm:col-span-2">
                  Errors {{ Number(interfaceEntry.errors_in || 0) + Number(interfaceEntry.errors_out || 0) }} · Drops {{ Number(interfaceEntry.drops_in || 0) + Number(interfaceEntry.drops_out || 0) }}
                </span>
              </div>
            </div>
          </div>
        </div>
        <div class="mt-auto flex flex-col gap-3">
          <div
            class="relative cursor-pointer"
            @mousemove="handleHoverDual('net', $event, netChart.seriesA, netChart.seriesB, netChart.timestamps, rangeStart, rangeEnd)"
            @touchstart.prevent="handleHoverDual('net', $event, netChart.seriesA, netChart.seriesB, netChart.timestamps, rangeStart, rangeEnd)"
            @touchend="clearHover('net')"
            @mouseleave="clearHover('net')"
            @click="openZoom({ title: 'Network IO (Rate)', series: netChart.seriesA, seriesB: netChart.seriesB, timestamps: netChart.timestamps, color: 'text-emerald-400', colorB: 'text-sky-400', format: formatRate, dual: true, labelA: 'Sent', labelB: 'Recv' })"
          >
            <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="w-full h-12">
              <polyline
                v-for="(segment, index) in buildPolylineSegments(netChart.seriesA, netChart.timestamps, rangeStart, rangeEnd)"
                :key="`net-sent-${index}`"
                :points="segment"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class="text-emerald-400 chart-line"
              />
              <polyline
                v-for="(segment, index) in buildPolylineSegments(netChart.seriesB, netChart.timestamps, rangeStart, rangeEnd)"
                :key="`net-recv-${index}`"
                :points="segment"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class="text-sky-400 chart-line"
              />
              <line
                v-if="hoverState.net"
                :x1="(hoverState.net.xRatio || 0) * 100"
                :x2="(hoverState.net.xRatio || 0) * 100"
                y1="0"
                y2="32"
                stroke="currentColor"
                stroke-width="1"
                class="text-slate-200/60"
              />
            </svg>
            <div
              v-if="hoverState.net"
              class="absolute top-0 -translate-y-full -translate-x-1/2 text-xs bg-slate-900/90 border border-slate-700 rounded px-2 py-1 pointer-events-none whitespace-nowrap"
              :style="{ left: `${hoverState.net.x}px` }"
            >
              <div>Sent {{ formatRate(hoverState.net.valueA) }}</div>
              <div>Recv {{ formatRate(hoverState.net.valueB) }}</div>
              <div class="text-slate-400">{{ formatTooltipTime(hoverState.net.timestamp) }}</div>
            </div>
          </div>
          <div class="flex justify-between text-xs text-slate-400">
            <span>Min {{ netRateStats ? formatRate(netRateStats.min) : '-' }}</span>
            <span>Max {{ netRateStats ? formatRate(netRateStats.max) : '-' }}</span>
          </div>
          <div class="text-[11px] text-slate-500">{{ rangeLabel }}</div>
        </div>
      </div>
    </div>

    <div v-if="metrics" class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div class="bg-slate-800/40 border border-slate-700 rounded-lg p-4">
        <div class="flex items-center justify-between mb-3">
          <p class="text-lg font-semibold">Managed Processes</p>
          <span class="text-xs text-slate-400">{{ managedProcesses.length }} total</span>
        </div>
        <p class="text-[11px] text-slate-500 mb-2 lg:hidden">Tip: long‑press column headers for help.</p>
        <div class="flex flex-wrap items-center gap-2 text-xs text-slate-300 mb-3">
          <button class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700" @click="setManagedSort('cpu_percent', 'desc')">
            Top CPU
          </button>
          <button class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700" @click="setManagedSort('rss', 'desc')">
            Top RSS
          </button>
          <label class="flex items-center gap-1">
            <span>Top</span>
            <select v-model.number="managedTopCount" class="rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs">
              <option :value="0">All</option>
              <option :value="5">5</option>
              <option :value="10">10</option>
              <option :value="20">20</option>
            </select>
          </label>
        </div>
        <div class="max-h-[360px] overflow-auto" ref="managedTableRef" @scroll="handleTableScroll('managed', $event)">
          <table class="min-w-full text-xs">
            <thead class="text-slate-400 text-left">
              <tr>
                <th class="py-2 pr-2">
                  <span title="Pin to keep at top.">★</span>
                </th>
                <th class="py-2 pr-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    title="Process name. Click to sort."
                    @click="handleHeaderClick(() => toggleManagedSort('name'))"
                    @touchstart.prevent="onHeaderTouchStart($event, 'Process name. Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    Name <span>{{ sortIndicator('name', managedSortKey, managedSortDir) }}</span>
                  </button>
                </th>
                <th class="py-2 pr-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    title="Process ID. Click to sort."
                    @click="handleHeaderClick(() => toggleManagedSort('pid'))"
                    @touchstart.prevent="onHeaderTouchStart($event, 'Process ID. Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    PID <span>{{ sortIndicator('pid', managedSortKey, managedSortDir) }}</span>
                  </button>
                </th>
                <th class="py-2 pr-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    :title="cpuMode === 'total' ? 'CPU usage (% of total CPU). Click to sort.' : 'CPU usage (% per core). Click to sort.'"
                    @click="handleHeaderClick(() => toggleManagedSort('cpu_percent'))"
                    @touchstart.prevent="onHeaderTouchStart($event, cpuMode === 'total' ? 'CPU usage (% of total CPU). Click to sort.' : 'CPU usage (% per core). Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    CPU <span>{{ sortIndicator('cpu_percent', managedSortKey, managedSortDir) }}</span>
                  </button>
                </th>
                <th class="py-2 pr-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    title="Resident Set Size (memory in RAM). Click to sort."
                    @click="handleHeaderClick(() => toggleManagedSort('rss'))"
                    @touchstart.prevent="onHeaderTouchStart($event, 'Resident Set Size (memory in RAM). Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    RSS <span>{{ sortIndicator('rss', managedSortKey, managedSortDir) }}</span>
                  </button>
                </th>
                <th class="py-2 pr-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    title="Thread count. Click to sort."
                    @click="handleHeaderClick(() => toggleManagedSort('threads'))"
                    @touchstart.prevent="onHeaderTouchStart($event, 'Thread count. Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    Threads <span>{{ sortIndicator('threads', managedSortKey, managedSortDir) }}</span>
                  </button>
                </th>
                <th class="py-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    title="Detected/configured ports. Click to sort."
                    @click="handleHeaderClick(() => toggleManagedSort('ports'))"
                    @touchstart.prevent="onHeaderTouchStart($event, 'Detected/configured ports. Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    Ports <span>{{ sortIndicator('ports', managedSortKey, managedSortDir) }}</span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="managedVirtual.topPad" :style="{ height: `${managedVirtual.topPad}px` }">
                <td :colspan="7"></td>
              </tr>
              <tr
                v-for="(proc, rowIndex) in managedVirtual.items"
                :key="proc.pid || proc.name"
                class="border-t border-slate-700/50 cursor-pointer hover:bg-slate-800/60"
                :class="selectedProcess === proc.name && selectedProcessKind === 'managed' ? 'bg-slate-800/80' : ''"
                @click="selectProcess(proc.name, 'managed')"
              >
                <td class="py-2 pr-2">
                  <button
                    type="button"
                    class="text-slate-400 hover:text-amber-300"
                    :title="isPinned(managedPinned, proc.name) ? 'Unpin' : 'Pin'"
                    @click.stop="togglePinned(managedPinned, proc.name)"
                  >
                    {{ isPinned(managedPinned, proc.name) ? '★' : '☆' }}
                  </button>
                </td>
                <td class="py-2 pr-2 font-medium">{{ proc.name }}
                  <small class="block opacity-80">{{ managedStatus(proc.name).status || 'unknown' }} {{ managedStatus(proc.name).health_status }}</small>
                </td>
                <td class="py-2 pr-2">{{ proc.pid ?? '-' }}</td>
                <td class="py-2 pr-2">
                  <div>{{ formatPercent(normalizeProcessCpu(proc.cpu_percent)) }}</div>
                  <svg v-if="isVisibleSparkline(rowIndex + managedVirtual.startIndex, 'managed')" viewBox="0 0 100 20" preserveAspectRatio="none" class="w-20 h-4 mt-1">
                    <polyline
                      v-for="(segment, index) in buildPolylineSegments(managedHistoryMap[proc.name]?.cpu, historyTimestamps, rangeStart, rangeEnd, 100, 20)"
                      :key="`m-cpu-${proc.name}-${index}`"
                      :points="segment"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      class="text-emerald-400 chart-line"
                    />
                  </svg>
                </td>
                <td class="py-2 pr-2">
                  <div>{{ formatBytes(proc.rss) }}</div>
                  <svg v-if="isVisibleSparkline(rowIndex + managedVirtual.startIndex, 'managed')" viewBox="0 0 100 20" preserveAspectRatio="none" class="w-20 h-4 mt-1">
                    <polyline
                      v-for="(segment, index) in buildPolylineSegments(managedHistoryMap[proc.name]?.rss, historyTimestamps, rangeStart, rangeEnd, 100, 20)"
                      :key="`m-rss-${proc.name}-${index}`"
                      :points="segment"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      class="text-sky-400 chart-line"
                    />
                  </svg>
                </td>
                <td class="py-2 pr-2">{{ proc.threads ?? '-' }}</td>
                <td class="py-2">{{ displayPorts(proc) }}</td>
              </tr>
              <tr v-if="managedVirtual.bottomPad" :style="{ height: `${managedVirtual.bottomPad}px` }">
                <td :colspan="7"></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="bg-slate-800/40 border border-slate-700 rounded-lg p-4">
        <div class="flex items-center justify-between mb-3">
          <p class="text-lg font-semibold">External Processes</p>
          <span class="text-xs text-slate-400">{{ externalProcesses.length }} shown</span>
        </div>
        <p class="text-[11px] text-slate-500 mb-2 lg:hidden">Tip: long‑press column headers for help.</p>
        <div class="flex flex-wrap items-center gap-2 text-xs text-slate-300 mb-3">
          <button class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700" @click="setExternalSort('cpu_percent', 'desc')">
            Top CPU
          </button>
          <button class="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700" @click="setExternalSort('rss', 'desc')">
            Top RSS
          </button>
          <label class="flex items-center gap-1">
            <span>Top</span>
            <select v-model.number="externalTopCount" class="rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs">
              <option :value="0">All</option>
              <option :value="5">5</option>
              <option :value="10">10</option>
              <option :value="20">20</option>
            </select>
          </label>
        </div>
        <div class="max-h-[360px] overflow-auto" ref="externalTableRef" @scroll="handleTableScroll('external', $event)">
          <table class="min-w-full text-xs">
            <thead class="text-slate-400 text-left">
              <tr>
                <th class="py-2 pr-2">
                  <span title="Pin to keep at top.">★</span>
                </th>
                <th class="py-2 pr-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    title="Process name. Click to sort."
                    @click="handleHeaderClick(() => toggleExternalSort('name'))"
                    @touchstart.prevent="onHeaderTouchStart($event, 'Process name. Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    Name <span>{{ sortIndicator('name', externalSortKey, externalSortDir) }}</span>
                  </button>
                </th>
                <th class="py-2 pr-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    title="Process ID. Click to sort."
                    @click="handleHeaderClick(() => toggleExternalSort('pid'))"
                    @touchstart.prevent="onHeaderTouchStart($event, 'Process ID. Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    PID <span>{{ sortIndicator('pid', externalSortKey, externalSortDir) }}</span>
                  </button>
                </th>
                <th class="py-2 pr-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    :title="cpuMode === 'total' ? 'CPU usage (% of total CPU). Click to sort.' : 'CPU usage (% per core). Click to sort.'"
                    @click="handleHeaderClick(() => toggleExternalSort('cpu_percent'))"
                    @touchstart.prevent="onHeaderTouchStart($event, cpuMode === 'total' ? 'CPU usage (% of total CPU). Click to sort.' : 'CPU usage (% per core). Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    CPU <span>{{ sortIndicator('cpu_percent', externalSortKey, externalSortDir) }}</span>
                  </button>
                </th>
                <th class="py-2 pr-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    title="Resident Set Size (memory in RAM). Click to sort."
                    @click="handleHeaderClick(() => toggleExternalSort('rss'))"
                    @touchstart.prevent="onHeaderTouchStart($event, 'Resident Set Size (memory in RAM). Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    RSS <span>{{ sortIndicator('rss', externalSortKey, externalSortDir) }}</span>
                  </button>
                </th>
                <th class="py-2">
                  <button
                    type="button"
                    class="flex items-center gap-1 cursor-pointer select-none"
                    title="Container ID (if detected). Click to sort."
                    @click="handleHeaderClick(() => toggleExternalSort('container_id'))"
                    @touchstart.prevent="onHeaderTouchStart($event, 'Container ID (if detected). Click to sort.')"
                    @touchend="onHeaderTouchEnd"
                    @touchcancel="onHeaderTouchEnd"
                  >
                    Container <span>{{ sortIndicator('container_id', externalSortKey, externalSortDir) }}</span>
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="externalVirtual.topPad" :style="{ height: `${externalVirtual.topPad}px` }">
                <td :colspan="6"></td>
              </tr>
              <tr
                v-for="(proc, rowIndex) in externalVirtual.items"
                :key="proc.pid || proc.name"
                class="border-t border-slate-700/50 cursor-pointer hover:bg-slate-800/60"
                :class="selectedProcess === proc.name && selectedProcessKind === 'external' ? 'bg-slate-800/80' : ''"
                @click="selectProcess(proc.name, 'external')"
              >
                <td class="py-2 pr-2">
                  <button
                    type="button"
                    class="text-slate-400 hover:text-amber-300"
                    :title="isPinned(externalPinned, proc.name) ? 'Unpin' : 'Pin'"
                    @click.stop="togglePinned(externalPinned, proc.name)"
                  >
                    {{ isPinned(externalPinned, proc.name) ? '★' : '☆' }}
                  </button>
                </td>
                <td class="py-2 pr-2 font-medium">{{ proc.name }}</td>
                <td class="py-2 pr-2">{{ proc.pid ?? '-' }}</td>
                <td class="py-2 pr-2">
                  <div>{{ formatPercent(normalizeProcessCpu(proc.cpu_percent)) }}</div>
                  <svg v-if="isVisibleSparkline(rowIndex + externalVirtual.startIndex, 'external')" viewBox="0 0 100 20" preserveAspectRatio="none" class="w-20 h-4 mt-1">
                    <polyline
                      v-for="(segment, index) in buildPolylineSegments(externalHistoryMap[proc.name]?.cpu, historyTimestamps, rangeStart, rangeEnd, 100, 20)"
                      :key="`e-cpu-${proc.name}-${index}`"
                      :points="segment"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      class="text-emerald-400 chart-line"
                    />
                  </svg>
                </td>
                <td class="py-2 pr-2">
                  <div>{{ formatBytes(proc.rss) }}</div>
                  <svg v-if="isVisibleSparkline(rowIndex + externalVirtual.startIndex, 'external')" viewBox="0 0 100 20" preserveAspectRatio="none" class="w-20 h-4 mt-1">
                    <polyline
                      v-for="(segment, index) in buildPolylineSegments(externalHistoryMap[proc.name]?.rss, historyTimestamps, rangeStart, rangeEnd, 100, 20)"
                      :key="`e-rss-${proc.name}-${index}`"
                      :points="segment"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                      class="text-sky-400 chart-line"
                    />
                  </svg>
                </td>
                <td class="py-2">{{ proc.container_id || '-' }}</td>
              </tr>
              <tr v-if="externalVirtual.bottomPad" :style="{ height: `${externalVirtual.bottomPad}px` }">
                <td :colspan="6"></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div v-if="metrics && selectedProcess" class="bg-slate-800/40 border border-slate-700 rounded-lg p-4">
      <div class="flex items-center justify-between mb-4">
        <p class="text-lg font-semibold">Process History: {{ selectedProcess }}</p>
        <button
          class="text-xs text-slate-300 hover:text-white"
          @click="selectedProcess = null"
        >
          Clear
        </button>
      </div>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div class="bg-slate-900/60 rounded-lg p-3">
          <p class="text-xs text-slate-400 mb-2">CPU %</p>
          <div class="text-lg font-semibold mb-2">
            {{ formatPercent(selectedProcessHistory[selectedProcessHistory.length - 1]?.cpu) }}
          </div>
            <div
              class="relative cursor-pointer"
              @mousemove="handleHover('procCpu', $event, selectedCpuChart.series, selectedCpuChart.timestamps, rangeStart, rangeEnd)"
              @touchstart.prevent="handleHover('procCpu', $event, selectedCpuChart.series, selectedCpuChart.timestamps, rangeStart, rangeEnd)"
              @touchend="clearHover('procCpu')"
              @mouseleave="clearHover('procCpu')"
              @click="openZoom({ title: `${selectedProcess} CPU %`, series: selectedCpuChart.series, timestamps: selectedCpuChart.timestamps, color: 'text-emerald-400', format: formatPercent })"
            >
            <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="w-full h-14">
              <polyline
                v-for="(segment, index) in buildPolylineSegments(selectedCpuChart.series, selectedCpuChart.timestamps, rangeStart, rangeEnd)"
                :key="`proc-cpu-${index}`"
                :points="segment"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class="text-emerald-400 chart-line"
              />
              <line
                v-if="hoverState.procCpu"
                :x1="(hoverState.procCpu.xRatio || 0) * 100"
                :x2="(hoverState.procCpu.xRatio || 0) * 100"
                y1="0"
                y2="32"
                stroke="currentColor"
                stroke-width="1"
                class="text-emerald-200/60"
              />
            </svg>
            <div
              v-if="hoverState.procCpu"
              class="absolute top-0 -translate-y-full -translate-x-1/2 text-xs bg-slate-900/90 border border-slate-700 rounded px-2 py-1 pointer-events-none whitespace-nowrap"
              :style="{ left: `${hoverState.procCpu.x}px` }"
            >
              <div>{{ formatPercent(hoverState.procCpu.value) }}</div>
              <div class="text-slate-400">{{ formatTooltipTime(hoverState.procCpu.timestamp) }}</div>
              <div class="text-slate-400">{{ formatBucketRange(selectedCpuChart.timestamps, hoverState.procCpu.index) }}</div>
            </div>
          </div>
          <div class="flex justify-between text-xs text-slate-400 mt-1">
            <span>Min {{ selectedCpuStats ? formatPercent(selectedCpuStats.min) : '-' }}</span>
            <span>Max {{ selectedCpuStats ? formatPercent(selectedCpuStats.max) : '-' }}</span>
          </div>
          <div class="text-[11px] text-slate-500">{{ rangeLabel }}</div>
        </div>
        <div class="bg-slate-900/60 rounded-lg p-3">
          <p class="text-xs text-slate-400 mb-2">RSS</p>
          <div class="text-lg font-semibold mb-2">
            {{ formatBytes(selectedProcessHistory[selectedProcessHistory.length - 1]?.rss) }}
          </div>
            <div
              class="relative cursor-pointer"
              @mousemove="handleHover('procRss', $event, selectedRssChart.series, selectedRssChart.timestamps, rangeStart, rangeEnd)"
              @touchstart.prevent="handleHover('procRss', $event, selectedRssChart.series, selectedRssChart.timestamps, rangeStart, rangeEnd)"
              @touchend="clearHover('procRss')"
              @mouseleave="clearHover('procRss')"
              @click="openZoom({ title: `${selectedProcess} RSS`, series: selectedRssChart.series, timestamps: selectedRssChart.timestamps, color: 'text-sky-400', format: formatBytes })"
            >
            <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="w-full h-14">
              <polyline
                v-for="(segment, index) in buildPolylineSegments(selectedRssChart.series, selectedRssChart.timestamps, rangeStart, rangeEnd)"
                :key="`proc-rss-${index}`"
                :points="segment"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class="text-sky-400 chart-line"
              />
              <line
                v-if="hoverState.procRss"
                :x1="(hoverState.procRss.xRatio || 0) * 100"
                :x2="(hoverState.procRss.xRatio || 0) * 100"
                y1="0"
                y2="32"
                stroke="currentColor"
                stroke-width="1"
                class="text-sky-200/60"
              />
            </svg>
            <div
              v-if="hoverState.procRss"
              class="absolute top-0 -translate-y-full -translate-x-1/2 text-xs bg-slate-900/90 border border-slate-700 rounded px-2 py-1 pointer-events-none whitespace-nowrap"
              :style="{ left: `${hoverState.procRss.x}px` }"
            >
              <div>{{ formatBytes(hoverState.procRss.value) }}</div>
              <div class="text-slate-400">{{ formatTooltipTime(hoverState.procRss.timestamp) }}</div>
              <div class="text-slate-400">{{ formatBucketRange(selectedRssChart.timestamps, hoverState.procRss.index) }}</div>
            </div>
          </div>
          <div class="flex justify-between text-xs text-slate-400 mt-1">
            <span>Min {{ selectedRssStats ? formatBytes(selectedRssStats.min) : '-' }}</span>
            <span>Max {{ selectedRssStats ? formatBytes(selectedRssStats.max) : '-' }}</span>
          </div>
          <div class="text-[11px] text-slate-500">{{ rangeLabel }}</div>
        </div>
      </div>

      <div class="mt-4 bg-slate-900/60 rounded-lg p-3">
        <div class="flex items-center justify-between mb-2">
          <p class="text-xs text-slate-400">Disk IO</p>
          <div class="text-[11px] text-slate-500">{{ rangeLabel }}</div>
        </div>
            <div
              class="relative cursor-pointer"
              @mousemove="handleHoverDual('procIo', $event, selectedIoChart.seriesA, selectedIoChart.seriesB, selectedIoChart.timestamps, rangeStart, rangeEnd)"
              @touchstart.prevent="handleHoverDual('procIo', $event, selectedIoChart.seriesA, selectedIoChart.seriesB, selectedIoChart.timestamps, rangeStart, rangeEnd)"
              @touchend="clearHover('procIo')"
              @mouseleave="clearHover('procIo')"
              @click="openZoom({ title: `${selectedProcess} Disk IO (Rate)`, series: selectedIoChart.seriesA, seriesB: selectedIoChart.seriesB, timestamps: selectedIoChart.timestamps, color: 'text-emerald-400', colorB: 'text-amber-400', format: formatRate, dual: true, labelA: 'Read', labelB: 'Write' })"
            >
          <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="w-full h-14">
            <polyline
              v-for="(segment, index) in buildPolylineSegments(selectedIoChart.seriesA, selectedIoChart.timestamps, rangeStart, rangeEnd)"
              :key="`proc-io-read-${index}`"
              :points="segment"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              class="text-emerald-400 chart-line"
            />
            <polyline
              v-for="(segment, index) in buildPolylineSegments(selectedIoChart.seriesB, selectedIoChart.timestamps, rangeStart, rangeEnd)"
              :key="`proc-io-write-${index}`"
              :points="segment"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              class="text-amber-400 chart-line"
            />
            <line
              v-if="hoverState.procIo"
              :x1="(hoverState.procIo.xRatio || 0) * 100"
              :x2="(hoverState.procIo.xRatio || 0) * 100"
              y1="0"
              y2="32"
              stroke="currentColor"
              stroke-width="1"
              class="text-slate-200/60"
            />
          </svg>
          <div
            v-if="hoverState.procIo"
            class="absolute top-0 -translate-y-full -translate-x-1/2 text-xs bg-slate-900/90 border border-slate-700 rounded px-2 py-1 pointer-events-none whitespace-nowrap"
            :style="{ left: `${hoverState.procIo.x}px` }"
          >
            <div>Read {{ formatRate(hoverState.procIo.valueA) }}</div>
            <div>Write {{ formatRate(hoverState.procIo.valueB) }}</div>
            <div class="text-slate-400">{{ formatTooltipTime(hoverState.procIo.timestamp) }}</div>
            <div class="text-slate-400">{{ formatBucketRange(selectedIoChart.timestamps, hoverState.procIo.index) }}</div>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-4 text-xs text-slate-400 mt-2">
          <span>Read min {{ selectedIoReadStats ? formatRate(selectedIoReadStats.min) : '-' }}</span>
          <span>Read max {{ selectedIoReadStats ? formatRate(selectedIoReadStats.max) : '-' }}</span>
          <span>Write min {{ selectedIoWriteStats ? formatRate(selectedIoWriteStats.min) : '-' }}</span>
          <span>Write max {{ selectedIoWriteStats ? formatRate(selectedIoWriteStats.max) : '-' }}</span>
        </div>
      </div>
    </div>

    <div
      v-if="metrics && databaseHealth?.supported_count"
      class="bg-slate-800/40 border border-slate-700 rounded-lg p-4"
    >
      <div class="flex flex-wrap items-start justify-between gap-3 mb-3">
        <div>
          <div class="flex flex-wrap items-center gap-3">
            <p class="text-lg font-semibold">Database Health</p>
            <a
              href="https://dumbarr.com/features/metrics/#database-health-monitoring"
              target="_blank"
              rel="noopener noreferrer"
              class="text-xs text-sky-300 hover:text-sky-200"
              title="Open the Database Health documentation in a new tab."
            >
              Docs ↗
            </a>
          </div>
          <p class="text-[11px] text-slate-400 mt-1">
            Read-only pressure evidence collected independently for each service and its SQL database or persistent store. Click a service row to inspect storage, probe results, and observed log signals.
          </p>
        </div>
        <div class="flex items-center gap-2 text-xs">
          <span class="text-slate-400" title="Services currently opted into Database Health collection.">{{ monitoredDatabaseServices.length }} monitored</span>
          <button
            class="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[11px] font-medium"
            title="Choose monitored services, collection modes, storage scoring, and Database Health alert preferences."
            @click="metricsSettingsOpen = true"
          >
            Configure
          </button>
        </div>
      </div>

      <DatabaseHealthGuide class="mb-3" />

      <div v-if="monitoredDatabaseServices.length" class="overflow-x-auto">
        <table class="min-w-full text-xs">
          <thead class="text-slate-400 text-left">
            <tr>
              <th class="py-2 pr-3" :aria-sort="databaseHealthAriaSort('service')">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-sm hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
                  title="Sort by service name. Click any service row to expand or collapse its full Database Health details."
                  @click="toggleDatabaseHealthSort('service')"
                >
                  Service <span aria-hidden="true">{{ sortIndicator('service', databaseHealthSortKey, databaseHealthSortDir) }}</span>
                </button>
              </th>
              <th class="py-2 pr-3" :aria-sort="databaseHealthAriaSort('provider')">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-sm hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
                  title="Sort by provider. This is the SQL engine or application-owned persistent-store format DUMB detected."
                  @click="toggleDatabaseHealthSort('provider')"
                >
                  Provider <span aria-hidden="true">{{ sortIndicator('provider', databaseHealthSortKey, databaseHealthSortDir) }}</span>
                </button>
              </th>
              <th class="py-2 pr-3" :aria-sort="databaseHealthAriaSort('pressure')">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-sm hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
                  title="Sort by pressure severity and score. Healthy is 0–19, moderate 20–44, high 45–69, and critical 70–100."
                  @click="toggleDatabaseHealthSort('pressure')"
                >
                  Pressure <span aria-hidden="true">{{ sortIndicator('pressure', databaseHealthSortKey, databaseHealthSortDir) }}</span>
                </button>
              </th>
              <th class="py-2 pr-3" :aria-sort="databaseHealthAriaSort('store_size')">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-sm hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
                  title="Sort by combined database or store bytes, independent of the displayed unit."
                  @click="toggleDatabaseHealthSort('store_size')"
                >
                  Store size <span aria-hidden="true">{{ sortIndicator('store_size', databaseHealthSortKey, databaseHealthSortDir) }}</span>
                </button>
              </th>
              <th class="py-2 pr-3" :aria-sort="databaseHealthAriaSort('wal')">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-sm hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
                  title="Sort by combined SQLite write-ahead log bytes. A dash is expected for PostgreSQL and custom stores."
                  @click="toggleDatabaseHealthSort('wal')"
                >
                  WAL <span aria-hidden="true">{{ sortIndicator('wal', databaseHealthSortKey, databaseHealthSortDir) }}</span>
                </button>
              </th>
              <th class="py-2 pr-3" :aria-sort="databaseHealthAriaSort('signals')">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-sm hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
                  title="Sort by the combined count of database lock, busy, timeout, I/O, and deadlock log signals."
                  @click="toggleDatabaseHealthSort('signals')"
                >
                  DB signals <span aria-hidden="true">{{ sortIndicator('signals', databaseHealthSortKey, databaseHealthSortDir) }}</span>
                </button>
              </th>
              <th class="py-2 pr-3" :aria-sort="databaseHealthAriaSort('probe')">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-sm hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
                  title="Sort by the slowest bounded read-only probe duration. A dash means no probe ran."
                  @click="toggleDatabaseHealthSort('probe')"
                >
                  Probe <span aria-hidden="true">{{ sortIndicator('probe', databaseHealthSortKey, databaseHealthSortDir) }}</span>
                </button>
              </th>
              <th class="py-2" :aria-sort="databaseHealthAriaSort('recommendation')">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-sm hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
                  title="Sort alphabetically by the suggested next step."
                  @click="toggleDatabaseHealthSort('recommendation')"
                >
                  Recommendation <span aria-hidden="true">{{ sortIndicator('recommendation', databaseHealthSortKey, databaseHealthSortDir) }}</span>
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <template
              v-for="serviceEntry in sortedMonitoredDatabaseServices"
              :key="`database-health-${serviceEntry.id}`"
            >
              <tr
                class="cursor-pointer border-t border-slate-700/50 align-top transition hover:bg-slate-800/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500"
                tabindex="0"
                :aria-expanded="databaseServiceExpanded(serviceEntry.id)"
                :title="`${databaseServiceExpanded(serviceEntry.id) ? 'Collapse' : 'Expand'} Database Health details for ${serviceEntry.process_name}.`"
                @click="toggleDatabaseService(serviceEntry.id)"
                @keydown.enter.prevent="toggleDatabaseService(serviceEntry.id)"
                @keydown.space.prevent="toggleDatabaseService(serviceEntry.id)"
              >
                <td class="py-2 pr-3 font-medium whitespace-nowrap">
                  <span class="inline-flex items-center gap-1.5">
                    <span class="material-symbols-rounded !text-[16px] text-slate-400">
                      {{ databaseServiceExpanded(serviceEntry.id) ? 'expand_less' : 'expand_more' }}
                    </span>
                    {{ serviceEntry.process_name }}
                  </span>
                </td>
                <td class="py-2 pr-3 uppercase text-[10px] text-slate-400">{{ serviceEntry.provider }}</td>
                <td class="py-2 pr-3">
                  <span
                    class="inline-flex rounded-full border px-2 py-0.5 text-[10px] uppercase"
                    :class="databasePressureClass(serviceEntry.pressure)"
                    title="Current Database Health pressure classification and evidence score."
                  >
                    {{ serviceEntry.pressure }}<span v-if="serviceEntry.monitoring_enabled"> · {{ serviceEntry.score }}</span>
                  </span>
                  <span
                    v-if="serviceEntry.ignore_network_storage"
                    class="ml-1 inline-flex rounded-full border border-sky-700/40 bg-sky-900/20 px-2 py-0.5 text-[10px] text-sky-200"
                    title="Network placement remains visible but is excluded from this service's score and recommendation."
                  >
                    storage ignored
                  </span>
                </td>
                <td class="py-2 pr-3 whitespace-nowrap">{{ serviceEntry.monitoring_enabled ? formatDatabaseBytes(databaseSize(serviceEntry)) : '-' }}</td>
                <td class="py-2 pr-3 whitespace-nowrap">{{ serviceEntry.monitoring_enabled ? formatDatabaseBytes(databaseWalSize(serviceEntry)) : '-' }}</td>
                <td class="py-2 pr-3">{{ serviceEntry.monitoring_enabled ? databaseSignalCount(serviceEntry) : '-' }}</td>
                <td class="py-2 pr-3 whitespace-nowrap">
                  {{ databaseProbeLatency(serviceEntry) == null ? '-' : `${databaseProbeLatency(serviceEntry).toFixed(1)} ms` }}
                </td>
                <td class="py-2 min-w-[280px] text-slate-300">{{ serviceEntry.recommendation }}</td>
              </tr>
              <tr v-if="databaseServiceExpanded(serviceEntry.id)" class="border-t border-slate-700/40 bg-slate-950/20">
                <td colspan="8" class="p-3">
                  <DatabaseHealthDetails :service-entry="serviceEntry" />
                </td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <div
        v-else
        class="rounded border border-dashed border-slate-600 px-4 py-6 text-center text-xs text-slate-400"
      >
        No services are currently monitored. Use <strong class="text-slate-300">Configure</strong> to enable Database Health for individual services.
      </div>
    </div>

    <div
      v-if="metrics && plexStatus?.enabled"
      class="rounded-lg border border-slate-700 bg-slate-800/40 p-4"
    >
      <div class="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div class="flex flex-wrap items-center gap-3">
            <p class="text-lg font-semibold">Plex Cloud Status</p>
            <a
              href="https://status.plex.tv/"
              target="_blank"
              rel="noopener noreferrer"
              class="text-xs text-sky-300 hover:text-sky-200"
            >Official status ↗</a>
            <a
              href="https://dumbarr.com/features/metrics/#plex-cloud-status"
              target="_blank"
              rel="noopener noreferrer"
              class="text-xs text-sky-300 hover:text-sky-200"
            >Docs ↗</a>
          </div>
          <p class="mt-1 text-[11px] text-slate-400">
            Cached status of Plex-operated cloud services. Your local Plex process and remote-access path are measured separately.
          </p>
        </div>
        <button
          class="rounded-md bg-slate-800 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-700"
          @click="metricsSettingsOpen = true"
        >Configure</button>
      </div>
      <PlexStatusDetails :status="plexStatus" />
    </div>

    <div v-if="metrics" class="bg-slate-800/40 border border-slate-700 rounded-lg p-4">
      <p class="text-lg font-semibold mb-3">System</p>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm text-slate-300">
        <div>
          <p class="text-xs uppercase tracking-wide text-slate-400">Boot Time</p>
          <p class="text-base font-semibold">
            {{ system?.boot_time ? new Date(system.boot_time * 1000).toLocaleString() : '-' }}
          </p>
        </div>
        <div>
          <p class="text-xs uppercase tracking-wide text-slate-400">Container Start</p>
          <p class="text-base font-semibold">
            {{ system?.container_start_time ? new Date(system.container_start_time * 1000).toLocaleString() : '-' }}
          </p>
        </div>
      </div>
    </div>
  </div>

  <div
    v-if="zoomChart"
    class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70"
    @click.self="closeZoom"
  >
    <div class="w-full max-w-5xl mx-4 bg-slate-900 border border-slate-700 rounded-lg shadow-xl p-6">
      <div class="flex items-center justify-between mb-4">
        <div>
          <p class="text-lg font-semibold text-white">{{ zoomChart.title }}</p>
          <p class="text-xs text-slate-400">{{ rangeLabel }}</p>
        </div>
        <button class="text-xs text-slate-300 hover:text-white" @click="closeZoom">Close</button>
      </div>

      <div class="relative" @mousemove="handleZoomHover" @touchstart.prevent="handleZoomHover" @touchend="clearZoomHover" @mouseleave="clearZoomHover">
        <svg :viewBox="`0 0 ${zoomDims.width} ${zoomDims.height}`" preserveAspectRatio="none" class="w-full h-80">
          <line
            :x1="zoomPlot.left"
            :x2="zoomPlot.left"
            :y1="zoomPlot.top"
            :y2="zoomPlot.bottom"
            stroke="currentColor"
            class="text-slate-600"
          />
          <line
            :x1="zoomPlot.left"
            :x2="zoomPlot.right"
            :y1="zoomPlot.bottom"
            :y2="zoomPlot.bottom"
            stroke="currentColor"
            class="text-slate-600"
          />

          <line
            v-if="zoomTicks[1] != null"
            :x1="zoomPlot.left"
            :x2="zoomPlot.right"
            :y1="zoomPlot.top + zoomPlot.height / 2"
            :y2="zoomPlot.top + zoomPlot.height / 2"
            stroke="currentColor"
            class="text-slate-800"
          />

          <polyline
            v-for="(segment, index) in buildChartSegments(zoomChart.series, zoomChart.timestamps, zoomStart, zoomEnd, zoomPlot)"
            :key="`zoom-a-${index}`"
            :points="segment"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            :class="`${zoomChart.color} chart-line`"
          />
          <polyline
            v-for="(segment, index) in buildChartSegments(zoomChart.seriesB, zoomChart.timestamps, zoomStart, zoomEnd, zoomPlot)"
            :key="`zoom-b-${index}`"
            :points="segment"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            :class="`${zoomChart.colorB} chart-line`"
          />

          <line
            v-if="zoomHover"
            :x1="(zoomHover.xRatio || 0) * zoomDims.width"
            :x2="(zoomHover.xRatio || 0) * zoomDims.width"
            :y1="zoomPlot.top"
            :y2="zoomPlot.bottom"
            stroke="currentColor"
            class="text-slate-400/70"
          />

          <text
            v-for="(tick, index) in zoomTicks"
            :key="`y-${index}`"
            :x="zoomPlot.left - 8"
            :y="zoomPlot.top + (zoomPlot.height / (zoomTicks.length - 1)) * index"
            text-anchor="end"
            dominant-baseline="middle"
            class="fill-slate-300 text-[10px]"
          >
            {{ zoomChart.format ? zoomChart.format(tick) : tick }}
          </text>

          <text
            :x="zoomPlot.left"
            :y="zoomPlot.bottom + 20"
            text-anchor="start"
            class="fill-slate-400 text-[10px]"
          >
            {{ formatDateShort(zoomStart) }}
          </text>
          <text
            :x="zoomPlot.left + zoomPlot.width / 2"
            :y="zoomPlot.bottom + 20"
            text-anchor="middle"
            class="fill-slate-400 text-[10px]"
          >
            {{ formatDateShort((zoomStart + zoomEnd) / 2) }}
          </text>
          <text
            :x="zoomPlot.right"
            :y="zoomPlot.bottom + 20"
            text-anchor="end"
            class="fill-slate-400 text-[10px]"
          >
            {{ formatDateShort(zoomEnd) }}
          </text>
        </svg>

        <div
          v-if="zoomHover"
          class="absolute top-0 -translate-y-full -translate-x-1/2 text-xs bg-slate-900/90 border border-slate-700 rounded px-2 py-1 pointer-events-none whitespace-nowrap"
          :style="{ left: `${zoomHover.x}px` }"
        >
          <div v-if="zoomChart.seriesB">
            {{ zoomChart.labelA || 'A' }} {{ zoomChart.format ? zoomChart.format(zoomHover.value) : zoomHover.value }}
          </div>
          <div v-if="zoomChart.seriesB">
            {{ zoomChart.labelB || 'B' }} {{ zoomChart.format ? zoomChart.format(zoomHover.valueB) : zoomHover.valueB }}
          </div>
          <div v-if="!zoomChart.seriesB">
            {{ zoomChart.format ? zoomChart.format(zoomHover.value) : zoomHover.value }}
          </div>
          <div class="text-slate-400">{{ formatTooltipTime(zoomHover.timestamp) }}</div>
        </div>
      </div>
    </div>
    <div
      v-if="headerTooltip"
      class="fixed z-50 max-w-[220px] text-[11px] bg-slate-900/95 border border-slate-700 rounded px-2 py-1 text-slate-100 shadow-lg pointer-events-none -translate-x-1/2 -translate-y-full"
      :style="{ left: `${headerTooltipPos.x}px`, top: `${headerTooltipPos.y}px` }"
    >
      {{ headerTooltip }}
    </div>
  </div>
</template>

<style scoped>
.chart-line {
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}
</style>
