<script setup>
import { useStatusStore } from '~/stores/status.js'
import { feedLabel, summarizeServices } from '~/helper/stackStatus.js'

const props = defineProps({ services: Array, expanded: Boolean, showMap: Boolean })
defineEmits(['update:expanded'])
const feed = useStatusStore()
const totals = computed(() => summarizeServices(props.services.map(item => feed.statusForService(item))))
const dots = { running: 'bg-emerald-400', stopped: 'bg-slate-400', degraded: 'bg-amber-400', unhealthy: 'bg-rose-400', unknown: 'bg-blue-400' }
</script>

<template>
  <section aria-label="Stack health" class="rounded-xl bg-gray-800 border border-slate-500/30 px-4 py-3">
    <div class="flex flex-wrap items-center gap-3 text-sm">
      <h2 class="font-bold">Stack health</h2>
      <span data-feed class="opacity-80">{{ feedLabel(feed) }}</span>
      <div class="ml-auto flex items-center gap-4">
        <NuxtLink v-if="showMap" to="/process-map" class="underline underline-offset-4">Service map</NuxtLink>
        <button type="button" class="flex gap-1 items-center" :aria-pressed="expanded" @click="$emit('update:expanded', !expanded)">
          <span class="material-symbols-rounded !text-lg" aria-hidden="true">{{ expanded ? 'view_list' : 'view_agenda' }}</span>
          {{ expanded ? 'Compact cards' : 'Expand cards' }}
        </button>
      </div>
    </div>
    <dl class="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-3">
      <div v-for="(count, label) in totals" :key="label" class="flex gap-2 items-center">
        <dt class="text-sm capitalize flex items-center gap-2"><span :class="dots[label]" class="rounded-full w-2 h-2"/>{{ label }}</dt>
        <dd class="font-bold text-xl tabular-nums">{{ count }}</dd>
      </div>
    </dl>
    <p v-if="totals.degraded || totals.unhealthy" class="opacity-75 text-xs mt-2">Degraded and unhealthy services are included in Running.</p>
  </section>
</template>
