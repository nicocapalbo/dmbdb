<script setup>
import { useOnboardingStore } from '~/stores/onboarding.js'
import InstanceEditor from './InstanceEditor.vue'
const store = useOnboardingStore()
</script>

<template>
  <div class="mt-3 space-y-3">
    <p class="text-sm">One Kometa instance can manage several Plex libraries. Use separate instances for different schedules or rules. Each uses its own installation and disk space. Configure Plex in Service Config before the first run.</p>
    <label v-if="!store.instanceTarget && !store._Config?.kometa?.instances?.Default?.enabled" class="flex items-center gap-2">
      <input type="checkbox" v-model="store.includeKometaDefault"> Start Default with its existing schedule
    </label>
    <InstanceEditor label="Kometa" :rows="store.kometaRows" scheduled :allow-empty="store.includeKometaDefault"
      @add="store.addKometaRow()" @remove="store.kometaRows.splice($event, 1)" />
    <p v-if="store.kometaError" role="alert" class="text-sm text-[var(--app-warning)]">{{ store.kometaError }}</p>
  </div>
</template>
