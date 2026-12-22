<script setup>
import { useLocalStorage } from '@vueuse/core'
import { useStatusStore } from '~/stores/status.js'
import { useUiStore } from '~/stores/ui.js'
import { orderServicesByPreference } from '~/helper/serviceOrder.js'
import { serviceBrandUrl } from '~/helper/serviceBrands.js'
import { serviceDisplayName } from '~/helper/cliDebridIdentity.js'
import { dashboardInstallableNames } from '~/helper/dashboardUpdates.js'
import { useDashboardPreferences } from '~/composables/useDashboardPreferences.js'
import useService from '~/services/useService.js'

const processesStore = useProcessesStore()
const statusStore = useStatusStore()
const uiStore = useUiStore()
const router = useRouter()
const dashboardUpdateRows = useState('dashboardUpdateRows', () => [])
const dashboardUpdatesPanelOpen = useState('dashboardUpdatesPanelOpen', () => false)
const { showMap } = useDashboardPreferences()
const { processService } = useService()

const showAllServices = useLocalStorage('sidebar.showAllServices', false)
const compactMode = useLocalStorage('sidebar.compactMode', false)
const minimalMode = useLocalStorage('dumb.minimalMode', false)
const toolsOpen = useLocalStorage('sidebar.toolsOpen', false)
const autoHideOnNavigation = useLocalStorage('sidebar.autoHideOnNavigation', true)
const servicesDropdown = ref(true)
const logsDropdown = ref(true)
const serviceSearch = ref('')
const quickFilter = ref('all')
const savedViews = useLocalStorage('sidebar.savedViews', [])
const activeSavedViewId = useLocalStorage('sidebar.activeSavedViewId', '')
const savedViewNameDialog = ref(null)
const savedViewName = ref('')
const savedViewNameError = ref('')
const serviceShortcuts = useLocalStorage('sidebar.serviceShortcuts', {})
const failedServiceLogos = ref({})
const paletteOpen = ref(false)
const paletteQuery = ref('')
const palette = ref(null)
const paletteInput = ref(null)
const paletteCursor = ref(0)
watch(paletteOpen, open => {
  if (open) {
    paletteQuery.value = ''
    palette.value?.showModal()
    nextTick(() => paletteInput.value?.focus({ preventScroll: true }))
  } else {
    palette.value?.close()
    pendingShortcutProcess.value = ''
  }
})
watch(paletteQuery, () => { paletteCursor.value = 0 })
const pendingShortcutProcess = ref('')
const sidebarPrefsHydrating = ref(true)
const aiAssistantSupported = ref(false)
let sidebarPrefsSaveTimer = null

const emit = defineEmits(['toggleSideBar'])

const normalizeValue = (value) => String(value || '').toLowerCase().trim()

const buildSidebarPreferencesPayload = () => ({
  show_all_services: !!showAllServices.value,
  compact_mode: !!compactMode.value,
  tools_open: !!toolsOpen.value,
  auto_hide_on_navigation: autoHideOnNavigation.value !== false,
  quick_filter: quickFilter.value,
  service_search: String(serviceSearch.value || ''),
  saved_views: Array.isArray(savedViews.value) ? savedViews.value : [],
  active_saved_view_id: String(activeSavedViewId.value || ''),
  service_shortcuts: serviceShortcuts.value && typeof serviceShortcuts.value === 'object'
    ? serviceShortcuts.value
    : {},
  geek_mode: !!uiStore.sidebarPreferences?.geek_mode,
})

const applySidebarPreferences = (prefs) => {
  if (!prefs || typeof prefs !== 'object') return
  showAllServices.value = prefs.show_all_services === true
  compactMode.value = prefs.compact_mode === true
  toolsOpen.value = prefs.tools_open === true
  autoHideOnNavigation.value = prefs.auto_hide_on_navigation !== false
  serviceSearch.value = String(prefs.service_search || '')
  quickFilter.value = String(prefs.quick_filter || 'all')
  savedViews.value = Array.isArray(prefs.saved_views) ? prefs.saved_views : []
  activeSavedViewId.value = String(prefs.active_saved_view_id || '')
  serviceShortcuts.value = prefs.service_shortcuts && typeof prefs.service_shortcuts === 'object'
    ? prefs.service_shortcuts
    : {}
}

const scheduleSidebarPreferencesSave = () => {
  if (sidebarPrefsHydrating.value) return
  if (sidebarPrefsSaveTimer) clearTimeout(sidebarPrefsSaveTimer)
  sidebarPrefsSaveTimer = setTimeout(async () => {
    sidebarPrefsSaveTimer = null
    try {
      await uiStore.saveSidebarPreferences(buildSidebarPreferencesPayload())
    } catch (error) {
      console.warn('Failed to persist sidebar preferences:', error)
    }
  }, 350)
}

const allServices = computed(() => processesStore.getProcessesList || [])
const availableUpdateCount = computed(() => dashboardInstallableNames(dashboardUpdateRows.value).length)

const openUpdatesFromSidebar = async () => {
  if (router.currentRoute.value.name !== 'index') await router.push({ name: 'index' })
  dashboardUpdatesPanelOpen.value = true
  closeSidebar()
  await nextTick()
  document.getElementById('dashboard-updates')?.scrollIntoView({
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    block: 'start',
  })
}

const baseServices = computed(() => {
  return showAllServices.value
    ? processesStore.getProcessesList
    : processesStore.enabledProcesses
})

const savedViewsList = computed(() => (Array.isArray(savedViews.value) ? savedViews.value : []))

const statusForService = (service) => {
  const name = service?.process_name || service?.name
  return statusStore.statusForService?.(service) ?? statusStore.statusByName.get(name) ?? {}
}

const isUnhealthyStatus = (snapshot) => (
  snapshot?.health_status === 'unhealthy'
  || (!snapshot?.health_status && snapshot?.healthy === false)
)

