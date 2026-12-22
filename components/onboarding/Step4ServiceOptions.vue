<script setup>
import { computed, reactive, ref, watch, onMounted } from 'vue'
import { useOnboardingStore } from '~/stores/onboarding.js'
import { setupInfiniDyskRuntimeSupported, isSetupInfiniDyskLegacyOption } from '~/helper/setupInfiniDysk.js'
import useService from '~/services/useService.js'
import { useProcessesStore } from '~/stores/processes.js'
import DescriptionText from '~/components/DescriptionText.vue'
import { descriptionPlainText } from '~/helper/descriptionText.js'
import { sourceOptionUpdates } from '~/helper/sourceSelection.js'
import {
  validateAioStreamsAdminCredentials,
  validateAioStreamsBaseUrl,
} from '~/helper/aiostreams.js'

const store = useOnboardingStore()
const emit = defineEmits(['next'])
const { configService } = useService()
const processesStore = useProcessesStore()
const projectName = computed(() => processesStore.projectName)

// ------------------------------------
// Key + instance resolution
// ------------------------------------
const rawInstKey = computed(() => store.currentServiceKey || '') // e.g. 'radarr' or 'radarr.dependency'
const parentName = computed(() => rawInstKey.value.split('.', 2)[0])

// Collect instance list from coreServices (the user's chosen cores)
const instanceList = computed(() => {
  const list = Array.isArray(store.coreServices) ? store.coreServices : []
  return list.filter(s => s?.name === parentName.value && (s.instance_name || '').trim() !== '')
})

const supportsInstances = computed(() => store.coreSupportsInstances(parentName.value))
const hasMultiInstances = computed(() => supportsInstances.value && instanceList.value.length > 1)

// Best-effort single-instance name (fallback path)
const instanceName = computed(() => {
  const explicit = store.currentInstanceName || store.currentService?.instance_name || store.currentServiceOptions?.instance_name
  if (explicit) return explicit
  // If exactly one instance exists, use that so we key properly even in single card mode
  if (instanceList.value.length === 1) return instanceList.value[0].instance_name
  return ''
})

// Effective key for single-instance path (kept for back-compat); per-instance path builds keys ad-hoc
const instKey = computed(() => {
  const base = rawInstKey.value
  if (!base) return ''
  return supportsInstances.value && instanceName.value ? `${base}::${instanceName.value}` : base
})

// NOTE: split parent/service from the raw key so '::' never interferes
const parentKey = computed(() => rawInstKey.value.split('.', 2)[0] || '')
const serviceKey = computed(() => {
  const parts = rawInstKey.value.split('.', 2)
  return parts[1] || parts[0] || ''
})

// ------------------------------------
// Debug (comment out to disable)
// ------------------------------------
// function d(label, obj) { try { console.debug('[Step4ServiceOptions]', label, JSON.parse(JSON.stringify(obj))) } catch { console.debug('[Step4ServiceOptions]', label, obj) } }
// ------------------------------------
// Disabled Debugging (comment out the above line and uncomment this one to enable)
// ------------------------------------
function d(label, obj) { /* console.debug('[Step4ServiceOptions]', label, JSON.parse(JSON.stringify(obj))) */ }
// ------------------------------------
watch([rawInstKey, instanceName, instKey, instanceList], ([rawK, instName, effK, list]) => {
  d('keys', { currentServiceKey: store.currentServiceKey, rawInstKey: rawK, instanceName: instName, effectiveInstKey: effK, supportsInstances: supportsInstances.value, instanceList: list.map(i => i.instance_name) })
}, { immediate: true })

// ------------------------------------
// Metadata helpers (single-instance path)
// ------------------------------------
const metadata = computed(() => {
  const defaults = store.currentServiceOptions.options || {}
  const edits = store._userServiceOptions[instKey.value] || {}
  const filteredEdits = Object.fromEntries(Object.entries(edits).filter(([key]) => key in defaults))
  return { ...defaults, ...filteredEdits }
})

const rawMetadata = computed(() => {
  const defaults = store.currentServiceOptions.options || {}
  const allEdits = store._userServiceOptions[instKey.value] || {}
  const edits = Object.fromEntries(Object.entries(allEdits).filter(([key]) => key in defaults))
  return { defaults, edits }
})

watch(metadata, (m) => {
  const defaultsKeys = Object.keys(store.currentServiceOptions.options || {})
  const editKeys = Object.keys(store._userServiceOptions[instKey.value] || {})
  const mergedKeys = Object.keys(m || {})
  d('metadata(single)', { defaultsKeys, editKeys, mergedKeys, instKey: instKey.value })
}, { immediate: true })

// ------------------------------------
// Per-instance helpers (multi-instance rendering)
// ------------------------------------
const sharedDefaults = computed(() => store.currentServiceOptions.options || {})
const sharedDescriptions = computed(() => store.currentServiceOptions.descriptions || {})

function keyForInstance(instName) {
  const base = rawInstKey.value
  return supportsInstances.value && instName ? `${base}::${instName}` : base
}

function getInstMeta(instName) {
  const ik = keyForInstance(instName)
  const defaults = sharedDefaults.value
  const edits = store._userServiceOptions[ik] || {}
  const filtered = Object.fromEntries(Object.entries(edits).filter(([k]) => k in defaults))
  const merged = Object.fromEntries(
    Object.entries({ ...defaults, ...filtered }).filter(([key]) => shouldRenderField(key))
  )
  d('metadata(per-inst)', { ik, defaultsKeys: Object.keys(defaults), editKeys: Object.keys(edits), mergedKeys: Object.keys(merged) })
  return merged
}

