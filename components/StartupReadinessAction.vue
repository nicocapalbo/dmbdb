<script setup>
import { computed, inject } from 'vue'
import { STARTUP_READINESS_ACTIONS } from '~/helper/startupStatus.js'

const actions = inject(STARTUP_READINESS_ACTIONS, null)
const available = computed(() => actions?.available?.value === true)
const busy = computed(() => actions?.busy?.value === true)
const queued = computed(() => actions?.queued?.value === true)
const disabled = computed(() => actions?.disabled?.value !== false)
const recheck = () => {
  if (available.value && !disabled.value && typeof actions?.request === 'function') return actions.request()
}
</script>

<template>
  <button
    v-if="available"
    type="button"
    data-startup-recheck
    class="button-small border border-slate-50/20 hover:apply !py-2 !px-3 !gap-1 disabled:opacity-50"
    :title="queued ? 'Waiting for the current status refresh before rechecking readiness.' : 'Check current service readiness without starting or restarting services.'"
    :disabled="disabled"
    @click="recheck"
  >
    <span aria-hidden="true" class="material-symbols-rounded !text-[18px]" :class="busy ? 'animate-spin' : ''">{{ busy ? 'sync' : 'fact_check' }}</span>
    <span>{{ queued ? 'Readiness check queued…' : busy ? 'Checking readiness…' : 'Recheck readiness' }}</span>
  </button>
</template>
