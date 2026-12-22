<script setup>
import { ref, watch, computed, onMounted } from 'vue'
import { useOnboardingStore } from '~/stores/onboarding.js'
import useService from '~/services/useService.js'
import { cliNativeProviderSetupSupported } from '~/helper/cliDebrid.js'
import { serviceDisplayName } from '~/helper/cliDebridIdentity.js'

const store = useOnboardingStore()

// Determine which debrid-capable core service we're on.
// Step 2 is preflight now, so the first Debrid step is step 3 => index 0.
const index = computed(() => store.currentWizardStep?.providerIndex ?? 0)
const coreEntry = computed(() => store.debridCoreServices[index.value] || {})
const coreKey = computed(() => coreEntry.value.name)

const coreService = ref({ name: '', key: '', debrid_providers: [] })
const providers = ref([])
const selectedProvider = ref(coreEntry.value.debrid_service || '')
const apiKey = ref(coreEntry.value.debrid_key || '')
const providerConfiguration = ref('')
const nativeSetupSupported = computed(() => cliNativeProviderSetupSupported(coreService.value))
const usingShortcut = computed(() => !nativeSetupSupported.value || providerConfiguration.value === 'shortcut')

function chooseProviderConfiguration() {
    coreEntry.value._providerConfiguration = providerConfiguration.value
}

async function loadProviders() {
    const { processService } = useService()
    const { core_services } = await processService.getCoreServices()
    const svc = core_services.find(s => s.key === coreKey.value)
    if (svc) {
        coreService.value = svc
        providers.value = svc.debrid_providers || []
        // Keep the capability used by navigation and submission aligned with
        // this fresh response without replacing source choices or credentials.
        store._coreMeta = store._coreMeta.map(meta => meta.key === svc.key
            ? { ...meta, debrid_provider_optional: svc.debrid_provider_optional === true }
            : meta)
    } else {
        coreService.value = { name: '', key: '', debrid_providers: [] }
        providers.value = []
    }

    if (!providers.value.length) {
        store.next()
        return
    }

    const entry = coreEntry.value
    selectedProvider.value = entry?.debrid_service || ''
    apiKey.value = entry?.debrid_key || ''
    providerConfiguration.value = nativeSetupSupported.value
        ? entry?._providerConfiguration || (entry?.debrid_service || entry?.debrid_key ? 'shortcut' : '')
        : 'shortcut'
}

// Fetch metadata for this core service and skip when no providers
onMounted(loadProviders)
watch(coreKey, async () => {
    await loadProviders()
})

// Sync back to the onboarding store
watch([selectedProvider, apiKey], () => {
    // Keep writes aligned with the same debrid-scoped entry used by the Next-button validation.
    const entry = coreEntry.value
    if (entry) {
        entry.debrid_service = selectedProvider.value
        entry.debrid_key = apiKey.value
    }
})
</script>

<template>
    <section class="space-y-6">
        <h2 class="text-lg font-semibold">
            {{ nativeSetupSupported ? 'Configure Clyde providers' : 'Configure ' + serviceDisplayName(coreService.name) + ' Debrid Service' }}
        </h2>
        <div v-if="nativeSetupSupported" class="dumb-panel dumb-panel--quiet space-y-3 rounded-md border border-[var(--app-accent)] p-4">
            <p>Configure the providers and Usenet options supported by your selected Clyde version in its own interface. The RealDebrid shortcut here is optional and is intended for Zurg-based setups.</p>
            <label class="flex items-center gap-2">
                <input v-model="providerConfiguration" type="radio" value="native" @change="chooseProviderConfiguration" class="accent-[var(--app-accent)]" />
                <span>Configure providers in Clyde</span>
            </label>
            <label class="flex items-center gap-2">
                <input v-model="providerConfiguration" type="radio" value="shortcut" @change="chooseProviderConfiguration" class="accent-[var(--app-accent)]" />
                <span>Use the optional RealDebrid shortcut for Zurg</span>
            </label>
            <p v-if="providerConfiguration === 'native'" class="text-sm">Finish provider setup in Clyde after it starts. Existing shortcut credentials are retained.</p>
        </div>
        <p v-if="usingShortcut" class="text-[var(--app-text)]">
            Select which debrid provider to use and enter your API key.
        </p>
        <div v-if="usingShortcut" class="dumb-panel dumb-panel--quiet rounded-md border border-[var(--app-warning)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-warning)]">
            API keys are sensitive. Keep them private and never share them publicly.
        </div>

        <div v-if="usingShortcut && providers.length">
            <label v-for="p in providers" :key="p" class="flex items-center space-x-2 mb-2" :title="`Use ${p} with ${coreService.name}`">
                <input type="radio" :value="p" v-model="selectedProvider" class="accent-[var(--app-accent)]" />
                <span>{{ p }}</span>
            </label>
        </div>
        <div v-else-if="usingShortcut" class="text-[var(--app-text-faint)]">
            No compatible debrid providers available.
        </div>

        <div v-if="usingShortcut && selectedProvider">
            <label class="block mb-1">API Key for {{ selectedProvider }}:</label>
            <input v-model="apiKey" type="password" placeholder="Enter API key" title="API key for the selected debrid provider."
                class="dumb-control w-full px-3 py-2 border border-[var(--app-border)] rounded text-[var(--app-text)]" />
        </div>
    </section>
</template>
