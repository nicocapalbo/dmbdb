<script setup>
import { computed, onMounted } from 'vue'
import { useCleanuparrNativeSignInPreferencesStore } from '~/stores/cleanuparrNativeSignInPreferences.js'
import { CLEANUPARR_NATIVE_SIGNIN_NOTICE_KIND as noticeKind } from '~/helper/cleanuparrNativeSignInPreferences.js'

const preferences = useCleanuparrNativeSignInPreferencesStore()
const hidden = computed(() => preferences.records.filter(record => preferences.isHidden(noticeKind, record.subject)))
const restore = async () => {
  await preferences.changeMany(hidden.value.map(record => ({ kind: noticeKind, subject: record.subject, action: 'restore' })))
}
const forget = async () => {
  if (!window.confirm('Remove saved sign-in card visibility choices? Cards may appear again. Native accounts, credentials and application data will not be changed.')) return
  await preferences.changeMany(preferences.records.map(record => ({ kind: noticeKind, subject: record.subject, action: 'forget' })))
}
onMounted(() => preferences.ensureLoaded({ force: true }))
</script>

<template>
  <section v-if="preferences.mode === 'server'" class="mt-3 rounded border border-slate-700 p-3" data-cleanuparr-signin-preferences>
    <h4 class="text-sm font-medium">Native Cleanuparr sign-in cards</h4>
    <p class="mt-1 text-xs text-slate-400">Visibility is saved for your DUMB account and each exact Cleanuparr instance, or the shared operator profile when authentication is disabled. Tools can always open a hidden helper without revealing credentials or restoring its card. These choices never change native accounts or saved bootstrap credentials.</p>
    <p v-if="preferences.ready" class="mt-1 text-xs text-slate-400">{{ hidden.length }} hidden sign-in card{{ hidden.length === 1 ? '' : 's' }}.</p>
    <p v-if="preferences.error" role="alert" class="mt-2 text-sm text-amber-200">{{ preferences.error }}</p>
    <div class="mt-2 flex flex-wrap gap-2">
      <button type="button" class="rounded border border-sky-500/50 px-3 py-1 text-sm disabled:opacity-50" :disabled="!preferences.ready || preferences.loading || preferences.saving || !hidden.length" @click="restore">Show sign-in cards again</button>
      <button type="button" class="rounded border border-slate-500 px-3 py-1 text-sm disabled:opacity-50" :disabled="preferences.loading || preferences.saving" @click="preferences.ensureLoaded({ force: true })">Refresh sign-in card choices</button>
      <button type="button" class="rounded border border-slate-500 px-3 py-1 text-sm disabled:opacity-50" :disabled="!preferences.ready || preferences.loading || preferences.saving || !preferences.records.length" @click="forget">Remove saved sign-in card choices</button>
    </div>
  </section>
</template>
