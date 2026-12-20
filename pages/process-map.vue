<script setup>
import { useDashboardPreferences } from '~/composables/useDashboardPreferences.js'
const { showMap, defaultView } = useDashboardPreferences()
import { useProcessesStore } from '~/stores/processes.js'
import { useStatusStore } from '~/stores/status.js'
import { processRepository } from '~/services/process.js'
import { feedLabel } from '~/helper/stackStatus.js'

const view = ref(defaultView.value === 'list' ? 'list' : 'graph')
const inventory = useProcessesStore()
const feed = useStatusStore()
const api = processRepository()
const selected = ref('')
const scope = ref('runtime')
const graph = ref(null)
const readiness = ref(null)
const loading = ref(false)
const failed = ref(false)
const updated = ref('')
const services = computed(() => inventory.enabledProcesses)
const active = computed(() => feed.statusForService({ process_name: selected.value }))
const columns = computed(() => [
  { title: 'Dependencies', field: 'source', edges: graph.value?.edges.filter(edge => edge.target === selected.value) || [] },
  { title: 'Dependents', field: 'target', edges: graph.value?.edges.filter(edge => edge.source === selected.value) || [] },
])
let request = 0
async function refresh() {
  const id = ++request
  graph.value = readiness.value = null
  failed.value = false
  if (!showMap.value || !selected.value) { loading.value = false; return }
  loading.value = true
  try {
    const [data, startup] = await Promise.all([
      api.getDependencyGraph(selected.value, scope.value),
      api.getStartupStatus().catch(() => null),
    ])
    if (id !== request) return
    if (!Array.isArray(data?.edges)) throw new Error('No graph')
    graph.value = data
    readiness.value = startup?.services?.[selected.value]
    updated.value = new Date().toLocaleTimeString()
  } catch {
    if (id === request) failed.value = true
  } finally {
    if (id === request) loading.value = false
  }
}
watch(services, list => {
  if (!list.some(item => item.process_name === selected.value))
    selected.value = (list.find(item => item.config_key !== 'dumb') || list[0])?.process_name || ''
}, { immediate: true })
watch([selected, scope, showMap], refresh, { immediate: true })
function canSelect(name) { return services.value.some(item => item.process_name === name) }
function status(name) {
  if (!canSelect(name)) return 'Not enabled'
  const item = feed.statusForService({ process_name: name })
  return [item.status || 'unknown', item.status === 'running' && item.health_status].filter(Boolean).join(' · ')
}
</script>

<template>
  <main class="min-h-full bg-gray-900 text-white p-5 md:p-8 space-y-6">
    <NuxtLink to="/" class="text-sm underline">Service Dashboard</NuxtLink>
    <p v-if="!showMap">Service map is hidden. Enable it in <NuxtLink class="underline" to="/settings#dashboard">Settings → Dashboard</NuxtLink>.</p>
    <template v-else>
    <div>
      <h1 class="text-3xl font-bold">Service map</h1>
      <p class="opacity-80 mt-2">Follow a dependency to see what it needs and which services rely on it.</p>
    </div>
    <div class="flex flex-wrap gap-4 items-center">
      <select v-model="selected" class="rounded-lg bg-gray-800 p-3 max-w-full" aria-label="Selected service">
        <option v-for="item in services" :key="item.process_name">{{ item.process_name }}</option>
      </select>
      <select v-model="scope" class="rounded-lg bg-gray-800 p-3" aria-label="Connections">
        <option value="runtime">Required only</option><option value="all">Include optional links</option>
      </select>
      <button type="button" class="underline" :disabled="loading" @click="selected ? refresh() : inventory.getProcesses().catch(() => {})">Refresh</button>
      <div class="flex gap-1 rounded-lg border border-slate-500/40 p-1" role="group" aria-label="Map view">
        <button v-for="mode in ['graph', 'list']" :key="mode" class="rounded-md px-3 py-1 capitalize" :aria-pressed="view === mode"
          :class="view === mode ? 'bg-blue-600 text-white' : ''" @click="view = mode">{{ mode === 'graph' ? 'Graph' : 'List' }}</button>
      </div>
      <span class="text-sm opacity-75">{{ feedLabel(feed) }}</span>
    </div>
    <p v-if="!selected">{{ inventory.inventoryState === 'ready' ? 'No enabled services.' : 'Waiting for service inventory. Refresh to retry.' }}</p>
    <p v-else-if="loading" role="status">Loading connections…</p>
    <p v-else-if="failed" role="alert">Could not load the dependency graph. Refresh to retry.</p>
    <template v-else-if="graph">
      <section class="rounded-xl border border-blue-500/50 bg-gray-800 p-5 space-y-2">
        <NuxtLink class="font-bold text-xl underline" :to="{ name: 'services-serviceId', params: { serviceId: selected } }">{{ selected }}</NuxtLink>
        <p>{{ active.status || 'unknown' }} · Health: {{ active.health_status || 'unknown' }} · Startup: {{ readiness?.state || readiness?.status || 'not reported' }}</p>
        <p v-if="readiness?.reason" class="text-sm">{{ readiness.reason }}</p>
        <p v-if="active.health_reason">{{ active.health_reason }}</p>
        <p class="text-xs opacity-75">Connections and startup snapshot at {{ updated }} · Refresh after configuration changes.</p>
      </section>
      <ServiceGraph v-if="view === 'graph'" :key="selected + ':' + scope" :selected="selected" :columns="columns" :services="services" @select="selected = $event" />
      <div v-else class="grid gap-5 md:grid-cols-2">
        <section v-for="column in columns" :key="column.field" class="space-y-3 min-w-0">
          <h2 class="font-bold">{{ column.title }} ({{ column.edges.length }})</h2>
          <p v-if="!column.edges.length" class="opacity-70 text-sm">No connections in this scope.</p>
          <button v-for="edge in column.edges" :key="edge[column.field] + edge.strength" type="button"
            class="block w-full text-left rounded-xl bg-gray-800 p-4 border border-slate-500/30 enabled:hover:border-blue-400 break-words"
            :disabled="!canSelect(edge[column.field])" @click="selected = edge[column.field]">
            <strong>{{ edge.source }} → {{ edge.target }}</strong>
            <span class="block text-sm mt-2">{{ status(edge[column.field]) }} · {{ edge.classification === 'linkage' ? 'Optional link' : 'Required' }}</span>
            <span class="text-xs opacity-75">{{ edge.signals?.map(signal => signal.replaceAll('_', ' ')).join(' · ') }}</span>
          </button>
        </section>
      </div>
    </template>
    </template>
  </main>
</template>
