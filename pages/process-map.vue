<script setup>
import { useLocalStorage } from '@vueuse/core'
import { buildProcessMapClusters, buildProcessMapEdges, buildProcessMapNodes, layoutProcessMapNodes } from '~/helper/processMap.js'
import { useProcessesStore } from '~/stores/processes.js'
import { useStatusStore } from '~/stores/status.js'
import useService from '~/services/useService.js'
import { serviceBrandUrl, serviceSymbol, serviceSymbolColor } from '~/helper/serviceBrands.js'
import { serviceDisplayName } from '~/helper/cliDebridIdentity.js'
import { useDashboardPreferences } from '~/composables/useDashboardPreferences.js'
import { feedLabel } from '~/helper/stackStatus.js'

const processesStore = useProcessesStore()
const statusStore = useStatusStore()
const { processService } = useService()
const { showMap, defaultView } = useDashboardPreferences()
const minimalMode = useLocalStorage('dumb.minimalMode', false)

const inventoryError = ref('')
const graphError = ref('')
const graphLoading = ref(false)
const graph = ref(null)
const startupStatus = ref(null)
const graphProgress = ref({ completed: 0, total: 0, failed: 0 })
const graphMetrics = ref({ apiCalls: 0, successfulCalls: 0, failedCalls: 0, cacheHits: 0, lastLoadMs: null })
const activityEvents = ref([])
const selectedProcessName = ref('')
const searchQuery = ref('')
const showDisabled = ref(false)
const showAllPaths = ref(false)
const scope = ref('all')
const mapView = ref(defaultView.value === 'list' ? 'list' : 'map')
const mapPanelRef = ref(null)
const mapPanelWidth = ref(1200)
const graphCache = new Map()
const GRAPH_CACHE_TTL_MS = 5 * 60 * 1000
const GRAPH_CONCURRENCY = 4
let graphRequestId = 0
const activeGraphAbortControllers = new Set()
let activeGraphLoad = null
let mapLayoutObserver = null
let mapResizeFallback = null
let mapResizeListenerAttached = false
let statusBaselineReady = false
let previousObservedStates = new Map()

