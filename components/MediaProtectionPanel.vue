<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import useService from '~/services/useService.js'
import { mediaProtectionIncidentErrors } from '~/helper/mediaProtection.js'

const props = defineProps({
  processName: { type: String, required: true },
  serviceKey: { type: String, required: true },
  plexSettingsSupported: { type: Boolean, default: false },
})
const emit = defineEmits(['close'])
const { processService } = useService()

const loading = ref(true)
const saving = ref(false)
const plexSaving = ref(false)
const error = ref('')
const saved = ref(false)
const policy = reactive({
  enabled: true,
  api_key_configured: false,
  api_key: '',
  stop_when_idle_on_outage: true,
  protected_mounts: [],
})
const globalSettings = reactive({
  enabled: true,
  recovery_stabilization_seconds: 30,
  recovery_timeout_seconds: 180,
  monitor_interval_seconds: 5,
})
const apiKeyDraft = ref('')
const clearApiKey = ref(false)
const protectedMountsText = ref('')
const incidents = ref([])
const plexPayload = ref(null)
const plexDraft = reactive({
  autoEmptyTrash: false,
  fSEventLibraryUpdatesEnabled: false,
  fSEventLibraryPartialScanEnabled: true,
  scheduledLibraryUpdatesEnabled: false,
  scheduledLibraryUpdateInterval: 12,
})

const normalizedKey = computed(() => String(props.serviceKey || '').toLowerCase().replace(/[^a-z0-9]/g, ''))
const needsDedicatedApiKey = computed(() => ['jellyfin', 'emby', 'silo'].includes(normalizedKey.value))
const apiKeyServiceName = computed(() => ({ emby: 'Emby', jellyfin: 'Jellyfin', silo: 'Silo' }[normalizedKey.value] || props.processName))
const setupRequired = computed(() => needsDedicatedApiKey.value && !policy.api_key_configured)
const docsUrl = 'https://dumbarr.com/features/media-library-protection/'

const applyPlexSettings = (payload) => {
  plexPayload.value = payload || null
  const settings = payload?.settings || {}
  for (const key of Object.keys(plexDraft)) {
    if (settings[key]?.value == null) continue
    plexDraft[key] = key === 'scheduledLibraryUpdateInterval'
      ? Number(settings[key].value)
      : settings[key].value === true || String(settings[key].value).toLowerCase() === 'true'
  }
}

const load = async () => {
  loading.value = true
  error.value = ''
  try {
    const [savedPolicy, status] = await Promise.all([
      processService.getMediaProtectionPolicy(props.processName),
      processService.getMediaProtectionStatus(props.processName),
    ])
    Object.assign(policy, savedPolicy || {})
    Object.assign(globalSettings, {
      enabled: status?.enabled !== false,
      recovery_stabilization_seconds: Number(status?.recovery_stabilization_seconds || 30),
      recovery_timeout_seconds: Number(status?.recovery_timeout_seconds || 180),
      monitor_interval_seconds: Number(status?.monitor_interval_seconds || 5),
    })
    protectedMountsText.value = (savedPolicy?.protected_mounts || []).join('\n')
    incidents.value = status?.active || []
    if (normalizedKey.value === 'plex' && props.plexSettingsSupported) {
      try {
        applyPlexSettings(await processService.getPlexLibrarySettings())
      } catch (plexError) {
        error.value = plexError?.response?.data?.detail || 'Protection loaded, but Plex library settings could not be read.'
      }
    }
  } catch (err) {
    error.value = err?.response?.data?.detail || err?.message || 'Failed to load media protection settings.'
  } finally {
    loading.value = false
  }
}

const save = async () => {
  saving.value = true
  saved.value = false
  error.value = ''
  try {
    const policyPayload = {
      process_name: props.processName,
      enabled: policy.enabled,
      stop_when_idle_on_outage: policy.stop_when_idle_on_outage,
      protected_mounts: protectedMountsText.value
        .split(/\r?\n/)
        .map((value) => value.trim())
        .filter(Boolean),
      clear_api_key: clearApiKey.value,
    }
    if (apiKeyDraft.value.trim()) policyPayload.api_key = apiKeyDraft.value.trim()
    const savedPolicy = await processService.updateMediaProtectionPolicy(policyPayload)
    await processService.updateMediaProtectionSettings({
        enabled: globalSettings.enabled,
        recovery_stabilization_seconds: Number(globalSettings.recovery_stabilization_seconds),
        recovery_timeout_seconds: Number(globalSettings.recovery_timeout_seconds),
        monitor_interval_seconds: Number(globalSettings.monitor_interval_seconds),
    })
    Object.assign(policy, savedPolicy || {})
    apiKeyDraft.value = ''
    clearApiKey.value = false
    saved.value = true
  } catch (err) {
    error.value = err?.response?.data?.detail || err?.message || 'Failed to save media protection settings.'
  } finally {
    saving.value = false
  }
}

