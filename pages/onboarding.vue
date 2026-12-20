<script setup>
import { storeToRefs } from 'pinia'
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { useSetupArrangementsStore } from '~/stores/setupArrangements.js'
import SetupStatusPanel from '~/components/SetupStatusPanel.vue'
import { useOnboardingStore } from '~/stores/onboarding.js'
import { installationBackupSupported } from '~/helper/installationBackups.js'
import {
  isValidAioStreamsAdminCredentials,
  isValidAioStreamsBaseUrl,
} from '~/helper/aiostreams.js'

const store = useOnboardingStore()
const setup = useSetupArrangementsStore()
const { step, coreServices, submitting } = storeToRefs(store)
// current service key for conditional disabling
const currentServiceKey = computed(() => store.currentServiceKey)
const supportsOptionalOnly = computed(() => store._capabilities?.optional_only_onboarding === true)

// skip onboarding function
async function skipOnboarding() {
  await store.skip()
  await navigateTo('/')
}

// riven_frontend origin
const currentMergedOptions = computed(() => {
  const key = currentServiceKey.value
  const defaults = store.currentServiceOptions.options || {}
  const edits = store._userServiceOptions[key] || {}
  return { ...defaults, ...edits }
})

const rivenFrontendOrigin = computed(() => {
  return currentServiceKey.value === 'riven_frontend' ? Boolean(currentMergedOptions.value.origin) : true
})

const cloudflaredTunnelTokenEntered = computed(() => {
  return currentServiceKey.value === 'cloudflared'
    ? Boolean(String(currentMergedOptions.value.tunnel_token || currentMergedOptions.value.TUNNEL_TOKEN || '').trim())
    : true
})

const aioStreamsBaseUrlValid = computed(() => (
  currentServiceKey.value === 'aiostreams'
    ? isValidAioStreamsBaseUrl(currentMergedOptions.value.base_url)
    : true
))

const aioStreamsAdminCredentialsValid = computed(() => (
  currentServiceKey.value === 'aiostreams'
    ? isValidAioStreamsAdminCredentials(
        currentMergedOptions.value.auth_username,
        currentMergedOptions.value.auth_password,
      )
    : true
))


const Step1CoreService = defineAsyncComponent(() => import('~/components/onboarding/Step1CoreService.vue'))
const StepPreflight = defineAsyncComponent(() => import('~/components/onboarding/StepPreflight.vue'))
const Step2Debrid = defineAsyncComponent(() => import('~/components/onboarding/Step2Debrid.vue'))
const Step3Optional = defineAsyncComponent(() => import('~/components/onboarding/Step3Optional.vue'))
const Step4ServiceOptions = defineAsyncComponent(() => import('~/components/onboarding/Step4ServiceOptions.vue'))
const StepServiceUi = defineAsyncComponent(() => import('~/components/onboarding/StepServiceUi.vue'))
const Step5Review = defineAsyncComponent(() => import('~/components/onboarding/Step5Review.vue'))
const StepLogs = defineAsyncComponent(() => import('~/components/onboarding/StepLogs.vue'))
const StepSuccess = defineAsyncComponent(() => import('~/components/onboarding/StepSuccess.vue'))
const StepError = defineAsyncComponent(() => import('~/components/onboarding/StepError.vue'))

onMounted(async () => {
  await store.runPreflightChecks()
})

const StepArrangement = defineAsyncComponent(() => import('~/components/onboarding/StepArrangement.vue'))
const components = {
  services: Step1CoreService, preflight: StepPreflight, provider: Step2Debrid,
  companions: Step3Optional, options: Step4ServiceOptions, serviceUi: StepServiceUi,
  arrangement: StepArrangement, review: Step5Review, progress: StepLogs,
  result: StepSuccess, error: StepError,
}
const Current = computed(() => components[store.currentWizardStep.component])
const stepTitle = ref(null)
watch(() => store.currentWizardStep.id, () => {
  stepTitle.value?.focus({ preventScroll: true })
  stepTitle.value?.scrollIntoView({ block: 'start' })
}, { flush: 'post' })
const isReview = computed(() => store.currentWizardStep.id === 'review')
const isProgress = computed(() => store.currentWizardStep.id === 'progress')
const isTerminal = computed(() => ['result', 'error'].includes(store.currentWizardStep.id))
const nextLabel = computed(() => store.currentWizardStep.id !== 'arrangement' ? 'Next' : store.wizardSteps[step.value]?.id === 'review' ? 'Review setup' : 'Continue setup')
const debridEntry = computed(() => store.debridCoreServices[store.currentWizardStep.providerIndex])
const nextBlocked = computed(() => (
  (!supportsOptionalOnly.value && step.value === 1 && coreServices.value.length === 0)
  || (store.currentWizardStep.id === 'preflight' && store.preflightHasBlockingIssues)
  || (store.currentWizardStep.component === 'provider' && !store.providerStepReady(debridEntry.value))
  || (store.currentWizardStep.id === 'arrangement' && !store.arrangementGuideReady)
  || store._instanceNameBlocked
  || !rivenFrontendOrigin.value || !cloudflaredTunnelTokenEntered.value
  || !aioStreamsBaseUrlValid.value || !aioStreamsAdminCredentialsValid.value
))
const startBlocked = computed(() => submitting.value
  || (!coreServices.value.length && !store.optionalServices.length)
  || (!supportsOptionalOnly.value && !coreServices.value.length)
  || (store._capabilities?.setup_arrangements === true && (
    setup.loading || !setup.plan || setup.planSignature !== JSON.stringify(store.setupPayload)
    || (setup.plan.checks || []).some(check => check.critical && check.ok === false)
  )))