function onFieldChangeFor(instName, key, raw) {
  const meta = getInstMeta(instName)
  let val = raw
  if (typeof meta[key] === 'boolean') val = Boolean(raw)
  else if (typeof meta[key] === 'number') val = Number(raw)
  const ik = keyForInstance(instName)
  d('onFieldChangeFor', { ik, key, val })
  store.setUserServiceOptions(ik, sourceOptionUpdates(key, val, meta))
  d('_userServiceOptions.afterWrite(per-inst)', { target: ik, value: store._userServiceOptions[ik], allKeys: Object.keys(store._userServiceOptions || {}) })
}

// ------------------------------------
// UI support
// ------------------------------------
const descriptions = computed(() => store.currentServiceOptions.descriptions || {})
function shouldRenderField(key) {
  if (['infinidysk', 'nzbdav'].includes(serviceKey.value)
    && ['runtime_generation', 'mount_backend', 'mount_path', 'v2_runtime_dir', 'v2_data_dir', 'v2_release_version'].includes(key)) return false
  if (['infinidysk', 'nzbdav'].includes(serviceKey.value) && store.coreUsesNativeRuntime(serviceKey.value) && isSetupInfiniDyskLegacyOption(key)) return false
  if (serviceKey.value === 'whisparr' && key === 'whisparr_profiles') return false
  if (serviceKey.value === 'plex' && key === 'plex_token') return false
  if (serviceKey.value === 'plex' && key === 'plex_claim' && store._capabilities?.setup_arrangements === true) return false
  if (serviceKey.value === 'riven_frontend' && key === 'origin') return false
  if (serviceKey.value === 'seerr' && key === 'core_service') return false
  if ((serviceKey.value === 'decypharr' || serviceKey.value === 'altmount') && key === 'mount_type') return false
  return true
}

const keys = computed(() => {
  const baseKeys = Object.keys(metadata.value)
  return baseKeys.filter(shouldRenderField)
})
const hasCommitShaField = computed(() => keys.value.includes('commit_sha'))

watch(keys, (ks) => d('render keys(single)', { serviceKey: serviceKey.value, keys: ks }), { immediate: true })

const edits = reactive({})
function onFieldChange(key, raw) {
  let val = raw
  if (typeof metadata.value[key] === 'boolean') val = Boolean(raw)
  else if (typeof metadata.value[key] === 'number') val = Number(raw)
  edits[key] = val
  d('onFieldChange(single)', { instKey: instKey.value, key, val, valueType: typeof metadata.value[key] })
  const updates = sourceOptionUpdates(key, val, metadata.value)
  Object.assign(edits, updates)
  store.setUserServiceOptions(instKey.value, updates)
  d('_userServiceOptions.afterWrite(single)', { targetKey: instKey.value, optionsForKey: store._userServiceOptions[instKey.value], allKeys: Object.keys(store._userServiceOptions || {}) })
}

function fieldTitle(key, desc) {
  const clean = descriptionPlainText(desc || key)
  if (key === 'core_service') return `${clean} ${coreServiceHelp}`.trim()
  return clean
}

function choicesForField(key, currentValue) {
  if (typeof currentValue !== 'string') return null
  const raw = store.currentServiceOptions.choices?.[key]
  if (!Array.isArray(raw)) return null
  const seen = new Set()
  const choices = []
  for (const option of raw) {
    if (!option || typeof option.value !== 'string'
      || typeof option.label !== 'string' || !option.label.trim()
      || seen.has(option.value)) continue
    seen.add(option.value)
    choices.push({ value: option.value, label: option.label })
  }
  if (!choices.length) return null
  if (!choices.some(option => option.value === currentValue)) {
    choices.unshift({ value: currentValue, label: `Saved selection: ${currentValue || '(blank)'}`, retained: true })
  }
  return choices
}

// ------------------------------------
// Service-specific flags
// ------------------------------------
const isZurg = computed(() => serviceKey.value === 'zurg')
const useSponsored = ref()
const useNightly = ref()
const tokenInput = ref('')

const isPlex = computed(() => serviceKey.value === 'plex')
const plexToken = ref('')

const isCliDebrid = computed(() => serviceKey.value === 'cli_debrid')

const isRivenFrontend = computed(() => serviceKey.value === 'riven_frontend')
const rivenFrontendOrigin = ref('')
const isCloudflared = computed(() => serviceKey.value === 'cloudflared')
const isMediaStorm = computed(() => serviceKey.value === 'mediastorm')
const isSilo = computed(() => serviceKey.value === 'silo')
const isAioStreams = computed(() => serviceKey.value === 'aiostreams')
const aioStreamsBaseUrlValidation = computed(() => (
  validateAioStreamsBaseUrl(metadata.value.base_url)
))
const aioStreamsAdminCredentialsValidation = computed(() => (
  validateAioStreamsAdminCredentials(
    metadata.value.auth_username,
    metadata.value.auth_password,
  )
))

const isDecypharr = computed(() => serviceKey.value === 'decypharr')
const decypharrMountSource = ref()
const decypharrMountType = ref()

const isWhisparr = computed(() => serviceKey.value === 'whisparr')
const hasWhisparrVersionField = computed(() => isWhisparr.value && 'whisparr_version' in sharedDefaults.value)
const hasWhisparrProfiles = computed(() => hasWhisparrVersionField.value && 'whisparr_profiles' in sharedDefaults.value)
const whisparrVersionOptions = [
  { value: '', label: 'Detect existing version' },
  { value: 'v2', label: 'Whisparr v2' },
  { value: 'v3', label: 'Whisparr v3 (Eros)' },
]

