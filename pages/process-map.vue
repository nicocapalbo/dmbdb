<script setup>
import { buildProcessMapEdges, buildProcessMapNodes, layoutProcessMapNodes } from '~/helper/processMap.js'
import { useProcessesStore } from '~/stores/processes.js'
import { useStatusStore } from '~/stores/status.js'
import useService from '~/services/useService.js'

const processesStore = useProcessesStore()
const statusStore = useStatusStore()
const { processService } = useService()

const inventoryError = ref('')
const graphError = ref('')
const graphLoading = ref(false)
const graph = ref(null)
const selectedProcessName = ref('')
const searchQuery = ref('')
const showDisabled = ref(true)
const graphCache = new Map()
let graphRequestId = 0

const services = computed(() => processesStore.getProcessesList || [])
const snapshots = computed(() => {
  const entries = services.value.map((service) => {
    const name = service?.process_name || service?.name
    return [name, statusStore.statusForService(service) || statusStore.statusByName.get(name) || {}]
  }).filter(([name]) => name)
  return new Map(entries)
})

const inventoryNodes = computed(() => buildProcessMapNodes(services.value, snapshots.value))
const allMapNodes = computed(() => {
  // A graph-only node can itself be selected. Retain its identity, never
  // its old state or neighbours, while resolving its own graph.
  const nodes = buildProcessMapNodes(services.value, snapshots.value, graph.value)
  const name = selectedProcessName.value
  if (name && !nodes.some(node => node.processName === name)) {
    nodes.push(...buildProcessMapNodes([], snapshots.value, { nodes: [{ id: name }] }))
  }
  return nodes
})
const layout = computed(() => layoutProcessMapNodes(allMapNodes.value))
const visibleNodes = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  return layout.value.nodes.filter((node) => {
    if (!showDisabled.value && node.enabled === false) return false
    if (!query) return true
    return [node.label, node.processName, node.configKey]
      .some((value) => String(value || '').toLowerCase().includes(query))
  })
})
const visibleBusRows = computed(() => {
  const rows = new Map()
  for (const node of visibleNodes.value) {
    const members = rows.get(node.row) || []
    members.push(node)
    rows.set(node.row, members)
  }
  return [...rows.entries()].map(([row, members]) => ({
    row,
    y: members[0].y - 58,
    minX: members[0].x,
    maxX: members[members.length - 1].x,
  }))
})
const dependencyEdges = computed(() => buildProcessMapEdges(graph.value?.edges, visibleNodes.value))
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
const relatedCount = computed(() => {
  const names = new Set(graph.value?.nodes.map(node => node?.process_name || node?.id).filter(Boolean))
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
const shortLabel = (value) => {
  const label = String(value || '')
  return label.length > 21 ? `${label.slice(0, 19)}…` : label
}
const isServiceEnabled = (service) => service?.enabled === true
  || String(service?.enabled ?? service?.config?.enabled ?? '').toLowerCase() === 'true'

const loadGraph = async (processName, { force = false } = {}) => {
  const requestId = ++graphRequestId
  graph.value = null
  graphError.value = ''
  if (force) graphCache.delete(processName)
  if (!processName) {
    graphLoading.value = false
    return
  }
  if (!force && graphCache.has(processName)) {
    graph.value = graphCache.get(processName)
    graphLoading.value = false
    return
  }

  graphLoading.value = true
  try {
    const response = await processService.getDependencyGraph(processName, 'all')
    if (requestId !== graphRequestId) return
    const graphSnapshot = {
      nodes: Array.isArray(response?.nodes) ? response.nodes : [],
      edges: Array.isArray(response?.edges) ? response.edges : [],
      updated_at: response?.updated_at || null,
    }
    graph.value = graphSnapshot
    graphCache.set(processName, graphSnapshot)
    if (graphCache.size > 12) graphCache.delete(graphCache.keys().next().value)
  } catch (error) {
    if (requestId !== graphRequestId) return
    graphError.value = error?.response?.data?.detail || 'Dependencies could not be loaded. The live service inventory is still available.'
  } finally {
    if (requestId === graphRequestId) graphLoading.value = false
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
    || services.value[0]
  if (initialService?.process_name) selectedProcessName.value = initialService.process_name
}

const loadInventory = async () => {
  inventoryError.value = ''
  try {
    await processesStore.getProcesses()
    if (!services.value.some((service) => service?.process_name === selectedProcessName.value)) {
      selectedProcessName.value = ''
    }
    selectInitialService()
  } catch {
    inventoryError.value = 'The service inventory could not be loaded.'
  }
}

watch(selectedProcessName, (processName) => loadGraph(processName))

onMounted(async () => {
  if (statusStore.status !== 'connected' && !statusStore.installationPaused) {
    statusStore.connect({ interval: 2, health: true })
  }
  await loadInventory()
})

onBeforeUnmount(() => { graphRequestId += 1 })
</script>

<template>
  <main class="process-map-page">
    <header class="map-heading">
      <div>
        <h1>Live service map</h1>
        <p class="map-intro">See every configured service, its live health and the connections behind the selected service.</p>
      </div>
      <div class="map-live-state" :class="`connection-${statusStore.status}`" role="status" aria-live="polite">
        <span class="live-state-dot" aria-hidden="true"></span>
        <span>{{ statusStore.status === 'connected' ? 'Live status connected' : 'Reconnecting to live status' }}</span>
      </div>
    </header>

    <section class="map-summary" aria-label="Service status summary">
      <div class="summary-cell"><span class="summary-number">{{ serviceCounts.total }}</span><span>Services</span></div>
      <div class="summary-cell summary-running"><span class="summary-number">{{ serviceCounts.running }}</span><span>Running</span></div>
      <div class="summary-cell summary-idle"><span class="summary-number">{{ serviceCounts.idle }}</span><span>Idle</span></div>
      <div class="summary-cell summary-attention"><span class="summary-number">{{ serviceCounts.attention }}</span><span>Need attention</span></div>
      <div class="summary-cell summary-stopped"><span class="summary-number">{{ serviceCounts.stopped }}</span><span>Stopped or disabled</span></div>
      <div class="summary-cell summary-waiting"><span class="summary-number">{{ serviceCounts.waiting }}</span><span>Waiting for status</span></div>
    </section>

    <section class="map-workspace">
      <div class="map-panel">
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
          <button
            v-if="selectedProcessName"
            class="map-refresh"
            type="button"
            :disabled="graphLoading"
            @click="loadGraph(selectedProcessName, { force: true })"
          >
            <span class="material-symbols-rounded" :class="{ 'spin-once': graphLoading }" aria-hidden="true">refresh</span>
            Refresh links
          </button>
        </div>

        <p v-if="inventoryError" class="map-message map-error" role="alert">
          {{ inventoryError }} <button type="button" @click="loadInventory">Retry</button>
        </p>
        <p v-else-if="graphError" class="map-message map-error" role="status">
          {{ graphError }} <button type="button" @click="loadGraph(selectedProcessName, { force: true })">Retry</button>
        </p>
        <p v-else-if="graphLoading" class="map-message" role="status" aria-live="polite">
          Resolving relationships for {{ selectedProcessName }}…
        </p>

        <div class="map-canvas-scroll" aria-label="Interactive map of all DUMB services">
          <svg
            class="process-map-svg"
            :viewBox="`0 0 ${layout.width} ${layout.height}`"
            role="group"
            aria-labelledby="map-svg-title map-svg-description"
          >
            <title id="map-svg-title">DUMB live service network</title>
            <desc id="map-svg-description">DUMB manages all listed services. Select a service to show its hard dependencies and linked integrations.</desc>
            <defs>
              <pattern id="map-grid" width="36" height="36" patternUnits="userSpaceOnUse">
                <path d="M 36 0 L 0 0 0 36" class="map-grid-line" fill="none" />
                <circle cx="0" cy="0" r="1" class="map-grid-dot" />
              </pattern>
              <linearGradient id="hub-gradient" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stop-color="#102f3c" />
                <stop offset="1" stop-color="#101c34" />
              </linearGradient>
              <marker id="dependency-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                <path d="M0,0 L7,3.5 L0,7 Z" fill="#8b8cfb" />
              </marker>
            </defs>
            <rect x="0" y="0" :width="layout.width" :height="layout.height" rx="24" class="map-ground" />
            <rect x="0" y="0" :width="layout.width" :height="layout.height" rx="24" fill="url(#map-grid)" />

            <g v-if="visibleBusRows.length" class="management-network" :class="{ 'network-live': statusStore.status === 'connected' }" aria-hidden="true">
              <path d="M 550 171 V 236" class="network-spine" />
              <path
                v-for="row in visibleBusRows"
                :key="`bus-${row.row}`"
                :d="`M ${row.minX} ${row.y} H ${row.maxX}`"
                class="network-bus"
              />
              <path
                v-for="node in visibleNodes"
                :key="`branch-${node.id}`"
                :d="`M ${node.x} ${visibleBusRows.find((row) => row.row === node.row)?.y ?? node.y - 58} V ${node.y - 39}`"
                class="network-branch"
                :class="`branch-${node.state}`"
              />
              <path
                v-for="row in visibleBusRows"
                :key="`spine-${row.row}`"
                :d="`M 550 236 V ${row.y}`"
                class="network-spine"
              />
            </g>

            <g aria-hidden="true">
              <path
                v-for="edge in dependencyEdges"
                :key="edge.id"
                :d="edge.path"
                class="dependency-edge"
                :class="[`edge-${edge.strength}`, { 'edge-live': edge.active && statusStore.status === 'connected' }]"
                marker-end="url(#dependency-arrow)"
              />
            </g>

            <g class="hub-node" aria-label="DUMB controller">
              <circle cx="550" cy="122" r="54" class="hub-halo" />
              <path d="M 550 78 L 587 99 L 587 145 L 550 166 L 513 145 L 513 99 Z" class="hub-shell" />
              <path d="M 550 88 L 578 104 L 578 140 L 550 156 L 522 140 L 522 104 Z" fill="url(#hub-gradient)" />
              <text x="550" y="119" text-anchor="middle" class="hub-label">DUMB</text>
              <text x="550" y="137" text-anchor="middle" class="hub-caption">CONTROL PLANE</text>
            </g>

            <g
              v-for="node in visibleNodes"
              :key="node.id"
              class="service-node"
              :class="[`node-${node.state}`, { 'node-selected': selectedProcessName === node.processName }]"
              role="button"
              tabindex="0"
              :aria-label="`${node.label}: ${stateLabel(node.state)}. Select to inspect relationships.`"
              :aria-pressed="selectedProcessName === node.processName"
              @click="selectService(node.processName)"
              @keydown.enter.prevent="selectService(node.processName)"
              @keydown.space.prevent="selectService(node.processName)"
            >
              <title>{{ node.label }} — {{ stateLabel(node.state) }}</title>
              <rect :x="node.x - 96" :y="node.y - 34" width="192" height="68" rx="14" class="service-node-shell" />
              <circle :cx="node.x - 77" :cy="node.y - 5" r="5" class="service-node-dot" />
              <text :x="node.x - 63" :y="node.y - 3" class="service-node-label">{{ shortLabel(node.label) }}</text>
              <text :x="node.x - 63" :y="node.y + 17" class="service-node-state">{{ stateLabel(node.state) }}</text>
              <text :x="node.x + 82" :y="node.y + 7" text-anchor="end" class="service-node-key">{{ shortLabel(node.configKey) }}</text>
            </g>
          </svg>
        </div>

        <div class="mobile-service-list" aria-label="Service map list">
          <button
            v-for="node in visibleNodes"
            :key="`mobile-${node.id}`"
            type="button"
            :aria-pressed="selectedProcessName === node.processName"
            :class="[`node-${node.state}`, { 'mobile-node-selected': selectedProcessName === node.processName }]"
            @click="selectService(node.processName)"
          >
            <span class="service-node-dot" aria-hidden="true"></span>
            <span class="mobile-node-copy"><strong>{{ node.label }}</strong><small>{{ node.configKey || 'Managed service' }}</small></span>
            <span class="mobile-node-state">{{ stateLabel(node.state) }}</span>
          </button>
        </div>
        <p v-if="processesStore.processesLoaded && !inventoryError && !visibleNodes.length" class="empty-map map-empty-state" role="status">{{ emptyMapMessage }}</p>

        <div class="map-legend" aria-label="Map legend">
          <span><i class="legend-dot state-running"></i>Running</span>
          <span><i class="legend-dot state-attention"></i>Needs attention</span>
          <span><i class="legend-dot state-stopped"></i>Stopped</span>
          <span><i class="legend-line hard-line"></i>Required dependency</span>
          <span><i class="legend-line soft-line"></i>Linked integration</span>
        </div>
      </div>

      <aside class="service-inspector" aria-label="Selected service details">
        <template v-if="selectedNode">
          <div class="inspector-heading">
            <span class="inspector-orb" :class="`state-${selectedStatus}`"><span class="material-symbols-rounded" aria-hidden="true">{{ selectedStatus === 'running' ? 'play_arrow' : selectedStatus === 'unhealthy' ? 'warning' : 'hub' }}</span></span>
            <div class="inspector-title"><span>Selected service</span><h2>{{ selectedNode.label }}</h2></div>
          </div>
          <div class="inspector-state" :class="`state-${selectedStatus}`">
            <span class="live-state-dot" aria-hidden="true"></span>{{ stateLabel(selectedStatus) }}
          </div>
          <p v-if="selectedNode.healthReason" class="health-reason">{{ selectedNode.healthReason }}</p>
          <p v-else class="inspector-description">
            {{ graphError ? 'Relationship details are unavailable. Retry to load them.' : graphLoading ? 'DUMB is resolving this service’s dependencies.' : 'Select another node to inspect its dependency path.' }}
          </p>

          <div v-if="graph" class="inspector-metrics">
            <div><strong>{{ selectedLinks.length }}</strong><span>Visible links</span></div>
            <div><strong>{{ relatedCount }}</strong><span>Related services</span></div>
          </div>

          <ul v-if="selectedLinks.length" class="inspector-links" aria-label="Visible relationships">
            <li v-for="link in selectedLinks" :key="link.id">
              {{ link.source }} <span aria-hidden="true">→</span><span class="sr-only">uses</span> {{ link.target }}
            </li>
          </ul>

          <button v-if="selectedService" class="open-service-button" type="button" @click="openSelectedService">
            Open service controls
            <span class="material-symbols-rounded" aria-hidden="true">arrow_forward</span>
          </button>
          <p v-else class="inspector-description">This dependency is not part of the current service inventory.</p>
          <p class="inspector-footnote">Arrows point from a service to the dependency or integration it uses.</p>
        </template>
        <div v-else class="inspector-empty">
          <span class="material-symbols-rounded" aria-hidden="true">device_hub</span>
          <h2>Select a service</h2>
          <p>Choose any node on the map to inspect its live state and connected services.</p>
        </div>
      </aside>
    </section>
  </main>
</template>

<style scoped>
.process-map-page {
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
.map-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 1.5rem; max-width: 1500px; margin: 0 auto 1.25rem; }
.map-heading h1 { margin: 0; font-size: clamp(1.7rem, 3vw, 2.55rem); line-height: 1.1; letter-spacing: -.045em; }
.map-intro { max-width: 45rem; margin: .55rem 0 0; color: var(--app-text-muted); font-size: .95rem; }
.map-live-state { display: flex; align-items: center; gap: .55rem; flex: none; padding: .6rem .8rem; border: 1px solid var(--app-border-soft); border-radius: 999px; background: color-mix(in srgb, var(--app-surface) 82%, transparent); color: var(--app-text-muted); font-size: .78rem; }
.live-state-dot { width: .48rem; height: .48rem; flex: none; border-radius: 50%; background: #64748b; box-shadow: 0 0 0 3px color-mix(in srgb, #64748b 18%, transparent); }
.connection-connected .live-state-dot { background: var(--map-cyan); box-shadow: 0 0 0 3px color-mix(in srgb, var(--map-cyan) 18%, transparent); }
.map-summary { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); max-width: 1500px; margin: 0 auto 1rem; border: 1px solid var(--app-border-soft); border-radius: 1rem; background: color-mix(in srgb, var(--app-surface) 78%, transparent); overflow: hidden; }
.summary-cell { display: flex; align-items: baseline; gap: .55rem; min-width: 0; padding: .78rem 1rem; color: var(--app-text-muted); font-size: .76rem; }
.summary-cell + .summary-cell { border-left: 1px solid var(--app-border-soft); }
.summary-number { color: var(--app-text); font-size: 1.2rem; font-variant-numeric: tabular-nums; font-weight: 700; }
.summary-running .summary-number { color: var(--map-cyan); }
.summary-idle .summary-number { color: var(--map-violet); }
.summary-attention .summary-number { color: var(--map-amber); }
.summary-stopped .summary-number { color: #a7b3c5; }
.summary-waiting .summary-number { color: var(--app-text-faint); }
.map-workspace { display: grid; grid-template-columns: minmax(0, 1fr) 19rem; gap: 1rem; max-width: 1500px; margin: 0 auto; align-items: stretch; }
.map-panel, .service-inspector { min-width: 0; border: 1px solid var(--app-border-soft); border-radius: 1.15rem; background: var(--app-surface); box-shadow: 0 18px 48px rgb(3 10 20 / 16%); }
.map-panel { overflow: hidden; }
.map-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: .7rem; min-height: 4.1rem; padding: .7rem .85rem; border-bottom: 1px solid var(--app-border-soft); }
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
.map-canvas-scroll { overflow: auto; overscroll-behavior: contain; scrollbar-color: var(--app-border) transparent; }
.process-map-svg { display: block; width: 100%; min-width: 760px; height: auto; color: var(--app-text); }
.map-ground { fill: #081521; stroke: #1b3444; stroke-width: 1; }
.map-grid-line { stroke: #21404c; stroke-opacity: .3; stroke-width: 1; }
.map-grid-dot { fill: #47727b; opacity: .3; }
.management-network { fill: none; stroke: #28616b; stroke-width: 1.5; stroke-opacity: .72; }
.network-live .network-bus, .network-live .network-spine { stroke-dasharray: 3 10; animation: map-flow 4s linear infinite; }
.network-branch { stroke: #29515f; stroke-width: 1.25; stroke-opacity: .6; }
.branch-running, .branch-idle { stroke: #3eaa9b; stroke-opacity: .8; }
.branch-unhealthy, .branch-degraded { stroke: #b8844d; stroke-opacity: .8; }
.dependency-edge { fill: none; stroke: var(--map-violet); stroke-width: 2.25; stroke-opacity: .82; }
.edge-soft_linkage { stroke: #8d98b6; stroke-width: 1.5; stroke-dasharray: 5 7; stroke-opacity: .65; }
.edge-hard_configured { stroke: var(--map-amber); }
.edge-live { stroke-dasharray: 5 10; animation: map-flow 2.2s linear infinite; }
.hub-halo { fill: none; stroke: var(--map-cyan); stroke-opacity: .2; stroke-width: 1.5; }
.network-live .hub-halo { animation: hub-pulse 3.2s ease-out infinite; }
.hub-shell { fill: #102331; stroke: var(--map-cyan); stroke-width: 1.4; }
.hub-label { fill: #e8fffb; font-size: 18px; font-weight: 750; letter-spacing: .09em; }
.hub-caption { fill: #7fd8cb; font-size: 7px; letter-spacing: .16em; }
.service-node { cursor: pointer; outline: none; }
.service-node-shell { fill: #102333; stroke: #285164; stroke-width: 1.15; transition: fill .18s ease, stroke .18s ease, filter .18s ease; }
.service-node:hover .service-node-shell, .node-selected .service-node-shell { fill: #163144; stroke: var(--map-cyan); stroke-width: 1.7; filter: drop-shadow(0 0 8px rgb(98 229 212 / 24%)); }
.service-node:focus-visible .service-node-shell { stroke: #fff; stroke-width: 2.5; }
.service-node-label { fill: #e4edf4; font-size: 12px; font-weight: 650; }
.service-node-state { fill: #95aebb; font-size: 9px; }
.service-node-key { fill: #688895; font-size: 8px; }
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
.mobile-service-list { display: none; }
.service-inspector { display: flex; flex-direction: column; padding: 1.15rem; }
.inspector-heading { display: flex; align-items: center; gap: .8rem; }
.inspector-orb { display: grid; place-items: center; width: 2.8rem; height: 2.8rem; flex: none; border: 1px solid color-mix(in srgb, var(--map-cyan) 45%, transparent); border-radius: 50%; color: var(--map-cyan); background: color-mix(in srgb, var(--map-cyan) 9%, var(--app-bg)); }
.inspector-orb.state-unhealthy { color: var(--map-rose); border-color: color-mix(in srgb, var(--map-rose) 45%, transparent); }
.inspector-orb.state-degraded, .inspector-orb.state-starting { color: var(--map-amber); border-color: color-mix(in srgb, var(--map-amber) 45%, transparent); }
.inspector-title > span { color: var(--app-text-faint); font-size: .68rem; }
.inspector-title h2 { margin: .1rem 0 0; font-size: 1.1rem; line-height: 1.2; }
.inspector-state { display: flex; align-items: center; gap: .55rem; width: fit-content; margin: 1.1rem 0 .65rem; padding: .4rem .65rem; border: 1px solid var(--app-border-soft); border-radius: 999px; color: var(--app-text-muted); font-size: .74rem; }
.inspector-state.state-running .live-state-dot, .inspector-state.state-idle .live-state-dot { background: var(--map-cyan); }
.inspector-state.state-unhealthy .live-state-dot { background: var(--map-rose); }
.inspector-state.state-degraded .live-state-dot, .inspector-state.state-starting .live-state-dot { background: var(--map-amber); }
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
@keyframes hub-pulse { 0% { opacity: .75; transform: scale(.9); transform-origin: 550px 122px; } 70%, 100% { opacity: 0; transform: scale(1.35); transform-origin: 550px 122px; } }
@keyframes refresh-spin { to { transform: rotate(360deg); } }
@media (max-width: 1100px) {
  .map-workspace { grid-template-columns: minmax(0, 1fr); }
  .map-summary { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .map-heading { flex-wrap: wrap; }
  .map-summary .summary-cell { padding-inline: .7rem; }
}
@media (max-width: 760px) {
  .process-map-page { padding: .9rem; }
  .map-heading { align-items: flex-start; flex-direction: column; gap: .8rem; }
  .map-live-state { align-self: flex-start; }
  .map-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .summary-cell:nth-child(odd) { border-left: 0; }
  .summary-cell:nth-child(n+3) { border-top: 1px solid var(--app-border-soft); }
  .map-workspace { grid-template-columns: 1fr; }
  .process-map-svg, .map-canvas-scroll { display: none; }
  .mobile-service-list { display: grid; gap: .45rem; max-height: 24rem; overflow: auto; padding: .65rem; }
  .mobile-service-list button { display: flex; align-items: center; justify-content: flex-start; gap: .7rem; min-width: 0; padding: .65rem; border: 1px solid var(--app-border-soft); border-radius: .7rem; background: var(--app-bg); text-align: left; }
  .mobile-service-list button.mobile-node-selected { border-color: var(--map-cyan); background: color-mix(in srgb, var(--map-cyan) 8%, var(--app-bg)); }
  .mobile-node-copy { display: flex; flex: 1; flex-direction: column; min-width: 0; gap: .12rem; }
  .mobile-node-copy strong { overflow: hidden; color: var(--app-text); font-size: .8rem; text-overflow: ellipsis; white-space: nowrap; }
  .mobile-node-copy small, .mobile-node-state { color: var(--app-text-faint); font-size: .68rem; }
  .mobile-node-state { flex: none; }
  .service-inspector { min-height: 18rem; }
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
</style>
