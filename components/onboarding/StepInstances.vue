<script setup>
import { computed } from 'vue'
import { useOnboardingStore } from '~/stores/onboarding.js'
import InstanceEditor from './InstanceEditor.vue'
import KometaSelection from './KometaSelection.vue'

const store = useOnboardingStore()
const key = store.instanceTarget
const label = computed(() => key === 'kometa' ? 'Kometa' : store._coreMeta.find(s => s.key === key)?.name || key)
const existing = computed(() => Object.keys(store._Config?.[key]?.instances || {}))
</script>

<template>
  <section class="space-y-3">
    <h2 class="text-xl font-semibold">{{ label }}</h2>
    <p v-if="existing.length" class="break-words text-sm">Existing instances: {{ existing.join(', ') }}</p>
    <p v-if="store.preflightRunning" role="status">Checking service support…</p>
    <KometaSelection v-else-if="key === 'kometa' && store._capabilities?.kometa_onboarding_instances" />
    <InstanceEditor v-else-if="key !== 'kometa'" :label="label" :rows="store.coreServices"
      @add="store.coreServices.push({ name: key, instance_name: '' })" @remove="store.coreServices.splice($event, 1)" />
    <p v-if="store.targetError" role="alert" class="text-sm text-[var(--app-warning)]">{{ store.targetError }}</p>
  </section>
</template>