const matchesSearch = (service, needle) => {
  if (!needle) return true
  const text = normalizeValue([
    service?.process_name,
    service?.name,
    service?.config_key,
    serviceDisplayName(service),
  ].filter(Boolean).join(' '))
  return text.includes(needle)
}

const matchesQuickFilter = (service) => {
  if (quickFilter.value === 'all') return true
  const snapshot = statusForService(service)
  if (quickFilter.value === 'running') return snapshot.status === 'running'
  if (quickFilter.value === 'stopped') return snapshot.status === 'stopped'
  if (quickFilter.value === 'unhealthy') return isUnhealthyStatus(snapshot)
  return true
}

const services = computed(() => {
  const needle = normalizeValue(serviceSearch.value)
  const source = minimalMode.value ? processesStore.enabledProcesses : baseServices.value
  const ordered = orderServicesByPreference(source, uiStore.sidebarPreferences?.service_order || [])
  if (minimalMode.value) return ordered
  return ordered.filter((service) =>
    matchesSearch(service, needle) && matchesQuickFilter(service)
  )
})

const quickFilterItems = computed(() => {
  const all = baseServices.value
  const running = all.filter((s) => statusForService(s).status === 'running').length
  const stopped = all.filter((s) => statusForService(s).status === 'stopped').length
  const unhealthy = all.filter((s) => isUnhealthyStatus(statusForService(s))).length
  return [
    { key: 'all', label: 'All', count: all.length },
    { key: 'running', label: 'Running', count: running },
    { key: 'stopped', label: 'Stopped', count: stopped },
    { key: 'unhealthy', label: 'Unhealthy', count: unhealthy },
  ]
})

const paletteItems = computed(() => {
  const needle = normalizeValue(paletteQuery.value)
  return (allServices.value || [])
    .filter((service) => matchesSearch(service, needle))
    .slice(0, 30)
})
watch(paletteItems, items => {
  if (paletteCursor.value >= items.length) paletteCursor.value = Math.max(0, items.length - 1)
})
const loadSidebarCapabilities = async () => {
  try {
    const caps = await processService.getCapabilities()
    aiAssistantSupported.value = caps?.ai_diagnostics === true
  } catch {
    aiAssistantSupported.value = false
  }
}
watch(minimalMode, enabled => {
  if (enabled) {
    toolsOpen.value = false
    paletteOpen.value = false
  } else {
    void loadSidebarCapabilities()
  }
})

const statusClass = (service) => {
  const snapshot = statusForService(service)
  if (isUnhealthyStatus(snapshot)) return 'bg-rose-400'
  if (snapshot.health_status === 'degraded') return 'bg-amber-400'
  if (snapshot.health_status === 'starting') return 'bg-sky-400'
  if (snapshot.status === 'running') return 'bg-emerald-400'
  if (snapshot.status === 'stopped') return 'bg-slate-500'
  return 'bg-slate-600'
}

const sidebarLogoUrl = (service) => {
  const key = String(service?.config_key || service?.process_name || service?.name || '').toLowerCase()
  return failedServiceLogos.value[key] ? '' : serviceBrandUrl(service)
}

const markSidebarLogoFailed = (service) => {
  const key = String(service?.config_key || service?.process_name || service?.name || '').toLowerCase()
  failedServiceLogos.value = { ...failedServiceLogos.value, [key]: true }
}

const saveCurrentView = () => {
  savedViewName.value = ''
  savedViewNameError.value = ''
  savedViewNameDialog.value?.showModal()
  nextTick(() => savedViewNameDialog.value?.querySelector('input')?.focus())
}

const confirmSaveCurrentView = () => {
  const name = savedViewName.value.trim()
  if (!name) {
    savedViewNameError.value = 'Enter a name with at least one visible character.'
    return
  }
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const next = {
    id,
    name,
    showAllServices: !!showAllServices.value,
    compactMode: !!compactMode.value,
    search: serviceSearch.value || '',
    quickFilter: quickFilter.value,
  }
  savedViews.value = [...savedViewsList.value, next].slice(-20)
  activeSavedViewId.value = id
  savedViewNameDialog.value?.close()
}

const statusLabel = (service) => {
  const snapshot = statusForService(service)
  if (isUnhealthyStatus(snapshot)) return 'Unhealthy'
  if (snapshot.health_status === 'degraded') return 'Degraded'
  if (snapshot.health_status === 'starting') return 'Starting'
  if (snapshot.status === 'running') return 'Running'
  if (snapshot.status === 'stopped') return 'Stopped'
  return 'Status unavailable'
}

const applySavedViewById = (id) => {
  const view = savedViewsList.value.find((item) => item.id === id)
  if (!view) return
  showAllServices.value = !!view.showAllServices
  compactMode.value = !!view.compactMode
  serviceSearch.value = String(view.search || '')
  quickFilter.value = String(view.quickFilter || 'all')
  activeSavedViewId.value = view.id
}

const deleteActiveSavedView = () => {
  const id = activeSavedViewId.value
  if (!id) return
  savedViews.value = savedViewsList.value.filter((item) => item.id !== id)
  activeSavedViewId.value = ''
}

const normalizeShortcutCombo = (input) => {
  if (!input) return ''
  const raw = String(input).toLowerCase().trim()
  if (!raw) return ''
  const parts = raw
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean)
  if (!parts.length) return ''

  const modifiers = {
    ctrl: false,
    meta: false,
    alt: false,
    shift: false,
  }
  let key = ''

  parts.forEach((part) => {
    if (part === 'control') modifiers.ctrl = true
    else if (part === 'cmd' || part === 'command') modifiers.meta = true
    else if (part in modifiers) modifiers[part] = true
    else if (!key) key = part
  })

  if (!key) return ''
  const ordered = []
  if (modifiers.ctrl) ordered.push('ctrl')
  if (modifiers.meta) ordered.push('meta')
  if (modifiers.alt) ordered.push('alt')
  if (modifiers.shift) ordered.push('shift')
  ordered.push(key)
  return ordered.join('+')
}

