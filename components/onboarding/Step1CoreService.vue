<script setup>
import { ref, watch, onMounted, computed, reactive, nextTick, triggerRef } from 'vue'
import useService from '~/services/useService.js'
import { useProcessesStore } from '~/stores/processes.js'
import { useOnboardingStore } from '~/stores/onboarding.js'
import ServiceDescription from '~/components/ServiceDescription.vue'
import { descriptionPlainText } from '~/helper/descriptionText.js'
import { groupOnboardingServices } from '~/helper/onboardingServiceGroups.js'
import ServiceCategory from '~/components/onboarding/ServiceCategory.vue'
import { onboardingAutomation, filterOnboardingAutomation } from '~/helper/cleanuparr.js'

const store = useOnboardingStore()
const processesStore = useProcessesStore()
const projectName = computed(() => (processesStore.projectName || '').toLowerCase())
const isDumbProject = computed(() => projectName.value === 'dumb')

// dynamic core services state
const coreServiceOptions = ref([])
const pending = ref(true)
const error = ref(null)

// selection of service KEYS (unique per service)
const selectedNames = ref(store.coreServices.map(s => s.name))
const prevSelected = ref([...selectedNames.value])
const selectedKey = ref(0)

const guidedMode = ref(true)
const guided = reactive({
  stack: 'debrid', // debrid | usenet | both
  usenetClient: 'decypharr', // decypharr | infinidysk | altmount | both | all
  useArrs: true,
  combineArrs: true,
  orchestrator: 'cli', // riven | cli | both
  mediaServer: 'plex', // plex | jellyfin | emby | silo | external | none
  useSeerr: true,
  useNeutarr: false,
  useProfilarr: true,
  splitNeutarr: false,
  includeMusic: false,
  includeAdult: false,
  multiQuality: false,
  qualityInstances: ['1080p', '4K']
})
const arrsRequired = computed(() => guided.stack === 'usenet' || guided.stack === 'both')
const suppressCoreSync = ref(false)
const automation = computed(() => onboardingAutomation(store._capabilities, coreServiceOptions.value))
const automationKey = computed(() => automation.value.key)
const automationLabel = computed(() => automation.value.label)
const automationFlag = computed(() => automation.value.flag)
const automationGuidance = computed(() => automationKey.value === 'cleanuparr'
  ? 'Cleanuparr searches for missing media and upgrades and manages download cleanup. DUMB connects the selected Arr instances; review cleanup policies before enabling removal.'
  : 'NeutArr runs backlog searches and upgrades for linked Arr services. DUMB connects only selected Arr instances.')

watch(() => guided.stack, (val) => {
  if (val === 'usenet' || val === 'both') {
    guided.useArrs = true
  }
})
watch(() => guided.useArrs, (val) => {
  if (!val && arrsRequired.value) guided.useArrs = true
  if (!val) guided.useNeutarr = false
  if (!val) guided.useProfilarr = false
  if (!val) guided.splitNeutarr = false
})

onMounted(async () => {
  if (!isDumbProject.value) guidedMode.value = false
  try {
    const { processService } = useService()
    // Ensure config is available before filtering enabled singleton services.
    await store.loadConfig()
    await store.loadCapabilities()
    const { core_services } = await processService.getCoreServices()

    // Filter: always show instance-based cores even if enabled (so users can add more);
    // hide already-enabled singletons.
    const config = store._Config || {}
    coreServiceOptions.value = filterOnboardingAutomation(core_services, store._capabilities).filter(service => {
      if (!onboardingCoreKeys.has(service.key)) return false
      const serviceConfig = config[service.key]
      if (service.supports_instances) return true
      return !(serviceConfig?.enabled === true)
    })
  } catch (e) {
    error.value = e
  } finally {
    pending.value = false
  }
})

// Keep raw backend metadata intact; the body formatter renders safe text nodes.
const servicesWithLinks = computed(() =>
  coreServiceOptions.value.map(s => {
    const description = String(s.description || '')
    return {
      ...s,
      description,
      descriptionText: descriptionPlainText(description),
      hasTosNotice: s.key === 'emby' || s.key === 'plex',
    }
  })
)

const serviceCategories = computed(() => groupOnboardingServices(servicesWithLinks.value))
const expandedCategories = reactive({})
watch(serviceCategories, (categories) => {
  const hasSelection = categories.some(category => selectedCountFor(category) > 0)
  categories.forEach((category, index) => {
    if (!(category.key in expandedCategories)) {
      expandedCategories[category.key] = selectedCountFor(category) > 0 || (!hasSelection && index === 0)
    }
  })
}, { immediate: true })
watch(selectedNames, (names, previous = []) => {
  const added = names.filter(key => !previous.includes(key))
  for (const category of serviceCategories.value) {
    if (category.services.some(service => added.includes(service.key))) expandedCategories[category.key] = true
  }
})
function selectedCountFor(category) {
  return category.services.filter(service => selectedNames.value.includes(service.key)).length
}
function invalidCountFor(category) {
  return category.services.filter(service =>
    selectedNames.value.includes(service.key) && service.supports_instances &&
    (hasEmptyInstanceName(service.key) || hasDupInstance(service.key))
  ).length
}
function setAllCategories(open) {
  for (const category of serviceCategories.value) expandedCategories[category.key] = open
}

