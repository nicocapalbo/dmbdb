<script setup>
import { computed } from 'vue'

const props = defineProps({ mode: { type: String, default: '' }, installed: Boolean })
const context = computed(() => {
  if (props.installed) return 'Your existing InfiniDysk 2 runtime and mount choices are preserved. Onboarding does not change their generation.'
  if (props.mode === 'fresh') return 'A fresh installation can use InfiniDysk 2 directly. DUMB does not install or run InfiniDysk 1 first.'
  if (props.mode === 'migrate') return 'Existing v1 data requires the separate guarded migration. Selecting v2 does not automatically upgrade or replace your v1 installation.'
  return 'InfiniDysk 1 remains the default. A fresh installation can choose v2 directly without installing v1 first; existing v1 installations are not automatically upgraded.'
})
</script>

<template>
  <aside class="space-y-2 rounded border border-sky-500/40 bg-sky-950/20 p-3 text-sm" aria-label="InfiniDysk version information" data-testid="infinidysk-version-info">
    <p><strong>Stable InfiniDysk 2 releases are available, with different feature coverage from v1.</strong> Check the guide against the release you select; a selected prerelease is still a prerelease.</p>
    <p>{{ context }}</p>
    <p v-if="mode === 'migrate'" data-testid="infinidysk-importer-info">DUMB's v1 migration uses a pinned v2.0.0-beta.6 importer. Stable v2 releases being available does not change this migration runtime; review the prepared result and recovery plan.</p>
    <a href="https://dumbarr.com/dev/features/infinidysk-v2-migration/#choosing-1x-or-2x" target="_blank" rel="noopener noreferrer" class="inline-block underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">View feature differences<span class="sr-only"> (opens in a new tab)</span></a>
  </aside>
</template>
