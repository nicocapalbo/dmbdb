<script setup>
import { useElementSize } from '@vueuse/core'
import { useStatusStore } from '~/stores/status.js'
import { normalizeServiceHealthStatus } from '~/helper/serviceHealth.js'

const props = defineProps({ selected: String, columns: Array, services: Array })
defineEmits(['select'])
const feed = useStatusStore()
const viewport = ref(null)
const { width } = useElementSize(viewport)
const marker = 'arrow-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
const enabled = computed(() => new Set(props.services.map(service => service.process_name)))
const links = computed(() => props.columns.flatMap((column, lane) =>
  column.edges.map((edge, index) => ({
    name: edge[column.field], edge, lane, index,
    optional: edge.classification === 'linkage' || edge.strength === 'soft_linkage',
    offset: (index - (column.edges.length - 1) / 2) * 94,
  }))))
const other = computed(() => {
  const visible = new Set([props.selected, ...links.value.map(link => link.name)])
  return props.services.filter(item => !visible.has(item.process_name))
})
const size = computed(() => Math.max(1, ...props.columns.map(column => column.edges.length)))
const height = computed(() => 76 + size.value * 94)
const center = computed(() => height.value / 2 + 12)
const narrow = computed(() => width.value < 640)
const canvasWidth = computed(() => narrow.value ? 434 : 880)
const step = computed(() => narrow.value ? 154 : 316)
const first = computed(() => narrow.value ? 6 : 20)
const scale = ref(1)
const zoom = computed(() => Math.max(0.65, Math.min(1.15, width.value / canvasWidth.value)) * scale.value)
function resize(factor) {
  const el = viewport.value
  const old = zoom.value
  const x = (el.scrollLeft + el.clientWidth / 2) / old
  const y = (el.scrollTop + el.clientHeight / 2) / old
  scale.value = factor ? Math.min(2, Math.max(0.55, scale.value * factor)) : 1
  nextTick(() => {
    el.scrollLeft = (factor ? x : canvasWidth.value / 2) * zoom.value - el.clientWidth / 2
    el.scrollTop = (factor ? y : center.value) * zoom.value - el.clientHeight / 2
  })
}
watch(width, value => { if (value) resize(0) }, { flush: 'post' })
function path(link) {
  const start = first.value + link.lane * step.value + (narrow.value ? 114 : 208)
  const end = first.value + (link.lane + 1) * step.value - 5
  const bend = (end - start) / 2
  const y = center.value
  const from = link.lane ? y : y + link.offset
  const to = link.lane ? y + link.offset : y
  return 'M ' + start + ' ' + from + ' C ' + (start+bend) + ' ' + from + ', ' + (end-bend) + ' ' + to + ', ' + end + ' ' + to
}
function state(name) {
  if (!enabled.value.has(name)) return 'disabled'
  const item = feed.statusForService({ process_name: name })
  if (item.status !== 'running') return item.status || 'unknown'
  return normalizeServiceHealthStatus(item.health_status, item.healthy) || 'running'
}
let drag
function startDrag(event) {
  if (event.pointerType === 'touch' || event.button !== 0 || event.target.closest('button,a')) return
  const el = viewport.value
  drag = { x: el.scrollLeft + event.clientX, y: el.scrollTop + event.clientY }
  el.setPointerCapture(event.pointerId)
}
function pan(event) {
  if (!drag) return
  viewport.value.scrollTo(drag.x - event.clientX, drag.y - event.clientY)
}
</script>