const onboardingCoreKeys = new Set([
  'plex',
  'jellyfin',
  'emby',
  'silo',
  'cli_debrid',
  'decypharr',
  'infinidysk',
  'nzbdav',
  'altmount',
  'riven_backend',
  'radarr',
  'sonarr',
  'lidarr',
  'prowlarr',
  'whisparr',
  'seerr',
  'neutarr',
  'cleanuparr',
  'profilarr',
])
const coreKeySet = computed(() => new Set(coreServiceOptions.value.map(s => s.key)))
const findKey = (candidates) => candidates.find(k => coreKeySet.value.has(k)) || null

async function applyGuidedSelection() {
  const available = coreKeySet.value
  const selected = new Set()
  const add = (key) => { if (key && available.has(key)) selected.add(key) }

  const rivenKey = findKey(['riven_backend', 'riven'])
  const cliKey = findKey(['cli_debrid'])
  const decypharrKey = findKey(['decypharr'])
  const nzbdavKey = findKey(['infinidysk', 'nzbdav'])
  const altmountKey = findKey(['altmount'])
  const profilarrKey = findKey(['profilarr'])

  const arrKeys = ['sonarr', 'radarr', 'lidarr', 'whisparr', 'prowlarr']
  const arrsForSelection = ['sonarr', 'radarr']
  const qualityArrs = new Set(['sonarr', 'radarr'])
  if (guided.includeMusic) arrsForSelection.push('lidarr')
  if (guided.includeAdult) arrsForSelection.push('whisparr')
  const qualityNames = guided.multiQuality
    ? guided.qualityInstances.map(v => String(v || '').trim()).filter(Boolean)
    : []
  const defaultArrInstanceName = (svc) => {
    if ((svc === 'sonarr' || svc === 'radarr') && guided.stack === 'both' && guided.combineArrs) return 'Combined'
    if ((svc === 'sonarr' || svc === 'radarr') && guided.stack === 'debrid') return 'Debrid'
    if ((svc === 'sonarr' || svc === 'radarr') && guided.stack === 'usenet') return 'Usenet'
    if (svc === 'lidarr') return 'Music'
    if (svc === 'whisparr') return 'Adult'
    return ''
  }
  const instanceNamesForArr = (svc) => {
    if (guided.multiQuality && qualityArrs.has(svc)) return [...qualityNames]
    const defName = defaultArrInstanceName(svc)
    return defName ? [defName] : ['']
  }
  const mediaKeys = { plex: 'plex', jellyfin: 'jellyfin', emby: 'emby', silo: 'silo' }

  if (guided.stack === 'debrid' || guided.stack === 'both') {
    if (guided.useArrs) add(decypharrKey)
    else {
      if (guided.orchestrator === 'riven' || guided.orchestrator === 'both') add(rivenKey)
      if (guided.orchestrator === 'cli' || guided.orchestrator === 'both') add(cliKey)
      add('prowlarr')
    }
  }
  const selectedUsenetCoreServices = () => {
    if (guided.stack !== 'usenet' && guided.stack !== 'both') return []
    const keys = []
    if (guided.usenetClient === 'decypharr' || guided.usenetClient === 'all') {
      if (decypharrKey) keys.push(decypharrKey)
    }
    if (guided.usenetClient === 'infinidysk' || guided.usenetClient === 'both' || guided.usenetClient === 'all') {
      if (nzbdavKey) keys.push(nzbdavKey)
    }
    if (guided.usenetClient === 'altmount' || guided.usenetClient === 'both' || guided.usenetClient === 'all') {
      if (altmountKey) keys.push(altmountKey)
    }
    return Array.from(new Set(keys))
  }
  const joinCoreServices = (...groups) => Array.from(new Set(groups.flat().filter(Boolean))).join(', ')
  const usenetCoreServices = selectedUsenetCoreServices()
  const usenetCoreServiceValue = joinCoreServices(usenetCoreServices) || 'decypharr'
  const combinedCoreServiceValue = joinCoreServices(['decypharr'], usenetCoreServices) || 'decypharr'
  const guidedWorkflowIntent = {
    stack: guided.stack,
    usenetClient: guided.usenetClient,
    mediaServer: guided.mediaServer,
    usenetCoreServices: [...usenetCoreServices]
  }

  if (guided.stack === 'usenet' || guided.stack === 'both') {
    if (guided.useArrs) usenetCoreServices.forEach(add)
  }

  if (guided.useArrs) {
    arrsForSelection.forEach(add)
    add('prowlarr')
    if (guided.useNeutarr) add(automationKey.value)
    if (guided.useProfilarr) add(profilarrKey)
  }

  if (guided.useSeerr) add('seerr')

  if (mediaKeys[guided.mediaServer]) add(mediaKeys[guided.mediaServer])

  suppressCoreSync.value = true

  if (guided.useArrs) {
    const targetArrs = [...arrsForSelection]
    const enableNeutarrForArrs = (svc, instName = '') => {
      if (!guided.useNeutarr) return
      const key = instName ? `${svc}::${instName}` : svc
      store._userServiceOptions[key] = {
        ...(store._userServiceOptions[key] || {}),
        [automationFlag.value]: true
      }
    }
    const enableProfilarrForArrs = (svc, instName = '') => {
      if (!guided.useProfilarr) return
      const key = instName ? `${svc}::${instName}` : svc
      store._userServiceOptions[key] = {
        ...(store._userServiceOptions[key] || {}),
        use_profilarr: true
      }
    }
    const selectedList = Array.from(selected)
    const arrSet = new Set(targetArrs)
    const existingByName = new Map()
    for (const cs of store.coreServices) {
      if (!existingByName.has(cs.name)) existingByName.set(cs.name, cs)
    }
    const baseCore = selectedList
      .filter(k => !arrSet.has(k))
      .map(k => {
        if (existingByName.has(k)) return existingByName.get(k)
        if (k === 'seerr') return { name: k, instance_name: 'Requests' }
        if (k === 'prowlarr') return { name: k, instance_name: 'Indexers' }
        if (k === automationKey.value) return { name: k, instance_name: 'Automation' }
        if (k === 'profilarr') return { name: k, instance_name: 'Profiles' }
        if (k === 'lidarr') return { name: k, instance_name: 'Music' }
        if (k === 'whisparr') return { name: k, instance_name: 'Adult' }
        return { name: k, instance_name: '' }
      })

    if (guided.stack === 'both' && !guided.combineArrs) {
      targetArrs.forEach((svc) => {
        const names = instanceNamesForArr(svc)
        if (names.length === 0) names.push('')
        names.forEach((q) => {
          const debridName = q ? `Debrid ${q}` : 'Debrid'
          const usenetName = q ? `Usenet ${q}` : 'Usenet'
          baseCore.push({ name: svc, instance_name: debridName })
          baseCore.push({ name: svc, instance_name: usenetName })
          enableNeutarrForArrs(svc, debridName)
          enableNeutarrForArrs(svc, usenetName)
          enableProfilarrForArrs(svc, debridName)
          enableProfilarrForArrs(svc, usenetName)
          store._userServiceOptions[`${svc}::${debridName}`] = {
            ...(store._userServiceOptions[`${svc}::${debridName}`] || {}),
            core_service: 'decypharr'
          }
          store._userServiceOptions[`${svc}::${usenetName}`] = {
            ...(store._userServiceOptions[`${svc}::${usenetName}`] || {}),
            core_service: usenetCoreServiceValue
          }
        })
      })
    } else {
      const coreServiceValue = guided.stack === 'both' ? combinedCoreServiceValue : guided.stack === 'debrid' ? 'decypharr' : usenetCoreServiceValue
      targetArrs.forEach((svc) => {
        const names = instanceNamesForArr(svc)
        if (names.length === 0) names.push('')
        names.forEach((q) => {
          if (q) {
            baseCore.push({ name: svc, instance_name: q })
            enableNeutarrForArrs(svc, q)
            enableProfilarrForArrs(svc, q)
            store._userServiceOptions[`${svc}::${q}`] = {
              ...(store._userServiceOptions[`${svc}::${q}`] || {}),
              core_service: coreServiceValue
            }
          } else {
            baseCore.push({ name: svc, instance_name: '' })
            enableNeutarrForArrs(svc)
            enableProfilarrForArrs(svc)
            store._userServiceOptions[svc] = {
              ...(store._userServiceOptions[svc] || {}),
              core_service: coreServiceValue
            }
          }
        })
      })
    }
    if (guided.useProfilarr && profilarrKey) {
      const coreServiceValue = guided.stack === 'both' ? combinedCoreServiceValue : guided.stack === 'debrid' ? 'decypharr' : usenetCoreServiceValue
      const profilarrName = baseCore.find(cs => cs.name === profilarrKey)?.instance_name || 'Profiles'
      const pKey = profilarrName ? `${profilarrKey}::${profilarrName}` : profilarrKey
      store._userServiceOptions[pKey] = {
        ...(store._userServiceOptions[pKey] || {}),
        core_service: coreServiceValue
      }
    }
    if (guided.useNeutarr) {
      const coreServiceValue = guided.stack === 'both' ? combinedCoreServiceValue : guided.stack === 'debrid' ? 'decypharr' : usenetCoreServiceValue
      const withoutNeutarr = baseCore.filter(cs => cs.name !== automationKey.value)
      if (guided.stack === 'both' && !guided.combineArrs && guided.splitNeutarr) {
        const debridName = 'Debrid'
        const usenetName = 'Usenet'
        withoutNeutarr.push({ name: automationKey.value, instance_name: debridName })
        withoutNeutarr.push({ name: automationKey.value, instance_name: usenetName })
        store._userServiceOptions[`${automationKey.value}::${debridName}`] = {
          ...(store._userServiceOptions[`${automationKey.value}::${debridName}`] || {}),
          core_service: 'decypharr'
        }
        store._userServiceOptions[`${automationKey.value}::${usenetName}`] = {
          ...(store._userServiceOptions[`${automationKey.value}::${usenetName}`] || {}),
          core_service: usenetCoreServiceValue
        }
      } else {
        withoutNeutarr.push({ name: automationKey.value, instance_name: 'Automation' })
        store._userServiceOptions[`${automationKey.value}::Automation`] = {
          ...(store._userServiceOptions[`${automationKey.value}::Automation`] || {}),
          core_service: coreServiceValue
        }
      }
      store.coreServices = withoutNeutarr
    } else {
      store.coreServices = baseCore.filter(cs => cs.name !== automationKey.value)
    }
  } else {
    const selectedList = Array.from(selected)
    const existingByName = new Map()
    for (const cs of store.coreServices) {
      if (!existingByName.has(cs.name)) existingByName.set(cs.name, cs)
    }
    store.coreServices = selectedList.map(k => {
      if (existingByName.has(k)) return existingByName.get(k)
        if (k === 'seerr') return { name: k, instance_name: 'Requests' }
        if (k === 'prowlarr') return { name: k, instance_name: 'Indexers' }
        if (k === automationKey.value) return { name: k, instance_name: 'Automation' }
        if (k === 'profilarr') return { name: k, instance_name: 'Profiles' }
        if (k === 'lidarr') return { name: k, instance_name: 'Music' }
        if (k === 'whisparr') return { name: k, instance_name: 'Adult' }
        return { name: k, instance_name: '' }
      })
  }

  store.guidedWorkflowIntent = guidedWorkflowIntent
  store.guidedApplied = true
  const finalNames = Array.from(new Set(store.coreServices.map(cs => cs.name)))
  selectedNames.value = finalNames
  prevSelected.value = [...finalNames]
  for (const category of serviceCategories.value) {
    if (category.services.some(service => finalNames.includes(service.key))) expandedCategories[category.key] = true
  }
  selectedKey.value += 1
  // Let queued store/selection watchers settle before treating edits as manual.
  try {
    await nextTick()
    triggerRef(selectedNames)
    await nextTick()
  } finally {
    suppressCoreSync.value = false
  }
}