const comboFromEvent = (event) => {
  const key = String(event?.key || '').toLowerCase()
  if (!key || ['control', 'meta', 'alt', 'shift'].includes(key)) return ''
  const combo = []
  if (event.ctrlKey) combo.push('ctrl')
  if (event.metaKey) combo.push('meta')
  if (event.altKey) combo.push('alt')
  if (event.shiftKey) combo.push('shift')
  combo.push(key)
  return combo.join('+')
}

const assignedShortcutFor = (service) => {
  const processName = service?.process_name
  if (!processName) return ''
  const entries = Object.entries(serviceShortcuts.value || {})
  const found = entries.find(([, value]) => String(value || '') === String(processName))
  return found ? found[0] : ''
}

const bindShortcutFor = (service) => {
  if (!service?.process_name) return
  pendingShortcutProcess.value = service.process_name
}

const assignShortcutComboToProcess = (processName, combo) => {
  if (!processName || !combo) return
  const hasModifier = combo.includes('ctrl+') || combo.includes('meta+') || combo.includes('alt+') || combo.includes('shift+')
  if (!hasModifier) return
  const blockedCombos = new Set(['ctrl+k', 'meta+k'])
  if (blockedCombos.has(combo)) return
  const next = { ...(serviceShortcuts.value || {}) }
  Object.keys(next).forEach((key) => {
    if (String(next[key] || '') === String(processName) || key === combo) {
      delete next[key]
    }
  })
  next[combo] = processName
  serviceShortcuts.value = next
}

const clearShortcutFor = (service) => {
  const combo = assignedShortcutFor(service)
  if (!combo) return
  const next = { ...(serviceShortcuts.value || {}) }
  delete next[combo]
  serviceShortcuts.value = next
}

const openService = (service) => {
  if (!service?.process_name) return
  router.push({ name: 'services-serviceId', params: { serviceId: service.process_name } })
  closeSidebar()
}

const openServiceByProcessName = (processName) => {
  if (!processName) return
  const target = (allServices.value || []).find((service) => service?.process_name === processName)
  if (!target) return
  openService(target)
}

const migrateLegacyShortcuts = () => {
  const current = serviceShortcuts.value || {}
  const keys = Object.keys(current)
  if (!keys.length) return
  let changed = false
  const next = {}
  keys.forEach((key) => {
    const processName = current[key]
    if (!processName) return
    if (/^[1-9]$/.test(key)) {
      next[`alt+${key}`] = processName
      changed = true
      return
    }
    const normalized = normalizeShortcutCombo(key)
    if (normalized && normalized !== key) changed = true
    if (normalized) next[normalized] = processName
  })
  if (changed) {
    serviceShortcuts.value = next
  }
}

const onGlobalKeydown = (event) => {
  const target = event?.target
  const tagName = String(target?.tagName || '').toLowerCase()
  const inEditable = !!target?.isContentEditable || tagName === 'input' || tagName === 'textarea' || tagName === 'select'

  const isPaletteShortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k'
  const shortcutCombo = comboFromEvent(event)
  const mappedService = shortcutCombo ? serviceShortcuts.value?.[shortcutCombo] : ''

  if (pendingShortcutProcess.value) {
    if (event.key === 'Escape') {
      event.preventDefault()
      pendingShortcutProcess.value = ''
      return
    }
    const captureCombo = comboFromEvent(event)
    if (!captureCombo) return
    event.preventDefault()
    assignShortcutComboToProcess(pendingShortcutProcess.value, captureCombo)
    pendingShortcutProcess.value = ''
    return
  }

  if (isPaletteShortcut && !inEditable && !minimalMode.value) {
    event.preventDefault()
    paletteOpen.value = !paletteOpen.value
  } else if (mappedService && !inEditable) {
    event.preventDefault()
    openServiceByProcessName(mappedService)
  } else if (event.key === 'Escape' && !event.defaultPrevented) {
    if (paletteOpen.value) paletteOpen.value = false
    else if (window.matchMedia('(max-width: 767px)').matches) toggleSideBar(false)
  }
}

const onPaletteKeydown = (event) => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!paletteItems.value.length) return
    event.preventDefault()
    const direction = event.key === 'ArrowDown' ? 1 : -1
    paletteCursor.value = (paletteCursor.value + paletteItems.value.length + direction) % paletteItems.value.length
    document.getElementById(`palette-option-${paletteCursor.value}`)?.scrollIntoView({ block: 'nearest' })
    return
  }
  if (event.key === 'Enter' && paletteItems.value.length) {
    event.preventDefault()
    const service = paletteItems.value[paletteCursor.value]
    if (service) {
      paletteOpen.value = false
      openService(service)
    }
  }
}

const projectName = computed(() => processesStore.projectName)
const toggleServicesDropdown = () => { servicesDropdown.value = !servicesDropdown.value }
const toggleLogsDropdown = () => { logsDropdown.value = !logsDropdown.value }
const toggleSideBar = (value) => emit('toggleSideBar', value)
const closeSidebar = () => {
  if (autoHideOnNavigation.value !== false || window.matchMedia('(max-width: 767px)').matches) toggleSideBar(false)
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeydown)
  if (!minimalMode.value) void loadSidebarCapabilities()
  ;(async () => {
    try {
      const prefs = await uiStore.getSidebarPreferences()
      applySidebarPreferences(prefs)
    } catch (error) {
      console.warn('Failed to hydrate sidebar preferences from config:', error)
    } finally {
      migrateLegacyShortcuts()
      if (activeSavedViewId.value) {
        applySavedViewById(activeSavedViewId.value)
      }
      sidebarPrefsHydrating.value = false
    }
  })()
})

onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
  if (sidebarPrefsSaveTimer) {
    clearTimeout(sidebarPrefsSaveTimer)
    sidebarPrefsSaveTimer = null
  }
})

