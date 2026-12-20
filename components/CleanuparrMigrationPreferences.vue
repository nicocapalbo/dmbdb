<script setup>
import { computed, onMounted } from 'vue'
import { useCleanuparrMigrationPreferencesStore } from '~/stores/cleanuparrMigrationPreferences.js'

const preferences = useCleanuparrMigrationPreferencesStore()
const hidden = computed(() => preferences.records.filter(record => preferences.isHidden('cleanuparr_migration', record.subject)))
const restore = async () => {
  await preferences.changeMany(hidden.value.map(record => ({ kind: 'cleanuparr_migration', subject: record.subject, action: 'restore' })))
}
const forget = async () => {
  if (!window.confirm('Remove saved migration invitation choices? Invitations may appear again. Migration records, prepared applications and recovery state will not be changed.')) return
  await preferences.changeMany(preferences.records.map(record => ({ kind: 'cleanuparr_migration', subject: record.subject, action: 'forget' })))
}
onMounted(() => preferences.ensureLoaded({ force: true }))
</script>

<template>
  <section v-if="preferences.mode === 'server'" class="mt-3 rounded border border-slate-700 p-3" data-cleanuparr-migration-preferences>
    <h4 class="text-sm font-medium">NeutArr to Cleanuparr migration invitations</h4>
    <p class="mt-1 text-xs text-slate-400">Hiding an invitation follows your signed-in account, or the shared operator profile when authentication is disabled. It never starts, cancels or rolls back a migration. Prepared work and recovery stay available on the service page.</p>
    <p v-if="preferences.ready" class="mt-1 text-xs text-slate-400">{{ hidden.length }} hidden or snoozed invitation{{ hidden.length === 1 ? '' : 's' }}.</p>
    <p v-if="preferences.error" role="alert" class="mt-2 text-sm text-amber-200">{{ preferences.error }}</p>
    <div class="mt-2 flex flex-wrap gap-2">
      <button type="button" class="rounded border border-sky-500/50 px-3 py-1 text-sm disabled:opacity-50" :disabled="!preferences.ready || preferences.loading || preferences.saving || !hidden.length" @click="restore">Show Cleanuparr migration invitations again</button>
      <button type="button" class="rounded border border-slate-500 px-3 py-1 text-sm disabled:opacity-50" :disabled="preferences.loading || preferences.saving" @click="preferences.ensureLoaded({ force: true })">Refresh migration invitation choices</button>
      <button type="button" class="rounded border border-slate-500 px-3 py-1 text-sm disabled:opacity-50" :disabled="!preferences.ready || preferences.loading || preferences.saving || !preferences.records.length" @click="forget">Remove saved migration invitation choices</button>
    </div>
  </section>
</template>
