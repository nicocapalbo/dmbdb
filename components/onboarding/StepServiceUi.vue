<script setup>
import { computed, onMounted } from 'vue'
import { useOnboardingStore } from '~/stores/onboarding.js'

const store = useOnboardingStore()

const uiEmbedSupported = computed(() => store.serviceUiSupported)
const uiEmbedEnabled = computed(() => store.serviceUiEnabled)
const uiEmbedLoading = computed(() => store.serviceUiLoading)
const uiEmbedError = computed(() => store.serviceUiError)
const uiEmbedServices = computed(() => store.serviceUiServices)

const toggleServiceUi = async (event) => {
  const nextValue = !!event?.target?.checked
  await store.setServiceUiEnabled(nextValue)
}

onMounted(() => {
  if (store.serviceUiSupported === null) {
    store.loadServiceUiStatus()
  }
})
</script>

<template>
  <section>
    <div class="space-y-6">
      <h2 class="text-2xl font-semibold text-[var(--app-text)]">Embedded Service iFrames</h2>

      <p class="text-[var(--app-text-muted)]">
        Embed supported service web UIs directly inside the app. This keeps navigation in one place and routes
        requests through the built-in proxy for a smoother experience.
      </p>

      <div class="dumb-panel dumb-panel--quiet p-3 rounded-md bg-[var(--app-bg-soft)] border border-[var(--app-border)] text-sm text-[var(--app-text)]">
        <p>When enabled, a UI tab appears for supported services so you can manage them without leaving the app.</p>
        <p class="mt-2">You can change this later in Settings.</p>
      </div>
      <div class="dumb-panel dumb-panel--quiet p-3 rounded-md bg-[var(--app-bg-soft)] border border-[var(--app-accent)] text-sm text-[var(--app-accent)]">
        Embedded UIs reduce the need to expose individual service ports. If you prefer direct access,
        make sure ports are mapped in your compose file.
      </div>

      <label class="flex items-center gap-3 text-sm text-[var(--app-text)]" title="Embed supported service UIs inside the app to avoid exposing ports.">
        <input
          type="checkbox"
          class="accent-emerald-400 h-4 w-4"
          :checked="uiEmbedEnabled"
          :disabled="uiEmbedLoading || !uiEmbedSupported"
          @change="toggleServiceUi"
        />
        <span>Enable embedded service iframes</span>
      </label>

      <p v-if="uiEmbedLoading" role="status" class="text-xs text-[var(--app-text-faint)]">Updating embedded UI settings...</p>
      <p v-else-if="uiEmbedError" role="alert" class="text-xs text-[var(--app-warning)]">{{ uiEmbedError }}</p>
      <p v-else-if="uiEmbedSupported" class="text-xs text-[var(--app-text-faint)]">
        Detected UI services: {{ uiEmbedServices.length }}
      </p>
      <p v-else class="text-xs text-[var(--app-warning)]">Embedded UI support is not available on this backend.</p>
    </div>
  </section>
</template>