watch([
  showAllServices,
  compactMode,
  toolsOpen,
  autoHideOnNavigation,
  quickFilter,
  serviceSearch,
  savedViews,
  activeSavedViewId,
  serviceShortcuts,
], () => {
  scheduleSidebarPreferencesSave()
}, { deep: true })
</script>

<template>
  <nav aria-label="Main"
    class="app-sidebar h-full w-full border-r overflow-y-auto flex flex-col"
  >
    <div class="sidebar-scroll-content flex flex-col gap-2 px-3">
      <NuxtLink
        :to="{ name: 'index' }"
        class="sidebar-brand-link flex items-center gap-3"
        @click="closeSidebar"
      >
        <img
          src="/images/dumb-logo.png"
          alt=""
          class="h-9 w-9 rounded-full"
        />
        <span class="flex flex-col items-start">
          <span class="sidebar-brand-name">{{ projectName }}</span>
          <span class="sidebar-brand-caption">Media control</span>
        </span>
      </NuxtLink>

      <button v-if="!minimalMode" class="palette-trigger" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k" title="Command palette (Ctrl/Cmd + K)" @click="paletteOpen = true">
        <span class="material-symbols-rounded !text-[19px]" aria-hidden="true">search</span>
        Find service
        <kbd aria-hidden="true">Ctrl K</kbd>
      </button>
      <div class="sidebar-primary-nav" role="group" aria-label="Workspace">
        <NuxtLink :to="{ name: 'index' }" exact-active-class="sidebar-service-link--active" class="nav-item" @click="closeSidebar">
          <span class="material-symbols-rounded !text-[20px]" aria-hidden="true">space_dashboard</span>
          Dashboard
        </NuxtLink>
        <NuxtLink v-if="showMap" :to="{ name: 'process-map' }" active-class="sidebar-service-link--active" class="nav-item" @click="closeSidebar">
          <span class="material-symbols-rounded !text-[20px]" aria-hidden="true">device_hub</span>
          Live service map
        </NuxtLink>
        <button
          type="button"
          class="nav-item sidebar-updates-link"
          :class="{ 'sidebar-service-link--active': dashboardUpdatesPanelOpen && router.currentRoute.value.name === 'index' }"
          :aria-label="availableUpdateCount ? `Service updates, ${availableUpdateCount} available` : 'Service updates'"
          @click="openUpdatesFromSidebar"
        >
          <span class="material-symbols-rounded !text-[20px]" aria-hidden="true">system_update_alt</span>
          <span>Updates</span>
          <span
            v-if="availableUpdateCount"
            class="sidebar-updates-count"
            aria-hidden="true"
          >{{ availableUpdateCount }}</span>
        </button>
        <NuxtLink
          v-if="aiAssistantSupported"
          :to="{ name: 'ai' }"
          class="nav-item" active-class="sidebar-service-link--active"
          title="Open stack-wide AI diagnostics."
          @click="closeSidebar"
        >
          <span aria-hidden="true" class="material-symbols-rounded !text-[20px]">psychology</span>
          <span class="font-semibold">Stack AI Assist</span>
        </NuxtLink>
      </div>

      <div>
        <button class="nav-item group w-full" :aria-expanded="servicesDropdown" @click="toggleServicesDropdown">
          <span class="flex items-center gap-2 grow">
            <span aria-hidden="true" class="material-symbols-rounded !text-[20px]">stacks</span>
            <span class="font-semibold">Services</span>
          </span>
          <span aria-hidden="true" :class="[servicesDropdown ? 'rotate-180' : 'rotate-0']" class="material-symbols-rounded group-hover:scale-105 transform transition ease-in-out">expand_more</span>
        </button>

        <div v-if="servicesDropdown" class="px-2">
          <div v-if="!minimalMode" class="sidebar-tools-panel">
            <button class="sidebar-tools-trigger" :aria-expanded="toolsOpen" @click="toolsOpen = !toolsOpen">
              <span class="flex items-center gap-1">
                <span aria-hidden="true" class="material-symbols-rounded !text-[14px]">tune</span>
                <span>Sidebar tools</span>
              </span>
              <span aria-hidden="true" class="material-symbols-rounded !text-[16px]">{{ toolsOpen ? 'expand_less' : 'expand_more' }}</span>
            </button>

            <div v-if="toolsOpen" class="sidebar-tools-content">
              <div class="sidebar-filter-grid" role="group" aria-label="Filter services by state">
                <button
                  v-for="item in quickFilterItems"
                  :key="item.key"
                  class="sidebar-filter-chip"
                  :class="{ 'sidebar-filter-chip--active': quickFilter === item.key }"
                  :aria-pressed="quickFilter === item.key" @click="quickFilter = item.key"
                >
                  {{ item.label }} ({{ item.count }})
                </button>
              </div>

              <div class="sidebar-control-list">
                <label class="sidebar-control-row">
                  <span>Show Disabled</span>
                  <input type="checkbox" aria-label="Show disabled" v-model="showAllServices" class="sidebar-checkbox" />
                </label>
                <label class="sidebar-control-row">
                  <span>Compact mode</span>
                  <input type="checkbox" aria-label="Compact mode" v-model="compactMode" class="sidebar-checkbox" />
                </label>
                <label
                  class="sidebar-control-row"
                  title="Hide the sidebar after opening DUMB, Stack AI Assist, RTL, or a service."
                >
                  <span>Auto-hide on navigation</span>
                  <input
                    aria-label="Auto-hide on navigation" v-model="autoHideOnNavigation"
                    type="checkbox"
                    class="sidebar-checkbox"
                  />
                </label>
              </div>

              <div class="sidebar-saved-views">
                <div class="sidebar-saved-views__label">Saved views</div>
                <select
                  v-model="activeSavedViewId" aria-label="Saved views"
                  class="sidebar-select"
                  @change="applySavedViewById(activeSavedViewId)"
                >
                  <option value="">Select saved view</option>
                  <option v-for="view in savedViewsList" :key="view.id" :value="view.id">{{ view.name }}</option>
                </select>
                <div class="sidebar-saved-views__actions">
                  <button class="sidebar-mini-button" @click="saveCurrentView">
                    <span class="material-symbols-rounded !text-[14px]">save</span>
                    <span>Save</span>
                  </button>
                  <button
                    class="sidebar-mini-button"
                    :disabled="!activeSavedViewId"
                    @click="deleteActiveSavedView"
                  >
                    <span class="material-symbols-rounded !text-[14px]">delete</span>
                    <span>Delete</span>
                  </button>
                </div>
              </div>

            </div>
          </div>

          <label v-if="!minimalMode" class="sidebar-service-search">
            <span class="material-symbols-rounded" aria-hidden="true">search</span>
            <span class="sr-only">Filter services</span>
            <input v-model="serviceSearch" type="search" placeholder="Find a service" />
            <span class="sidebar-result-count">{{ services.length }}</span>
          </label>

          <NuxtLink
            v-for="service in services"
            :key="service.process_name"
            :data-service-name="service.process_name"
            :to="{ name: 'services-serviceId', params: { serviceId: service.process_name } }"
            active-class="sidebar-service-link--active"
            class="sidebar-service-link"
            :title="serviceDisplayName(service)"
            :aria-label="`${serviceDisplayName(service)}, ${statusLabel(service)}`"
            :class="[
              { 'sidebar-service-link--compact': compactMode || minimalMode, 'sidebar-service-link--low-resource': minimalMode },
              { 'text-gray-500 italic': service?.config?.enabled !== true && service?.config?.enabled !== 'true' },
            ]"
            @click="closeSidebar"
          >
            <span class="sidebar-service-link__content">
              <span class="sidebar-service-link__identity">
                <span class="sidebar-service-link__logo" aria-hidden="true">
                  <img v-if="sidebarLogoUrl(service)" :src="sidebarLogoUrl(service)" alt="" loading="lazy" decoding="async" @error="markSidebarLogoFailed(service)" />
                  <span v-else class="material-symbols-rounded">deployed_code</span>
                </span>
                <span class="sidebar-service-link__status" :class="statusClass(service)" aria-hidden="true"></span>
                <span class="sidebar-service-link__name">{{ serviceDisplayName(service) }}</span>
              </span>
            </span>
          </NuxtLink>

          <div v-if="!services.length" class="text-xs text-slate-400 px-2 py-2" role="status">
            <template v-if="processesStore.processesLoading">Loading services…</template>
            <template v-else-if="processesStore.processesLoadError">Services unavailable.</template>
            <template v-else-if="!baseServices.length">No services available.</template>
            <template v-else>No services match current filters.</template>
          </div>
        </div>
      </div>

      <div>
        <button class="nav-item group w-full" :aria-expanded="logsDropdown" @click="toggleLogsDropdown">
          <span class="flex items-center gap-2 grow">
            <span aria-hidden="true" class="material-symbols-rounded !text-[20px]">data_object</span>
            <span class="font-semibold">Realtime Logs</span>
          </span>
          <span aria-hidden="true" :class="[logsDropdown ? 'rotate-180' : 'rotate-0']" class="material-symbols-rounded group-hover:scale-105 transform transition ease-in-out">expand_more</span>
        </button>
        <div v-if="logsDropdown" class="px-2">
          <NuxtLink :to="{ name: 'rtl' }" active-class="sidebar-service-link--active" class="sidebar-log-link" @click="closeSidebar">
            <span class="material-symbols-rounded" aria-hidden="true">subject</span>
            <span>Logs</span>
            <span class="material-symbols-rounded sidebar-log-link__arrow" aria-hidden="true">arrow_forward</span>
          </NuxtLink>
        </div>
      </div>
    </div>

    <div class="sidebar-bottom-menu" role="group" aria-label="Preferences">
      <div class="sidebar-bottom-menu__eyebrow">Preferences</div>
      <button class="sidebar-preference-row" type="button" role="switch" :aria-checked="minimalMode" @click="minimalMode = !minimalMode">
        <span class="sidebar-preference-row__icon material-symbols-rounded" aria-hidden="true">memory</span>
        <span class="sidebar-preference-row__copy">
          <span>Minimal mode</span>
          <span class="sidebar-preference-row__hint">Less polling &amp; motion · Raspberry Pi</span>
        </span>
        <span class="sidebar-switch" :data-on="minimalMode" aria-hidden="true"><span /></span>
      </button>
    </div>

    <dialog ref="savedViewNameDialog" aria-labelledby="saved-view-name-title" class="saved-view-dialog dumb-menu" @click.self="savedViewNameDialog?.close()">
      <form class="saved-view-form" @submit.prevent="confirmSaveCurrentView">
        <div>
          <h2 id="saved-view-name-title">Save this view</h2>
          <p>Keep these service filters and display options for later.</p>
        </div>
        <label for="saved-view-name">View name</label>
        <input id="saved-view-name" v-model="savedViewName" class="dumb-control" type="text" maxlength="60" required autofocus placeholder="For example: Running services" :aria-invalid="Boolean(savedViewNameError)" aria-describedby="saved-view-name-error" @input="savedViewNameError = ''" />
        <p v-if="savedViewNameError" id="saved-view-name-error" class="saved-view-error" role="alert">{{ savedViewNameError }}</p>
        <div class="saved-view-actions">
          <button type="button" class="dumb-button" @click="savedViewNameDialog?.close()">Cancel</button>
          <button type="submit" class="dumb-button dumb-button--primary">Save view</button>
        </div>
      </form>
    </dialog>

    <dialog ref="palette" aria-label="Command palette" class="service-palette dumb-menu" @cancel="paletteOpen = false" @click.self="paletteOpen = false">
      <div>
        <div class="p-3 border-b border-slate-700">
          <div class="flex items-center gap-2">
            <input ref="paletteInput" v-model="paletteQuery" type="search" class="min-w-0 flex-1 p-2 rounded-lg" aria-label="Find service" placeholder="Jump to service..." :aria-activedescendant="paletteItems.length ? `palette-option-${paletteCursor}` : undefined" @keydown="onPaletteKeydown" />
            <button type="button" class="p-2 rounded-lg hover:bg-slate-800" aria-label="Close command palette" @click="paletteOpen = false">
              <span class="material-symbols-rounded" aria-hidden="true">close</span>
            </button>
          </div>
          <div v-if="pendingShortcutProcess" class="mt-2 text-xs text-amber-300">
            Press shortcut keys now for <span class="text-amber-200">{{ pendingShortcutProcess }}</span> (Esc to cancel).
          </div>
        </div>
        <div class="max-h-[60vh] overflow-auto p-2">
          <div
            v-for="(service, index) in paletteItems"
            :key="`palette-${service.process_name}`"
            :id="`palette-option-${index}`"
            class="w-full rounded px-2 hover:bg-slate-800 flex items-center gap-2"
            :class="{ 'bg-slate-800': paletteCursor === index }"
            @mouseenter="paletteCursor = index"
          >
            <button class="flex-1 justify-start py-3 min-w-0" @click="paletteOpen = false; openService(service)">
              <span class="inline-block h-2 w-2 shrink-0 rounded-full" :class="statusClass(service)" aria-hidden="true"></span>
              <span class="truncate">{{ serviceDisplayName(service) }}</span>
              <span class="sr-only">{{ statusLabel(service) }}</span>
            </button>
            <span class="flex items-center gap-1">
              <button
                class="text-[10px] px-1.5 py-0.5 rounded border border-slate-700 text-slate-400 hover:text-slate-200 hover:border-slate-500"
                :title="assignedShortcutFor(service) ? `Clear ${assignedShortcutFor(service)}` : 'Assign service shortcut'"
                @click.stop="pendingShortcutProcess === service.process_name ? (pendingShortcutProcess = '') : (assignedShortcutFor(service) ? clearShortcutFor(service) : bindShortcutFor(service))"
              >
                {{ pendingShortcutProcess === service.process_name ? 'Press keys...' : (assignedShortcutFor(service) || 'Bind') }}
              </button>
              <span class="text-xs text-slate-500">{{ service.config_key }}</span>
            </span>
          </div>
              <div v-if="!paletteItems.length" class="text-sm text-slate-500 px-2 py-4">
            No matching services.
          </div>
        </div>
      </div>
    </dialog>
  </nav>
