<script setup>
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { startupReadiness } from '~/helper/startupStatus.js'
const props = defineProps({ status: { type: Object, default: null }, error: { type: String, default: '' }, loading: Boolean, canRecheck: Boolean, rechecking: Boolean, recheckQueued: Boolean, canDismiss: Boolean, historySyncPending: Boolean, preferenceLoading: Boolean, preferenceSaving: Boolean, preferenceError: { type: String, default: '' } })
defineEmits(['refresh', 'recheck', 'dismiss', 'sync-preferences'])
const now = ref(Date.now())
const view = computed(() => startupReadiness(props.status, now.value))
let clock
onMounted(() => { clock = setInterval(() => { now.value = Date.now() }, 1000) })
onBeforeUnmount(() => clearInterval(clock))
</script>
<template>
  <section class="startup-status-banner mx-auto mt-3 w-[calc(100%-1.5rem)] max-w-7xl rounded-lg border border-sky-700 bg-sky-950 px-4 py-3 text-sm text-sky-100"
    :class="{ 'startup-status-error': view.currentStartupError || !!error }" data-startup-status aria-live="polite">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="font-semibold">{{ historySyncPending ? 'Checking saved startup notice choice…' : status ? view.label : 'Startup readiness is unavailable' }}</h2>
      <span v-if="view.elapsed">{{ view.preparedMaintenance ? 'Maintenance boot elapsed' : status?.phase === 'recovery_required' ? 'Recovery boot elapsed' : 'Startup elapsed' }}: {{ view.elapsed }}</span>
    </div>
    <p v-if="error" role="alert" class="mt-1">{{ error }}</p>
    <p v-if="status && !historySyncPending" class="mt-1">{{ view.message }}</p>
    <p v-if="status && error" class="mt-1">Showing the last received startup result.</p>
    <ul v-if="!historySyncPending && view.pending.length" class="mt-2 space-y-1">
      <li v-for="service in view.pending" :key="service.name"><strong>{{ service.name }}</strong>: {{ service.reason }}</li>
    </ul>
    <details v-if="!historySyncPending && view.inactive.length" class="mt-2" data-startup-inactive><summary>Not currently required ({{ view.inactive.length }})</summary><ul class="mt-1 space-y-1"><li v-for="service in view.inactive" :key="service.name"><strong>{{ service.name }}</strong>: {{ service.reason }}</li></ul></details>
    <template v-if="!historySyncPending && view.failures.length">
      <p class="mt-2 font-semibold">{{ view.failureHeading }}</p>
      <ul class="space-y-1"><li v-for="service in view.failures" :key="service.name"><strong>{{ service.name }}</strong>: {{ service.reason }}</li></ul>
    </template>
    <p v-if="status && !status.terminal" class="mt-2 text-xs">Health alerts and automatic restarts remain paused until the controller finishes startup.</p>
    <p v-if="preferenceError" role="alert" class="mt-2">{{ preferenceError }}</p>
    <p v-if="recheckQueued" class="mt-2" role="status">Waiting for the current status refresh; your readiness check is queued.</p>
    <p v-else-if="rechecking || status?.recheck?.state === 'running'" class="mt-2" role="status">Checking current service readiness… No services are started or restarted.</p>
    <p v-else-if="status?.recheck?.state === 'complete'" class="mt-2 text-xs" role="status">Readiness check complete. Container health updates on its next scheduled health check.</p>
    <p v-else-if="status?.recheck?.state === 'error'" class="mt-2" role="alert">The readiness check could not be completed. Review DUMB logs, then retry.</p>
    <div class="mt-2 flex flex-wrap gap-2">
      <button v-if="canRecheck" type="button" class="rounded border border-current px-3 py-1 disabled:opacity-50" :disabled="rechecking || status?.recheck?.state === 'running'" @click="$emit('recheck')">Recheck readiness</button>
      <button v-if="canDismiss" type="button" class="rounded border border-current px-3 py-1 disabled:opacity-50" :disabled="loading || rechecking || preferenceLoading || preferenceSaving || !!preferenceError || status?.recheck?.state === 'running'" @click="$emit('dismiss')">{{ preferenceSaving ? 'Saving…' : 'Dismiss recovered notice' }}</button>
      <button v-if="preferenceError" type="button" class="rounded border border-current px-3 py-1 disabled:opacity-50" :disabled="preferenceSaving || preferenceLoading" @click="$emit('sync-preferences')">Retry startup history sync</button>
    </div>
    <button v-if="error" type="button" class="mt-2 rounded border border-current px-3 py-1 disabled:opacity-50" :disabled="loading" @click="$emit('refresh')">Retry startup status</button>
  </section>
</template>
<style scoped>
.startup-status-error { background-color: #4c0519; border-color: #be123c; color: #ffe4e6; }
html:not(.dark) .startup-status-banner { background-color: #eff6ff; border-color: #1d4ed8; color: #172554; }
html:not(.dark) .startup-status-error { background-color: #fff1f2; border-color: #be123c; color: #4c0519; }
</style>