const isAltMount = computed(() => serviceKey.value === 'altmount')
const altmountMountType = ref()

const isRclone = computed(() => serviceKey.value === 'rclone')
const isRcloneDependency = computed(() => isRclone.value && parentKey.value && parentKey.value !== serviceKey.value)

const supportsCombinedCoreService = computed(() => ['sonarr', 'radarr', 'whisparr', 'lidarr', 'neutarr', 'cleanuparr', 'profilarr'].includes(serviceKey.value))
const coreServiceOptions = computed(() => {
  const options = [
    { label: 'decypharr', value: 'decypharr' },
    { label: 'infinidysk', value: 'infinidysk' },
    { label: 'altmount', value: 'altmount' }
  ]
  if (supportsCombinedCoreService.value) {
    options.push(
      { label: 'decypharr, infinidysk', value: 'decypharr, infinidysk' },
      { label: 'decypharr, altmount', value: 'decypharr, altmount' },
      { label: 'infinidysk, altmount', value: 'infinidysk, altmount' },
      { label: 'decypharr, infinidysk, altmount', value: 'decypharr, infinidysk, altmount' }
    )
  }
  options.push({ label: 'none', value: '' })
  return options
})
const coreServiceHelp = 'Choose which core service(s) this app should use for download/stream handling. Combined routes use /mnt/debrid/combined_symlinks.'
const logLevelOptions = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL']
const autoUpdateModeOptions = [
  { label: 'Install automatically', value: 'install' },
  { label: 'Show on dashboard', value: 'check_only' }
]
const isLogLevelKey = (key) => ['log_level', 'loglevel', 'log_verbosity', 'verbosity'].includes(key)
const isSecretField = (key) => /token|secret|password|key|claim/i.test(String(key || ''))
const revealedSecretFields = reactive({})
const secretFieldId = (key, instName = '') => `${instName || 'default'}:${String(key || '')}`
const isSecretFieldRevealed = (key, instName = '') => Boolean(revealedSecretFields[secretFieldId(key, instName)])
const toggleSecretField = (key, instName = '') => {
  const id = secretFieldId(key, instName)
  revealedSecretFields[id] = !revealedSecretFields[id]
}
const fieldInputType = (key, value, instName = '') => {
  if (typeof value === 'number') return 'number'
  if (key === 'base_url') return 'url'
  if (isSecretField(key)) return isSecretFieldRevealed(key, instName) ? 'text' : 'password'
  return 'text'
}
const guidedApplied = computed(() => store.guidedApplied)
const portKeys = ['port', 'frontend_port', 'backend_port']
const hasPortFields = computed(() => {
  const list = hasMultiInstances.value ? Object.keys(sharedDefaults.value || {}) : keys.value
  return list.some(k => portKeys.includes(k))
})
const logLevelChoicesFor = (value) => {
  const str = value == null ? '' : String(value)
  return logLevelOptions.includes(str) || !str ? logLevelOptions : [str, ...logLevelOptions]
}
const displayServiceName = computed(() => {
  const base = (serviceKey.value || parentName.value || 'service').split('::', 1)[0]
  return base === 'cli_debrid' ? 'CLI Debrid' : base
})
const displayInstanceName = computed(() => {
  const key = serviceKey.value || parentName.value || ''
  const parts = key.split('::', 2)
  return parts[1] || ''
})
const hasAnyOptions = computed(() => {
  if (hasMultiInstances.value) return Object.keys(sharedDefaults.value || {}).length > 0
  const baseKeys = keys.value || []
  return baseKeys.length > 0 || isZurg.value || isPlex.value || isCliDebrid.value || isRivenFrontend.value || isAioStreams.value || (isDecypharr.value && ('use_embedded_rclone' in metadata.value || 'mount_type' in metadata.value))
})

// auto-skip handled by servicesMetaWithOptions in onboarding store

onMounted(() => {
  const projectKey = projectName.value.toLowerCase()
  tokenInput.value = store._Config[projectKey]?.github_token || ''
  plexToken.value = store._Config[projectKey]?.plex_token || ''
  d('mounted', { currentServiceKey: store.currentServiceKey, effectiveInstKey: instKey.value, userServiceOptionsKeys: Object.keys(store._userServiceOptions || {}), userServiceOptionsForInst: store._userServiceOptions[instKey.value], coreServices: store.coreServices })
})

const hasGithubToken = computed(() => {
  const projectKey = projectName.value.toLowerCase()
  return !!store._Config[projectKey]?.github_token
})

watch([useSponsored, hasGithubToken], ([yes, hasToken]) => {
  if (!isZurg.value) return
  if (yes && hasToken) {
    d('zurg sponsor -> set repo_name=zurg', { instKey: instKey.value })
    store.setUserServiceOptions(instKey.value, { repo_name: 'zurg' })
  } else if (!yes) {
    d('zurg sponsor off -> revert repo_name', { instKey: instKey.value })
    store.setUserServiceOptions(instKey.value, { repo_name: rawMetadata.value.defaults.repo_name })
    if (useNightly.value) {
      d('zurg nightly off due to sponsor off', { instKey: instKey.value })
      store.setUserServiceOptions(instKey.value, { release_version_enabled: false, release_version: rawMetadata.value.defaults.release_version || '' })
      useNightly.value = false
    }
  }
})

watch(useNightly, (yes) => {
  if (!isZurg.value) return
  if (yes) {
    d('nightly on', { instKey: instKey.value })
    store.setUserServiceOptions(instKey.value, { release_version_enabled: true, release_version: 'nightly' })
  } else {
    const def = rawMetadata.value.defaults.release_version || ''
    d('nightly off', { instKey: instKey.value, def })
    store.setUserServiceOptions(instKey.value, { release_version_enabled: false, release_version: def })
  }
})

