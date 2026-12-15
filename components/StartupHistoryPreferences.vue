<script setup>
import { onMounted } from 'vue'
import { useStartupHistoryPreferencesStore } from '~/stores/startupHistoryPreferences.js'
const preferences = useStartupHistoryPreferencesStore()
const restore = async () => {
  const record = preferences.records[0]
  if (record) await preferences.change('startup_history', record.subject, 'restore')
}
onMounted(() => preferences.ensureLoaded())
</script>
<template>
  <section v-if="preferences.mode === 'server'" class="mt-3 rounded border border-slate-700 p-3" data-startup-history-preferences>
    <h4 class="text-sm font-medium">Recovered startup history</h4>
    <p class="mt-1 text-xs text-slate-400">Dismissal follows your account across browsers (or the shared operator profile when authentication is disabled). It never clears failure history, hides active problems or changes container health.</p>
    <p v-if="preferences.error" role="alert" class="mt-2 text-sm text-amber-200">{{ preferences.error }}</p>
    <div class="mt-2 flex flex-wrap gap-2">
      <button type="button" class="rounded border border-sky-500/50 px-3 py-1 text-sm disabled:opacity-50" :disabled="!preferences.ready || preferences.loading || preferences.saving || !preferences.records.some(record => record.dismissed)" @click="restore">Show recovered startup history again</button>
      <button v-if="preferences.error" type="button" class="rounded border border-current px-3 py-1 text-sm disabled:opacity-50" :disabled="preferences.loading || preferences.saving" @click="preferences.ensureLoaded({ force: true })">Retry startup history sync</button>
    </div>
  </section>
</template>