const leaving = ref(false)
async function leaveSetup(destination = '/') {
  if (leaving.value) return
  leaving.value = true
  store.navigationError = ''
  try {
    await store.leaveSetup()
    await navigateTo(destination)
  } catch {
    store.navigationError = 'Could not save the onboarding navigation preference. Your setup checklist remains saved; try again.'
  } finally { leaving.value = false }
}

</script>

<template>
    <main class="wizard max-w-4xl mx-auto px-3 py-5 sm:px-6 sm:py-9">
        <header class="flex flex-wrap items-center justify-between gap-3 mb-6">
            <h1 class="flex items-center gap-3 font-semibold tracking-tight text-2xl sm:text-3xl">
                <img src="/images/dumb-logo.png" alt="" class="size-10 rounded-full" />
                Onboarding Wizard
            </h1>
            <NuxtLink v-if="installationBackupSupported(store._capabilities) && !isProgress && !submitting" to="/settings#backups" target="_blank" rel="noopener noreferrer" class="text-sm underline underline-offset-4" data-testid="installation-onboarding-restore">Restore an existing installation in a new tab</NuxtLink>
        </header>

        <p ref="stepTitle" tabindex="-1" class="step-title" aria-live="polite">
            <span>Step {{ step }} of {{ store.wizardSteps.length }}</span>
            {{ store.currentWizardStep.label }}
        </p>
        <ol class="step-track" aria-label="Setup progress">
            <li v-for="(entry, i) in store.wizardSteps" :key="entry.id" :title="entry.label"
                :aria-label="entry.label" :aria-current="i === step - 1 ? 'step' : undefined"
                :class="{ complete: i < step - 1 }" />
        </ol>

        <div class="wizard-panel">
        <Suspense>
          <template #default>
            <div>
              <SetupStatusPanel v-if="isProgress && store._capabilities?.setup_arrangements === true" always guided-entry walkthrough-handoff @walkthrough="view => leaveSetup(view === 'checklist' ? '/setup-connections?view=checklist' : '/setup-connections')" />
              <details v-if="isProgress && store._capabilities?.setup_arrangements === true" class="mt-5 rounded border border-gray-600 p-4 text-gray-200"><summary class="cursor-pointer">Installation logs</summary><component :is="Current" :key="store.currentWizardStep.id" class="mt-4" /></details>
              <component v-else :is="Current" :key="store.currentWizardStep.id" @next="store.next()" />
            </div>
          </template>
          <template #fallback><p role="status">Loading step…</p></template>
        </Suspense>


        <p v-if="store.navigationError" role="alert" class="mt-4 text-amber-200">{{ store.navigationError }}</p>
        </div>
        <footer class="wizard-actions flex flex-wrap justify-between gap-3">
            <button v-if="step === 1" @click="skipOnboarding" class="px-4 py-2 bg-gray-600 text-white rounded">Skip Onboarding</button>
            <button v-else-if="!isProgress && !isTerminal" @click="store.back()" :disabled="submitting" class="px-4 py-2 bg-gray-700 text-white rounded">Back</button>
            <button v-if="!isReview && !isProgress && !isTerminal" @click="store.next()" :disabled="nextBlocked" class="px-4 py-2 bg-indigo-600 text-white rounded disabled:opacity-50">{{ nextLabel }}</button>
            <button v-if="isReview" @click="store.submit()" :disabled="startBlocked" class="px-4 py-2 bg-green-700 text-white rounded disabled:opacity-50">{{ submitting ? 'Starting…' : 'Start services' }}</button>
            <template v-if="isProgress || isTerminal">
              <button v-if="isTerminal && store.currentWizardStep.id === 'error'" @click="store.step = store.reviewStep" class="px-4 py-2 bg-gray-700 text-white rounded">Review configuration</button>
              <button @click="leaveSetup()" :disabled="leaving" class="px-4 py-2 bg-indigo-700 text-white rounded">Continue to dashboard</button>
            </template>
        </footer>
    </main>
</template>

