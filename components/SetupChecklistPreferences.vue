<script setup>
import { onBeforeUnmount, onMounted } from 'vue'
import { useSetupChecklistVisibilityStore } from '~/stores/setupChecklistVisibility.js'
const visibility = useSetupChecklistVisibilityStore()
let stopListening
onMounted(() => { visibility.load(); stopListening = visibility.listen() })
onBeforeUnmount(() => stopListening?.())
</script>

<template>
  <div class="space-y-3" data-setup-checklist-preferences>
    <p class="text-sm text-slate-300">Return to your saved app connections without starting onboarding again.</p>
    <div class="flex flex-wrap items-center gap-3">
      <NuxtLink to="/setup-connections?view=checklist" class="inline-block rounded bg-cyan-700 px-3 py-2 text-white" data-setup-checklist-open>Open setup checklist</NuxtLink>
      <button v-if="visibility.preference" type="button" class="rounded border border-slate-500 px-3 py-2" data-setup-checklist-restore @click="visibility.restore()">Show checklist on dashboard again</button>
    </div>
    <p v-if="visibility.preference" class="text-sm text-slate-300">The saved checklist is hidden on the dashboard and service pages in this browser. Active operations and recovery messages remain visible.</p>
    <p v-if="visibility.error" role="alert" class="text-sm text-amber-200">{{ visibility.error }}</p>
  </div>
</template>
