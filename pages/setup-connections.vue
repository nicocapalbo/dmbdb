<script setup>
import { computed } from 'vue'
import SetupStatusPanel from '~/components/SetupStatusPanel.vue'
const route = useRoute()
const checklist = computed(() => route.query.view === 'checklist')
</script>

<template>
  <main class="dumb-page mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6 sm:py-9">
    <header class="dumb-page-head">
      <div class="dumb-page-head__copy">
        <h1 class="dumb-page-title">Connect your apps</h1>
        <p class="dumb-page-description">Your installation choices are saved. Finish accounts, app connections and library settings here; pause at any time and keep using DUMB.</p>
      </div>
      <div class="dumb-page-actions"><NuxtLink to="/" class="dumb-button"><span class="material-symbols-rounded" aria-hidden="true">arrow_back</span> Dashboard</NuxtLink></div>
    </header>
    <SetupStatusPanel always guided-entry :start-guided="!checklist" :checklist-initially="checklist" />
  </main>
</template>
