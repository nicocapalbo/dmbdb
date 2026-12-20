<script setup>
import { computed, onMounted, ref } from 'vue'
import StartupHistoryPreferences from '~/components/StartupHistoryPreferences.vue'
import CleanuparrMigrationPreferences from '~/components/CleanuparrMigrationPreferences.vue'
import CleanuparrNativeSignInPreferences from '~/components/CleanuparrNativeSignInPreferences.vue'
import { useNoticePreferencesStore } from '~/stores/noticePreferences.js'
const preferences = useNoticePreferencesStore()
const localError = ref('')
const groups = [
  { kind: 'project_update', label: 'DUMB release and update notices', keys: ['dumb.updateNotices.dismissed'] },
  { kind: 'infinidysk_invitation', label: 'InfiniDysk upgrade invitation', keys: ['dumb.infinidyskV2.upgradeInvitation.v1'] },
  { kind: 'infinidysk_major_completion', label: 'Completed InfiniDysk migration notices', completion: 'major' },
  { kind: 'infinidysk_postgres_completion', label: 'Completed database conversion notices', completion: 'postgres' },
  { kind: 'setup_checklist', label: 'Post-onboarding setup checklist', keys: ['dumb.setup.checklist.visibility.v1'] },
  { kind: 'setup_walkthrough', label: 'Guided walkthrough navigation', keys: ['dumb.setup.walkthrough.v1'], position: true },
]
const shared = computed(() => preferences.snapshot?.principal_scope === 'shared')
const hidden = kind => preferences.records.filter(record => record.kind === kind && preferences.isHidden(kind, record.subject))
const saved = kind => preferences.records.filter(record => record.kind === kind)
const restore = async group => {
  localError.value = ''
  if (preferences.mode === 'server') {
    const updates = hidden(group.kind).map(record => ({ kind: record.kind, subject: record.subject, action: 'restore' }))
    if (updates.length) await preferences.changeMany(updates)
    return
  }
  if (preferences.mode !== 'browser') return
  try {
    let keys = group.keys || []
    if (group.completion) {
      const key = 'dumb.infinidyskV2.completedNotices.v1'
      let value
      try { value = JSON.parse(window.localStorage.getItem(key) || '{}') } catch { value = {} }
      const next = { major: typeof value?.major === 'string' ? value.major : null, postgres: typeof value?.postgres === 'string' ? value.postgres : null }
      next[group.completion] = null
      window.localStorage.setItem(key, JSON.stringify(next))
      keys = [key]
    } else for (const key of keys) window.localStorage.removeItem(key)
    for (const key of keys) window.dispatchEvent(new StorageEvent('storage', { key }))
  } catch { localError.value = 'This browser could not restore the saved notice choice. Try again.' }
}
const forget = async group => {
  const count = saved(group.kind).length
  const message = group.position
    ? `Clear ${preferences.mode === 'browser' ? 'this browser\'s' : count + ' saved'} walkthrough navigation position${count === 1 ? '' : 's'}? This explicitly resets saved walkthrough location only, not setup tasks, consents or onboarding completion.`
    : `Remove ${count} saved presentation record${count === 1 ? '' : 's'} for ${group.label}? Notices may appear again. Migration/workflow history and recovery requirements will not be deleted or acknowledged.`
  if (!window.confirm(message)) return
  if (preferences.mode === 'server') {
    await preferences.changeMany(saved(group.kind).map(record => ({ kind: record.kind, subject: record.subject, action: 'forget' })))
  } else if (preferences.mode === 'browser') await restore(group)
}
onMounted(() => preferences.ensureLoaded())
</script>
<template>
  <section class="mb-6 rounded border border-slate-600 bg-slate-900/60 p-4" data-in-app-notices>
    <h3 class="text-lg font-semibold">In-app notices</h3>
    <p v-if="preferences.mode === 'server'" class="mt-2 text-sm text-slate-300">
      {{ shared ? 'Authentication is disabled: these notice choices use one shared operator profile on this DUMB installation.' : preferences.snapshot?.principal_scope === 'account' ? 'Notice choices are saved on this DUMB installation for your signed-in account and follow you across browsers.' : 'Server-backed notice support is available, but your preference scope has not yet been confirmed. Retry sync before saving a choice.' }}
    </p>
    <p v-else-if="preferences.mode === 'browser'" class="mt-2 text-sm text-amber-200">This backend does not support synced notice preferences. Choices are saved only in this browser.</p>
    <p v-else class="mt-2 text-sm text-slate-300">Checking saved notice preferences…</p>
    <p class="mt-2 text-xs text-slate-400">Show hidden or snoozed notices again without resetting onboarding, marking tasks complete, changing walkthrough position or clearing recovery requirements. Upgrade choices from older browser-only storage are not imported; dismiss a notice once to save the new synced choice.</p>
    <p v-if="preferences.error || localError" class="mt-3 text-sm text-amber-200" role="alert">{{ preferences.error || localError }}</p>
    <div class="mt-3 flex flex-wrap gap-2">
      <button type="button" class="rounded border border-slate-500 px-3 py-1 text-sm disabled:opacity-50" :disabled="preferences.loading || preferences.saving" @click="preferences.ensureLoaded({ force: true })">Refresh saved choices</button>
    </div>
    <ul v-if="preferences.ready" class="mt-3 space-y-2">
      <li v-for="group in groups" :key="group.kind" class="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-700 p-3">
        <div><p class="text-sm font-medium">{{ group.label }}</p><p v-if="preferences.mode === 'server'" class="text-xs text-slate-400">{{ group.position ? saved(group.kind).length + ' saved navigation position' + (saved(group.kind).length === 1 ? '' : 's') : hidden(group.kind).length + ' hidden or snoozed · ' + saved(group.kind).length + ' saved record' + (saved(group.kind).length === 1 ? '' : 's') }}</p></div>
        <div class="flex flex-wrap gap-2">
          <button v-if="!group.position" type="button" class="rounded border border-sky-500/50 px-3 py-1 text-sm disabled:opacity-50" :disabled="preferences.saving || preferences.loading || (preferences.mode === 'server' && !hidden(group.kind).length)" :aria-label="`Show ${group.label} again`" @click="restore(group)">{{ preferences.mode === 'browser' ? 'Show again in this browser' : 'Show again' }}</button>
          <button v-if="preferences.mode === 'server' || group.position" type="button" class="rounded border border-slate-500 px-3 py-1 text-sm disabled:opacity-50" :disabled="preferences.saving || preferences.loading || (preferences.mode === 'server' && !saved(group.kind).length)" :aria-label="`Clear saved ${group.label} records`" @click="forget(group)">{{ group.position ? 'Clear saved navigation' : 'Remove saved records' }}</button>
        </div>
      </li>
    </ul>
    <StartupHistoryPreferences />
    <CleanuparrMigrationPreferences />
    <CleanuparrNativeSignInPreferences />
    <p class="mt-3 text-xs text-slate-400">Guided walkthrough position also syncs on supporting backends. Open Settings → Onboarding to reopen the checklist or resume guidance. Active or uncertain recovery cannot be hidden by these preferences.</p>
  </section>
</template>