<style scoped>
.wizard {
  --signal: var(--dashboard-signal, var(--app-accent-hover));
  --ink: color-mix(in srgb, var(--signal) 55%, var(--app-text));
  --line: var(--app-border-soft);
  color: var(--app-text);
  font-family: "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
  overflow-wrap: anywhere;
}
.step-title {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: .25rem .8rem;
  scroll-margin-top: 6rem;
  font-size: 1.125rem;
  font-weight: 600;
}
.step-title span {
  color: var(--ink);
  font-size: .875rem;
  font-variant-numeric: tabular-nums;
}
.step-track {
  display: flex;
  gap: .25rem;
  margin: .75rem 0 1.5rem;
}
.step-track li {
  flex: 1;
  height: .3rem;
  border-radius: .25rem;
  background: var(--line);
}
.step-track .complete { background: color-mix(in srgb, var(--signal) 55%, var(--line)); }
.step-track [aria-current] { background: var(--signal); flex-grow: 2; }
.wizard-panel {
  background: var(--app-surface);
  border: 1px solid var(--line);
  border-radius: 1rem;
  padding: clamp(.875rem, 3vw, 2rem);
}
.wizard-actions {
  padding: 1rem 0;
  background: var(--app-bg);
}
.wizard-actions button {
  min-height: 2.75rem;
  padding-inline: 1rem;
  font-size: .9rem;
  font-weight: 600;
  border: 1px solid var(--line);
  border-radius: .65rem;
  background: var(--app-surface) !important;
  color: var(--app-text) !important;
}
.wizard-actions button:last-child, .wizard :deep(button.bg-indigo-600) {
  background: var(--ink) !important;
  color: var(--app-bg) !important;
  border-color: transparent;
}
.wizard-actions button:last-child:disabled {
  background: var(--app-surface-muted) !important;
  color: var(--app-text-muted) !important;
  opacity: 1;
}
.wizard-actions button:last-child { margin-left: auto; }
.wizard :deep(button:disabled) { cursor: not-allowed; }
.wizard :deep(button:enabled:hover) { box-shadow: 0 0 0 2px var(--signal); }
.wizard :deep(:focus-visible) {
  outline: 2px solid var(--ink);
  outline-offset: 3px;
}
.wizard :deep(input), .wizard :deep(select), .wizard :deep(textarea) {
  min-width: 0;
  max-width: 100%;
  accent-color: var(--signal);
  color: var(--app-text);
}
.wizard :deep(input:is([type=checkbox],[type=radio])) {
  flex-shrink: 0;
  width: 1.05rem;
  height: 1.05rem;
}
.wizard :deep([data-service-category]) { border-color: var(--line); }
.wizard :deep([data-service-category][open]) { border-color: var(--signal); }
.wizard :deep([data-service-category] > summary:hover) { background: var(--app-accent-soft); }
.wizard :deep(.guided-options label.bg-gray-700) {
  cursor: pointer;
  min-height: 2.75rem;
  background: var(--app-bg) !important;
  border: 1px solid var(--line);
  border-radius: .625rem;
}
.wizard :deep(.guided-options label.bg-gray-700:has(:checked)) {
  background: color-mix(in srgb, var(--signal) 12%, var(--app-surface)) !important;
  border-color: var(--signal);
  color: var(--app-text);
}
.wizard :deep(label:has(:disabled)) { cursor: not-allowed; }
.wizard :deep(.text-gray-700) { color: var(--app-text-muted); }
.wizard :deep(.text-red-500) { color: color-mix(in srgb, var(--app-danger) 55%, var(--app-text)); }
/* Keep the status text readable on pale surfaces and translucent badges. */
:global([data-appearance-mode=light] .wizard :is(
  .text-blue-100, .text-blue-200, .text-sky-100, .text-indigo-100, .text-indigo-200,
  .text-indigo-300, .text-yellow-200, .text-yellow-400, .text-amber-100, .text-amber-200,
  .text-amber-300, .text-yellow-100, .text-rose-100, .text-emerald-100, .text-green-300,
  .text-green-400, .text-red-300, .text-red-400
)) {
  color: var(--app-text);
}
:global([data-appearance-mode=light] .wizard [data-service-category] > summary .rounded) {
  background-color: var(--app-surface-muted);
}
@media (min-height: 36rem) {
  .wizard-actions { position: sticky; bottom: 0; z-index: 1; }
  .wizard-panel :deep(:focus) { scroll-margin-block-end: 6rem; }
}
@media (prefers-reduced-motion: no-preference) {
  .step-track li { transition: background-color 200ms ease, flex-grow 200ms ease; }
  .wizard :deep(.guided-options label) { transition: border-color 140ms ease, background-color 140ms ease; }
}
@media (prefers-reduced-motion: reduce) {
  .wizard :deep(*) { animation: none !important; transition: none !important; }
}
</style>