async function saveZurgToken() {
  try {
    const projectKey = projectName.value.toLowerCase()
    await configService.updateConfig(null, { [projectKey]: { github_token: tokenInput.value } }, true)
    store._Config[projectKey].github_token = tokenInput.value
    useSponsored.value = true
  } catch (err) {
    console.error('Failed to save GitHub token', err)
  }
}

async function savePlexToken() {
  try {
    const projectKey = projectName.value.toLowerCase()
    await configService.updateConfig(null, { [projectKey]: { plex_token: plexToken.value } }, true)
    store._Config[projectKey].plex_token = plexToken.value
  } catch (err) {
    console.error('Failed to save Plex token', err)
  }
}

watch(rivenFrontendOrigin, (val) => {
  if (!isRivenFrontend.value || !val) return
  d('riven_frontend origin change', { instKey: instKey.value, origin: val })
  store.setUserServiceOptions(instKey.value, { origin: val })
})

watch(instKey, () => {
  if (isZurg.value) {
    useSponsored.value = metadata.value.repo_name === 'zurg'
    useNightly.value = metadata.value.release_version === 'nightly'
  }
  d('instKey switched', { instKey: instKey.value, zurg: { useSponsored: useSponsored.value, useNightly: useNightly.value } })
}, { immediate: true })

watch(instKey, () => {
  if (isDecypharr.value) {
    const mountType = String(metadata.value.mount_type || '').toLowerCase()
    decypharrMountSource.value = mountType === 'external_rclone' ? 'dumb' : 'embedded'
    decypharrMountType.value = mountType || 'rclone'
  }
  if (isAltMount.value) {
    const mountType = String(metadata.value.mount_type || '').toLowerCase()
    altmountMountType.value = mountType || 'rclone'
  }
}, { immediate: true })

watch(decypharrMountSource, (mode) => {
  if (!isDecypharr.value) return
  store.setUserServiceOptions(instKey.value, {
    mount_type: mode === 'embedded' ? 'rclone' : 'external_rclone'
  })
})

watch(decypharrMountType, (mode) => {
  if (!isDecypharr.value || !mode) return
  store.setUserServiceOptions(instKey.value, {
    mount_type: mode
  })
})

watch(altmountMountType, (mode) => {
  if (!isAltMount.value || !mode) return
  store.setUserServiceOptions(instKey.value, {
    mount_type: mode
  })
})

function ensureRcloneCoreServiceTag(targetKey, defaults) {
  if (!isRcloneDependency.value) return
  if (!targetKey) return
  if (!('core_service' in (defaults || {}))) return
  const existing = store._userServiceOptions[targetKey]?.core_service
  if (existing !== undefined) return
  if (defaults.core_service === parentKey.value) return
  store.setUserServiceOptions(targetKey, { core_service: parentKey.value })
}

watch([instKey, sharedDefaults, instanceList], () => {
  if (!isRcloneDependency.value) return
  if (hasMultiInstances.value) {
    for (const inst of instanceList.value) {
      const targetKey = keyForInstance(inst.instance_name)
      ensureRcloneCoreServiceTag(targetKey, sharedDefaults.value)
    }
    return
  }
  ensureRcloneCoreServiceTag(instKey.value, sharedDefaults.value)
}, { immediate: true })

// create an example origin URL for riven_frontend and determine if port is needed based on current window address, e.g., http://localhost:3000 or https://example.com use metadata.value?.port for port if window.location.port is 3005
const protocol = window.location.protocol === 'https:' ? 'https' : 'http'
const rivenOriginExample = computed(() => {
  const host = window.location.hostname
  const currentPort = window.location.port
  const port =
    currentPort === '3005' ? metadata.value?.port || '3000' : currentPort

  const isStandardPort =
    (protocol === 'https' && port === '443') ||
    (protocol === 'http' && port === '80')

  return isStandardPort || !port
    ? `${protocol}://${host}`
    : `${protocol}://${host}:${port}`
})

const mountTypeOptions = [
  { value: 'dfs', label: 'dfs' },
  { value: 'rclone', label: 'rclone' },
  { value: 'external_rclone', label: 'external_rclone' },
  { value: 'none', label: 'none' }
]

</script>