// Keep store.coreServices in sync with checkbox changes WITHOUT losing multiple instances
watch(selectedNames, (names) => {
  if (suppressCoreSync.value) return
  store.guidedWorkflowIntent = null
  store.guidedApplied = false
  const prev = prevSelected.value

  // removals: drop ALL instances for that service
  const removed = prev.filter(k => !names.includes(k))
  if (removed.length) {
    store.coreServices = store.coreServices.filter(cs => !removed.includes(cs.name))
  }

  // additions: add one default instance (user can add more below)
  const added = names.filter(k => !prev.includes(k))
  for (const k of added) {
    if (!store.coreServices.some(cs => cs.name === k)) {
      store.coreServices.push({ name: k, instance_name: '' })
    }
  }

  prevSelected.value = [...names]
})

watch(
  () => store.coreServices.map(cs => cs.name).join('|'),
  () => {
    if (suppressCoreSync.value) return
    const next = Array.from(new Set(store.coreServices.map(cs => cs.name)))
    selectedNames.value = next
    prevSelected.value = [...next]
    selectedKey.value += 1
  }
)

// helpers for multiple instances UI
const instancesFor = (key) => store.coreServices.filter(cs => cs.name === key)
function addInstance(key) {
  if (!selectedNames.value.includes(key)) selectedNames.value.push(key)
  store.coreServices.push({ name: key, instance_name: '' })
}
function removeInstance(key, idx) {
  const list = instancesFor(key)
  const target = list[idx]
  const i = store.coreServices.indexOf(target)
  if (i !== -1) store.coreServices.splice(i, 1)
  if (instancesFor(key).length === 0) {
    selectedNames.value = selectedNames.value.filter(k => k !== key)
  }
}