</template>

<style scoped>
.app-sidebar {
  font-family: "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
  scrollbar-width: thin;
  scroll-padding-top: 5.5rem;
  border-color: color-mix(in srgb, var(--app-border) 72%, transparent);
  background:
    radial-gradient(ellipse at 18% 0%, color-mix(in srgb, var(--dashboard-signal) 7%, transparent), transparent 44%),
    linear-gradient(180deg, var(--app-bg-soft), var(--app-bg) 56%);
}
.sidebar-scroll-content { padding-bottom: 1.25rem; }
.sidebar-brand-link {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--app-bg-soft);
  height: 5.25rem;
  margin: 0 -.75rem;
  padding-inline: 1.25rem 1rem;
  border-bottom: 1px solid var(--app-border-soft);
}
.sidebar-brand-link img { box-shadow: 0 0 0 1px color-mix(in srgb, var(--dashboard-signal) 28%, transparent), 0 0 1.25rem color-mix(in srgb, var(--dashboard-signal) 18%, transparent); }
.sidebar-brand-caption { font-size: .75rem; color: var(--app-text-muted); }
.palette-trigger {
  min-height: 2.85rem;
  padding-inline: .8rem;
  border-color: color-mix(in srgb, var(--dashboard-signal) 22%, var(--app-border-soft));
  border-radius: .82rem;
  background: color-mix(in srgb, var(--app-surface) 75%, var(--app-bg));
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 4%);
}
.palette-trigger > .material-symbols-rounded { color: var(--dashboard-signal); }
.sidebar-primary-nav { display: grid; gap: .28rem; }
.nav-item, .palette-trigger {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: .65rem;
  min-height: 2.8rem;
  padding: .55rem .8rem;
  border: 1px solid transparent;
  border-radius: .78rem;
  font-size: .9rem;
  font-weight: 600;
  color: var(--app-text-muted);
  text-decoration: none;
  transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease, transform 150ms ease;
}
.palette-trigger {
  background: var(--app-bg);
  border: 1px solid var(--app-border-soft);
  font-size: .84rem;
  font-weight: 400;
  margin-block: .7rem;
}
.palette-trigger kbd {
  margin-left: auto;
  border: 1px solid var(--app-border-soft);
  border-radius: .3rem;
  padding: .1rem .3rem;
  font: inherit;
  font-size: .7rem;
}
.nav-item:hover, .palette-trigger:hover { background: color-mix(in srgb, var(--dashboard-signal) 7%, var(--app-surface)); color: var(--app-text); border-color: color-mix(in srgb, var(--dashboard-signal) 18%, var(--app-border-soft)); }
.sidebar-updates-link { width: 100%; text-align: left; }
.sidebar-updates-count { display: inline-flex; min-width: 1.25rem; height: 1.25rem; align-items: center; justify-content: center; margin-left: auto; padding-inline: .35rem; border: 1px solid color-mix(in srgb, var(--dashboard-ok) 38%, transparent); border-radius: 999px; background: color-mix(in srgb, var(--dashboard-ok) 12%, var(--app-bg)); color: var(--dashboard-ok); font-size: .68rem; font-variant-numeric: tabular-nums; }
.app-sidebar .sidebar-service-link--active {
  color: var(--dashboard-signal);
  background: color-mix(in srgb, var(--dashboard-signal) 12%, var(--app-surface));
  border-color: color-mix(in srgb, var(--dashboard-signal) 25%, var(--app-border-soft));
  box-shadow: inset 3px 0 var(--dashboard-signal), 0 5px 16px color-mix(in srgb, var(--dashboard-signal) 5%, transparent);
}
.sidebar-tools-panel {
  margin: .25rem 0 .45rem;
  overflow: hidden;
  border: 1px solid var(--app-border-soft);
  border-radius: .9rem;
  background: color-mix(in srgb, var(--app-surface) 72%, transparent);
}
.sidebar-tools-trigger {
  display: flex;
  width: 100%;
  min-height: 2.7rem;
  align-items: center;
  justify-content: space-between;
  gap: .7rem;
  padding: .55rem .7rem;
  color: var(--app-text-muted);
  text-align: left;
  font-size: .76rem;
  font-weight: 650;
  transition: background-color 150ms ease, color 150ms ease;
}
.sidebar-tools-trigger:hover { background: color-mix(in srgb, var(--dashboard-signal) 7%, var(--app-surface)); color: var(--app-text); }
.sidebar-tools-content { display: grid; gap: .72rem; padding: .7rem; border-top: 1px solid var(--app-border-soft); }
.sidebar-filter-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .38rem; }
.sidebar-filter-chip {
  min-height: 2.05rem;
  padding: .35rem .5rem;
  border: 1px solid var(--app-border-soft);
  border-radius: .62rem;
  color: var(--app-text-muted);
  background: color-mix(in srgb, var(--app-bg) 72%, transparent);
  font-size: .68rem;
  line-height: 1.25;
  text-align: left;
  transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease;
}
.sidebar-filter-chip:hover { border-color: color-mix(in srgb, var(--dashboard-signal) 42%, var(--app-border)); color: var(--app-text); }
.sidebar-filter-chip--active { border-color: color-mix(in srgb, var(--dashboard-signal) 55%, var(--app-border)); background: color-mix(in srgb, var(--dashboard-signal) 12%, var(--app-surface)); color: var(--dashboard-signal); }
.sidebar-control-list { display: grid; gap: .1rem; }
.sidebar-control-row { display: flex; min-height: 2.3rem; align-items: center; justify-content: space-between; gap: .7rem; color: var(--app-text-muted); font-size: .76rem; cursor: pointer; }
.sidebar-control-row:hover { color: var(--app-text); }
.sidebar-checkbox { width: 1rem; height: 1rem; flex: none; accent-color: var(--dashboard-signal); }
.sidebar-saved-views { display: grid; gap: .48rem; padding: .7rem; border: 1px solid var(--app-border-soft); border-radius: .75rem; background: color-mix(in srgb, var(--app-bg) 68%, transparent); }
.sidebar-saved-views__label, .sidebar-bottom-menu__eyebrow { color: var(--app-text-faint); font-size: .62rem; font-weight: 750; letter-spacing: .12em; text-transform: uppercase; }
.sidebar-select { width: 100%; min-width: 0; min-height: 2.35rem; padding: .4rem .55rem; border: 1px solid var(--app-border-soft); border-radius: .6rem; color: var(--app-text); background: var(--app-surface); font-size: .74rem; }
.sidebar-saved-views__actions { display: flex; flex-wrap: wrap; gap: .4rem; }
.sidebar-mini-button { display: inline-flex; min-height: 2rem; align-items: center; gap: .35rem; padding: .35rem .55rem; border: 1px solid var(--app-border-soft); border-radius: .55rem; color: var(--app-text-muted); background: color-mix(in srgb, var(--app-surface) 84%, transparent); font-size: .7rem; transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease; }
.sidebar-mini-button:hover:not(:disabled) { border-color: color-mix(in srgb, var(--dashboard-signal) 35%, var(--app-border)); color: var(--app-text); background: color-mix(in srgb, var(--dashboard-signal) 8%, var(--app-surface)); }
.sidebar-mini-button:disabled { opacity: .42; cursor: not-allowed; }
.sidebar-service-search { margin: .4rem 0 .55rem; min-height: 2.75rem; border-radius: .78rem; background: color-mix(in srgb, var(--app-bg) 85%, transparent); }
.sidebar-service-search input { font-size: .8rem; }
.sidebar-service-link {
  display: flex;
  min-height: 2.65rem;
  align-items: center;
  padding-block: .4rem;
  padding-inline: .6rem;
  border: 1px solid transparent;
  border-radius: .72rem;
  color: var(--app-text-muted);
  text-decoration: none;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
.sidebar-service-link:hover { border-color: var(--app-border-soft); background: var(--app-surface); color: var(--app-text); }
.sidebar-service-link__content { display: flex; width: 100%; min-width: 0; align-items: center; }
.sidebar-service-link__identity { display: flex; min-width: 0; width: 100%; align-items: center; gap: .48rem; }
.sidebar-service-link__name { display: block; min-width: 0; flex: 1 1 auto; overflow: hidden; color: inherit; font-size: .76rem; font-weight: 550; text-overflow: ellipsis; white-space: nowrap; }
.sidebar-service-link__logo { display: grid; width: 1.7rem; height: 1.7rem; flex: none; place-items: center; overflow: hidden; border: 1px solid var(--app-border-soft); border-radius: .48rem; background: color-mix(in srgb, var(--dashboard-signal) 8%, var(--app-surface)); color: var(--dashboard-signal); }
.sidebar-service-link__logo img { width: 1.12rem; height: 1.12rem; object-fit: contain; }
.sidebar-service-link__logo .material-symbols-rounded { font-size: 1rem; }
.sidebar-service-link__status { width: .43rem; height: .43rem; flex: none; border-radius: 50%; box-shadow: 0 0 0 2px color-mix(in srgb, currentColor 11%, transparent); }
.sidebar-service-link--compact { min-height: 1.95rem; padding-block: .2rem; }
.sidebar-service-link--compact .sidebar-service-link__identity { gap: .38rem; }
.sidebar-service-link--compact .sidebar-service-link__logo { width: 1.32rem; height: 1.32rem; border-radius: .38rem; }
.sidebar-service-link--compact .sidebar-service-link__logo img { width: .9rem; height: .9rem; }
.sidebar-service-link--compact .sidebar-service-link__logo .material-symbols-rounded { font-size: .85rem; }
.sidebar-service-link--compact .sidebar-service-link__name { font-size: .68rem; }
.sidebar-log-link { display: flex; min-height: 2.45rem; align-items: center; gap: .55rem; padding: .5rem .65rem; border: 1px solid transparent; border-radius: .7rem; color: var(--app-text-muted); font-size: .8rem; text-decoration: none; transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease; }
.sidebar-log-link:hover { border-color: var(--app-border-soft); background: var(--app-surface); color: var(--app-text); }
.sidebar-log-link > .material-symbols-rounded:first-child { color: var(--dashboard-signal); font-size: 1.1rem; }
.sidebar-log-link__arrow { margin-left: auto; opacity: .48; font-size: 1rem; }
.sidebar-bottom-menu {
  position: sticky;
  z-index: 3;
  bottom: 0;
  margin-top: auto;
  padding: .75rem .85rem calc(.75rem + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--app-border-soft);
  background: color-mix(in srgb, var(--app-bg-soft) 95%, transparent);
  backdrop-filter: blur(18px);
}
.sidebar-bottom-menu__eyebrow { margin: 0 .25rem .4rem; }
.sidebar-preference-row {
  display: flex;
  width: 100%;
  min-width: 0;
  min-height: 3.35rem;
  align-items: center;
  gap: .65rem;
  padding: .48rem .6rem;
  border: 1px solid var(--app-border-soft);
  border-radius: .82rem;
  color: var(--app-text);
  background: color-mix(in srgb, var(--app-surface) 88%, transparent);
  text-align: left;
  transition: border-color 150ms ease, background-color 150ms ease;
}
.sidebar-preference-row:hover { border-color: color-mix(in srgb, var(--dashboard-signal) 36%, var(--app-border)); background: color-mix(in srgb, var(--dashboard-signal) 6%, var(--app-surface)); }
.sidebar-preference-row__icon { display: grid; width: 2rem; height: 2rem; flex: none; place-items: center; border: 1px solid color-mix(in srgb, var(--dashboard-signal) 24%, var(--app-border)); border-radius: .62rem; color: var(--dashboard-signal); background: color-mix(in srgb, var(--dashboard-signal) 9%, var(--app-bg)); font-size: 1.08rem; }
.sidebar-preference-row__copy { display: grid; min-width: 0; flex: 1 1 0; gap: .1rem; font-size: .76rem; font-weight: 650; overflow-wrap: anywhere; }
.sidebar-preference-row__hint { min-width: 0; max-width: 100%; color: var(--app-text-faint); font-size: .64rem; font-weight: 400; white-space: normal; overflow-wrap: anywhere; }
.sidebar-switch { display: flex; width: 2.1rem; height: 1.2rem; flex: none; align-items: center; padding: .14rem; border: 1px solid var(--app-border); border-radius: 999px; background: var(--app-bg); transition: background-color 150ms ease, border-color 150ms ease; }
.sidebar-switch > span { width: .82rem; height: .82rem; border-radius: 50%; background: var(--app-text-faint); transition: transform 150ms ease, background-color 150ms ease; }
.sidebar-switch[data-on='true'] { border-color: var(--dashboard-signal); background: color-mix(in srgb, var(--dashboard-signal) 28%, var(--app-bg)); }
.sidebar-switch[data-on='true'] > span { transform: translateX(.85rem); background: var(--dashboard-signal); }
.service-palette {
  margin: 10vh auto auto;
  width: min(36rem, 94vw);
  background: var(--app-surface);
  color: var(--app-text);
  border: 1px solid var(--app-border);
  border-radius: 1rem;
}
.service-palette::backdrop, .saved-view-dialog::backdrop { background: rgb(3 9 23 / 72%); backdrop-filter: blur(5px); }
.saved-view-dialog { width: min(27rem, calc(100vw - 2rem)); margin: auto; padding: 1.15rem; }
.saved-view-form { display: grid; gap: .8rem; }
.saved-view-form h2 { margin: 0; color: var(--app-text); font-size: 1.05rem; font-weight: 700; }
.saved-view-form p { margin: .2rem 0 0; color: var(--app-text-muted); font-size: .82rem; }
.saved-view-form .saved-view-error { color: var(--app-danger); }
.saved-view-form label { color: var(--app-text-muted); font-size: .78rem; font-weight: 600; }
.saved-view-form input { width: 100%; padding: .6rem .75rem; }
.saved-view-actions { display: flex; justify-content: flex-end; gap: .5rem; margin-top: .35rem; }
.service-palette input { border: 1px solid var(--app-border); background: var(--app-panel-deep); color: var(--app-text); }
.app-sidebar :is(input, select):focus-visible {
  outline: 2px solid var(--dashboard-signal);
  outline-offset: 2px;
}
@media (prefers-reduced-motion: no-preference) {
  .service-palette[open] { animation: reveal .16s ease-out; }
  .nav-item, [data-service-name] { transition: background-color .15s, color .15s; }
  @keyframes reveal { from { opacity: 0; transform: translateY(-.5rem); } }
}
@media (max-width: 24rem) {
  .sidebar-filter-grid { grid-template-columns: 1fr; }
  .sidebar-brand-link { padding-inline: 1rem .7rem; }
  .sidebar-bottom-menu { padding-inline: .65rem; }
}
@media (prefers-reduced-motion: reduce) {
  .app-sidebar *, .sidebar-switch > span { transition: none !important; }
  .service-palette[open] { animation: none !important; }
}
</style>