<template>
    <section>
      <div class="space-y-6 text-[var(--app-text)]">
        <h2 class="text-2xl font-bold mb-4">
          Configure <strong>{{ displayServiceName }}</strong> Options
          <em v-if="displayInstanceName" class="text-sm text-[var(--app-text-faint)]">
            ({{ displayInstanceName }})
          </em>
          <em v-else-if="serviceKey && serviceKey !== parentKey" class="text-sm text-[var(--app-text-faint)]">
            (for {{ parentKey }})
          </em>
        </h2>

        <div v-if="guidedApplied" class="dumb-panel dumb-panel--quiet mb-4 rounded-md border border-[var(--app-accent)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-accent)]">
          Guided setup applied recommended defaults. Review these settings and adjust anything that doesn't match your workflow.
        </div>

        <div v-if="supportsCombinedCoreService" class="dumb-panel dumb-panel--quiet mb-4 rounded-md border border-[var(--app-accent)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-accent)]">
          <strong>Core service routing:</strong> choose Decypharr, InfiniDysk, AltMount, or a combined route. Combined selection routes
          Arr roots to <code class="text-[var(--app-accent)]">/mnt/debrid/combined_symlinks/&lt;slug&gt;</code>.
        </div>

        <div v-if="hasPortFields" class="dumb-panel dumb-panel--quiet mb-4 rounded-md border border-[var(--app-warning)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-warning)]">
          <strong>Ports:</strong> expose ports in your compose file if you want direct UI access. Port conflicts
          are auto-shifted only during onboarding or container startup.
        </div>

        <div v-if="hasCommitShaField" class="dumb-panel dumb-panel--quiet mb-4 rounded-md border border-[var(--app-accent)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-accent)]">
          <strong>Exact source pin:</strong> paste a full 40-character GitHub commit SHA into
          <code class="text-[var(--app-accent)]">commit_sha</code>. A non-empty commit pin overrides release and branch
          selection and disables automatic updates until it is changed or cleared.
        </div>

        <div v-if="isCloudflared" class="dumb-panel dumb-panel--quiet mb-4 rounded-md border border-[var(--app-warning)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-warning)]">
          <strong>Cloudflare Tunnel token required:</strong> enter a token here, or provide one through
          <code class="text-[var(--app-warning)]">CLOUDFLARED_TUNNEL_TOKEN</code>,
          <code class="text-[var(--app-warning)]">CF_TUNNEL_TOKEN</code>,
          <code class="text-[var(--app-warning)]">TUNNEL_TOKEN</code>, or a matching Docker secret.
        </div>

        <div v-if="hasWhisparrVersionField" class="dumb-panel dumb-panel--quiet mb-4 rounded-md border border-[var(--app-warning)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-warning)]">
          <strong>Whisparr version:</strong> Detect existing version preserves an installed version and uses v2 for a fresh install.
          <template v-if="hasWhisparrProfiles">
            DUMB keeps separate saved libraries for v2 and Eros and selects their data directories automatically.
            Switching back reuses the saved library. PostgreSQL requires a separate instance and database for each version.
            Libraries are not converted automatically.
          </template>
          <template v-else>
            Changing between v2 and v3 requires a separate configuration/data directory. DUMB blocks a mismatched database
            and does not convert it automatically.
          </template>
        </div>

        <div v-if="isMediaStorm" class="dumb-panel dumb-panel--quiet mb-4 rounded-md border border-[var(--app-accent)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-accent)]">
          <strong>mediastorm version:</strong> leave release pinning disabled to follow the latest official OCI image.
          Enable it to select a release such as <code class="text-[var(--app-accent)]">1.5.0</code>, a dated GitHub release,
          a full commit SHA, or an immutable <code class="text-[var(--app-accent)]">sha256:</code> digest. Pinned installs do not
          auto-update until you change or disable the pin.
        </div>

        <div v-if="isSilo" class="dumb-panel dumb-panel--quiet mb-4 rounded-md border border-[var(--app-accent)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-accent)]">
          <strong>Silo Server:</strong> the native web UI and optional client compatibility interfaces use separate
          ports. Expose only the interfaces you enable. Keep its configuration and PostgreSQL data on persistent
          storage, then complete account and library setup in Silo. Use a branch or an exact source commit while
          upstream has no published release.
        </div>

        <div v-if="isAioStreams" class="dumb-panel dumb-panel--quiet mb-4 rounded-md border border-[var(--app-accent)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-accent)]">
          <strong>Public URL and dashboard login required:</strong> enter AIOStreams' final browser-facing origin
          and create the administrator username/password you will use for its Dashboard. DUMB grants that account
          AIOStreams administrator permission. Stremio manifests and OAuth callbacks use the URL, so use HTTPS
          except for localhost testing. The embedded
          <code class="text-[var(--app-accent)]">/ui/aiostreams</code> route is only for administration and must not be used here.
          If BASE_URL is HTTPS, open DUMB over HTTPS when signing in through the embedded UI so the secure session
          cookie can be sent.
        </div>

        <!-- Zurg-specific controls -->
        <template v-if="isZurg">
          <div class="mb-4 space-y-4">

            <!-- Header -->
            <dt class="text-[var(--app-text-muted)] font-medium">Sponsored Zurg Access</dt>

            <!-- Description -->
            <dd class="text-[var(--app-text-faint)]">
              Enable access to the <strong>sponsored Zurg repository</strong>, which includes nightly and prerelease builds.
              A GitHub personal access token (PAT) with access to private repositories is required.
              <br />
              <a
                :href="`https://i-am-puid-0.github.io/${projectName}/services/dependent/zurg/#zurg-repositories`"
                target="_blank"
                class="text-[var(--app-accent)] underline"
              >
                View Zurg repository documentation
              </a>
            </dd>

            <!-- Toggle -->
            <dd class="flex items-center space-x-2">
              <input type="checkbox" v-model="useSponsored" class="h-5 w-5 accent-[var(--app-accent)]" title="Enable sponsored Zurg repository access." />
              <span>Use Sponsored Zurg Repo</span>
            </dd>

            <!-- GitHub Token Input -->
            <div v-if="useSponsored && !store._Config.github_token" class="space-y-2">
              <input
                type="password"
                autocomplete="off"
                v-model="tokenInput"
                placeholder="Paste GitHub token"
                title="GitHub personal access token for the sponsored Zurg repo."
                class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded"
              />
              <button
                @click="saveZurgToken"
                class="dumb-button dumb-button--primary px-4 py-1 rounded"
              >
                Save Token & Enable
              </button>
            </div>

            <!-- Nightly Toggle -->
            <dd v-if="useSponsored" class="flex items-center space-x-2 mt-4">
              <input type="checkbox" v-model="useNightly" class="h-5 w-5 accent-[var(--app-accent)]" title="Pull nightly builds from the sponsored repo." />
              <span>Pull Nightly Build</span>
            </dd>
          </div>
        </template>

        <!-- Plex-specific controls -->
        <template v-if="isPlex">
            <div class="mb-4 space-y-4">
                <p v-if="store._capabilities?.setup_arrangements === true" class="text-sm text-[var(--app-accent)]">Plex account authorization is a retained setup task after the server is ready. Request a fresh claim token there when needed. An already claimed server keeps its account.</p>
                <dt class="text-[var(--app-text-muted)] font-medium">Plex Token</dt>
                <dd class="text-[var(--app-text-faint)]">
                    Enter your Plex token to enable metadata fetching from Plex for Core Services.
                    <br />
                    <a href="https://support.plex.tv/articles/204059436-finding-an-authentication-token-x-plex-token/"
                        target="_blank" class="text-[var(--app-accent)] underline">How to find your Plex token</a>
                </dd>
                <dd class="flex space-x-2">
                    <input type="password" autocomplete="off" v-model="plexToken" placeholder="Enter Plex token" title="Plex API token used for metadata lookups."
                        class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded" />
                    <button @click="savePlexToken" class="dumb-button dumb-button--primary px-4 py-1 rounded">
                        Save Token
                    </button>
                </dd>
            </div>
        </template>

        <!-- InfiniDysk-specific controls -->
        <div v-if="['infinidysk', 'nzbdav'].includes(serviceKey)" class="dumb-panel dumb-panel--quiet mb-4 rounded border border-[var(--app-accent)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-accent)]">
          <p v-if="store.coreUsesNativeRuntime(serviceKey)">This native installation keeps its admitted runtime, source and delivery owner. Setup does not reapply legacy source or mount options. Provider, account and Arr configuration remain manual in the native interface until a verified adapter is available.</p>
          <p v-else-if="setupInfiniDyskRuntimeSupported(store._capabilities)">Review InfiniDysk runtime and mount choices in <strong>Installation choices</strong>. A fresh setup can choose v2 without installing v1 first. Existing v1 data still requires the separate guarded migration; this options page does not change generation.</p>
          <p v-else>InfiniDysk 1 remains the default here. Fresh InfiniDysk 2 installation and existing-data upgrades use <strong>Service tools → InfiniDysk 2 migration</strong>, where the backend verifies eligibility and you review mount, backup and recovery requirements. Changing generation in raw configuration does not migrate data.</p>
        </div>

        <div v-if="isCliDebrid" class="dumb-panel dumb-panel--quiet mb-4 rounded border border-[var(--app-accent)] bg-[var(--app-bg-soft)] p-3 text-sm text-[var(--app-accent)]">
          <p>Keep the current CLI Debrid source selection, or use the release, branch and exact commit controls below when DUMB provides them.</p>
          <p v-if="'mount_backend' in metadata" class="mt-2">Mount choices select the support DUMB manages. They do not change the mount configuration inside CLI Debrid.</p>
        </div>

        <!-- Riven Frontend-specific controls -->
        <template v-if="isRivenFrontend">
        <div class="mb-4 space-y-4">
            <dt class="text-[var(--app-text-muted)] font-medium">Riven Frontend Origin</dt>
            <dd class="text-[var(--app-text-faint)]">
                Enter the origin URL for the Riven Frontend service. This is required to properly configure the frontend.
                <br />
                Example (based on your current browser): {{rivenOriginExample}}
                <br />
                <a
                :href="`https://i-am-puid-0.github.io/${projectName}/services/optional/riven-frontend/#origin-variable`"
                target="_blank"
                class="text-[var(--app-accent)] underline"
                >
                Docs: Riven Frontend Origin
                </a>
            </dd>
            <dd class="flex space-x-2">
                <input type="text" v-model="rivenFrontendOrigin" placeholder="Enter Riven Frontend origin" title="Origin URL used by the Riven frontend to connect to the backend."
                    class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded" />
            </dd>
        </div>
        </template>

        <!-- Decypharr-specific controls -->
        <template v-if="isDecypharr">
          <div class="mb-4 space-y-3">
            <dt class="text-[var(--app-text-muted)] font-medium">Decypharr: Mount Type</dt>
            <dd class="text-[var(--app-text-faint)]">
              Choose how Decypharr should expose files. DFS is recommended for streaming.
            </dd>
            <label class="flex items-center gap-2">
              <input type="radio" value="dfs" v-model="decypharrMountType" class="accent-[var(--app-accent)]" />
              <span>DFS (recommended)</span>
            </label>
            <label class="flex items-center gap-2">
              <input type="radio" value="rclone" v-model="decypharrMountType" class="accent-[var(--app-accent)]" />
              <span>Embedded Rclone</span>
            </label>
            <label class="flex items-center gap-2">
              <input type="radio" value="external_rclone" v-model="decypharrMountType" class="accent-[var(--app-accent)]" />
              <span>External Rclone (manual RC)</span>
            </label>
            <label class="flex items-center gap-2">
              <input type="radio" value="none" v-model="decypharrMountType" class="accent-[var(--app-accent)]" />
              <span>No mount</span>
            </label>
          </div>

          <div v-if="'use_embedded_rclone' in metadata" class="mb-4 space-y-3">
            <dt class="text-[var(--app-text-muted)] font-medium">Decypharr: Rclone mount source</dt>
            <dd class="text-[var(--app-text-faint)]">
              Choose whether to use <strong>Decypharr's native rclone mounts</strong>
              or the <strong>DUMB-managed rclone mounts</strong>.
            </dd>
            <label class="flex items-center gap-2">
              <input type="radio" value="embedded" v-model="decypharrMountSource" title="Use Decypharr to manage rclone mounts internally." class="accent-[var(--app-accent)]" />
              <span>Use Decypharr's native rclone mounts</span>
            </label>
            <label class="flex items-center gap-2">
              <input type="radio" value="dumb" v-model="decypharrMountSource" title="Use DUMB-managed rclone mounts instead." class="accent-[var(--app-accent)]" />
              <span>Use DUMB rclone mounts</span>
            </label>
          </div>
        </template>

        <!-- AltMount-specific controls -->
        <template v-if="isAltMount">
          <div class="mb-4 space-y-3">
            <dt class="text-[var(--app-text-muted)] font-medium">AltMount: Mount Type</dt>
            <dd class="text-[var(--app-text-faint)]">
              Choose how AltMount should expose files. These options mirror Decypharr mount modes.
            </dd>
            <label class="flex items-center gap-2">
              <input type="radio" value="dfs" v-model="altmountMountType" class="accent-[var(--app-accent)]" />
              <span>FUSE Mount</span>
            </label>
            <label class="flex items-center gap-2">
              <input type="radio" value="rclone" v-model="altmountMountType" class="accent-[var(--app-accent)]" />
              <span>Embedded Rclone (recommended)</span>
            </label>
            <label class="flex items-center gap-2">
              <input type="radio" value="external_rclone" v-model="altmountMountType" class="accent-[var(--app-accent)]" />
              <span>External Rclone (manual)</span>
            </label>
            <label class="flex items-center gap-2">
              <input type="radio" value="none" v-model="altmountMountType" class="accent-[var(--app-accent)]" />
              <span>No mount</span>
            </label>
          </div>
        </template>

        <!-- MULTI-INSTANCE PATH: render one panel per instance when supported and multiple exist -->
        <template v-if="hasMultiInstances">
          <div class="space-y-6">
            <div v-for="inst in instanceList" :key="inst.instance_name" class="dumb-panel dumb-panel--quiet border border-[var(--app-border)] rounded-lg p-4 bg-[var(--app-surface)]">
              <h3 class="text-lg font-semibold mb-3">Instance: <code class="text-[var(--app-text-muted)]">{{ inst.instance_name }}</code></h3>
              <dl class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <template v-for="(val, key) in getInstMeta(inst.instance_name)" :key="inst.instance_name + ':' + key">
                  <dt class="text-[var(--app-text-muted)] font-medium">
                    <span :title="fieldTitle(key, sharedDescriptions[key])">
                      <DescriptionText :text="sharedDescriptions[key] || key" />
                    </span>
                  </dt>
                  <dd>
                    <template v-if="key === 'core_service'">
                      <select :value="val || ''" @change="onFieldChangeFor(inst.instance_name, key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                        <option v-for="option in coreServiceOptions" :key="option.value" :value="option.value">
                          {{ option.label }}
                        </option>
                      </select>
                    </template>
                    <template v-else-if="isWhisparr && key === 'whisparr_version'">
                      <select :value="val || ''" :aria-label="'Whisparr version for ' + inst.instance_name" @change="onFieldChangeFor(inst.instance_name, key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                        <option v-for="option in whisparrVersionOptions" :key="option.value" :value="option.value">
                          {{ option.label }}
                        </option>
                      </select>
                    </template>

                    <template v-else-if="choicesForField(key, val)">
                      <select :value="val" :aria-label="fieldTitle(key, sharedDescriptions[key]) + ' for ' + inst.instance_name" @change="onFieldChangeFor(inst.instance_name, key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                        <option v-for="option in choicesForField(key, val)" :key="option.value" :value="option.value" :disabled="option.retained === true">{{ option.label }}</option>
                      </select>
                    </template>

                    <template v-else-if="isLogLevelKey(key)">
                      <select :value="val || ''" @change="onFieldChangeFor(inst.instance_name, key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                        <option v-for="level in logLevelChoicesFor(val)" :key="level" :value="level">
                          {{ level }}
                        </option>
                      </select>
                    </template>
                    <template v-else-if="key === 'auto_update_mode'">
                      <select :value="val || 'install'" @change="onFieldChangeFor(inst.instance_name, key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                        <option v-for="option in autoUpdateModeOptions" :key="option.value" :value="option.value">
                          {{ option.label }}
                        </option>
                      </select>
                    </template>
                    <template v-else-if="key === 'mount_type'">
                      <select :value="val || ''" @change="onFieldChangeFor(inst.instance_name, key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                        <option v-for="option in mountTypeOptions" :key="option.value || 'auto'" :value="option.value">
                          {{ option.label }}
                        </option>
                      </select>
                    </template>
                    <template v-else-if="typeof val === 'boolean'">
                      <input type="checkbox" :checked="val" @change="onFieldChangeFor(inst.instance_name, key, $event.target.checked)" class="h-5 w-5 accent-[var(--app-accent)]" />
                    </template>
                    <template v-else>
                      <div class="flex gap-2">
                        <input
                          :type="fieldInputType(key, val, inst.instance_name)"
                          :value="val"
                          :pattern="key === 'commit_sha' ? '[0-9a-fA-F]{40}' : undefined"
                          :maxlength="key === 'commit_sha' ? 40 : undefined"
                          :placeholder="key === 'commit_sha' ? 'Full 40-character commit SHA' : undefined"
                          @input="onFieldChangeFor(inst.instance_name, key, $event.target.value)"
                          class="dumb-control min-w-0 flex-1 px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded"
                        />
                        <button
                          v-if="isSecretField(key)"
                          type="button"
                          class="dumb-button shrink-0 px-3 py-2 rounded border border-[var(--app-border)] bg-[var(--app-surface)] text-sm text-[var(--app-text)] hover:bg-[var(--app-bg-soft)]"
                          :title="isSecretFieldRevealed(key, inst.instance_name) ? 'Hide secret value' : 'Show secret value'"
                          @click="toggleSecretField(key, inst.instance_name)"
                        >
                          {{ isSecretFieldRevealed(key, inst.instance_name) ? 'Hide' : 'Show' }}
                        </button>
                      </div>
                    </template>
                  </dd>
                </template>
              </dl>
            </div>
          </div>
        </template>

        <!-- SINGLE-INSTANCE PATH: standard UI -->
        <template v-else>
          <dl class="grid grid-cols-1 md:grid-cols-2 gap-6">
            <template v-for="key in keys" :key="key">
              <dt class="text-[var(--app-text-muted)] font-medium">
                <span :title="fieldTitle(key, descriptions[key])">
                  <DescriptionText :text="descriptions[key] || key" />
                </span>
              </dt>
              <dd>
                <template v-if="key === 'core_service'">
                  <select :value="key in edits ? edits[key] : (metadata[key] || '')" @change="onFieldChange(key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                    <option v-for="option in coreServiceOptions" :key="option.value" :value="option.value">
                      {{ option.label }}
                    </option>
                  </select>
                </template>
                <template v-else-if="isWhisparr && key === 'whisparr_version'">
                  <select :value="key in edits ? edits[key] : (metadata[key] || '')" aria-label="Whisparr version" @change="onFieldChange(key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                    <option v-for="option in whisparrVersionOptions" :key="option.value" :value="option.value">
                      {{ option.label }}
                    </option>
                  </select>
                </template>

                <template v-else-if="choicesForField(key, key in edits ? edits[key] : metadata[key])">
                  <select :value="key in edits ? edits[key] : metadata[key]" :aria-label="fieldTitle(key, descriptions[key])" @change="onFieldChange(key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                    <option v-for="option in choicesForField(key, key in edits ? edits[key] : metadata[key])" :key="option.value" :value="option.value" :disabled="option.retained === true">{{ option.label }}</option>
                  </select>
                </template>

                <template v-else-if="isLogLevelKey(key)">
                  <select :value="key in edits ? edits[key] : (metadata[key] || '')" @change="onFieldChange(key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                    <option v-for="level in logLevelChoicesFor(key in edits ? edits[key] : metadata[key])" :key="level" :value="level">
                      {{ level }}
                    </option>
                  </select>
                </template>
                <template v-else-if="key === 'auto_update_mode'">
                  <select :value="key in edits ? edits[key] : (metadata[key] || 'install')" @change="onFieldChange(key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                    <option v-for="option in autoUpdateModeOptions" :key="option.value" :value="option.value">
                      {{ option.label }}
                    </option>
                  </select>
                </template>
                <template v-else-if="key === 'mount_type'">
                  <select :value="key in edits ? edits[key] : (metadata[key] || '')" @change="onFieldChange(key, $event.target.value)" class="dumb-control w-full px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded">
                    <option v-for="option in mountTypeOptions" :key="option.value || 'auto'" :value="option.value">
                      {{ option.label }}
                    </option>
                  </select>
                </template>
                <template v-else-if="typeof metadata[key] === 'boolean'">
                  <input type="checkbox" :checked="key in edits ? edits[key] : metadata[key]" @change="onFieldChange(key, $event.target.checked)" class="h-5 w-5 accent-[var(--app-accent)]" />
                </template>
                <template v-else>
                  <div class="flex gap-2">
                    <input
                      :type="fieldInputType(key, metadata[key])"
                      :value="key in edits ? edits[key] : metadata[key]"
                      :pattern="key === 'commit_sha' ? '[0-9a-fA-F]{40}' : undefined"
                      :maxlength="key === 'commit_sha' ? 40 : undefined"
                      :placeholder="key === 'commit_sha' ? 'Full 40-character commit SHA' : undefined"
                      @input="onFieldChange(key, $event.target.value)"
                      class="dumb-control min-w-0 flex-1 px-3 py-2 bg-[var(--app-surface)] border border-[var(--app-border)] text-[var(--app-text)] rounded"
                    />
                    <button
                      v-if="isSecretField(key)"
                      type="button"
                      class="dumb-button shrink-0 px-3 py-2 rounded border border-[var(--app-border)] bg-[var(--app-surface)] text-sm text-[var(--app-text)] hover:bg-[var(--app-bg-soft)]"
                      :title="isSecretFieldRevealed(key) ? 'Hide secret value' : 'Show secret value'"
                      @click="toggleSecretField(key)"
                    >
                      {{ isSecretFieldRevealed(key) ? 'Hide' : 'Show' }}
                    </button>
                  </div>
                </template>
                <p
                  v-if="isAioStreams && key === 'base_url'"
                  class="mt-2 text-xs"
                  :class="aioStreamsBaseUrlValidation.valid ? 'text-[var(--app-success)]' : 'text-[var(--app-danger)]'"
                >
                  {{ aioStreamsBaseUrlValidation.valid ? 'BASE_URL looks valid.' : aioStreamsBaseUrlValidation.message }}
                </p>
                <p
                  v-if="isAioStreams && key === 'auth_password'"
                  class="mt-2 text-xs"
                  :class="aioStreamsAdminCredentialsValidation.valid ? 'text-[var(--app-success)]' : 'text-[var(--app-danger)]'"
                >
                  {{ aioStreamsAdminCredentialsValidation.valid ? 'Dashboard administrator credentials are ready.' : aioStreamsAdminCredentialsValidation.message }}
                </p>
              </dd>
            </template>
        </dl>
        </template>
      </div>
    </section>
</template>