// ---- Duplicate / Empty validation (includes existing enabled instances) ----
function existingInstanceNamesLC(key) {
  const conf = (store._Config || {})[key]
  const inst = conf?.instances || {}
  const names = Array.isArray(inst)
    ? inst.map(i => (i.instance_name || i.name || '').trim().toLowerCase())
    : Object.keys(inst).map(n => n.trim().toLowerCase())
  return new Set(names.filter(n => n && n !== 'default'))
}

function hasDupInstance(key) {
  const current = instancesFor(key)
    .map(x => (x.instance_name || '').trim().toLowerCase())
    .filter(Boolean)
  const currentSet = new Set(current)
  const existingSet = existingInstanceNamesLC(key)
  // duplicate among "to-be-created" OR conflicts with existing enabled instances
  const hasInternalDup = currentSet.size !== current.length
  const hasExistingConflict = current.some(n => existingSet.has(n))
  return hasInternalDup || hasExistingConflict
}

function hasEmptyInstanceName(key) {
  return instancesFor(key).some(x => !(x.instance_name || '').trim())
}

// expose a hard-block flag to onboarding.vue's Next button
const instanceNameBlocked = computed(() => {
  return coreServiceOptions.value.some(s =>
    selectedNames.value.includes(s.key) && s.supports_instances && (
      hasEmptyInstanceName(s.key) || hasDupInstance(s.key)
    )
  )
})
watch(instanceNameBlocked, (v) => { store._instanceNameBlocked = v }, { immediate: true })
</script>

