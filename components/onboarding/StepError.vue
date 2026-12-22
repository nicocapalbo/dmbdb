<script setup lang="ts">
import { useOnboardingStore } from '~/stores/onboarding'
const store = useOnboardingStore()
</script>

<template>
    <section role="alert" class="dumb-panel dumb-panel--quiet rounded-xl p-6">
        <div class="space-y-6 text-center">
            <!-- Error Header -->
            <h2 class="text-2xl font-bold text-[var(--app-danger)]">
                Something went wrong
            </h2>

            <!-- Response Dump -->
            <pre
                class="bg-[var(--app-bg-soft)] text-[var(--app-text)] rounded-xl p-4 text-sm overflow-x-auto border border-[var(--app-border)] whitespace-pre-wrap">
{{ store.lastResponse }}
      </pre>

            <!-- Guidance Text -->
            <p class="text-[var(--app-text-muted)]">
                Go back and verify your settings, then try again.
            </p>
        </div>
    </section>
</template>
