<script setup>
import { useOnboardingStore } from '~/stores/onboarding.js'
const store = useOnboardingStore()
</script>
<template>
  <section class="dumb-panel dumb-panel--quiet rounded-xl p-6 text-[var(--app-text)] space-y-3">
    <h2 class="text-2xl font-semibold">Startup request finished</h2>
    <p>This backend does not provide a persistent setup checklist. Review each application's required configuration and test its connections before using the complete workflow.</p>
    <p>Service startup alone does not verify provider credentials, media libraries, request routing or playback.</p>
    <p v-if="store.lastResponse?.results?.length">The backend returned {{ store.lastResponse.results.length }} startup result(s).</p>
    <a href="https://dumbarr.com/frontend/onboarding/" target="_blank" rel="noopener noreferrer" class="text-[var(--app-accent)] underline">Onboarding and service configuration guidance</a>
  </section>
</template>