const savePlex = async () => {
  plexSaving.value = true
  error.value = ''
  try {
    const payload = await processService.updatePlexLibrarySettings({
      ...plexDraft,
      scheduledLibraryUpdateInterval: Number(plexDraft.scheduledLibraryUpdateInterval),
    })
    applyPlexSettings(payload)
  } catch (err) {
    error.value = err?.response?.data?.detail || err?.message || 'Failed to update Plex library settings.'
  } finally {
    plexSaving.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-3" @click.self="emit('close')">
    <div class="dumb-panel relative max-h-[92vh] w-full max-w-4xl overflow-y-auto p-0">
      <button class="dumb-button absolute right-3 top-3 z-10 !min-h-9 !w-9 !p-0" title="Close" aria-label="Close media protection settings" @click="emit('close')"><span class="material-symbols-rounded" aria-hidden="true">close</span></button>
      <div class="border-b border-[var(--app-border-soft)] px-5 py-4 pr-14">
        <div class="flex flex-wrap items-center gap-3">
          <h2 id="media-protection-title" class="text-lg font-semibold text-[var(--app-text)]">Media Library Protection · {{ processName }}</h2>
          <a :href="docsUrl" target="_blank" rel="noopener noreferrer" class="dumb-button !min-h-8 !px-2 !py-1 text-xs">Docs</a>
        </div>
        <p class="mt-1 text-xs text-[var(--app-text-muted)]">
          Enabled by default. DUMB pauses scans before storage maintenance, preserves active playback during an outage, and restores only the settings and processes it changed.
        </p>
      </div>

      <div v-if="loading" class="p-5 text-sm text-[var(--app-text-muted)]">Loading protection settings…</div>
      <div v-else class="space-y-5 p-5">
        <div v-if="setupRequired" class="dumb-panel dumb-panel--quiet !border-[var(--app-warning)] p-3 text-sm !text-[var(--app-warning)]">
          <strong>Setup required:</strong> supply a dedicated {{ apiKeyServiceName }} API key so DUMB can inspect activity and guard library maintenance. Until then, activity is treated as unknown and safe unattended maintenance is deferred.
        </div>
        <div v-if="normalizedKey === 'silo'" class="dumb-panel dumb-panel--quiet p-3 text-sm">
          In Silo, disable <code>scanner.empty_trash_after_scan</code> and restart Silo before using protection.
          Keep autoscan disabled; DUMB reports a guard error if Silo's scan settings cannot be safely preserved.
          Use a dedicated native application API key, separate from any client compatibility credentials.
        </div>

        <section class="dumb-panel dumb-panel--quiet space-y-3 p-4">
          <h3 class="font-medium text-[var(--app-text)]">Protection policy</h3>
          <label class="flex items-start gap-2">
            <input v-model="globalSettings.enabled" type="checkbox" class="mt-0.5" />
            <span><strong>Enable protection globally</strong><span class="block text-xs text-[var(--app-text-muted)]">Opt out here only if you intentionally want normal service lifecycle behavior without downstream safeguards.</span></span>
          </label>
          <label class="flex items-start gap-2">
            <input v-model="policy.enabled" type="checkbox" class="mt-0.5" :disabled="!globalSettings.enabled" />
            <span><strong>Protect this media server</strong><span class="block text-xs text-[var(--app-text-muted)]">Per-server opt-out. Existing streams are never stopped automatically while activity is busy or unknown.</span></span>
          </label>
          <label class="flex items-start gap-2">
            <input v-model="policy.stop_when_idle_on_outage" type="checkbox" class="mt-0.5" :disabled="!policy.enabled" />
            <span><strong>Stop after users become idle during an outage</strong><span class="block text-xs text-[var(--app-text-muted)]">Scanning is guarded immediately; a busy server stays up until its streams end.</span></span>
          </label>

          <div v-if="needsDedicatedApiKey" class="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <label class="space-y-1">
              <span class="text-xs text-[var(--app-text-muted)]">Dedicated {{ apiKeyServiceName }} API key</span>
              <input v-model="apiKeyDraft" type="password" autocomplete="new-password" class="dumb-control w-full px-3 py-2 text-sm" :placeholder="policy.api_key_configured ? 'Configured — leave blank to keep' : 'Paste API key'" />
            </label>
            <label v-if="policy.api_key_configured" class="flex items-center gap-2 pb-2 text-xs text-[var(--app-danger)]">
              <input v-model="clearApiKey" type="checkbox" /> Clear saved key
            </label>
          </div>

          <label class="block space-y-1">
            <span class="text-xs text-[var(--app-text-muted)]">Protected library mount roots (optional)</span>
            <textarea v-model="protectedMountsText" rows="3" class="dumb-control w-full px-3 py-2 font-mono text-xs" placeholder="One absolute path per line; blank uses DUMB's dependency mapping." />
          </label>

          <details>
            <summary class="cursor-pointer text-xs text-[var(--app-text-muted)]">Recovery timing</summary>
            <div class="mt-3 grid gap-3 sm:grid-cols-3">
              <label class="space-y-1 text-xs text-[var(--app-text-muted)]">Stable before restore (sec)<input v-model.number="globalSettings.recovery_stabilization_seconds" type="number" min="5" max="600" class="dumb-control w-full px-3 py-2" /></label>
              <label class="space-y-1 text-xs text-[var(--app-text-muted)]">Delayed recovery alert (sec)<input v-model.number="globalSettings.recovery_timeout_seconds" type="number" min="30" max="3600" class="dumb-control w-full px-3 py-2" /></label>
              <label class="space-y-1 text-xs text-[var(--app-text-muted)]">Monitor interval (sec)<input v-model.number="globalSettings.monitor_interval_seconds" type="number" min="2" max="60" class="dumb-control w-full px-3 py-2" /></label>
            </div>
          </details>
        </section>

        <section v-if="normalizedKey === 'plex' && plexSettingsSupported" class="dumb-panel dumb-panel--quiet space-y-3 p-4">
          <div>
            <h3 class="font-medium text-sky-100">Plex library settings</h3>
            <p class="mt-1 text-xs text-[var(--app-text-muted)]">These are live Plex settings. Recommended values reduce the chance that a temporary remote-mount outage becomes a destructive library cleanup.</p>
          </div>
          <div v-if="plexPayload" class="space-y-3">
            <label class="flex items-start gap-2"><input v-model="plexDraft.autoEmptyTrash" type="checkbox" class="mt-0.5" /><span><strong>Empty trash automatically after every scan</strong><span class="block text-xs text-rose-200">Recommended: Off. This is the highest-risk setting during mount outages.</span></span></label>
            <label class="flex items-start gap-2"><input v-model="plexDraft.fSEventLibraryUpdatesEnabled" type="checkbox" class="mt-0.5" /><span><strong>Scan my library automatically</strong><span class="block text-xs text-amber-200">Recommended: Off for remote/virtual mounts; reconnect events can be misleading.</span></span></label>
            <label class="flex items-start gap-2"><input v-model="plexDraft.fSEventLibraryPartialScanEnabled" type="checkbox" class="mt-0.5" /><span><strong>Run a partial scan when changes are detected</strong><span class="block text-xs text-emerald-200">Recommended: On if automatic detection remains enabled.</span></span></label>
            <label class="flex items-start gap-2"><input v-model="plexDraft.scheduledLibraryUpdatesEnabled" type="checkbox" class="mt-0.5" /><span><strong>Update libraries periodically</strong><span class="block text-xs text-amber-200">Recommended: Off unless the schedule is actively supervised.</span></span></label>
            <label class="block max-w-xs space-y-1 text-xs text-[var(--app-text-muted)]">Scan interval value<input v-model.number="plexDraft.scheduledLibraryUpdateInterval" type="number" min="0" max="23" class="dumb-control w-full px-3 py-2" /></label>
            <div class="flex justify-end"><button class="dumb-button" :disabled="plexSaving" @click="savePlex">{{ plexSaving ? 'Saving Plex settings…' : 'Save Plex settings' }}</button></div>
          </div>
          <p v-else class="text-xs text-[var(--app-text-muted)]">Plex settings could not be loaded.</p>
        </section>

        <section v-if="incidents.length" class="dumb-panel dumb-panel--quiet space-y-2 !border-[var(--app-warning)] p-4">
          <h3 class="font-medium text-[var(--app-warning)]">Active protection</h3>
          <div v-for="incident in incidents" :key="incident.id" class="text-xs text-[var(--app-text-muted)]">
            {{ incident.target_process }} · {{ incident.action }} · {{ incident.status }}
            <p v-for="detail in mediaProtectionIncidentErrors(incident, processName)" :key="detail" class="mt-1 text-[var(--app-danger)]">{{ detail }}</p>
          </div>
        </section>

        <p v-if="error" class="dumb-panel dumb-panel--quiet !border-[var(--app-danger)] p-3 text-xs !text-[var(--app-danger)]" role="alert">{{ error }}</p>
        <div class="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--app-border-soft)] pt-4">
          <span v-if="saved" class="dumb-badge dumb-badge--signal">Saved</span>
          <button class="dumb-button" @click="emit('close')">Close</button>
          <button class="dumb-button dumb-button--primary" :disabled="saving" @click="save">{{ saving ? 'Saving…' : 'Save protection' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>
