<script setup>
import { onBeforeUnmount, onMounted } from 'vue'
import { useSetupChecklistVisibilityStore } from '~/stores/setupChecklistVisibility.js'
import { useSetupArrangementsStore } from '~/stores/setupArrangements.js'
const visibility = useSetupChecklistVisibilityStore()
const setup = useSetupArrangementsStore()
let stopListening
async function loadPreferences(force = false) {
  await visibility.load(setup.run, { force })
  if (visibility.mode === 'server' && !setup.run) await setup.refresh({ latest: true })
  if (setup.run) await visibility.load(setup.run)
}
onMounted(() => { void loadPreferences(); stopListening = visibility.listen() })
onBeforeUnmount(() => stopListening?.())
</script>

<template>
  <div class="space-y-3" data-setup-checklist-preferences>
    <p class="text-sm text-slate-300">Return to your saved app connections without starting onboarding again.</p>
    <div class="flex flex-wrap items-center gap-3">
      <NuxtLink to="/setup-connections?view=checklist" class="inline-block rounded bg-cyan-700 px-3 py-2 text-white" data-setup-checklist-open>Open setup checklist</NuxtLink>
      <button v-if="visibility.preference" type="button" class="rounded border border-slate-500 px-3 py-2 disabled:opacity-50" :disabled="visibility.saving" data-setup-checklist-restore @click="visibility.restore(visibility.mode === 'server' ? setup.run : undefined)">Show checklist on dashboard again</button>
    </div>
    <p v-if="!visibility.ready && !visibility.syncError" role="status" class="text-sm text-slate-300">Loading saved checklist preferences…</p>
    <p v-if="visibility.preference" class="text-sm text-slate-300">The saved checklist is hidden or snoozed on the dashboard and service pages {{ visibility.mode === 'server' ? `for ${visibility.scopeLabel}` : 'in this browser' }}. Active operations and recovery messages remain visible.</p>
    <p v-if="visibility.mode === 'browser'" class="text-sm text-slate-300">This backend does not synchronize checklist or walkthrough choices. They are saved only in this browser.</p>
    <p v-else-if="visibility.mode === 'server'" class="text-sm text-slate-300">DUMB saves checklist visibility and walkthrough position for {{ visibility.scopeLabel }}. Form inputs, credentials, confirmations and completion are not stored with these preferences.</p>
    <p v-if="visibility.error" role="alert" class="text-sm text-amber-200">{{ visibility.error }}</p>
    <p v-else-if="visibility.syncError" role="alert" class="text-sm text-amber-200">{{ visibility.syncError }}</p>
    <button v-if="visibility.syncError" type="button" class="text-sm text-cyan-200 underline disabled:opacity-50" :disabled="visibility.saving" @click="loadPreferences(true)">Retry checklist preferences</button>
  </div>
</template>