<template>
    <section>
        <div class="space-y-6">
            <!-- Guided Setup -->
            <div v-if="isDumbProject" class="guided-options space-y-5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-lg font-semibold text-[var(--app-text)]">Guided setup</h2>
                <label class="flex items-center gap-2 text-sm text-[var(--app-text-muted)]" title="Toggle the guided setup questionnaire.">
                  <input type="checkbox" v-model="guidedMode" class="accent-[var(--app-accent)] h-4 w-4" />
                  <span>Enable guided mode</span>
                </label>
              </div>

              <div v-if="guidedMode" class="space-y-6 text-sm text-[var(--app-text-muted)]">
                <div>
                  <p class="font-semibold text-[var(--app-text)]">Which workflows do you want to use?</p>
                  <div class="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use Debrid-based workflows (Real-Debrid, AllDebrid, etc.).">
                      <input type="radio" value="debrid" v-model="guided.stack" class="accent-[var(--app-accent)]" />
                      <span>Debrid</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use Usenet workflows through Decypharr, InfiniDysk, or AltMount with Arrs.">
                      <input type="radio" value="usenet" v-model="guided.stack" class="accent-[var(--app-accent)]" />
                      <span>Usenet</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Enable both Debrid and Usenet workflows.">
                      <input type="radio" value="both" v-model="guided.stack" class="accent-[var(--app-accent)]" />
                      <span>Both</span>
                    </label>
                  </div>
                </div>

                <div v-if="guided.stack === 'usenet' || guided.stack === 'both'">
                  <p class="font-semibold text-[var(--app-text)]">Usenet workflow service</p>
                  <div class="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use Decypharr's native Usenet and SABnzbd-compatible endpoint.">
                      <input type="radio" value="decypharr" v-model="guided.usenetClient" class="accent-[var(--app-accent)]" />
                      <span>Decypharr</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use InfiniDysk as the Usenet WebDAV and Arr download-client workflow.">
                      <input type="radio" value="infinidysk" v-model="guided.usenetClient" class="accent-[var(--app-accent)]" />
                      <span>InfiniDysk</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use AltMount as the Usenet WebDAV and SABnzbd-compatible workflow.">
                      <input type="radio" value="altmount" v-model="guided.usenetClient" class="accent-[var(--app-accent)]" />
                      <span>AltMount</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Enable InfiniDysk and AltMount together.">
                      <input type="radio" value="both" v-model="guided.usenetClient" class="accent-[var(--app-accent)]" />
                      <span>InfiniDysk + AltMount</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Enable Decypharr, InfiniDysk, and AltMount for Usenet workflows.">
                      <input type="radio" value="all" v-model="guided.usenetClient" class="accent-[var(--app-accent)]" />
                      <span>All</span>
                    </label>
                  </div>
                </div>

                <div>
                  <p class="font-semibold text-[var(--app-text)]">Use Arrs for automation?</p>
                  <div class="mt-2 flex gap-4">
                    <label class="flex items-center gap-2" title="Enable Sonarr/Radarr (and optional Lidarr/Whisparr) automation.">
                      <input type="radio" :value="true" v-model="guided.useArrs" class="accent-[var(--app-accent)]" />
                      <span>Yes</span>
                    </label>
                    <label class="flex items-center gap-2" :class="arrsRequired ? 'opacity-60' : ''" title="Skip Arr automation (only available for Debrid-only workflows).">
                      <input type="radio" :value="false" v-model="guided.useArrs" :disabled="arrsRequired" class="accent-[var(--app-accent)]" />
                      <span>No</span>
                    </label>
                  </div>
                  <p v-if="arrsRequired" class="mt-1 text-xs text-[var(--app-warning)]">Usenet workflows require Arr services.</p>
                </div>

                <div v-if="guided.stack === 'both' && guided.useArrs">
                  <p class="font-semibold text-[var(--app-text)]">Arr instance layout</p>
                  <div class="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use one Arr instance that targets both Debrid and Usenet.">
                      <input type="radio" :value="true" v-model="guided.combineArrs" class="accent-[var(--app-accent)]" />
                      <span>Combined (one Arr instance for both)</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Create separate Arr instances for Debrid and Usenet.">
                      <input type="radio" :value="false" v-model="guided.combineArrs" class="accent-[var(--app-accent)]" />
                      <span>Separate (Debrid + Usenet instances)</span>
                    </label>
                  </div>
                  <p class="mt-1 text-xs text-[var(--app-text-faint)]">
                    Combined uses a single Arr instance with a list-based core_service when multiple workflow services are selected. Separate creates Debrid/Usenet instances and keeps their root folders distinct.
                  </p>
                </div>

                <div v-if="guided.stack !== 'usenet' && !guided.useArrs">
                  <p class="font-semibold text-[var(--app-text)]">Debrid orchestrator preference</p>
                  <div class="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use Riven as the Debrid orchestrator.">
                      <input type="radio" value="riven" v-model="guided.orchestrator" class="accent-[var(--app-accent)]" />
                      <span>Riven</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use Clyde (formerly CLI Debrid) as the Debrid orchestrator.">
                      <input type="radio" value="cli" v-model="guided.orchestrator" class="accent-[var(--app-accent)]" />
                      <span>Clyde <span class="text-xs text-slate-400">(formerly CLI Debrid)</span></span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Enable both Riven and Clyde.">
                      <input type="radio" value="both" v-model="guided.orchestrator" class="accent-[var(--app-accent)]" />
                      <span>Both</span>
                    </label>
                  </div>
                </div>

                <div>
                  <p class="font-semibold text-[var(--app-text)]">Media server</p>
                  <div class="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use Plex as the media server.">
                      <input type="radio" value="plex" v-model="guided.mediaServer" class="accent-[var(--app-accent)]" />
                      <span>Plex</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use Jellyfin as the media server.">
                      <input type="radio" value="jellyfin" v-model="guided.mediaServer" class="accent-[var(--app-accent)]" />
                      <span>Jellyfin</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use Emby as the media server.">
                      <input type="radio" value="emby" v-model="guided.mediaServer" class="accent-[var(--app-accent)]" />
                      <span>Emby</span>
                    </label>
                    <label v-if="coreKeySet.has('silo')" class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Use Silo Server as the media server.">
                      <input type="radio" value="silo" v-model="guided.mediaServer" class="accent-[var(--app-accent)]" />
                      <span>Silo Server</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Connect an existing media server outside this container.">
                      <input type="radio" value="external" v-model="guided.mediaServer" class="accent-[var(--app-accent)]" />
                      <span>External server</span>
                    </label>
                    <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Do not connect a media server.">
                      <input type="radio" value="none" v-model="guided.mediaServer" class="accent-[var(--app-accent)]" />
                      <span>No media server</span>
                    </label>
                  </div>
                  <p v-if="guided.mediaServer === 'silo'" class="mt-2 text-xs text-[var(--app-text-muted)]">
                    Complete Silo's first account and library setup in its web UI. Connections to other apps use
                    only the compatibility interfaces those apps support; native Silo access uses its own API.
                  </p>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" title="Enable Seerr for content requests (Overseerr/Jellyseerr).">
                    <input type="checkbox" v-model="guided.useSeerr" class="accent-[var(--app-accent)]" />
                    <span>Enable Seerr (requests)</span>
                  </label>
                  <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" :class="guided.useArrs ? '' : 'opacity-60'" :title="`Enable ${automationLabel} automation (requires Arr services).`">
                    <input type="checkbox" v-model="guided.useNeutarr" :disabled="!guided.useArrs || !automationKey" class="accent-[var(--app-accent)]" />
                    <span>Enable {{ automationLabel }} (Arrs only)</span>
                  </label>
                  <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" :class="guided.useArrs ? '' : 'opacity-60'" title="Enable Profilarr to sync quality profiles to Sonarr/Radarr (requires Arr services).">
                    <input type="checkbox" v-model="guided.useProfilarr" :disabled="!guided.useArrs" class="accent-[var(--app-accent)]" />
                    <span>Enable Profilarr (Arrs only)</span>
                  </label>
                  <label
                    v-if="guided.stack === 'both'"
                    class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2"
                    :class="guided.useArrs && guided.useNeutarr ? '' : 'opacity-60'"
                    :title="`Create separate ${automationLabel} instances for Debrid and Usenet.`"
                  >
                    <input type="checkbox" v-model="guided.splitNeutarr" :disabled="!guided.useArrs || !guided.useNeutarr" class="accent-[var(--app-accent)]" />
                    <span>Separate {{ automationLabel }} for Debrid + Usenet</span>
                  </label>
                  <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" :class="guided.useArrs ? '' : 'opacity-60'" title="Enable Lidarr for music automation.">
                    <input type="checkbox" v-model="guided.includeMusic" :disabled="!guided.useArrs" class="accent-[var(--app-accent)]" />
                    <span>Include music automation (Lidarr)</span>
                  </label>
                  <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" :class="guided.useArrs ? '' : 'opacity-60'" title="Enable Whisparr for adult content automation.">
                    <input type="checkbox" v-model="guided.includeAdult" :disabled="!guided.useArrs" class="accent-[var(--app-accent)]" />
                    <span>Include adult content automation (Whisparr)</span>
                  </label>
                  <label class="flex items-center gap-2 bg-[var(--app-bg-soft)] rounded-md px-3 py-2" :class="guided.useArrs ? '' : 'opacity-60'" title="Create multiple Sonarr/Radarr instances for different quality tiers.">
                    <input type="checkbox" v-model="guided.multiQuality" :disabled="!guided.useArrs" class="accent-[var(--app-accent)]" />
                    <span>Multiple quality tiers (Sonarr/Radarr)</span>
                  </label>
                </div>

                <div
                  v-if="guided.useNeutarr"
                  class="dumb-panel dumb-panel--quiet mt-2 rounded-md border border-[var(--app-warning)] bg-[var(--app-bg-soft)] p-3 text-xs text-[var(--app-warning)]"
                >
                  <strong>{{ automationLabel }}:</strong> {{ automationGuidance }}
                </div>

                <div v-if="guided.useArrs && guided.multiQuality" class="mt-2 space-y-2">
                  <p class="text-xs text-[var(--app-text-faint)]">
                    Instance names for Sonarr and Radarr (used to pull multiple formats). Add or remove tiers as needed.
                  </p>
                  <div class="space-y-2">
                    <div
                      v-for="(tier, idx) in guided.qualityInstances"
                      :key="`tier-${idx}`"
                      class="flex items-center gap-2"
                    >
                      <input
                        v-model.trim="guided.qualityInstances[idx]"
                        type="text"
                        placeholder="e.g., 1080p"
                        title="Instance name used for Sonarr/Radarr quality tier."
                        class="dumb-control flex-1 rounded-md bg-[var(--app-panel-deep)] border border-[var(--app-border)] px-3 py-2 text-sm text-[var(--app-text)] focus:outline-none focus:ring-2 focus:ring-[var(--app-accent)]"
                      />
                      <button
                        v-if="guided.qualityInstances.length > 1"
                        type="button"
                        class="dumb-button px-2 py-1 rounded bg-[var(--app-bg-soft)] hover:bg-[var(--app-surface-muted)] text-[var(--app-text)] text-xs"
                        @click="guided.qualityInstances.splice(idx, 1)"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    class="dumb-button dumb-button--primary mt-2 px-3 py-1 rounded text-xs"
                    title="Add another quality tier instance."
                    @click="guided.qualityInstances.push('')"
                  >
                    Add tier
                  </button>
                </div>

                <div class="flex justify-end">
                  <button
                    type="button"
                    class="dumb-button dumb-button--primary px-4 py-2 rounded"
                    title="Apply the guided selections to the service list below."
                    @click="applyGuidedSelection"
                  >
                    Apply recommendations
                  </button>
                </div>
              </div>
            </div>

            <!-- Intro Text -->
            <p class="text-[var(--app-text-muted)] space-y-2">
            Choose the services that form your arrangement. Categories describe their role; these services are not all required.
            <br />

            <!-- Emphasized Note -->
            <span class="block mt-4 p-4 rounded-md bg-[var(--app-bg-soft)] border-l-4 border-[var(--app-warning)] text-[var(--app-warning)]">
                <strong>Note:</strong>
                <br />
                Choose the complete arrangement you want DUMB to prepare. The review will distinguish your choices, their required dependencies and optional companions.
                <br />
                You can enable additional services later by relaunching the onboarding process from the settings menu.
            </span>

            <!-- Standard Tips -->
            <span class="block mt-4">
                Each service provides distinct features, so choose what best suits your workflow.
            </span>
            <span v-if="store._capabilities?.optional_only_onboarding" class="block mt-2">
                If you only want companion services, leave these selections empty and click Next.
            </span>

            <!-- Tip Note -->
            <span class="block mt-2 p-3 rounded-md bg-[var(--app-bg-soft)] border-l-4 border-[var(--app-accent)] text-[var(--app-accent)]">
                <strong>Tip:</strong> Expand a category to browse its services, then click a service name to learn more.
            </span>
            </p>


            <!-- Loading / Error States -->
            <div v-if="pending" role="status" class="text-[var(--app-text-faint)] text-center py-10">
                Loading services…
            </div>
            <div v-else-if="error" role="alert" class="text-[var(--app-danger)] text-center">
                Failed to load services
            </div>

            <!-- Service List -->
            <p v-else-if="!serviceCategories.length" role="status" class="text-sm text-[var(--app-text-muted)]">
                No additional core services are available to configure.
            </p>
            <div v-else class="grid grid-cols-1 gap-4">
            <div v-if="serviceCategories.length" class="flex flex-wrap justify-end gap-2">
              <button type="button" class="dumb-button rounded bg-[var(--app-bg-soft)] px-3 py-1 text-sm text-[var(--app-text)] hover:bg-[var(--app-surface-muted)]" @click="setAllCategories(true)">Expand all</button>
              <button type="button" class="dumb-button rounded bg-[var(--app-bg-soft)] px-3 py-1 text-sm text-[var(--app-text)] hover:bg-[var(--app-surface-muted)]" @click="setAllCategories(false)">Collapse all</button>
            </div>
            <ServiceCategory
                v-for="category in serviceCategories"
                :key="category.key"
                v-model="expandedCategories[category.key]"
                :category="category"
                :selected-count="selectedCountFor(category)"
                :invalid-count="invalidCountFor(category)"
            >
            <details
                v-for="service in category.services"
                :key="service.key + '-' + selectedKey"
                class="dumb-panel dumb-panel--quiet group bg-[var(--app-bg-soft)] p-4 rounded-lg border border-[var(--app-border)] hover:shadow-xl transition-shadow"
                :open="selectedNames.includes(service.key)"
            >
                <summary class="flex flex-col sm:flex-row sm:items-center sm:space-x-3 cursor-pointer">
                <div class="flex items-center space-x-3">
                    <label class="inline-flex items-center cursor-pointer">
                    <input
                        type="checkbox"
                        :value="service.key"
                        :aria-label="service.name"
                        v-model="selectedNames"
                        :title="service.descriptionText || service.name"
                        class="h-5 w-5 text-[var(--app-accent)] bg-[var(--app-surface-muted)] border-[var(--app-border)] rounded focus:ring-[var(--app-accent)] focus:ring-2 accent-[var(--app-accent)]"
                    />
                    </label>
                    <span class="font-semibold text-[var(--app-text)] group-open:text-[var(--app-accent)]">
                    {{ service.name }}
                    </span>
                </div>

                <!-- Always-visible Terms line for Emby/Plex -->
                <span
                    v-if="service.hasTosNotice"
                    class="mt-1 sm:mt-0 sm:ml-3 text-xs text-[var(--app-text-faint)]"
                >
                  By enabling {{ service.key === 'emby' ? 'Emby' : 'Plex' }}, you agree to the
                  <a
                    v-if="service.key === 'emby'"
                    href="https://emby.media/terms.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="underline"
                  >Emby Terms of Service</a>
                  <a
                    v-else
                    href="https://www.plex.tv/about/privacy-legal/plex-terms-of-service/"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="underline"
                  >Plex Terms of Service</a>.
                </span>
                </summary>

                <div class="mt-3 text-[var(--app-text-faint)] prose prose-sm">
                <ServiceDescription :text="service.description" />

                <div
                  v-if="service.key === automationKey && selectedNames.includes(automationKey)"
                  class="dumb-panel dumb-panel--quiet mt-3 rounded-md border border-[var(--app-warning)] bg-[var(--app-bg-soft)] p-3 text-xs text-[var(--app-warning)]"
                >
                  <strong>{{ automationLabel }}:</strong> {{ automationGuidance }}
                </div>

                <!-- Show currently enabled instances from existing config, if any -->
                <div v-if="service.supports_instances && existingInstanceNamesLC(service.key).size" class="mt-3">
                  <div class="text-s text-[var(--app-accent)] mb-1">Existing instances:</div>
                  <ul class="text-s text-[var(--app-accent)] list-disc pl-5">
                    <li v-for="name in Array.from(existingInstanceNamesLC(service.key))" :key="name">
                      <span class="font-mono">{{ name }}</span>
                    </li>
                  </ul>
                </div>
                </div>

                <!-- Instances UI: shows only if selected and backend supports instances -->
                <div
                  v-if="selectedNames.includes(service.key) && service.supports_instances"
                  class="dumb-panel dumb-panel--quiet mt-4 p-3 rounded-md bg-[var(--app-surface)] border border-[var(--app-border)]"
                >
                  <div class="flex items-center justify-between mb-2">
                    <label class="text-sm text-[var(--app-text-muted)]">Instances</label>
                    <button type="button" @click="addInstance(service.key)" class="dumb-button dumb-button--primary text-xs px-2 py-1 rounded" title="Add another instance of this service.">
                      Add another instance
                    </button>
                  </div>

                  <div class="space-y-3">
                    <div
                      v-for="(inst, idx) in instancesFor(service.key)"
                      :key="service.key + '-' + idx"
                      class="dumb-panel dumb-panel--quiet p-3 rounded-md bg-[var(--app-panel-deep)] border border-[var(--app-border)]"
                    >
                      <div class="flex items-center gap-3">
                        <input
                          v-model.trim="inst.instance_name"
                          :aria-label="service.name + ' instance ' + (idx + 1) + ' name'"
                          type="text"
                          placeholder="e.g., TV, Anime, Movies"
                          title="Instance name used to create a separate service configuration."
                          class="dumb-control flex-1 rounded-md bg-[var(--app-panel-deep)] border border-[var(--app-border)] px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[var(--app-accent)]"
                          maxlength="64"
                        />
                        <button
                          v-if="instancesFor(service.key).length > 1"
                          type="button"
                          class="dumb-button text-xs px-2 py-1 rounded bg-[var(--app-bg-soft)] hover:bg-[var(--app-surface-muted)] text-[var(--app-text)]"
                          @click="removeInstance(service.key, idx)"
                          title="Remove this instance."
                        >Remove</button>
                      </div>
                    </div>
                  </div>

                  <p v-if="hasEmptyInstanceName(service.key)" class="text-xs text-[var(--app-warning)] mt-2">
                    Please enter an instance name for all {{ service.name }} instances.
                  </p>
                  <p v-else-if="hasDupInstance(service.key)" class="text-xs text-[var(--app-warning)] mt-2">
                    Duplicate instance names detected for {{ service.name }} (includes existing instances). Please make them unique.
                  </p>
                </div>
            </details>
            </ServiceCategory>
            </div>
        </div>
    </section>
</template>