const orbitalFamilies = [
  {
    id: 'violet',
    label: 'Discovery & automation',
    keys: ['sonarr', 'radarr', 'lidarr', 'sportarr', 'whisparr', 'prowlarr', 'bazarr', 'profilarr', 'seerr', 'overseerr', 'neutarr', 'maintainerr', 'pulsarr', 'jackett', 'flaresolverr', 'chaptarr', 'readarr', 'aiostreams', 'kometa'],
  },
  {
    id: 'amber',
    label: 'Storage & delivery',
    keys: ['cleanuparr', 'riven', 'decypharr', 'infinidysk', 'altmount', 'rclone', 'zurg', 'cli debrid', 'clidebrid', 'clid', 'sabnzbd', 'qbittorrent', 'stremthru', 'realdebrid', 'torbox'],
  },
  {
    id: 'green',
    label: 'Media & playback',
    keys: ['jellyfin', 'plex', 'emby', 'audiobookshelf', 'tautulli', 'silo', 'navidrome', 'kavita', 'ersatztv'],
  },
  { id: 'cyan', label: 'Control & platform', keys: [] },
]
const familyForNode = (node) => {
  const identity = `${node?.configKey || ''} ${node?.processName || ''} ${node?.label || ''}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  return orbitalFamilies.find(family => family.keys.some(key => identity.includes(key))) || orbitalFamilies.at(-1)
}

const services = computed(() => processesStore.getProcessesList || [])
const snapshots = computed(() => {
  const entries = services.value.map((service) => {
    const name = service?.process_name || service?.name
    return [name, statusStore.statusForService(service) || statusStore.statusByName.get(name) || {}]
  }).filter(([name]) => name)
  return new Map(entries)
})

const inventoryNodes = computed(() => buildProcessMapNodes(services.value, snapshots.value).filter(node => showDisabled.value || node.enabled))
const allMapNodes = computed(() => {
  // Keep API-reported nodes visible when a dependency is outside the inventory.
  const nodes = buildProcessMapNodes(services.value, snapshots.value, graph.value)
  const name = selectedProcessName.value
  if (name && !nodes.some(node => node.processName === name)) {
    nodes.push(...buildProcessMapNodes([], snapshots.value, { nodes: [{ id: name }] }))
  }
  return nodes
})
const filteredNodes = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  return allMapNodes.value.filter((node) => {
    if (!showDisabled.value && node.enabled === false) return false
    if (!query) return true
    return [node.label, node.processName, node.configKey]
      .some((value) => String(value || '').toLowerCase().includes(query))
  })
})
const layout = computed(() => {
  const grouped = orbitalFamilies.map(family => ({
    family,
    nodes: filteredNodes.value.filter(node => familyForNode(node).id === family.id),
  })).filter(group => group.nodes.length)
  const width = Math.max(320, Math.round(mapPanelWidth.value - 32))
  const familyColumns = width >= 730 ? 2 : 1
  const familyGapX = 60
  const familyGapY = 34
  const horizontalGutter = 24
  const familyWidth = (width - horizontalGutter * 2 - familyGapX * (familyColumns - 1)) / familyColumns
  const nodeWidth = 150
  const nodeGap = 16
  const rowGap = 96
  const nodeColumns = Math.max(1, Math.min(4, Math.floor((familyWidth - 24 + nodeGap) / (nodeWidth + nodeGap))))
  const descriptors = grouped.map((group, index) => {
    const rows = Math.max(1, Math.ceil(group.nodes.length / nodeColumns))
    return { ...group, index, rows, height: 154 + (rows - 1) * rowGap }
  })
  const familyRows = Math.ceil(descriptors.length / familyColumns)
  const rowHeights = Array.from({ length: familyRows }, (_, row) => Math.max(
    0,
    ...descriptors.slice(row * familyColumns, (row + 1) * familyColumns).map(group => group.height),
  ))
  const rowY = []
  let contentBottom = 20
  for (let row = 0; row < familyRows; row += 1) {
    rowY[row] = contentBottom
    contentBottom += rowHeights[row] + familyGapY
  }
  if (familyRows) contentBottom -= familyGapY

  const centerX = width / 2
  const centerY = contentBottom + 132
  const placedNodes = []
  const groups = descriptors.map(({ family, nodes, index, rows, height: panelHeight }) => {
    const column = index % familyColumns
    const row = Math.floor(index / familyColumns)
    const x = horizontalGutter + column * (familyWidth + familyGapX)
    const y = rowY[row]
    const nodeSpan = nodeColumns * nodeWidth + (nodeColumns - 1) * nodeGap
    const originX = x + (familyWidth - nodeSpan) / 2 + nodeWidth / 2
    const familyLayout = layoutProcessMapNodes(nodes, {
      columns: nodeColumns,
      columnGap: nodeWidth + nodeGap,
      rowGap,
      originX,
      originY: y + 102,
      width,
      height: panelHeight,
    })
    placedNodes.push(...familyLayout.nodes.map(node => ({ ...node, halfWidth: 75, halfHeight: 23, workflowId: family.id,
      routeX: familyColumns === 2 ? width / 2 : width - 12, })))
    const anchorX = x + familyWidth / 2
    const anchorY = y + panelHeight
    const dx = anchorX - centerX
    const dy = anchorY - centerY
    const distance = Math.hypot(dx, dy) || 1
    const startX = centerX + dx / distance * 78
    const startY = centerY + dy / distance * 78
    const controlX = (startX + anchorX) / 2 + dy / distance * 54
    const controlY = (startY + anchorY) / 2 - dx / distance * 54
    return {
      id: family.id,
      label: family.label,
      x,
      y,
      width: familyWidth,
      height: panelHeight,
      count: nodes.length,
      anchorX,
      anchorY,
      path: `M ${startX} ${startY} Q ${controlX} ${controlY} ${anchorX} ${anchorY}`,
    }
  })

  return { width, height: Math.max(360, centerY + 120), centerX, centerY, groups, nodes: placedNodes }
})
const visibleNodes = computed(() => layout.value.nodes)
const dependencyEdges = computed(() => buildProcessMapEdges(graph.value?.edges, visibleNodes.value, selectedProcessName.value))
const workflowClusters = computed(() => buildProcessMapClusters(visibleNodes.value, graph.value?.edges))
const selectedService = computed(() => services.value.find(
  (service) => service?.process_name === selectedProcessName.value
) || null)
const selectedNode = computed(() => allMapNodes.value.find(
  (node) => node.processName === selectedProcessName.value
) || null)
const selectedStatus = computed(() => selectedNode.value?.state || 'unknown')
const selectedLinks = computed(() => dependencyEdges.value.filter(
  (edge) => edge.source === selectedProcessName.value || edge.target === selectedProcessName.value
))
const drawnEdges = computed(() => showAllPaths.value || !selectedProcessName.value
  ? dependencyEdges.value
  : selectedLinks.value)
const dependencyColumns = computed(() => [
  { title: 'Dependencies', field: 'source', edges: dependencyEdges.value.filter(edge => edge.target === selectedProcessName.value) },
  { title: 'Dependents', field: 'target', edges: dependencyEdges.value.filter(edge => edge.source === selectedProcessName.value) },
])
const selectedReadiness = computed(() => startupStatus.value?.services?.[selectedProcessName.value] || null)
const liveFeedLabel = computed(() => feedLabel(statusStore))
const graphCheckedAt = computed(() => {
  const timestamp = graph.value?.fetched_at || graph.value?.updated_at
  if (!timestamp) return ''
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date)
})
const graphLoadingMessage = computed(() => {
  const progress = graphProgress.value
  const action = graph.value ? 'Refreshing' : 'Resolving'
  return `${action} real links · ${progress.completed}/${progress.total || graphServices.value.length} services checked`
})
const inspectorDescription = computed(() => {
  if (minimalMode.value && !graph.value) return 'Minimal mode keeps the live service list light. Load real connections only when you need them.'
  if (graphError.value) {
    if (graphProgress.value.failed) return 'Some relationship lookups failed. The map keeps every link DUMB returned.'
    return graph.value
      ? 'The last loaded relationships remain visible. Retry to refresh them.'
      : 'Relationship details are unavailable. Retry to load them.'
  }
  if (graphLoading.value) {
    return graph.value
      ? 'DUMB is refreshing this service’s relationships.'
      : 'DUMB is resolving this service’s dependencies.'
  }
  return 'Select another node to inspect its dependency path.'
})
const relatedCount = computed(() => {
  const names = new Set(selectedLinks.value.flatMap(edge => [edge.source, edge.target]))
  names.delete(selectedProcessName.value)
  return names.size
})
const serviceCounts = computed(() => {
  const counts = { total: inventoryNodes.value.length, running: 0, idle: 0, attention: 0, stopped: 0, waiting: 0 }
  for (const node of inventoryNodes.value) {
    if (node.state === 'running') counts.running += 1
    else if (node.state === 'idle') counts.idle += 1
    else if (node.state === 'unhealthy' || node.state === 'degraded' || node.state === 'starting') counts.attention += 1
    else if (node.state === 'stopped' || node.state === 'disabled') counts.stopped += 1
    else counts.waiting += 1
  }
  return counts
})
const emptyMapMessage = computed(() => services.value.length
  ? 'No services match the current filters.'
  : 'No services are configured yet.')

const stateLabels = {
  running: 'Running',
  idle: 'Idle',
  starting: 'Starting',
  degraded: 'Degraded',
  unhealthy: 'Unhealthy',
  stopped: 'Stopped',
  disabled: 'Disabled',
  unknown: 'Waiting for status',
}
const stateLabel = (state) => stateLabels[state] || stateLabels.unknown
const signalLabels = {
  core_service_map: 'Startup order',
  core_service_fields: 'Configured core dependency',
  wait_for_url: 'Wait for URL',
  wait_for_dir: 'Wait for directory',
  wait_for_mounts: 'Wait for mounts',
  rclone_provider_zurg: 'Rclone provider: Zurg',
  rclone_provider_decypharr: 'Rclone provider: Decypharr',
  rclone_provider_nzbdav: 'Rclone provider: NZB DAV',
  zilean_optional_integration: 'Optional Zilean integration',
  non_core_dependency_map: 'Declared dependency',
  conditional_startup_map: 'Conditional startup',
  documented_integration: 'Documented integration',
}
const edgeSignals = edge => (Array.isArray(edge?.signals) ? edge.signals : []).map(signal => signalLabels[signal] || signal)
const edgeKindLabel = edge => edge?.strength === 'soft_linkage' ? 'Optional or documented link'
  : edge?.strength === 'hard_configured' ? 'Configured dependency' : 'Runtime dependency'
const visibleFamilies = computed(() => layout.value.groups.map(group => ({
  ...group,
  nodes: visibleNodes.value.filter(node => node.workflowId === group.id),
})).filter(group => group.nodes.length))
const nodeIsActive = (node) => statusStore.status === 'connected'
  && ['running', 'starting'].includes(node?.state)
const selectionAnnouncement = computed(() => selectedNode.value
  ? `${selectedNode.value.label}, ${stateLabel(selectedNode.value.state)}${graphLoading.value ? ', loading relationships' : `, ${selectedLinks.value.length} visible links`}`
  : 'No service selected')
const shortLabel = (value) => {
  const label = String(value || '')
  return label.length > 15 ? `${label.slice(0, 13)}…` : label
}
const brandUrl = node => serviceBrandUrl({ config_key: node?.configKey, process_name: node?.processName })
const isServiceEnabled = (service) => service?.enabled === true
  || String(service?.enabled ?? service?.config?.enabled ?? '').toLowerCase() === 'true'
const graphServices = computed(() => showDisabled.value ? services.value : services.value.filter(isServiceEnabled))
const graphKey = computed(() => JSON.stringify([scope.value, graphServices.value.map(s => s.process_name || s.name)]))
const graphCacheIsFresh = (snapshot) => {
  const age = Date.now() - Number(snapshot?.fetched_at)
  return Number.isFinite(age) && age >= 0 && age < GRAPH_CACHE_TTL_MS
}
const abortGraphRequests = () => {
  for (const controller of activeGraphAbortControllers) controller.abort()
  activeGraphAbortControllers.clear()
  activeGraphLoad = null
}

const loadGraph = (processName, { force = false, preserveCache = false } = {}) => {
  const loadKey = JSON.stringify([processName || '', graphKey.value, force, preserveCache])
  const currentLoad = activeGraphLoad
  if (currentLoad?.key === loadKey
    && currentLoad.requestId === graphRequestId
    && !currentLoad.controller.signal.aborted) {
    return currentLoad.promise
  }

  const requestId = ++graphRequestId
  abortGraphRequests()
  const cacheKey = processName ? graphKey.value : ''
  const cached = cacheKey ? graphCache.get(cacheKey) : null
  graphError.value = ''
  if (force) graphCache.delete(cacheKey)
  if (!processName) {
    graph.value = null
    graphLoading.value = false
    return Promise.resolve()
  }
  if (force && preserveCache && cached) graphCache.set(cacheKey, cached)
  if (!force && cached) {
    graph.value = cached
    startupStatus.value = cached.startupStatus || null
    graphProgress.value = cached.progress || { completed: services.value.length, total: graphServices.value.length, failed: 0 }
    if (graphCacheIsFresh(cached)) {
      graphMetrics.value.cacheHits += 1
      graphLoading.value = false
      return Promise.resolve()
    }
  } else if (!preserveCache) {
    graph.value = null
  }

  graphLoading.value = true
  const loadStartedAt = Date.now()
  const abortController = new AbortController()
  activeGraphAbortControllers.add(abortController)
  graphProgress.value = { completed: 0, total: graphServices.value.length, failed: 0 }
  const loadPromise = Promise.resolve().then(async () => {
    try {
      const targets = [...new Set(graphServices.value.map(service => service?.process_name || service?.name).filter(Boolean))]
      const responses = new Array(targets.length)
      let nextIndex = 0
      let completed = 0
      let failed = 0
      const runWorker = async () => {
        while (requestId === graphRequestId) {
          const index = nextIndex++
          if (index >= targets.length) return
          graphMetrics.value.apiCalls += 1
          try {
            responses[index] = await processService.getDependencyGraph(targets[index], scope.value, { signal: abortController.signal })
            graphMetrics.value.successfulCalls += 1
          } catch {
            if (!abortController.signal.aborted) {
              failed += 1
              graphMetrics.value.failedCalls += 1
            }
          } finally {
            completed += 1
            if (requestId === graphRequestId) graphProgress.value = { completed, total: targets.length, failed }
          }
        }
      }
      graphMetrics.value.apiCalls += 1
      const [, startup] = await Promise.all([
        Promise.all(Array.from({ length: Math.min(GRAPH_CONCURRENCY, targets.length) }, runWorker)),
        processService.getStartupStatus({ signal: abortController.signal }).then((result) => {
          graphMetrics.value.successfulCalls += 1
          return result
        }).catch(() => {
          if (!abortController.signal.aborted) graphMetrics.value.failedCalls += 1
          return null
        }),
      ])
      if (requestId !== graphRequestId) return

      if (failed && cached && preserveCache) {
        graph.value = cached
        startupStatus.value = cached.startupStatus || null
        graphProgress.value = { completed: targets.length, total: targets.length, failed }
        graphError.value = `Some relationship requests were unavailable (${failed}/${targets.length}). The last complete graph remains visible.`
        return
      }

      const nodeById = new Map()
      const edgeByPair = new Map()
      const strengthRank = { soft_linkage: 0, hard_configured: 1, hard_runtime: 2 }
      let updatedAt = null
      for (const response of responses) {
        for (const node of (Array.isArray(response?.nodes) ? response.nodes : [])) {
          const id = String(node?.process_name || node?.id || '').trim()
          if (id && !nodeById.has(id)) nodeById.set(id, node)
        }
        for (const edge of (Array.isArray(response?.edges) ? response.edges : [])) {
          const source = String(edge?.source || '').trim()
          const target = String(edge?.target || '').trim()
          if (!source || !target || source === target) continue
          const key = `${source}\u0000${target}`
          const existing = edgeByPair.get(key)
          if (!existing) edgeByPair.set(key, { ...edge, signals: [...new Set(edge?.signals || [])] })
          else {
            existing.signals = [...new Set([...(existing.signals || []), ...(edge?.signals || [])])]
            if ((strengthRank[edge?.strength] ?? 0) > (strengthRank[existing.strength] ?? 0)) {
              existing.strength = edge.strength
              existing.classification = edge.classification
            }
          }
        }
        if (response?.updated_at && (!updatedAt || response.updated_at > updatedAt)) updatedAt = response.updated_at
      }
      const graphSnapshot = {
        nodes: [...nodeById.values()],
        edges: [...edgeByPair.values()],
        updated_at: updatedAt,
        fetched_at: Date.now(),
        progress: { completed: targets.length, total: targets.length, failed },
        startupStatus: startup,
      }
      graph.value = graphSnapshot
      startupStatus.value = startup
      graphCache.set(cacheKey, graphSnapshot)
      graphProgress.value = graphSnapshot.progress
      if (failed) graphError.value = `Some relationship requests were unavailable (${failed}/${targets.length}). Showing the links DUMB returned.`
      if (graphCache.size > 3) graphCache.delete(graphCache.keys().next().value)
    } catch (error) {
      if (requestId !== graphRequestId || abortController.signal.aborted) return
      graphError.value = graph.value === cached && cached
        ? 'Links could not be refreshed. The last loaded relationships remain visible.'
        : error?.response?.data?.detail || 'Dependencies could not be loaded. The live service inventory is still available.'
    } finally {
      activeGraphAbortControllers.delete(abortController)
      if (activeGraphLoad?.requestId === requestId) activeGraphLoad = null
      if (requestId === graphRequestId) {
        graphMetrics.value.lastLoadMs = Math.max(0, Date.now() - loadStartedAt)
        graphLoading.value = false
      }
    }
  })
  activeGraphLoad = { key: loadKey, requestId, controller: abortController, promise: loadPromise }
  return loadPromise
}

const refreshSelectedGraphIfStale = () => {
  if (minimalMode.value) return
  const processName = selectedProcessName.value
  const cached = processName ? graphCache.get(graphKey.value) : null
  if (!cached || graphLoading.value || graphCacheIsFresh(cached)) return
  loadGraph(processName, { force: true, preserveCache: true })
}

const refreshSelectedGraphWhenVisible = () => {
  if (!document.hidden) refreshSelectedGraphIfStale()
}

const updateMapPanelWidth = () => {
  const width = Math.round(mapPanelRef.value?.clientWidth || 0)
  if (width > 0) mapPanelWidth.value = width
}
const observeMapPanel = () => {
  if (!mapPanelRef.value) return
  if (typeof ResizeObserver !== 'undefined') {
    if (!mapLayoutObserver) {
      mapLayoutObserver = new ResizeObserver(([entry]) => {
        const width = Math.round(entry?.contentRect?.width || 0)
        if (width > 0) mapPanelWidth.value = width
      })
    }
    mapLayoutObserver.observe(mapPanelRef.value)
    return
  }
  mapResizeFallback ||= updateMapPanelWidth
  if (!mapResizeListenerAttached) {
    window.addEventListener('resize', mapResizeFallback)
    mapResizeListenerAttached = true
  }
  updateMapPanelWidth()
}
const stopObservingMapPanel = () => {
  mapLayoutObserver?.disconnect()
  if (mapResizeListenerAttached && mapResizeFallback) {
    window.removeEventListener('resize', mapResizeFallback)
    mapResizeListenerAttached = false
  }
}

const selectService = (processName) => {
  if (!processName || selectedProcessName.value === processName) return
  selectedProcessName.value = processName
}
const openSelectedService = () => {
  if (!selectedProcessName.value) return
  navigateTo({ name: 'services-serviceId', params: { serviceId: selectedProcessName.value } })
}

const selectInitialService = () => {
  if (selectedProcessName.value) return
  const initialService = services.value.find((service) => isServiceEnabled(service) && !String(service?.config_key || '').startsWith('dumb'))
    || services.value.find(isServiceEnabled)
    || (showDisabled.value ? services.value[0] : null)
  if (initialService?.process_name) selectedProcessName.value = initialService.process_name
}

const loadInventory = async () => {
  inventoryError.value = ''
  try {
    await processesStore.getProcesses()
    graphCache.clear()
    if (!services.value.some((service) => service?.process_name === selectedProcessName.value)) {
      selectedProcessName.value = ''
    }
    selectInitialService()
    if (selectedProcessName.value && !minimalMode.value) void loadGraph(selectedProcessName.value)
  } catch {
    inventoryError.value = 'The service inventory could not be loaded.'
  }
}

watch(showDisabled, visible => {
  if (!visible && selectedNode.value?.enabled === false) selectedProcessName.value = ''
  selectInitialService()
  if (!minimalMode.value && services.value.some(service => !isServiceEnabled(service))) {
    void loadGraph(selectedProcessName.value, { preserveCache: true })
  }
})
watch(scope, () => {
  if (selectedProcessName.value && !minimalMode.value) void loadGraph(selectedProcessName.value, { force: true, preserveCache: Boolean(graph.value) })
})
watch(minimalMode, (enabled) => {
  if (enabled) {
    graphRequestId += 1
    abortGraphRequests()
    graphLoading.value = false
    mapView.value = 'list'
  } else {
    mapView.value = defaultView.value === 'list' ? 'list' : 'map'
    if (selectedProcessName.value) void loadGraph(selectedProcessName.value)
  }
})
watch(defaultView, value => { mapView.value = value === 'list' ? 'list' : 'map' })
watch(showMap, async visible => {
  if (!visible) {
    stopObservingMapPanel()
    return
  }
  await nextTick()
  observeMapPanel()
})
watch(() => [...statusStore.statusByName.entries()].map(([name, snapshot]) => ({
  name,
  status: String(snapshot?.status || 'unknown'),
  health: String(snapshot?.health_status || ''),
  observed: Number(snapshot?.observed || 0),
})), (entries) => {
  const current = new Map(entries.map(entry => [entry.name, entry]))
  if (!statusBaselineReady) {
    previousObservedStates = current
    statusBaselineReady = entries.length > 0
    return
  }
  const now = Date.now()
  const stateFor = entry => ['unhealthy', 'degraded', 'starting'].includes(entry.health) ? entry.health : entry.status
  for (const entry of entries) {
    const previous = previousObservedStates.get(entry.name)
    if (!previous || (previous.status === entry.status && previous.health === entry.health)) continue
    const service = services.value.find(item => (item?.process_name || item?.name) === entry.name)
    activityEvents.value.unshift({
      id: `${entry.name}:${entry.observed || now}:${entry.status}:${entry.health}`,
      name: entry.name,
      label: service?.name || entry.name,
      from: stateFor(previous),
      to: stateFor(entry),
      observed: entry.observed || now,
    })
  }
  previousObservedStates = current
  activityEvents.value.sort((left, right) => right.observed - left.observed)
  activityEvents.value = activityEvents.value.slice(0, 8)
}, { flush: 'post' })

onMounted(async () => {
  observeMapPanel()
  window.addEventListener('focus', refreshSelectedGraphIfStale)
  document.addEventListener('visibilitychange', refreshSelectedGraphWhenVisible)
  if (statusStore.status !== 'connected' && !statusStore.installationPaused) {
    statusStore.connect({ interval: 2, health: true })
  }
  await loadInventory()
})

onBeforeUnmount(() => {
  graphRequestId += 1
  abortGraphRequests()
  stopObservingMapPanel()
  window.removeEventListener('focus', refreshSelectedGraphIfStale)
  document.removeEventListener('visibilitychange', refreshSelectedGraphWhenVisible)
})
</script>

<template>
  <main class="process-map-page" :class="{ 'is-minimal': minimalMode }">
    <header class="map-heading">
      <div class="map-heading-bridge" aria-hidden="true"><BridgeSignal class="process-map-bridge" /></div>
      <div class="map-heading-copy">
        <p class="map-eyebrow"><span class="eyebrow-beacon" aria-hidden="true"></span>DUMB / LIVE SERVICE MAP</p>
        <h1>Live service map</h1>
        <p class="map-intro">Select a service to see what it depends on.</p>
      </div>
      <div class="map-live-state" :class="`connection-${statusStore.status}`" role="status" aria-live="polite">
        <span class="live-state-dot" aria-hidden="true"></span>
        <span class="map-live-copy"><strong>{{ statusStore.status === 'connected' ? 'LIVE LINK' : 'RECONNECTING' }}</strong><small>{{ liveFeedLabel }}</small></span>
      </div>
    </header>

    <p v-if="!showMap" class="map-disabled-message" role="status">
      The service map is hidden. Enable it in <NuxtLink to="/settings#dashboard">Settings → Dashboard</NuxtLink>.
    </p>
    <section v-else class="map-summary" :class="{ 'map-summary--minimal': minimalMode }" aria-label="Service status summary">
      <div class="summary-cell summary-total"><span class="summary-glyph material-symbols-rounded" aria-hidden="true">hub</span><span class="summary-number">{{ serviceCounts.total }}</span><span class="summary-label">Services</span></div>
      <div class="summary-cell summary-running"><span class="summary-glyph material-symbols-rounded" aria-hidden="true">play_circle</span><span class="summary-number">{{ serviceCounts.running }}</span><span class="summary-label">Running</span></div>
      <div class="summary-cell summary-attention"><span class="summary-glyph material-symbols-rounded" aria-hidden="true">warning</span><span class="summary-number">{{ serviceCounts.attention }}</span><span class="summary-label">Need attention</span></div>
      <div v-if="!minimalMode" class="summary-cell summary-idle"><span class="summary-glyph material-symbols-rounded" aria-hidden="true">pause_circle</span><span class="summary-number">{{ serviceCounts.idle }}</span><span class="summary-label">Idle</span></div>
      <div v-if="!minimalMode" class="summary-cell summary-stopped"><span class="summary-glyph material-symbols-rounded" aria-hidden="true">stop_circle</span><span class="summary-number">{{ serviceCounts.stopped }}</span><span class="summary-label">Stopped or disabled</span></div>
      <div v-if="!minimalMode" class="summary-cell summary-waiting"><span class="summary-glyph material-symbols-rounded" aria-hidden="true">hourglass_top</span><span class="summary-number">{{ serviceCounts.waiting }}</span><span class="summary-label">Waiting for status</span></div>
    </section>

    <section v-if="showMap" class="map-workspace">
      <div ref="mapPanelRef" class="map-panel">
        <header class="map-panel-heading">
          <div>
            <p class="map-eyebrow">SERVICE FAMILY TOPOLOGY</p>
            <h2>{{ minimalMode ? 'Light service list' : 'Service families & dependencies' }}</h2>
          </div>
          <div class="map-panel-readout" aria-label="Visible map data">
            <span><strong>{{ visibleNodes.length }}</strong> visible nodes</span>
            <span v-if="graph"><strong>{{ mapView === 'map' ? drawnEdges.length : dependencyEdges.length }}</strong> visible links</span>
            <span v-else-if="minimalMode"><strong>Paused</strong> relationship requests</span>
            <details v-if="!minimalMode || graph" class="map-details">
              <summary>Diagnostics</summary>
              <div class="map-diagnostics">
                <span v-if="graph"><strong>{{ workflowClusters.length }}</strong> connected groups</span>
                <span v-if="graph"><strong>{{ graphProgress.completed }}/{{ graphProgress.total }}</strong> services checked</span>
                <span v-if="!minimalMode || graph" :title="`${graphMetrics.successfulCalls} succeeded · ${graphMetrics.failedCalls} failed`"><strong>{{ graphMetrics.apiCalls }}</strong> map API calls</span>
                <span v-if="!minimalMode || graph"><strong>{{ graphMetrics.cacheHits }}</strong> cache hits</span>
                <span v-if="graphMetrics.lastLoadMs != null && (!minimalMode || graph)"><strong>{{ graphMetrics.lastLoadMs }} ms</strong> last graph load</span>
              </div>
            </details>
          </div>
        </header>
        <div v-if="!minimalMode" class="map-mobile-view-toggle" role="group" aria-label="Map display">
          <button type="button" :aria-pressed="mapView === 'list'" @click="mapView = 'list'">Service list</button>
          <button type="button" :aria-pressed="mapView === 'map'" @click="mapView = 'map'">Family map</button>
          <button type="button" :aria-pressed="mapView === 'dependencies'" @click="mapView = 'dependencies'">Dependency paths</button>
        </div>
        <div class="map-toolbar">
          <label class="map-search">
            <span class="material-symbols-rounded" aria-hidden="true">search</span>
            <span class="sr-only">Filter services</span>
            <input v-model="searchQuery" type="search" placeholder="Filter the map" autocomplete="off" />
          </label>
          <label class="disabled-toggle">
            <input v-model="showDisabled" type="checkbox" />
            <span>Show disabled</span>
          </label>
          <label v-if="!minimalMode || graph" class="map-scope">
            <span>Links</span>
            <select v-model="scope" aria-label="Dependency scope">
              <option value="runtime">Required only</option>
              <option value="all">Required and optional</option>
            </select>
          </label>
          <div v-if="!minimalMode" class="map-view-desktop" role="group" aria-label="Map view">
            <button type="button" :aria-pressed="mapView === 'map'" @click="mapView = 'map'">Live topology</button>
            <button type="button" :aria-pressed="mapView === 'dependencies'" @click="mapView = 'dependencies'">Dependency paths</button>
            <button type="button" :aria-pressed="mapView === 'list'" @click="mapView = 'list'">List</button>
          </div>
          <label v-if="!minimalMode && mapView === 'map'" class="disabled-toggle">
            <input v-model="showAllPaths" type="checkbox" />
            <span>All paths</span>
          </label>
          <button
            v-if="selectedProcessName"
            class="map-refresh"
            type="button"
            :disabled="graphLoading"
            @click="loadGraph(selectedProcessName, { force: true, preserveCache: Boolean(graph) })"
          >
            <span class="material-symbols-rounded" :class="{ 'spin-once': graphLoading }" aria-hidden="true">refresh</span>
            {{ minimalMode && !graph ? 'Load real links' : 'Refresh links' }}
          </button>
        </div>

        <p v-if="inventoryError" class="map-message map-error" role="alert">
          {{ inventoryError }} <button type="button" @click="loadInventory">Retry</button>
        </p>
        <p v-else-if="graphError" class="map-message map-error" role="status">
          {{ graphError }}
          <button type="button" @click="loadGraph(selectedProcessName, { force: true, preserveCache: Boolean(graph) })">Retry</button>
        </p>
        <p v-else-if="graphLoading" class="map-message" role="status" aria-live="polite">
          {{ graphLoadingMessage }}
        </p>

        <ServiceGraph
          v-if="!minimalMode && mapView === 'dependencies' && graph && selectedProcessName"
          :key="`${selectedProcessName}:${scope}`"
          :selected="selectedProcessName"
          :columns="dependencyColumns"
          :services="graphServices"
          @select="selectService"
        />
        <p
          v-else-if="!minimalMode && mapView === 'dependencies' && !graph && !graphLoading && !graphError"
          class="map-message map-empty-state"
          role="status"
        >
          {{ selectedProcessName ? 'No dependency graph is loaded for this service yet. Use Refresh links to request it.' : 'Select a service to load its dependency paths.' }}
        </p>

        <div v-if="!minimalMode && mapView === 'map'" class="map-canvas-scroll map-canvas-scroll--active" role="region" aria-label="Interactive map of all DUMB services">
          <svg
            class="process-map-svg"
            :viewBox="`0 0 ${layout.width} ${layout.height}`"
            role="group"
            aria-labelledby="map-svg-title map-svg-description"
          >
            <title id="map-svg-title">DUMB live service network</title>
            <desc id="map-svg-description">Configured services are grouped by role. Dashed rays show DUMB-managed families; arrowed links are dependencies and integrations reported by DUMB. Select a service to inspect its real links.</desc>
            <defs>
              <pattern id="map-grid" width="36" height="36" patternUnits="userSpaceOnUse">
                <path d="M 36 0 L 0 0 0 36" class="map-grid-line" fill="none" />
                <circle cx="0" cy="0" r="1" class="map-grid-dot" />
              </pattern>
              <marker markerUnits="userSpaceOnUse" viewBox="0 0 7 7" id="dependency-arrow" markerWidth="11" markerHeight="11" refX="6" refY="3.5" orient="auto">
                <path d="M0,0 L7,3.5 L0,7 Z" fill="var(--orbital-violet)" />
              </marker>
              <marker markerUnits="userSpaceOnUse" viewBox="0 0 7 7" id="configured-arrow" markerWidth="11" markerHeight="11" refX="6" refY="3.5" orient="auto">
                <path d="M0,0 L7,3.5 L0,7 Z" fill="var(--orbital-amber)" />
              </marker>
              <marker markerUnits="userSpaceOnUse" viewBox="0 0 7 7" id="optional-arrow" markerWidth="11" markerHeight="11" refX="6" refY="3.5" orient="auto">
                <path d="M0,0 L7,3.5 L0,7 Z" fill="var(--app-text-faint)" />
              </marker>
            </defs>
            <rect x="0" y="0" :width="layout.width" :height="layout.height" rx="24" class="map-ground" />
            <rect x="0" y="0" :width="layout.width" :height="layout.height" rx="24" fill="url(#map-grid)" />

            <g class="family-routes" opacity=".18" aria-hidden="true">
              <g v-for="group in visibleFamilies" :key="`route-${group.id}`" :class="`family-${group.id}`">
                <path :d="group.path" class="workflow-route-glow" />
                <path :d="group.path" class="workflow-route" />
                <circle :cx="group.anchorX" :cy="group.anchorY" r="9" class="workflow-gate-ring" />
                <circle :cx="group.anchorX" :cy="group.anchorY" r="3" class="workflow-gate-core" />
              </g>
            </g>

            <g v-for="group in visibleFamilies" :key="`zone-${group.id}`" class="family-zone" :class="`family-${group.id}`" aria-hidden="true">
              <rect :x="group.x" :y="group.y" :width="group.width" :height="group.height" rx="24" class="workflow-zone-shell" />
              <path :d="`M ${group.x + 24} ${group.y + 55} H ${group.x + 140}`" class="workflow-zone-accent" />
              <circle :cx="group.x + 26" :cy="group.y + 31" r="4" class="workflow-zone-beacon" />
              <text :x="group.x + 40" :y="group.y + 36" class="workflow-zone-label">{{ group.label }}</text>
              <text :x="group.x + group.width - 26" :y="group.y + 36" text-anchor="end" class="workflow-zone-count" v-if="group.width >= 350">{{ group.nodes.length }} {{ group.nodes.length === 1 ? 'SERVICE' : 'SERVICES' }}</text>
            </g>

            <g aria-hidden="true">
              <path
                v-for="edge in drawnEdges"
                :key="edge.id"
                :d="edge.path"
                class="dependency-edge" stroke-linejoin="round"
                :class="[`edge-${edge.strength}`, { 'edge-live': edge.active && statusStore.status === 'connected', 'edge-selected': selectedProcessName && (edge.source === selectedProcessName || edge.target === selectedProcessName), 'edge-dimmed': selectedProcessName && edge.source !== selectedProcessName && edge.target !== selectedProcessName }]"
                :marker-end="edge.strength === 'soft_linkage' ? 'url(#optional-arrow)' : edge.strength === 'hard_configured' ? 'url(#configured-arrow)' : 'url(#dependency-arrow)'"
              ><title>{{ edge.source }} → {{ edge.target }} · {{ edgeKindLabel(edge) }} · {{ edgeSignals(edge).join(' · ') || 'DUMB-reported link' }}</title></path>
            </g>

            <g class="bridge-core" :class="{ 'bridge-core--live': statusStore.status === 'connected' }" role="img" aria-label="DUMB control plane supervising the service families">
              <circle :cx="layout.centerX" :cy="layout.centerY" r="100" class="bridge-core-aura" />
              <circle :cx="layout.centerX" :cy="layout.centerY" r="86" class="bridge-core-ring bridge-core-ring--outer" />
              <circle :cx="layout.centerX" :cy="layout.centerY" r="72" class="bridge-core-ring bridge-core-ring--inner" />
              <circle :cx="layout.centerX" :cy="layout.centerY" r="58" class="bridge-core-shell" />
              <image :x="layout.centerX - 37" :y="layout.centerY - 43" width="74" height="74" href="/images/dumb-logo.png" preserveAspectRatio="xMidYMid meet" />
              <text :x="layout.centerX" :y="layout.centerY + 43" text-anchor="middle" class="bridge-core-label">DUMB</text>
              <text :x="layout.centerX" :y="layout.centerY + 59" text-anchor="middle" class="bridge-core-caption">LIVE CONTROL PLANE</text>
            </g>

            <g
              v-for="node in visibleNodes"
              :key="node.id"
              class="service-node"
              :class="[`node-${node.state}`, `family-${familyForNode(node).id}`, { 'node-selected': selectedProcessName === node.processName, 'node-active': nodeIsActive(node) }]"
              role="button"
              tabindex="0"
              :aria-label="`${node.label}: ${stateLabel(node.state)}. ${familyForNode(node).label}. Select to inspect relationships.`"
              :aria-pressed="selectedProcessName === node.processName"
              @click="selectService(node.processName)"
              @keydown.enter.prevent="selectService(node.processName)"
              @keydown.space.prevent="selectService(node.processName)"
            >
              <title>{{ node.label }} — {{ stateLabel(node.state) }} — {{ familyForNode(node).label }}</title>
              <rect :x="node.x - 75" :y="node.y - 23" width="150" height="46" rx="11" class="service-node-orbit" />
              <rect :x="node.x - 72" :y="node.y - 20" width="144" height="40" rx="9" class="service-node-shell" />
              <rect :x="node.x - 72" :y="node.y - 20" width="3" height="40" rx="2.5" class="service-node-family-rail" />
              <foreignObject :x="node.x - 65" :y="node.y - 14" width="28" height="28">
                <div xmlns="http://www.w3.org/1999/xhtml" class="map-node-brand">
                  <img v-if="brandUrl(node)" :src="brandUrl(node)" :alt="`${node.label} logo`" loading="lazy" decoding="async" />
                  <span v-else class="material-symbols-rounded" aria-hidden="true" :style="{ color: serviceSymbolColor({ key: node.configKey }) }">{{ serviceSymbol({ config_key: node.configKey, process_name: node.processName }) }}</span>
                </div>
              </foreignObject>
              <circle :cx="node.x - 27" :cy="node.y + 8" r="3" class="service-node-dot" />
              <text :x="node.x - 30" :y="node.y - 2" class="service-node-label"><title>{{ node.label }}</title>{{ shortLabel(node.label) }}</text>
              <text :x="node.x - 20" :y="node.y + 12" class="service-node-state">{{ stateLabel(node.state) }}</text>
            </g>
          </svg>
        </div>

        <section v-if="!minimalMode && graph && workflowClusters.length" class="workflow-clusters" aria-label="Connected service groups">
          <header><span class="material-symbols-rounded" aria-hidden="true">account_tree</span><div><h3>Connected service groups</h3><p>Clusters come from DUMB-reported links in the selected scope. Arrows point provider → consumer; optional and documented links are included when selected.</p></div></header>
          <div class="workflow-cluster-list">
            <button v-for="(cluster, index) in workflowClusters" :key="cluster.id" type="button" class="workflow-cluster" :aria-label="`Connected group ${index + 1}, ${cluster.nodes.length} services, ${cluster.edgeCount} links`" @click="selectService(cluster.nodes[0]?.processName)">
              <span class="workflow-cluster-index">FLOW {{ String(index + 1).padStart(2, '0') }}</span>
              <strong>{{ cluster.nodes.length }} services</strong>
              <small>{{ cluster.edgeCount }} reported links</small>
              <span class="workflow-cluster-nodes">{{ cluster.nodes.map(node => node.label).join(' · ') }}</span>
            </button>
          </div>
        </section>

        <section v-if="minimalMode || mapView === 'list'" class="mobile-service-list mobile-service-list--active" aria-labelledby="mobile-service-list-title">
          <h2 id="mobile-service-list-title">Services</h2>
          <button
            v-for="node in visibleNodes"
            :key="`mobile-${node.id}`"
            type="button"
            :aria-pressed="selectedProcessName === node.processName"
            :class="[`node-${node.state}`, `family-${familyForNode(node).id}`, { 'mobile-node-selected': selectedProcessName === node.processName, 'node-active': nodeIsActive(node) }]"
            @click="selectService(node.processName)"
          >
            <span class="service-node-dot" aria-hidden="true"></span>
            <span class="mobile-node-copy"><strong>{{ node.label }}</strong><span class="mobile-node-meta"><small class="mobile-family-label">{{ familyForNode(node).label }}</small><small>{{ node.configKey || 'Managed service' }}</small></span></span>
            <span class="mobile-node-state">{{ stateLabel(node.state) }}</span>
          </button>
        </section>
        <p v-if="processesStore.processesLoaded && !inventoryError && !visibleNodes.length" class="empty-map map-empty-state" role="status">{{ emptyMapMessage }}</p>

        <a v-if="selectedNode && visibleNodes.length" href="#map-inspector" class="inspect-shortcut">
          <span>Inspect {{ selectedNode.label }}</span>
          <span class="material-symbols-rounded" aria-hidden="true">arrow_downward</span>
        </a>
        <div class="map-legend" role="group" aria-label="Map legend">
          <section class="legend-block" aria-label="Service families">
            <h3>Service families</h3>
            <div class="legend-items">
              <span><i class="legend-dot family-cyan"></i>Control &amp; platform</span>
              <span><i class="legend-dot family-violet"></i>Discovery &amp; automation</span>
              <span><i class="legend-dot family-amber"></i>Storage &amp; delivery</span>
              <span><i class="legend-dot family-green"></i>Media &amp; playback</span>
            </div>
          </section>
          <section class="legend-block" aria-label="Runtime states and relationships">
            <h3>Runtime &amp; links</h3>
            <div class="legend-items">
              <span><i class="legend-dot state-running"></i>Running</span>
              <span><i class="legend-dot state-attention"></i>Needs attention</span>
              <span><i class="legend-dot state-stopped"></i>Stopped</span>
              <span><i class="legend-line managed-line"></i>Managed by DUMB</span>
              <span><i class="legend-line hard-line"></i>Required dependency</span>
              <span><i class="legend-line soft-line"></i>Linked integration</span>
            </div>
          </section>
        </div>
      </div>

      <aside id="map-inspector" tabindex="-1" class="service-inspector" aria-label="Selected service details" aria-live="polite" aria-atomic="true">
        <p class="sr-only" role="status" aria-live="polite">{{ selectionAnnouncement }}</p>
        <template v-if="selectedNode">
          <div class="inspector-heading">
            <span class="inspector-orb" :class="[`state-${selectedStatus}`, `family-${familyForNode(selectedNode).id}`]"><span class="material-symbols-rounded" aria-hidden="true">{{ selectedStatus === 'running' ? 'play_arrow' : selectedStatus === 'unhealthy' ? 'warning' : 'hub' }}</span></span>
            <div class="inspector-title">
              <span class="inspector-kicker">Selected service</span>
              <h2>{{ selectedNode.label }}</h2>
              <span class="family-badge" :class="`family-${familyForNode(selectedNode).id}`"><i class="legend-dot" aria-hidden="true"></i>{{ familyForNode(selectedNode).label }}</span>
            </div>
          </div>
          <div class="inspector-state" :class="`state-${selectedStatus}`">
            <span class="live-state-dot" aria-hidden="true"></span>{{ stateLabel(selectedStatus) }}
          </div>
          <div v-if="selectedReadiness" class="inspector-readiness" :data-readiness="selectedReadiness.state || selectedReadiness.status || 'unknown'">
            <strong>Startup</strong>
            <span>{{ selectedReadiness.state || selectedReadiness.status || 'Not reported' }}</span>
            <p v-if="selectedReadiness.reason">{{ selectedReadiness.reason }}</p>
          </div>
          <p v-if="selectedNode.healthReason" class="health-reason">{{ selectedNode.healthReason }}</p>
          <p v-else class="inspector-description">{{ inspectorDescription }}</p>

          <button v-if="selectedService" class="open-service-button" type="button" @click="openSelectedService">
            Open service controls
            <span class="material-symbols-rounded" aria-hidden="true">arrow_forward</span>
          </button>
          <p v-else class="inspector-description">This dependency is not part of the current service inventory.</p>
          <div v-if="graph" class="inspector-metrics">
            <div><strong>{{ selectedLinks.length }}</strong><span>Visible links</span></div>
            <div><strong>{{ relatedCount }}</strong><span>Related services</span></div>
          </div>
          <p v-if="graphCheckedAt" class="inspector-freshness">Links checked at {{ graphCheckedAt }}</p>

          <ul v-if="selectedLinks.length" class="inspector-links" aria-label="Visible relationships">
            <li v-for="link in selectedLinks" :key="link.id">
              <strong>{{ serviceDisplayName(link.source) }}</strong> <span aria-hidden="true">→</span><span class="sr-only">provides to</span> <strong>{{ serviceDisplayName(link.target) }}</strong>
              <span class="inspector-link-kind">{{ edgeKindLabel(link) }}</span>
              <span v-if="edgeSignals(link).length" class="inspector-link-signals">{{ edgeSignals(link).join(' · ') }}</span>
            </li>
          </ul>

          <p class="inspector-footnote">Arrow direction is provider → consumer. Link reasons come from DUMB dependency signals. Dashed links are optional or documented.</p>
        </template>
        <div v-else class="inspector-empty">
          <span class="material-symbols-rounded" aria-hidden="true">device_hub</span>
          <h2>Select a service</h2>
          <p>Choose any node on the map to inspect its live state and connected services.</p>
        </div>
      </aside>
    </section>
    <section v-if="showMap" class="map-activity" aria-label="Recent live status changes">
      <header class="activity-heading">
        <div>
          <p class="map-eyebrow">LIVE TELEMETRY</p>
          <h2>Recent status changes</h2>
        </div>
        <span class="activity-source"><i class="live-state-dot" aria-hidden="true"></i>Observed from DUMB status snapshots</span>
      </header>
      <ol v-if="activityEvents.length" class="activity-timeline">
        <li v-for="event in activityEvents" :key="event.id" class="activity-event">
          <span class="activity-event-marker" aria-hidden="true"></span>
          <div class="activity-event-copy"><strong>{{ event.label }}</strong><span>{{ stateLabel(event.from) }} <i aria-hidden="true">→</i> {{ stateLabel(event.to) }}</span></div>
          <time :datetime="new Date(event.observed).toISOString()">{{ new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(event.observed) }}</time>
        </li>
      </ol>
      <p v-else class="activity-empty">No service state changes have been observed in this session. Latest status snapshot: {{ statusStore.lastSnapshot ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(statusStore.lastSnapshot) : 'waiting for DUMB' }}.</p>
    </section>
  </main>
</template>

<style scoped>
.process-map-page {
  height: auto;
  min-width: 0;
  --map-cyan: #62e5d4;
  --map-violet: #9a8cff;
  --map-amber: #f0bf6a;
  --map-rose: #ff7285;
  min-height: 100%;
  padding: clamp(1rem, 3vw, 2.5rem);
  color: var(--app-text);
  background:
    radial-gradient(ellipse at 42% 0%, color-mix(in srgb, var(--map-cyan) 9%, transparent), transparent 42%),
    var(--app-bg);
}
.map-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 1.5rem; margin: 0 auto 1.25rem; }
.map-heading h1 { margin: 0; font-size: clamp(1.7rem, 3vw, 2.55rem); line-height: 1.1; letter-spacing: -.045em; }
.map-intro { max-width: 45rem; margin: .55rem 0 0; color: var(--app-text-muted); font-size: .95rem; }
.map-live-state { display: flex; align-items: center; gap: .55rem; flex: none; padding: .6rem .8rem; border: 1px solid var(--app-border-soft); border-radius: 999px; background: color-mix(in srgb, var(--app-surface) 82%, transparent); color: var(--app-text-muted); font-size: .78rem; }
.map-disabled-message { margin: 0 auto; padding: 1rem; border: 1px solid var(--app-border-soft); border-radius: .9rem; color: var(--app-text-muted); background: var(--app-surface); }
.map-disabled-message a { color: var(--map-cyan); text-decoration: underline; text-underline-offset: .15em; }
.live-state-dot { width: .48rem; height: .48rem; flex: none; border-radius: 50%; background: #64748b; box-shadow: 0 0 0 3px color-mix(in srgb, #64748b 18%, transparent); }
.connection-connected .live-state-dot { background: var(--map-cyan); box-shadow: 0 0 0 3px color-mix(in srgb, var(--map-cyan) 18%, transparent); }
.map-summary { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); margin: 0 auto 1rem; border: 1px solid var(--app-border-soft); border-radius: 1rem; background: color-mix(in srgb, var(--app-surface) 78%, transparent); overflow: hidden; }
.summary-cell { display: flex; align-items: baseline; gap: .55rem; min-width: 0; padding: .78rem 1rem; color: var(--app-text-muted); font-size: .76rem; }
.summary-cell + .summary-cell { border-left: 1px solid var(--app-border-soft); }
.summary-number { color: var(--app-text); font-size: 1.2rem; font-variant-numeric: tabular-nums; font-weight: 700; }
.summary-running .summary-number { color: var(--map-cyan); }
.summary-idle .summary-number { color: var(--map-violet); }
.summary-attention .summary-number { color: var(--map-amber); }
.summary-stopped .summary-number { color: #a7b3c5; }
.summary-waiting .summary-number { color: var(--app-text-faint); }
.map-workspace { display: grid; grid-template-columns: minmax(0, 1fr) 19rem; gap: 1rem; margin: 0 auto; align-items: stretch; }
.map-panel, .service-inspector { min-width: 0; border: 1px solid var(--app-border-soft); border-radius: 1.15rem; background: var(--app-surface); box-shadow: 0 18px 48px rgb(3 10 20 / 16%); }
.map-panel { overflow: hidden; }
.map-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: .7rem; min-height: 4.1rem; padding: .7rem .85rem; border-bottom: 1px solid var(--app-border-soft); }
.map-scope { display: flex; align-items: center; gap: .4rem; color: var(--app-text-faint); font-size: .7rem; }
.map-scope select { max-width: 11rem; min-height: 2.2rem; padding: .35rem .5rem; border: 1px solid var(--app-border-soft); border-radius: .6rem; color: var(--app-text); background: var(--app-bg-soft); font-size: .72rem; }
.map-view-desktop { display: flex; align-items: center; gap: .2rem; padding: .2rem; border: 1px solid var(--app-border-soft); border-radius: .7rem; background: color-mix(in srgb, var(--app-bg) 55%, transparent); }
.map-view-desktop button { min-height: 1.8rem; padding: .3rem .55rem; border-radius: .48rem; color: var(--app-text-faint); font-size: .68rem; transition: color .18s ease, background .18s ease; }
.map-view-desktop button[aria-pressed='true'] { color: var(--map-cyan); background: color-mix(in srgb, var(--map-cyan) 10%, var(--app-surface)); }
.map-view-desktop button:focus-visible, .map-scope select:focus-visible { outline: 2px solid var(--map-cyan); outline-offset: 2px; }
.map-search { display: flex; align-items: center; gap: .5rem; min-width: 10rem; max-width: 22rem; flex: 1; padding: .48rem .7rem; border: 1px solid var(--app-border-soft); border-radius: .7rem; color: var(--app-text-faint); background: var(--app-bg); }
.map-search input { width: 100%; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--app-text); font: inherit; font-size: .82rem; }
.map-search:focus-within { outline: 2px solid color-mix(in srgb, var(--map-cyan) 60%, transparent); outline-offset: 1px; }
.disabled-toggle { display: flex; align-items: center; gap: .4rem; flex: none; color: var(--app-text-muted); font-size: .76rem; }
.disabled-toggle input { accent-color: var(--map-cyan); }
.map-refresh { min-height: 2.2rem; padding: .42rem .65rem; border: 1px solid var(--app-border-soft); border-radius: .65rem; background: var(--app-bg-soft); color: var(--app-text-muted); font-size: .76rem; }
.map-refresh:hover:not(:disabled) { color: var(--map-cyan); border-color: color-mix(in srgb, var(--map-cyan) 55%, var(--app-border)); }
.map-refresh:disabled { opacity: .6; cursor: wait; }
.map-refresh:focus-visible, .open-service-button:focus-visible, .mobile-service-list button:focus-visible { outline: 2px solid var(--map-cyan); outline-offset: 2px; }
.spin-once { animation: refresh-spin .8s ease-in-out infinite; }
.map-message { margin: 0; padding: .6rem .9rem; color: var(--app-text-muted); font-size: .78rem; }
.map-error { color: var(--map-rose); background: color-mix(in srgb, var(--map-rose) 9%, transparent); }
.map-error button { display: inline; padding: 0 .25rem; color: var(--map-cyan); text-decoration: underline; }
.map-canvas-scroll { min-width: 0; max-width: 100%; overflow-x: auto; overflow-y: visible; overscroll-behavior-x: contain; scrollbar-color: var(--app-border) transparent; }
.process-map-svg { display: block; width: 100%; min-width: 0; max-width: 100%; height: auto; color: var(--app-text); }
.map-ground { fill: #081521; stroke: #1b3444; stroke-width: 1; }
.map-grid-line { stroke: #21404c; stroke-opacity: .3; stroke-width: 1; }
.map-grid-dot { fill: #47727b; opacity: .3; }
.dependency-edge { fill: none; stroke: var(--map-violet); stroke-width: 2.25; stroke-opacity: .82; }
.edge-soft_linkage { stroke: #8d98b6; stroke-width: 1.5; stroke-dasharray: 5 7; stroke-opacity: .65; }
.edge-hard_configured { stroke: var(--map-amber); }
.service-node { cursor: pointer; outline: none; }
.service-node-shell { fill: #102333; stroke: #285164; stroke-width: 1.15; transition: fill .18s ease, stroke .18s ease, filter .18s ease; }
.service-node:hover .service-node-shell, .node-selected .service-node-shell { fill: #163144; stroke: var(--map-cyan); stroke-width: 1.7; filter: drop-shadow(0 0 8px rgb(98 229 212 / 24%)); }
.service-node:focus-visible .service-node-shell { stroke: #fff; stroke-width: 2.5; }
.service-node-label { fill: #e4edf4; font-size: 13px; font-weight: 650; }
.service-node-state { fill: #b0c2cf; font-size: 10px; }
.map-node-brand { display: grid; width: 38px; height: 38px; place-items: center; padding: 6px; border-radius: 9px; background: #edf2f8; color: #475569; }
.map-node-brand { transition: transform .22s ease, box-shadow .22s ease; }
.map-node-brand img { display: block; width: 100%; height: 100%; object-fit: contain; }
.service-node:hover .map-node-brand, .node-selected .map-node-brand { transform: translateY(-2px); box-shadow: 0 0 12px color-mix(in srgb, var(--node-family, var(--map-cyan)) 35%, transparent); }
.service-node-dot { fill: #8493a3; }
.node-running .service-node-dot, .state-running { fill: var(--map-cyan); color: var(--map-cyan); }
.node-idle .service-node-dot, .state-idle { fill: #76c9b2; color: #76c9b2; }
.node-starting .service-node-dot, .node-degraded .service-node-dot, .state-starting, .state-degraded { fill: var(--map-amber); color: var(--map-amber); }
.node-unhealthy .service-node-dot, .state-unhealthy { fill: var(--map-rose); color: var(--map-rose); }
.node-stopped .service-node-dot, .node-disabled .service-node-dot, .node-unknown .service-node-dot { fill: #7b8b9b; }
.service-node-inspector { color: var(--app-text); }
.map-legend { display: flex; flex-wrap: wrap; gap: .75rem 1.1rem; padding: .85rem 1rem; border-top: 1px solid var(--app-border-soft); color: var(--app-text-faint); font-size: .7rem; }
.map-legend span { display: inline-flex; align-items: center; gap: .4rem; }
.legend-dot { width: .5rem; height: .5rem; border-radius: 50%; background: #7b8b9b; }
.legend-dot.state-running { background: var(--map-cyan); }
.legend-dot.state-attention { background: var(--map-amber); }
.legend-line { width: 1.2rem; height: 0; border-top: 2px solid var(--map-violet); }
.soft-line { border-top-style: dashed; border-color: #8d98b6; }
.mobile-service-list { display: none; min-width: 0; gap: .45rem; padding: .65rem; }
.mobile-service-list--active { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); }
.mobile-service-list h2 { grid-column: 1 / -1; margin: .2rem .25rem .25rem; color: var(--app-text-muted); font-size: .8rem; font-weight: 650; }
.mobile-service-list button { display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(0, auto); align-items: center; gap: .45rem .7rem; min-width: 0; width: 100%; padding: .62rem .7rem; border: 1px solid var(--app-border-soft); border-radius: .65rem; background: var(--app-bg); text-align: left; }
.mobile-node-copy { display: flex; flex-direction: column; min-width: 0; gap: .12rem; }
.mobile-node-copy strong { min-width: 0; color: var(--app-text); font-size: .8rem; line-height: 1.35; overflow-wrap: anywhere; }
.mobile-node-copy small, .mobile-node-state { color: var(--app-text-faint); font-size: .68rem; line-height: 1.4; overflow-wrap: anywhere; }
.mobile-node-meta { display: flex; flex-wrap: wrap; min-width: 0; gap: .15rem .5rem; }
.mobile-node-copy .mobile-family-label { color: var(--node-family); }
.mobile-node-state { min-width: 0; max-width: 7rem; text-align: right; }
.service-inspector { display: flex; flex-direction: column; min-height: 28rem; padding: 1.15rem; }
.inspector-heading { display: flex; align-items: center; gap: .8rem; }
.inspector-orb { display: grid; place-items: center; width: 2.8rem; height: 2.8rem; flex: none; border: 1px solid color-mix(in srgb, var(--map-cyan) 45%, transparent); border-radius: 50%; color: var(--map-cyan); background: color-mix(in srgb, var(--map-cyan) 9%, var(--app-bg)); }
.inspector-orb.state-unhealthy { color: var(--map-rose); border-color: color-mix(in srgb, var(--map-rose) 45%, transparent); }
.inspector-orb.state-degraded, .inspector-orb.state-starting { color: var(--map-amber); border-color: color-mix(in srgb, var(--map-amber) 45%, transparent); }
.inspector-title > span { color: var(--app-text-faint); font-size: .68rem; }
.inspector-title h2 { margin: .1rem 0 0; font-size: 1.1rem; line-height: 1.2; }
.inspector-freshness { margin: .55rem 0 0; color: var(--app-text-faint); font-size: .7rem; }
.inspector-state { display: flex; align-items: center; gap: .55rem; width: fit-content; margin: 1.1rem 0 .65rem; padding: .4rem .65rem; border: 1px solid var(--app-border-soft); border-radius: 999px; color: var(--app-text-muted); font-size: .74rem; }
.inspector-state.state-running .live-state-dot, .inspector-state.state-idle .live-state-dot { background: var(--map-cyan); }
.inspector-state.state-unhealthy .live-state-dot { background: var(--map-rose); }
.inspector-state.state-degraded .live-state-dot, .inspector-state.state-starting .live-state-dot { background: var(--map-amber); }
.inspector-readiness { display: grid; grid-template-columns: auto 1fr; gap: .2rem .55rem; margin: 0 0 .75rem; padding: .6rem .7rem; border: 1px solid var(--app-border-soft); border-radius: .7rem; color: var(--app-text-muted); background: color-mix(in srgb, var(--app-bg) 55%, transparent); font-size: .72rem; }
.inspector-readiness strong { color: var(--app-text); }
.inspector-readiness p { grid-column: 1 / -1; margin: .15rem 0 0; color: var(--app-text-faint); overflow-wrap: anywhere; }
.health-reason, .inspector-description { margin: 0; color: var(--app-text-muted); font-size: .8rem; line-height: 1.55; overflow-wrap: anywhere; }
.inspector-metrics { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem; margin: 1.2rem 0; }
.inspector-metrics div { display: flex; flex-direction: column; gap: .15rem; padding: .7rem; border: 1px solid var(--app-border-soft); border-radius: .75rem; background: color-mix(in srgb, var(--app-bg) 65%, transparent); }
.inspector-metrics strong { color: var(--map-cyan); font-size: 1.25rem; font-variant-numeric: tabular-nums; }
.inspector-metrics span { color: var(--app-text-faint); font-size: .68rem; }
.inspector-links { margin: 0 0 1rem; color: var(--app-text-muted); font-size: .8rem; }
.inspector-links li { padding-block: .4rem; border-top: 1px solid var(--app-border-soft); }
.inspector-links [aria-hidden] { color: var(--map-violet); }
.service-inspector { overflow-wrap: anywhere; }
.inspector-title { min-width: 0; }
.inspector-description { margin-bottom: .75rem; }
.inspector-description, .inspector-footnote { min-width: 0; max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
:global([data-appearance-mode=light] .process-map-page) {
  --map-cyan: #07695e;
  --map-violet: #5442ad;
  --map-amber: #854709;
  --map-rose: #a32340;
}
.process-map-svg { --map-cyan: #62e5d4; --map-violet: #9a8cff; --map-amber: #f0bf6a; --map-rose: #ff7285; }
.summary-stopped .summary-number { color: var(--app-text-muted); }
.mobile-service-list .service-node-dot { background: currentColor; width: .5rem; height: .5rem; flex: none; border-radius: 50%; }
.mobile-node-copy small { overflow-wrap: anywhere; }
.open-service-button { display: flex; align-items: center; justify-content: space-between; width: 100%; margin-top: auto; padding: .7rem .8rem; border: 1px solid color-mix(in srgb, var(--map-cyan) 40%, var(--app-border-soft)); border-radius: .75rem; color: var(--map-cyan); background: color-mix(in srgb, var(--map-cyan) 8%, var(--app-bg)); font-size: .78rem; font-weight: 650; }
.open-service-button:hover { background: color-mix(in srgb, var(--map-cyan) 14%, var(--app-bg)); }
.inspector-footnote { margin: .85rem 0 0; color: var(--app-text-faint); font-size: .66rem; line-height: 1.5; }
.inspector-empty { display: flex; flex: 1; flex-direction: column; justify-content: center; align-items: center; text-align: center; color: var(--app-text-muted); }
.inspector-empty > .material-symbols-rounded { color: var(--map-cyan); font-size: 2.2rem; }
.inspector-empty h2 { margin: .8rem 0 .35rem; color: var(--app-text); font-size: 1rem; }
.inspector-empty p { max-width: 15rem; margin: 0; font-size: .8rem; line-height: 1.5; }
.empty-map { margin: .25rem .75rem .75rem; padding: .8rem; border: 1px solid var(--app-border-soft); border-radius: .7rem; color: var(--app-text-muted); font-size: .8rem; }
@keyframes map-flow { to { stroke-dashoffset: -52; } }
@keyframes refresh-spin { to { transform: rotate(360deg); } }

/* ORBITAL CONTROL: map-only visual system. Keep family hues independent from runtime state. */
.process-map-page {
  --orbital-cyan: #56d9f5;
  --orbital-violet: #aa8cff;
  --orbital-amber: #ffbd59;
  --orbital-green: #4de0a5;
  --map-cyan: var(--orbital-cyan);
  --map-violet: var(--orbital-violet);
  --map-amber: var(--orbital-amber);
  --map-rose: #ff718d;
  background:
    radial-gradient(ellipse at 68% 0%, color-mix(in srgb, var(--orbital-violet) 9%, transparent), transparent 34rem),
    radial-gradient(ellipse at 12% 9%, color-mix(in srgb, var(--orbital-cyan) 8%, transparent), transparent 32rem),
    var(--app-bg);
}
:global([data-appearance-theme='light'] .process-map-page) {
  --orbital-cyan: #087c91;
  --orbital-violet: #6941c6;
  --orbital-amber: #8a4d05;
  --orbital-green: #057a50;
  --map-rose: #b42345;
}
.process-map-page :is(button, input) { font-family: inherit; }
.map-heading { align-items: center; margin-bottom: 1.35rem; }
.map-heading-copy { min-width: 0; }
.map-eyebrow { display: flex; align-items: center; gap: .55rem; margin: 0 0 .45rem; color: var(--app-text-faint); font-size: .64rem; font-weight: 750; letter-spacing: .19em; }
.eyebrow-beacon { width: .48rem; height: .48rem; border: 1px solid var(--orbital-cyan); border-radius: 50%; background: color-mix(in srgb, var(--orbital-cyan) 30%, transparent); box-shadow: 0 0 14px color-mix(in srgb, var(--orbital-cyan) 55%, transparent); }
.map-heading h1 { font-size: clamp(2rem, 3.4vw, 3.1rem); letter-spacing: -.055em; }
.map-intro { max-width: 50rem; font-size: .9rem; }
.map-live-state { border-color: color-mix(in srgb, var(--map-cyan) 30%, var(--app-border-soft)); border-radius: .85rem; background: color-mix(in srgb, var(--app-surface) 86%, transparent); box-shadow: inset 0 1px rgb(255 255 255 / 3%), 0 12px 30px rgb(0 0 0 / 10%); }
.map-live-copy { display: grid; gap: .12rem; }
.map-live-copy strong { color: var(--app-text); font-size: .67rem; letter-spacing: .12em; }
.map-live-copy small { color: var(--app-text-faint); font-size: .68rem; }
.connection-connected .live-state-dot { box-shadow: 0 0 0 4px color-mix(in srgb, var(--map-cyan) 13%, transparent), 0 0 16px color-mix(in srgb, var(--map-cyan) 55%, transparent); }
.connection-connected .eyebrow-beacon { animation: beacon-breathe 2.8s ease-in-out infinite; }
.map-summary { gap: 1px; border-color: var(--app-border-soft); background: var(--app-border-soft); box-shadow: 0 14px 36px rgb(0 0 0 / 10%); }
.summary-cell { position: relative; align-items: center; gap: .65rem; min-height: 4.7rem; padding: .8rem .95rem; background: var(--app-surface); font-size: .69rem; }
.summary-glyph { color: var(--app-text-faint); font-size: 1.16rem; }
.summary-number { font-size: 1.35rem; }
.summary-label { color: var(--app-text-faint); line-height: 1.25; }
.summary-running .summary-glyph, .summary-running .summary-number { color: var(--orbital-green); }
.summary-idle .summary-glyph, .summary-idle .summary-number { color: var(--orbital-cyan); }
.summary-attention .summary-glyph, .summary-attention .summary-number { color: var(--orbital-amber); }
.map-workspace { grid-template-columns: minmax(0, 1fr) minmax(17rem, 20rem); gap: 1.1rem; }
.map-panel, .service-inspector { border-color: var(--app-border-soft); border-radius: 1.15rem; background: color-mix(in srgb, var(--app-surface) 96%, transparent); box-shadow: 0 22px 60px rgb(0 0 0 / 15%), inset 0 1px rgb(255 255 255 / 3%); }
.map-panel-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 1rem; padding: 1.05rem 1.1rem .85rem; border-bottom: 1px solid var(--app-border-soft); }
.map-panel-heading .map-eyebrow { margin-bottom: .28rem; }
.map-panel-heading h2 { margin: 0; color: var(--app-text); font-size: 1.05rem; letter-spacing: -.02em; }
.map-panel-readout { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: .4rem; color: var(--app-text-faint); font-size: .64rem; }
.map-panel-readout span { padding: .3rem .5rem; border: 1px solid var(--app-border-soft); border-radius: 999px; background: var(--app-bg-soft); }
.map-panel-readout strong { color: var(--app-text); font-variant-numeric: tabular-nums; }
.map-toolbar { min-height: 3.75rem; background: color-mix(in srgb, var(--app-bg) 35%, transparent); }
.map-search, .map-refresh { border-color: var(--app-border); border-radius: .65rem; }
.map-search { background: var(--app-panel-deep); }
.map-refresh { background: var(--app-bg-soft); transition: color .18s ease, border-color .18s ease, background .18s ease; }
.map-canvas-scroll { padding: .8rem; background: radial-gradient(ellipse at 51% 6%, color-mix(in srgb, var(--orbital-cyan) 6%, transparent), transparent 46%); }
.process-map-svg { min-width: 0; border: 1px solid color-mix(in srgb, var(--orbital-cyan) 13%, var(--app-border-soft)); border-radius: 1rem; background: var(--app-panel-deep); }
.map-ground { fill: var(--app-panel-deep); stroke: color-mix(in srgb, var(--orbital-cyan) 20%, var(--app-border-soft)); }
.map-grid-line { stroke: var(--orbital-cyan); stroke-opacity: .08; }
.map-grid-dot { fill: var(--orbital-cyan); opacity: .22; }
.dependency-edge { stroke: var(--orbital-violet); stroke-opacity: .88; }
.edge-soft_linkage { stroke: var(--app-text-faint); stroke-opacity: .64; }
.edge-hard_configured { stroke: var(--orbital-amber); }
.service-node { --node-family: var(--orbital-cyan); }
.family-cyan { --node-family: var(--orbital-cyan); }
.family-violet { --node-family: var(--orbital-violet); }
.family-amber { --node-family: var(--orbital-amber); }
.family-green { --node-family: var(--orbital-green); }
.service-node-orbit { fill: transparent; stroke: var(--node-family); stroke-opacity: 0; stroke-width: 1; transition: stroke-opacity .18s ease, filter .18s ease; }
.service-node-shell { fill: color-mix(in srgb, var(--app-surface) 86%, var(--app-panel-deep)); stroke: color-mix(in srgb, var(--app-border) 84%, var(--node-family)); stroke-opacity: .72; }
.service-node-family-rail { fill: var(--node-family); opacity: .8; }
.service-node:hover .service-node-orbit, .node-selected .service-node-orbit { stroke-opacity: .35; }
.service-node:hover .service-node-shell, .node-selected .service-node-shell { fill: color-mix(in srgb, var(--app-surface) 72%, var(--node-family)); stroke: var(--node-family); filter: drop-shadow(0 0 14px color-mix(in srgb, var(--node-family) 22%, transparent)); }
.service-node:focus-visible .service-node-orbit { stroke: var(--app-text); stroke-opacity: .9; stroke-width: 2; }
.service-node:focus-visible .service-node-shell { stroke: var(--node-family); stroke-width: 2; }
.node-active .service-node-dot { filter: drop-shadow(0 0 4px var(--orbital-green)); }
.service-node-label { fill: var(--app-text); }
.service-node-state { fill: var(--app-text-muted); }
.map-node-brand { box-shadow: 0 4px 14px rgb(0 0 0 / 18%); }
.service-node:hover .map-node-brand, .node-selected .map-node-brand { box-shadow: 0 0 12px color-mix(in srgb, var(--node-family) 35%, transparent); }
.legend-dot.family-cyan { background: var(--orbital-cyan); }
.legend-dot.family-violet { background: var(--orbital-violet); }
.legend-dot.family-amber { background: var(--orbital-amber); }
.legend-dot.family-green { background: var(--orbital-green); }
.map-legend { align-items: stretch; gap: .75rem; padding: .9rem; }
.legend-block { min-width: 0; flex: 1 1 18rem; padding: .7rem .75rem; border: 1px solid var(--app-border-soft); border-radius: .75rem; background: color-mix(in srgb, var(--app-bg) 38%, transparent); }
.legend-block h3 { margin: 0 0 .55rem; color: var(--app-text-muted); font-size: .62rem; font-weight: 750; letter-spacing: .12em; text-transform: uppercase; }
.legend-items { display: flex; flex-wrap: wrap; gap: .55rem .85rem; }
.legend-items > span { color: var(--app-text-faint); }
.legend-dot { flex: none; }
.legend-line { flex: none; }
.family-badge { display: inline-flex; align-items: center; gap: .4rem; width: fit-content; margin-top: .45rem; padding: .25rem .45rem; border: 1px solid color-mix(in srgb, var(--node-family) 35%, var(--app-border-soft)); border-radius: 999px; color: var(--node-family); background: color-mix(in srgb, var(--node-family) 8%, var(--app-bg)); font-size: .62rem !important; }
.family-badge .legend-dot { background: var(--node-family); }
.inspector-title { display: flex; flex-direction: column; align-items: flex-start; }
.inspector-title .inspector-kicker { color: var(--app-text-faint); }
.inspector-title h2 { overflow-wrap: anywhere; }
.inspector-orb { color: var(--node-family, var(--map-cyan)); border-color: color-mix(in srgb, var(--node-family, var(--map-cyan)) 45%, transparent); background: color-mix(in srgb, var(--node-family, var(--map-cyan)) 9%, var(--app-bg)); }
.inspector-metrics div { border-radius: .7rem; background: color-mix(in srgb, var(--app-bg) 60%, transparent); }
.open-service-button { transition: border-color .18s ease, background .18s ease, transform .18s ease; }
.open-service-button:hover { transform: translateY(-1px); }
.mobile-service-list button { --node-family: var(--orbital-cyan); border-left: 3px solid var(--node-family); background: color-mix(in srgb, var(--app-surface) 88%, var(--app-panel-deep)); }
.mobile-service-list button:hover { border-color: color-mix(in srgb, var(--node-family) 55%, var(--app-border)); }
.mobile-service-list button.mobile-node-selected { border-color: var(--node-family); background: color-mix(in srgb, var(--node-family) 9%, var(--app-surface)); }
.mobile-node-meta { display: flex; flex-wrap: wrap; gap: .15rem .5rem; }
.mobile-node-copy .mobile-family-label { color: var(--node-family); }
.mobile-service-list .family-violet { --node-family: var(--orbital-violet); }
.mobile-service-list .family-amber { --node-family: var(--orbital-amber); }
.mobile-service-list .family-green { --node-family: var(--orbital-green); }
.mobile-service-list .family-cyan { --node-family: var(--orbital-cyan); }
.map-mobile-view-toggle { background: color-mix(in srgb, var(--app-bg) 35%, transparent); }
.map-mobile-view-toggle button { border: 1px solid transparent; transition: border-color .18s ease, background .18s ease, color .18s ease; }
.map-mobile-view-toggle button[aria-pressed='true'] { border-color: color-mix(in srgb, var(--map-cyan) 28%, var(--app-border-soft)); }
@keyframes node-beat { 0%, 100% { opacity: .82; } 50% { opacity: 1; } }
@keyframes beacon-breathe { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--orbital-cyan) 10%, transparent); } 50% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--orbital-cyan) 12%, transparent); } }
@media (max-width: 1100px) {
  .map-workspace { grid-template-columns: minmax(0, 1fr); }
  .service-inspector { min-height: 0; }
}
@media (max-width: 760px) {
  .map-view-desktop { display: none; }
  .map-heading { align-items: flex-start; }
  .map-panel-heading { align-items: flex-start; }
  .map-panel-readout { flex-direction: column; align-items: flex-end; }
  .map-canvas-scroll { padding: .5rem; }
  .map-legend { display: grid; }
  .legend-block { flex-basis: auto; }
}
@media (max-width: 520px) {
  .map-summary { gap: 1px; }
  .summary-cell { gap: .45rem; min-height: 4.2rem; padding: .6rem; }
  .summary-glyph { font-size: 1rem; }
  .summary-number { font-size: 1.15rem; }
  .summary-label { font-size: .62rem; }
  .map-panel-heading { padding: .85rem; }
  .map-panel-readout { font-size: .58rem; }
  .map-toolbar { padding: .55rem; }
}
@media (prefers-reduced-motion: reduce) {
  .edge-live, .node-active .service-node-dot, .connection-connected .eyebrow-beacon { animation: none; }
  .service-node-shell, .map-node-brand { transition: none; }
}
@media (max-width: 1100px) {
  .map-workspace { grid-template-columns: minmax(0, 1fr); }
  .map-summary { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .map-heading { flex-wrap: wrap; }
  .map-summary .summary-cell { padding-inline: .7rem; }
}
.map-mobile-view-toggle { display: none; }
@media (max-width: 760px) {
  .process-map-page { padding: .9rem; }
  .map-heading { align-items: flex-start; flex-direction: column; gap: .8rem; }
  .map-live-state { align-self: flex-start; }
  .map-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .summary-cell:nth-child(odd) { border-left: 0; }
  .summary-cell:nth-child(n+3) { border-top: 1px solid var(--app-border-soft); }
  .map-workspace { grid-template-columns: 1fr; }
  .map-mobile-view-toggle { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .3rem; padding: .45rem; border-bottom: 1px solid var(--app-border-soft); }
  .map-mobile-view-toggle button { min-height: 2.5rem; border-radius: .6rem; color: var(--app-text-muted); font-size: .78rem; }
  .map-mobile-view-toggle button[aria-pressed='true'] { color: var(--map-cyan); background: color-mix(in srgb, var(--map-cyan) 12%, var(--app-bg)); }
  .map-mobile-view-toggle { display: grid; }
  .process-map-svg { min-width: 0; }
  .map-canvas-scroll { display: none; }
  .map-canvas-scroll--active { display: block; }
  .service-inspector { min-height: 0; }
}
@media (max-width: 520px) {
  .map-toolbar { flex-wrap: wrap; }
  .map-search { flex-basis: 100%; max-width: none; }
  .disabled-toggle { margin-right: auto; }
  .map-legend { gap: .65rem .85rem; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { scroll-behavior: auto !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; }
}
.family-zone, .family-routes > g { --node-family: var(--orbital-cyan); }
.family-zone.family-violet, .family-routes > g.family-violet { --node-family: var(--orbital-violet); }
.family-zone.family-amber, .family-routes > g.family-amber { --node-family: var(--orbital-amber); }
.family-zone.family-green, .family-routes > g.family-green { --node-family: var(--orbital-green); }
.workflow-zone-shell { fill: color-mix(in srgb, var(--node-family) 4%, var(--app-panel-deep)); fill-opacity: .92; stroke: color-mix(in srgb, var(--node-family) 27%, var(--app-border-soft)); stroke-width: 1.2; }
.workflow-zone-accent { fill: none; stroke: var(--node-family); stroke-width: 2; stroke-linecap: round; opacity: .86; }
.workflow-zone-beacon { fill: var(--node-family); filter: drop-shadow(0 0 7px var(--node-family)); }
.workflow-zone-label { fill: var(--node-family); font-size: 14px; font-weight: 750; letter-spacing: .045em; }
.workflow-zone-count { fill: var(--app-text-faint); font-size: 9px; font-weight: 750; letter-spacing: .15em; }
.workflow-route { fill: none; stroke: color-mix(in srgb, var(--node-family) 72%, white); stroke-width: 2.5; stroke-linecap: round; stroke-dasharray: 2 13; opacity: .68; }
.workflow-route-glow { fill: none; stroke: var(--node-family); stroke-width: 8; stroke-linecap: round; opacity: .12; filter: drop-shadow(0 0 8px var(--node-family)); }
.workflow-gate-ring { fill: var(--app-panel-deep); stroke: var(--node-family); stroke-width: 2; filter: drop-shadow(0 0 6px var(--node-family)); }
.workflow-gate-core { fill: var(--node-family); }
.bridge-core { pointer-events: none; }
.bridge-core-aura { fill: color-mix(in srgb, var(--orbital-cyan) 9%, transparent); stroke: color-mix(in srgb, var(--orbital-cyan) 36%, transparent); stroke-width: 1; }
.bridge-core-ring { fill: none; stroke: var(--orbital-cyan); stroke-linecap: round; }
.bridge-core-ring--outer { stroke-width: 1.4; stroke-dasharray: 34 15 7 15; opacity: .72; }
.bridge-core-ring--inner { stroke: var(--orbital-violet); stroke-width: 1.2; stroke-dasharray: 8 8; opacity: .7; }
.bridge-core-shell { fill: color-mix(in srgb, var(--app-surface) 86%, #07101f); stroke: color-mix(in srgb, var(--orbital-cyan) 74%, var(--app-border)); stroke-width: 1.5; filter: drop-shadow(0 0 22px color-mix(in srgb, var(--orbital-cyan) 25%, transparent)); }
.bridge-core-label { fill: var(--app-text); font-size: 14px; font-weight: 850; letter-spacing: .17em; }
.bridge-core-caption { fill: var(--orbital-cyan); font-size: 6.5px; font-weight: 750; letter-spacing: .17em; }
.bridge-core--live .bridge-core-aura { animation: core-aura 3.6s ease-out 2; }
.bridge-core--live .bridge-core-ring--outer { animation: core-spin 25s linear 1; transform-box: fill-box; transform-origin: center; }
.bridge-core--live .bridge-core-ring--inner { animation: core-spin-reverse 17s linear 1; transform-box: fill-box; transform-origin: center; }
.managed-line { border-top-style: dashed; border-color: var(--orbital-cyan); }
.process-map-svg { min-width: 0; }
.map-canvas-scroll { background: radial-gradient(ellipse at 50% 50%, color-mix(in srgb, var(--orbital-cyan) 7%, transparent), transparent 42%); }
.map-summary { grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); }
@keyframes core-spin { to { transform: rotate(360deg); } }
@keyframes core-spin-reverse { to { transform: rotate(-360deg); } }
@keyframes core-aura { 0%, 100% { opacity: .45; transform: scale(.94); transform-box: fill-box; transform-origin: center; } 50% { opacity: .9; transform: scale(1.05); } }
.map-activity { margin: 1rem auto 0; padding: 1rem 1.1rem; border: 1px solid var(--app-border-soft); border-radius: 1rem; background: color-mix(in srgb, var(--app-surface) 94%, transparent); box-shadow: 0 16px 38px rgb(0 0 0 / 11%); }
.activity-heading { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-bottom: .75rem; border-bottom: 1px solid var(--app-border-soft); }
.activity-heading .map-eyebrow { margin-bottom: .25rem; }
.activity-heading h2 { margin: 0; color: var(--app-text); font-size: .95rem; }
.activity-source { display: inline-flex; align-items: center; gap: .45rem; color: var(--app-text-faint); font-size: .66rem; }
.activity-source .live-state-dot { background: var(--orbital-green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--orbital-green) 12%, transparent); }
.activity-timeline { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: .55rem; margin: .75rem 0 0; padding: 0; list-style: none; }
.activity-event { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: .55rem; min-width: 0; padding: .6rem .7rem; border: 1px solid var(--app-border-soft); border-radius: .7rem; background: color-mix(in srgb, var(--app-bg) 58%, transparent); }
.activity-event-marker { width: .48rem; height: .48rem; border-radius: 50%; background: var(--orbital-amber); box-shadow: 0 0 12px color-mix(in srgb, var(--orbital-amber) 40%, transparent); }
.activity-event-copy { display: grid; min-width: 0; gap: .1rem; }
.activity-event-copy strong { overflow: hidden; color: var(--app-text); font-size: .7rem; text-overflow: ellipsis; white-space: nowrap; }
.activity-event-copy span { color: var(--app-text-faint); font-size: .62rem; }
.activity-event-copy i { color: var(--orbital-violet); font-style: normal; }
.activity-event time { color: var(--app-text-faint); font-size: .59rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
.activity-empty { margin: .75rem 0 0; color: var(--app-text-faint); font-size: .7rem; }
.map-heading { position: relative; isolation: isolate; overflow: hidden; min-height: 7rem; }
.map-heading-bridge { position: absolute; z-index: -1; top: -.5rem; right: 7rem; width: min(43%, 36rem); height: 7rem; overflow: hidden; opacity: .43; pointer-events: none; }
.process-map-bridge { top: 0; right: 0; bottom: auto; width: 100%; max-height: 7rem; }
.map-heading-bridge .bridge-pulse { animation: process-map-bridge-flow 2.3s linear 2 !important; }
@keyframes process-map-bridge-flow { to { stroke-dashoffset: -560; } }
.map-heading-copy, .map-live-state { position: relative; z-index: 1; }
.workflow-clusters { padding: .8rem .9rem .9rem; border-top: 1px solid var(--app-border-soft); background: radial-gradient(ellipse at 0% 50%, color-mix(in srgb, var(--orbital-cyan) 5%, transparent), transparent 55%), color-mix(in srgb, var(--app-bg) 25%, transparent); }
.workflow-clusters > header { display: flex; align-items: center; gap: .6rem; margin-bottom: .65rem; color: var(--orbital-cyan); }
.workflow-clusters > header > .material-symbols-rounded { font-size: 1.15rem; }
.workflow-clusters h3 { margin: 0; color: var(--app-text); font-size: .72rem; font-weight: 750; letter-spacing: .06em; text-transform: uppercase; }
.workflow-clusters p { margin: .12rem 0 0; color: var(--app-text-faint); font-size: .64rem; }
.workflow-cluster-list { display: flex; gap: .55rem; overflow-x: auto; padding: .1rem .1rem .4rem; scrollbar-color: var(--app-border) transparent; }
.workflow-cluster { display: grid; grid-template-columns: auto auto; align-items: baseline; gap: .25rem .55rem; min-width: min(18rem, 75vw); max-width: 24rem; flex: 0 0 auto; padding: .62rem .7rem; border: 1px solid color-mix(in srgb, var(--orbital-cyan) 24%, var(--app-border-soft)); border-radius: .72rem; color: var(--app-text); background: color-mix(in srgb, var(--app-surface) 85%, var(--app-panel-deep)); text-align: left; transition: border-color .16s ease, background .16s ease, transform .16s ease; }
.workflow-cluster:hover, .workflow-cluster:focus-visible { border-color: var(--orbital-cyan); background: color-mix(in srgb, var(--orbital-cyan) 8%, var(--app-surface)); transform: translateY(-1px); }
.workflow-cluster:focus-visible { outline: 2px solid var(--orbital-cyan); outline-offset: 2px; }
.workflow-cluster-index { color: var(--orbital-cyan); font-size: .58rem; font-weight: 800; letter-spacing: .12em; }
.workflow-cluster strong { font-size: .66rem; }
.workflow-cluster small { color: var(--app-text-faint); font-size: .6rem; text-align: right; }
.workflow-cluster-nodes { grid-column: 1 / -1; display: -webkit-box; overflow: hidden; color: var(--app-text-muted); font-size: .62rem; line-height: 1.4; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.dependency-edge { transition: stroke-opacity .18s ease, stroke-width .18s ease, filter .18s ease; }
.edge-selected { stroke: var(--orbital-cyan) !important; stroke-width: 3 !important; stroke-opacity: 1 !important; filter: drop-shadow(0 0 5px color-mix(in srgb, var(--orbital-cyan) 72%, transparent)); }
.edge-dimmed { stroke-opacity: .45 !important; }
.edge-selected.edge-live.edge-soft_linkage { animation: map-flow 1.4s linear 2; }
.inspector-links li { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: baseline; gap: .15rem .35rem; }
.inspector-links li > strong { min-width: 0; overflow-wrap: anywhere; color: var(--app-text); font-size: .73rem; }
.inspector-links li > strong:last-of-type { text-align: right; }
.inspector-link-kind, .inspector-link-signals { grid-column: 1 / -1; color: var(--app-text-faint); font-size: .62rem; }
.inspector-link-kind { color: var(--orbital-cyan); }
.process-map-page.is-minimal .map-heading-bridge { display: none; }
.process-map-page.is-minimal .map-heading { min-height: auto; }
.process-map-page.is-minimal .map-summary--minimal { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.process-map-page.is-minimal .mobile-service-list { display: grid; }
.process-map-page.is-minimal .mobile-service-list button { justify-content: flex-start; }
.process-map-page.is-minimal .mobile-node-copy small, .process-map-page.is-minimal .mobile-node-state { font-size: .67rem; }
.map-summary { grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); }
.activity-timeline { position: relative; display: flex; gap: .75rem; overflow-x: auto; margin: 1rem 0 0; padding: 0 0 .45rem; list-style: none; scrollbar-color: var(--app-border) transparent; }
.activity-timeline::before { position: absolute; top: .36rem; right: .5rem; left: .5rem; height: 1px; background: linear-gradient(90deg, var(--orbital-cyan), color-mix(in srgb, var(--orbital-violet) 54%, transparent), transparent); content: ''; }
.activity-event { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: .48rem .7rem; flex: 0 0 13rem; min-width: 0; padding: 1.2rem .75rem .65rem; border: 1px solid var(--app-border-soft); border-radius: .75rem; background: color-mix(in srgb, var(--app-bg) 58%, transparent); }
.activity-event-marker { position: absolute; top: .1rem; left: .8rem; width: .56rem; height: .56rem; border: 2px solid var(--app-surface); border-radius: 50%; background: var(--orbital-cyan); box-shadow: 0 0 0 3px color-mix(in srgb, var(--orbital-cyan) 25%, transparent), 0 0 13px var(--orbital-cyan); }
.activity-event-copy { grid-column: 1 / -1; }
.activity-event-copy strong { font-size: .73rem; }
.activity-event-copy span { font-size: .65rem; }
.activity-event time { font-size: .61rem; }
.activity-empty { padding: .8rem; border-left: 2px solid var(--orbital-cyan); background: color-mix(in srgb, var(--orbital-cyan) 5%, var(--app-bg)); }
:global([data-appearance-theme='light'] .process-map-page .workflow-zone-shell) { fill: color-mix(in srgb, var(--node-family) 5%, white); fill-opacity: .92; }
@media (prefers-reduced-motion: reduce) { .edge-selected.edge-live, .map-heading-bridge .bridge-pulse { animation: none !important; } }
@media (max-width: 760px) {
  .activity-heading { align-items: flex-start; flex-direction: column; }
  .activity-timeline { display: grid; grid-template-columns: 1fr; overflow: visible; }
  .activity-timeline::before { bottom: .7rem; left: .28rem; width: 1px; height: auto; background: linear-gradient(var(--orbital-cyan), color-mix(in srgb, var(--orbital-violet) 54%, transparent)); }
  .activity-event { grid-template-columns: auto minmax(0, 1fr) auto; }
  .activity-event { flex-basis: auto; padding: .65rem .7rem .65rem 1.4rem; }
  .activity-event-marker { top: .85rem; left: .05rem; }
  .activity-event-copy { grid-column: auto; }
  .process-map-svg { min-width: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .family-routes *, .bridge-core *, .activity-event-marker { animation: none !important; transition: none !important; }
}

.map-details summary { cursor: pointer; padding: .3rem .5rem; color: var(--app-text-muted); font-size: .75rem; }
.map-details summary:hover, .map-details[open] summary { color: var(--app-text); }
.map-diagnostics { display: flex; flex-wrap: wrap; gap: .4rem; margin-top: .4rem; }
.open-service-button { margin: .4rem 0 1rem; }
.service-inspector { min-height: 0; align-self: start; }
@media (min-width: 1101px) {
  .service-inspector { position: sticky; top: 1rem; max-height: calc(100dvh - 2rem); overflow-y: auto; }
}

.map-node-brand:not(:has(img)) { background: color-mix(in srgb, var(--node-family) 12%, var(--app-bg)); color: var(--node-family); }
.map-node-brand .material-symbols-rounded { font-size: 23px; }
@media (max-width: 1200px) { .map-heading-bridge { display: none; } }

.inspect-shortcut { display: none; }
@media (max-width: 1100px) {
  .map-panel:has(.inspect-shortcut) { overflow: clip; }
  .inspect-shortcut { position: sticky; bottom: .5rem; display: flex; align-items: center; justify-content: space-between; gap: .5rem; margin: .6rem; padding: .8rem; color: var(--app-text); background: var(--app-surface); border: 1px solid var(--app-accent); border-radius: .75rem; box-shadow: 0 4px 14px rgb(0 0 0 / 14%); font-size: .85rem; z-index: 2; }
  .inspect-shortcut span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #map-inspector { scroll-margin-top: 5rem; }
}

.map-heading { min-height: 4.5rem; margin-bottom: .85rem; }
.map-heading h1 { font-size: clamp(1.65rem, 3vw, 2.1rem); }
.map-heading-bridge { height: 5rem; }
.map-node-brand { width: 28px; height: 28px; padding: 4px; border-radius: 7px; }
.map-node-brand .material-symbols-rounded { font-size: 18px; }
.service-node-label { font-size: 11.5px; }
.workflow-zone-count { font-size: 9px; }
@media (min-width: 1101px) {
  .map-workspace { grid-template-columns: minmax(0,1fr) clamp(16rem,19vw,19rem); gap: 1rem; }
  .map-panel-heading { align-items: center; padding: .75rem 1rem; }
  .map-panel-heading .map-eyebrow, .map-heading .map-eyebrow { display: none; }
}
</style>
