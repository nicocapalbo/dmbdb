<script setup>
import { useNoticePreferencesStore } from '~/stores/noticePreferences.js'
const preferences = useNoticePreferencesStore()
</script>
<template>
  <aside v-if="preferences.error" class="mx-auto mt-3 max-w-7xl rounded border border-amber-500/50 bg-amber-950 p-3 text-sm text-amber-100" role="alert" data-notice-preferences-error>
    <p>{{ preferences.error }}</p>
    <p class="mt-1 text-xs">Active migration, recovery and required setup information remains available. No browser-only preference has replaced an unconfirmed server save.</p>
    <NuxtLink v-if="preferences.errorCode === 'preferences_capacity'" to="/settings#notifications" class="mt-2 inline-block rounded border border-current px-3 py-1">Manage saved notice records</NuxtLink>
    <button v-else type="button" class="mt-2 rounded border border-current px-3 py-1 disabled:opacity-50" :disabled="preferences.loading || preferences.saving" @click="preferences.ensureLoaded({ force: true })">Retry notice sync</button>
  </aside>
</template>