<template>
  <section class="network" aria-label="Service connections">
    <header class="flex flex-wrap gap-4 items-center p-3 text-sm">
      <span><i class="key" /> Required</span>
      <span><i class="key optional" /> Optional</span>
      <div class="ml-auto flex gap-2 items-center">
        <button aria-label="Zoom out" @click="resize(0.8)">−</button>
        <button aria-label="Reset zoom and center" @click="resize(0)">{{ Math.round(zoom * 100) }}% · Reset</button>
        <button aria-label="Zoom in" @click="resize(1.25)">+</button>
      </div>
    </header>
    <div ref="viewport" class="viewport" tabindex="0" aria-label="Pan with arrow keys, touch or drag"
      @pointerdown="startDrag" @pointermove="pan" @lostpointercapture="drag = null" @pointerup="drag = null">
      <div class="mx-auto relative" :style="{ width: canvasWidth * zoom + 'px', height: height * zoom + 'px' }">
        <div class="canvas" :class="{ narrow }" :style="{ width: canvasWidth + 'px', height: height + 'px', transform: 'scale(' + zoom + ')' }">
          <svg :width="canvasWidth" :height="height" class="absolute inset-0" aria-hidden="true">
            <defs>
              <marker :id="marker" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                <path d="M0,0 L7,3.5 L0,7 Z" fill="currentColor" />
              </marker>
            </defs>
            <path v-for="link in links" :key="link.lane + ':' + link.index" :d="path(link)" fill="none"
              stroke="currentColor" stroke-width="2" :stroke-dasharray="link.optional ? '6 5' : null"
              :marker-end="'url(#' + marker + ')'" />
          </svg>
          <div v-for="(title,index) in ['Dependencies', 'Selected service', 'Dependents']" :key="title"
            class="caption" :style="{ left: first + step * index + 'px' }">{{ title }}</div>
          <NuxtLink class="node selected" :style="{ top: center - 34 + 'px' }" :to="{ name: 'services-serviceId', params: { serviceId: selected } }">
            <strong>{{ selected }}</strong><span :data-health="state(selected)">{{ state(selected) }} ↗</span>
          </NuxtLink>
          <button v-for="link in links" :key="link.lane + ':' + link.index" class="node"
            :disabled="!enabled.has(link.name)" :style="{ left: first + (link.lane ? 2 * step : 0) + 'px', top: center + link.offset - 34 + 'px' }"
            :title="link.edge.source + ' → ' + link.edge.target + ' · ' + (link.edge.signals || []).join(', ')"
            :aria-label="link.edge.source + ' → ' + link.edge.target + ', ' + state(link.name)"
            @click="$emit('select', link.name)">
            <strong>{{ link.name }}</strong><span :data-health="state(link.name)">{{ state(link.name) }}</span>
          </button>
        </div>
      </div>
    </div>
    <p class="px-4 py-3 text-sm opacity-80">{{ links.length ? 'Arrows point from a dependency to the service that uses it.' : 'No connections reported for this service in this scope.' }}</p>
    <div v-if="other.length" class="border-t border-slate-500/30 p-4">
      <h3 class="text-sm font-semibold mb-3">Other enabled services</h3>
      <div class="flex flex-wrap gap-2">
        <button v-for="item in other" :key="item.process_name" :data-health="state(item.process_name)"
          :title="state(item.process_name)" @click="$emit('select', item.process_name)">{{ item.process_name }}</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.network { background:var(--app-surface); border:1px solid var(--app-border); border-radius:14px; overflow:hidden; }
.viewport { background-color:var(--app-panel-deep); background-image:radial-gradient(var(--app-border) 1px,transparent 1px); background-size:18px 18px; overflow:auto; max-height:56vh; cursor:grab; user-select:none; }
.viewport:active { cursor:grabbing; }
.canvas { position:absolute; width:880px; transform-origin:top left; }
svg,.key { color:var(--app-accent-hover); }
.key { display:inline-block; width:26px; vertical-align:middle; border-top:2px solid; margin-right:5px; }
.optional { border-top-style:dashed; }
.caption { position:absolute; top:18px; width:208px; text-align:center; font-size:13px; letter-spacing:.08em; text-transform:uppercase; opacity:.8; }
button,.node { border:1px solid var(--app-border); border-radius:8px; padding:5px 11px; font-size:14px; }
.node { position:absolute; width:208px; height:68px; text-align:left; display:grid; align-content:center; gap:3px; padding:0 16px; background:var(--app-surface); border-radius:12px; }
.node strong { font-size:16px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.node span { text-transform:capitalize; font-size:13px; }
.narrow .node,.narrow .caption { width:114px; padding:0 5px; }
.narrow .caption { font-size:11px; text-transform:none; letter-spacing:0; }
.narrow .node.selected { left:160px; }
.node { grid-template-columns:minmax(0,1fr); }
.node.selected { left:336px; box-shadow:0 0 0 4px var(--app-accent-soft); }
.node.selected,button:enabled:hover,.node:focus-visible { border-color:var(--app-accent-hover); background:color-mix(in srgb, var(--app-accent) 14%, var(--app-surface)); }
[data-health]::before { content:''; display:inline-block; width:9px; height:9px; border-radius:50%; margin-right:7px; background:#94a3b8; }
[data-health=healthy]::before,[data-health=running]::before { background:#10b981; }
[data-health=unhealthy]::before { background:#f43f5e; }
[data-health=degraded]::before,[data-health=starting]::before { background:#f59e0b; }
</style>
