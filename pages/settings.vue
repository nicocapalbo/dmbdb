<script setup>
import { useStorage } from '@vueuse/core'
const minimalMode = useStorage('dumb.minimalMode', false, undefined, { writeDefaults: false, onError: () => {} })
import SettingsWorkspace from '~/components/SettingsWorkspace.vue'
import { useDashboardPreferences } from '~/composables/useDashboardPreferences.js'
const { expandedCards, showHealth, showMap, defaultView } = useDashboardPreferences()
import { useProcessesStore } from "~/stores/processes.js";
import { useStatusStore } from "~/stores/status.js";
import { useAuthStore } from "~/stores/auth.js";
import { useOnboardingStore } from "~/stores/onboarding.js";
import useService from '~/services/useService.js'
import { useRouter } from 'vue-router'
import { useUiStore } from '~/stores/ui.js'
import { useProjectUpdateNoticesStore } from '~/stores/projectUpdateNotices.js'
import { formatTimestamp } from '~/helper/formatTimestamp.js'
import AboutServiceVersion from '~/components/AboutServiceVersion.vue'
import InstallationBackupPanel from '~/components/InstallationBackupPanel.vue'
import SettingsUtilitiesPanel from '~/components/SettingsUtilitiesPanel.vue'
import ServicePoliciesPanel from '~/components/ServicePoliciesPanel.vue'
import SetupChecklistPreferences from '~/components/SetupChecklistPreferences.vue'
import MediaProtectionPanel from '~/components/MediaProtectionPanel.vue'
import { settingsUtilityHref } from '~/helper/settingsUtilities.js'
import {
  aboutUpdateLabel,
  projectNoticeForService,
} from '~/helper/updateNotices.js'
import { storeToRefs } from 'pinia'
import {
  authCapabilitySupport,
  autheliaIntegrationSupported,
} from '~/helper/backendCapabilities.js'
import {
  SYSTEM_APPEARANCE_THEME,
  darkAppearanceThemes,
  lightAppearanceThemes,
  appearanceThemes,
} from '~/helper/appearanceThemes.js'
import { useAppearance } from '~/composables/useAppearance.js'
const router = useRouter()
const processesStore = useProcessesStore()
const statusStore = useStatusStore()
const utilityProcesses = computed(() => processesStore.getProcessesList.map(process => {
  // Reuse the existing live status stream, with exact instance identity. A
  // disconnected or differently named record cannot establish current usage.
  const runtime = statusStore.status === 'connected' ? statusStore.statusByName.get(process.process_name) : null
  return runtime ? { ...process, status: runtime.status } : process
}))
const authStore = useAuthStore()
const onboardingStore = useOnboardingStore()
import axios from "axios";
const { configService, processService } = useService()
const uiStore = useUiStore()
const projectUpdateNoticesStore = useProjectUpdateNoticesStore()
const { availableNotices: projectAvailableNotices } = storeToRefs(projectUpdateNoticesStore)
const {
  selectedTheme: selectedAppearanceTheme,
  browserOnly, sharedTheme, savingTheme, themeError,
  receiveSharedTheme, setBrowserOnly, saveSharedTheme,
  initAppearance,
} = useAppearance()
const uiEmbedEnabled = ref(false)
const uiEmbedSupported = ref(false)
const uiEmbedLoading = ref(false)
const uiEmbedError = ref('')
const uiEmbedServices = ref([])
const settingsCapabilities = ref(null)
const utilityGlobalConfig = ref({})
const selectedProtectionService = ref(null)
const openSettingsUtility = (tool) => {
  if (tool?.id === 'library-protection') {
    selectedProtectionService.value = tool
    return
  }
  const destination = settingsUtilityHref(tool)
  if (destination) router.push(destination)
}
const authCapabilitiesLoaded = ref(false)
const authOidcSupported = ref(false)
const authHybridSupported = ref(false)
const managedAutheliaSupported = ref(false)
const goToOnboarding = async () => {
  try {
    await configService.resetOnboarding()
    onboardingStore.$reset()
    router.push('/onboarding')
  } catch (e) {
    console.error('Failed to reset onboarding:', e)
  }
}

const loadAuthCapabilities = async () => {
  let capabilities = {}
  try {
    capabilities = await processService.getCapabilities()
  } catch (error) {
    console.warn('Authentication capability detection failed:', error)
  }
  settingsCapabilities.value = capabilities
  const support = authCapabilitySupport(capabilities)
  authOidcSupported.value = support.oidc
  authHybridSupported.value = support.hybrid
  managedAutheliaSupported.value = autheliaIntegrationSupported(capabilities)
  authCapabilitiesLoaded.value = true
}
const services = computed(() => processesStore.enabledProcesses)
const projectName = computed(() => processesStore.projectName)
const projectUpdateNotice = (service) => projectNoticeForService(projectAvailableNotices.value, service)
const projectUpdateBadge = (service) => aboutUpdateLabel(
  projectUpdateNotice(service),
  service?.version,
)
const projectUpdateTitle = (service) => {
  const notice = projectUpdateNotice(service)
  if (!notice) return ''
  const current = service?.version || notice.current_version || 'unknown'
  const available = notice.available_version || 'unknown'
  return `Current ${current}; available ${available}. Open DUMB Updates for details.`
}
const openProjectUpdates = () => projectUpdateNoticesStore.openDetails()
const sponsorUrl = (svc) => {
  const v = (svc && svc.sponsorship_url ? svc.sponsorship_url : '').trim()
  return v.length ? v : null
}
const Discord = computed(() =>
  projectName.value === 'DUMB'
    ? 'https://discord.gg/T6uZGy5XYb'
    : 'https://discord.gg/8dqKUBtbp5'
)

const githubRepo = computed(() =>
  projectName.value === 'DUMB'
    ? 'https://github.com/I-am-PUID-0/DUMB'
    : 'https://github.com/I-am-PUID-0/DMB'
)

const DocsUrl = computed(() =>
  projectName.value === 'DUMB'
    ? 'https://dumbarr.com'
    : 'https://i-am-puid-0.github.io/DMB'
)

const containerImageUrl = computed(() =>
  projectName.value === 'DUMB'
    ? 'https://github.com/I-am-PUID-0/DUMB/pkgs/container/dumb'
    : 'https://hub.docker.com/r/iampuid0/dmb'
)

const contributorsList = ref(null)
const logTimestampDraft = reactive({
  dateOrder: 'MDY',
  hourFormat: '12',
  zeroPad: false,
})
const logTimestampSaving = ref(false)
const logTimestampSaved = ref(false)
const logTimestampError = ref('')
let logTimestampSavedTimer = null

const tokenDraft = reactive({
  plex_token: '',
  github_token: '',
  github_username: '',
})
const tokenLoading = ref(false)
const tokenSaving = ref(false)
const tokenSaved = ref(false)
const tokenError = ref('')
let tokenSavedTimer = null
const showPlexToken = ref(false)
const showGithubToken = ref(false)

const logTimestampPreview = computed(() => formatTimestamp(new Date(), logTimestampDraft))

const geekModeEnabled = ref(false)
const geekModeLoading = ref(false)
const geekModeError = ref('')

const systemAppearanceTheme = computed(() => (
  appearanceThemes.find((theme) => theme.id === SYSTEM_APPEARANCE_THEME) || appearanceThemes[0]
))

const publishTheme = theme => saveSharedTheme(theme, updates => configService.updateGlobalConfig(updates))
const selectAppearanceTheme = theme => {
  if (browserOnly.value || !sharedTheme.value) setBrowserOnly(true, theme)
  else publishTheme(theme)
}

const loadGeekMode = async () => {
  const prefs = await uiStore.getSidebarPreferences()
  geekModeEnabled.value = !!prefs.geek_mode
}

const toggleGeekMode = async (event) => {
  const nextValue = !!event?.target?.checked
  geekModeLoading.value = true
  geekModeError.value = ''
  try {
    await uiStore.saveSidebarPreferences({ ...uiStore.sidebarPreferences, geek_mode: nextValue })
    geekModeEnabled.value = nextValue
  } catch (e) {
    geekModeError.value = 'Failed to update setting.'
    geekModeEnabled.value = !nextValue
  } finally {
    geekModeLoading.value = false
  }
}

const loadLogTimestampFormat = async () => {
  await uiStore.loadLogTimestampFormat()
  Object.assign(logTimestampDraft, uiStore.logTimestampFormat)
}

const resetLogTimestampDraft = () => {
  Object.assign(logTimestampDraft, uiStore.logTimestampFormat)
  logTimestampError.value = ''
}

const saveLogTimestampFormat = async () => {
  logTimestampSaving.value = true
  logTimestampError.value = ''
  try {
    await uiStore.saveLogTimestampFormat(logTimestampDraft)
    logTimestampSaved.value = true
    if (logTimestampSavedTimer) clearTimeout(logTimestampSavedTimer)
    logTimestampSavedTimer = setTimeout(() => {
      logTimestampSaved.value = false
    }, 2500)
  } catch (e) {
    logTimestampError.value = 'Failed to save log timestamp format.'
  } finally {
    logTimestampSaving.value = false
  }
}

const loadTokens = async () => {
  tokenLoading.value = true
  tokenError.value = ''
  try {
    const config = await configService.getConfig()
    const projectKey = projectName.value.toLowerCase()
    const projectConfig = config?.[projectKey] || {}
    if (!sharedTheme?.value) receiveSharedTheme?.(projectConfig.ui?.appearance_theme)
    // Keep only saved policy evidence here; service secrets are not part of the utility catalog.
    const protectionServices = projectConfig.media_protection?.services
    utilityGlobalConfig.value = { media_protection: { services: Array.isArray(protectionServices)
      ? protectionServices.map(row => ({ process_name: row.process_name, enabled: row.enabled,
        protected_mounts: row.protected_mounts, api_key_configured: row.api_key_configured === true || Boolean(row.api_key) })) : [] } }
    tokenDraft.plex_token = projectConfig.plex_token || ''
    tokenDraft.github_token = projectConfig.github_token || ''
    tokenDraft.github_username = projectConfig.github_username || ''
  } catch (e) {
    tokenError.value = 'Failed to load token settings.'
  } finally {
    tokenLoading.value = false
  }
}

const saveTokens = async () => {
  tokenSaving.value = true
  tokenError.value = ''
  try {
    const projectKey = projectName.value.toLowerCase()
    await configService.updateConfig(
      null,
      {
        [projectKey]: {
          plex_token: tokenDraft.plex_token,
          github_token: tokenDraft.github_token,
          github_username: tokenDraft.github_username,
        },
      },
      true
    )
    tokenSaved.value = true
    if (tokenSavedTimer) clearTimeout(tokenSavedTimer)
    tokenSavedTimer = setTimeout(() => {
      tokenSaved.value = false
    }, 2500)
  } catch (e) {
    tokenError.value = 'Failed to save token settings.'
  } finally {
    tokenSaving.value = false
  }
}

const contributorsLoading = ref(false)
const contributorsFailed = ref(false)
const getContributors = async () => {
  if (contributorsLoading.value || contributorsList.value !== null) return
  contributorsLoading.value = true
  contributorsFailed.value = false
  try {
    const repoUrl = githubRepo.value.replace('https://github.com/', '')
    const [repo1, repo2] = await Promise.all([
      axios.get(`https://api.github.com/repos/${repoUrl}/contributors`),
      axios.get('https://api.github.com/repos/I-am-PUID-0/dmbdb/contributors'),
    ])
    const merged = [...repo1.data, ...repo2.data]
    contributorsList.value = Array.from(
      new Map(merged.map(c => [c.id, c])).values()
    ).filter(c => c.id !== 41898282)
  } catch {
    contributorsFailed.value = true
  } finally {
    contributorsLoading.value = false
  }
}

const goToContributor = (url) => window.open(url, '_blank')

const loadServiceUiStatus = async () => {
  uiEmbedLoading.value = true
  uiEmbedError.value = ''
  try {
    const data = await configService.getServiceUiStatus()
    uiEmbedSupported.value = true
    uiEmbedEnabled.value = !!data?.enabled
    uiEmbedServices.value = Array.isArray(data?.services) ? data.services : []
  } catch (e) {
    uiEmbedSupported.value = false
    uiEmbedEnabled.value = false
    uiEmbedServices.value = []
    uiEmbedError.value = 'Embedded UI support is not available on this backend.'
  } finally {
    uiEmbedLoading.value = false
  }
}

const toggleServiceUi = async (event) => {
  if (!uiEmbedSupported.value) return
  const nextValue = !!event?.target?.checked
  uiEmbedLoading.value = true
  uiEmbedError.value = ''
  try {
    const data = await configService.setServiceUiEnabled(nextValue)
    uiEmbedEnabled.value = !!data?.enabled
    uiEmbedServices.value = Array.isArray(data?.services) ? data.services : []
  } catch (e) {
    uiEmbedError.value = 'Failed to update embedded UI settings.'
    uiEmbedEnabled.value = !nextValue
  } finally {
    uiEmbedLoading.value = false
  }
}

const handleLogout = () => {
  authStore.logout()
  router.push('/login')
}

// Auth toggle state
const showDisableAuthWarning = ref(false)
const disableAuthLoading = ref(false)
const authActionError = ref('')

// User management state
const usersList = ref([])
const usersLoading = ref(false)
const usersError = ref('')
const showAddUserModal = ref(false)
const newUserForm = reactive({
  username: '',
  password: '',
  confirmPassword: ''
})
const newUserError = ref('')
const newUserLoading = ref(false)
const userActionLoading = ref({})
const showDeleteConfirm = ref(null)
const showNewUserPassword = ref(false)
const showNewUserConfirmPassword = ref(false)

const { authRepository } = useService()
const authService = authRepository()

const loadUsers = async () => {
  usersLoading.value = true
  usersError.value = ''
  try {
    const data = await authService.listUsers()
    usersList.value = data.users || []
  } catch (e) {
    usersError.value = 'Failed to load users.'
  } finally {
    usersLoading.value = false
  }
}

const openAddUserModal = () => {
  newUserForm.username = ''
  newUserForm.password = ''
  newUserForm.confirmPassword = ''
  newUserError.value = ''
  showNewUserPassword.value = false
  showNewUserConfirmPassword.value = false
  showAddUserModal.value = true
}

const closeAddUserModal = () => {
  showNewUserPassword.value = false
  showNewUserConfirmPassword.value = false
  showAddUserModal.value = false
}

const validateNewUser = () => {
  if (!newUserForm.username || newUserForm.username.length < 3) {
    newUserError.value = 'Username must be at least 3 characters long.'
    return false
  }
  if (!newUserForm.password || newUserForm.password.length < 8) {
    newUserError.value = 'Password must be at least 8 characters long.'
    return false
  }
  if (newUserForm.password.length > 72) {
    newUserError.value = 'Password cannot be longer than 72 characters.'
    return false
  }
  if (newUserForm.password !== newUserForm.confirmPassword) {
    newUserError.value = 'Passwords do not match.'
    return false
  }
  return true
}

const handleAddUser = async () => {
  newUserError.value = ''
  if (!validateNewUser()) return

  newUserLoading.value = true
  try {
    const wasFirstUser = !authStore.hasUsers
    await authService.createUser(newUserForm.username, newUserForm.password)
    await loadUsers()
    // Refresh auth status to update hasUsers flag
    await authStore.checkAuthStatus()
    closeAddUserModal()

    // If this was the first user, auth is now enabled - reload page to trigger login redirect
    if (wasFirstUser) {
      window.location.reload()
    }
  } catch (e) {
    newUserError.value = e.response?.data?.detail || 'Failed to create user.'
  } finally {
    newUserLoading.value = false
  }
}

const toggleUserStatus = async (username, currentDisabled) => {
  userActionLoading.value[username] = true
  try {
    await authService.updateUser(username, !currentDisabled)
    await loadUsers()
  } catch (e) {
    // Show specific error message from backend (e.g., last user protection)
    usersError.value = e.response?.data?.detail || `Failed to update user ${username}.`
  } finally {
    delete userActionLoading.value[username]
  }
}

const confirmDeleteUser = (username) => {
  showDeleteConfirm.value = username
}

const cancelDelete = () => {
  showDeleteConfirm.value = null
}

const handleDeleteUser = async (username) => {
  userActionLoading.value[username] = true
  try {
    await authService.deleteUser(username)
    await loadUsers()
    showDeleteConfirm.value = null
  } catch (e) {
    usersError.value = e.response?.data?.detail || `Failed to delete user ${username}.`
  } finally {
    delete userActionLoading.value[username]
  }
}

// Auth toggle functions
const handleEnableAuth = async () => {
  authActionError.value = ''
  // If no users exist, show the add user modal to create first user
  if (!authStore.hasUsers) {
    showAddUserModal.value = true
    return
  }

  // Users exist, just enable auth
  try {
    const success = await authStore.enableAuth()
    if (success) {
      // Reload to show updated state
      await authStore.checkAuthStatus()
    } else {
      authActionError.value = authStore.error || 'Could not enable authentication. Retry this action.'
    }
  } catch (e) {
    console.error('Failed to enable auth:', e)
    authActionError.value = e?.response?.data?.detail || 'Could not enable authentication. Retry this action.'
  }
}

const handleDisableAuth = async () => {
  authActionError.value = ''
  disableAuthLoading.value = true
  try {
    const success = await authStore.disableAuth()
    if (success) {
      showDisableAuthWarning.value = false
      // Redirect to home since we're logged out
      router.push('/')
    } else {
      authActionError.value = authStore.error || 'Could not disable authentication. Retry this action.'
    }
  } catch (e) {
    console.error('Failed to disable auth:', e)
    authActionError.value = e?.response?.data?.detail || 'Could not disable authentication. Retry this action.'
  } finally {
    disableAuthLoading.value = false
  }
}

onMounted(() => {
  initAppearance()
  loadAuthCapabilities()
  loadServiceUiStatus()
  loadLogTimestampFormat()
  loadTokens()
  loadGeekMode()
  projectUpdateNoticesStore.loadNotices()
  if (authStore.hasUsers) {
    loadUsers()
  }
})
</script>

<template>
  <main class="dumb-page settings-page relative min-h-full flex flex-col gap-7 px-4 py-4 md:px-8 pb-16">
    <InfoBar />
    <MediaProtectionPanel
      v-if="selectedProtectionService"
      :key="selectedProtectionService.processName"
      :process-name="selectedProtectionService.processName"
      :service-key="selectedProtectionService.serviceKey"
      :plex-settings-supported="settingsCapabilities.plex_library_settings === true"
      @close="selectedProtectionService = null"
    />

    <SettingsWorkspace :auth-supported="authStore.authSupported">
    <SettingsSection section-id="dashboard" title="Dashboard" description="Customize the dashboard and service map for this browser.">
      <div class="grid gap-4 md:grid-cols-2">
        <label class="flex items-center gap-3"><input v-model="showHealth" type="checkbox" class="h-4 w-4" /> Show stack health</label>
        <label class="flex items-center gap-3"><input v-model="showMap" type="checkbox" class="h-4 w-4" /> Show service map</label>
        <label class="flex flex-col gap-2">Service cards
          <select v-model="expandedCards" class="bg-gray-800 rounded-lg border border-slate-500/40 p-3">
            <option :value="false">Compact</option><option :value="true">Expanded</option>
          </select>
        </label>
        <label class="flex flex-col gap-2">Default service map view
          <select v-model="defaultView" :disabled="!showMap" class="bg-gray-800 rounded-lg border border-slate-500/40 p-3 disabled:opacity-50">
            <option value="graph">Graph</option><option value="list">List</option>
          </select>
        </label>
      </div>
    </SettingsSection>

    <SettingsSection section-id="appearance" title="Appearance">
      <label class="flex items-center gap-3 mb-4">
        <input v-model="minimalMode" type="checkbox" class="h-4 w-4" />
        <span>Minimal mode <small class="block">Reduce motion and background checks on this browser. Load map links on demand.</small></span>
      </label>
      <div class="mb-5 px-2 flex flex-wrap gap-3 items-center">
        <label class="flex flex-wrap items-center gap-3 font-medium">Apply theme to
          <select class="rounded-lg border border-slate-500/40 bg-gray-800 px-3 py-2" :disabled="savingTheme || !sharedTheme"
            :value="browserOnly || !sharedTheme ? 'browser' : 'shared'"
            @change="setBrowserOnly($event.target.value === 'browser'); $event.target.value = browserOnly ? 'browser' : 'shared'">
            <option value="shared">All browsers</option>
            <option value="browser">This browser only</option>
          </select>
        </label>
        <button v-if="browserOnly && sharedTheme" type="button" class="rounded-lg px-3 py-2 bg-blue-600 text-white" :disabled="savingTheme"
          @click="publishTheme(selectedAppearanceTheme)">Use this theme for all browsers</button>
        <p class="w-full text-sm text-slate-400" role="status">
          {{ savingTheme ? 'Saving shared theme…' : !sharedTheme ? 'Shared appearance is unavailable. Changes apply only to this browser.' :
            browserOnly ? 'This browser ignores shared changes. Select All browsers to follow the shared theme again.' :
            'Changes apply to everyone using this DUMB installation, except browsers with their own theme.' }}
        </p>
        <p v-if="themeError" role="alert" class="text-amber-400">{{ themeError }}</p>
      </div>
      <div class="px-2 flex flex-col gap-6">
        <button
          type="button"
          class="group flex w-full items-center justify-between gap-4 rounded-lg border border-slate-700 bg-slate-800 px-4 py-4 text-left transition hover:border-blue-400 dumb-button"
          :class="selectedAppearanceTheme === SYSTEM_APPEARANCE_THEME ? 'ring-2 ring-blue-500 border-blue-400' : ''"
          @click="selectAppearanceTheme(SYSTEM_APPEARANCE_THEME)"
        >
          <span class="flex items-center gap-3 min-w-0">
            <span class="material-symbols-rounded text-slate-300 !text-[24px]">desktop_windows</span>
            <span class="min-w-0">
              <span class="block text-sm font-semibold text-white">{{ systemAppearanceTheme.name }}</span>
              <span class="block text-xs text-slate-400">{{ systemAppearanceTheme.description }}</span>
            </span>
          </span>
          <span
            v-if="selectedAppearanceTheme === SYSTEM_APPEARANCE_THEME"
            class="material-symbols-rounded text-blue-300 !text-[20px]"
          >check</span>
        </button>

        <div class="flex flex-col gap-3">
          <p class="text-xs font-semibold uppercase tracking-wide text-slate-400">Light</p>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            <button
              v-for="theme in lightAppearanceThemes"
              :key="theme.id"
              type="button"
              class="appearance-theme-card group overflow-hidden rounded-md border border-slate-700 bg-slate-800 text-left transition hover:border-blue-400 dumb-panel"
              :class="selectedAppearanceTheme === theme.id ? 'ring-2 ring-blue-500 border-blue-400' : ''"
              :aria-pressed="selectedAppearanceTheme === theme.id"
              @click="selectAppearanceTheme(theme.id)"
            >
              <span class="flex h-8 w-full">
                <span
                  v-for="swatch in theme.swatches"
                  :key="swatch"
                  class="h-full flex-1"
                  :style="{ backgroundColor: swatch }"
                />
              </span>
              <span class="flex items-center justify-between gap-2 px-2 py-2">
                <span class="truncate text-xs text-slate-200">{{ theme.name }}</span>
                <span
                  v-if="selectedAppearanceTheme === theme.id"
                  class="material-symbols-rounded text-blue-300 !text-[16px]"
                >check</span>
              </span>
            </button>
          </div>
        </div>

        <div class="flex flex-col gap-3">
          <p class="text-xs font-semibold uppercase tracking-wide text-slate-400">Dark</p>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
            <button
              v-for="theme in darkAppearanceThemes"
              :key="theme.id"
              type="button"
              class="appearance-theme-card group overflow-hidden rounded-md border border-slate-700 bg-slate-800 text-left transition hover:border-blue-400 dumb-panel"
              :class="selectedAppearanceTheme === theme.id ? 'ring-2 ring-blue-500 border-blue-400' : ''"
              :aria-pressed="selectedAppearanceTheme === theme.id"
              @click="selectAppearanceTheme(theme.id)"
            >
              <span class="flex h-8 w-full">
                <span
                  v-for="swatch in theme.swatches"
                  :key="swatch"
                  class="h-full flex-1"
                  :style="{ backgroundColor: swatch }"
                />
              </span>
              <span class="flex items-center justify-between gap-2 px-2 py-2">
                <span class="truncate text-xs text-slate-200">{{ theme.name }}</span>
                <span
                  v-if="selectedAppearanceTheme === theme.id"
                  class="material-symbols-rounded text-blue-300 !text-[16px]"
                >check</span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </SettingsSection>

    <SettingsSection section-id="log-timestamp" title="Log Timestamp Format">
      <div class="px-2 flex flex-col gap-4">
        <div class="flex flex-col gap-3 md:flex-row md:items-center md:gap-6">
          <label class="text-sm text-slate-200 flex flex-col gap-1">
            <span>Date order</span>
            <select
              v-model="logTimestampDraft.dateOrder"
              class="h-[34px] text-sm bg-slate-900 text-slate-200 rounded px-2 py-1 border border-slate-600 focus:border-blue-500 outline-none dumb-control"
            >
              <option value="MDY">Month / Day / Year</option>
              <option value="DMY">Day / Month / Year</option>
            </select>
          </label>
          <label class="text-sm text-slate-200 flex flex-col gap-1">
            <span>Time format</span>
            <select
              v-model="logTimestampDraft.hourFormat"
              class="h-[34px] text-sm bg-slate-900 text-slate-200 rounded px-2 py-1 border border-slate-600 focus:border-blue-500 outline-none dumb-control"
            >
              <option value="12">12-hour</option>
              <option value="24">24-hour</option>
            </select>
          </label>
          <label class="flex items-center gap-2 text-sm text-slate-200">
            <input
              type="checkbox"
              class="accent-emerald-400 h-4 w-4"
              v-model="logTimestampDraft.zeroPad"
            />
            <span>Zero-pad day/time</span>
          </label>
        </div>
        <div class="text-xs text-slate-400">Preview: {{ logTimestampPreview }}</div>
        <div class="flex flex-wrap items-center gap-3">
          <button
            class="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded text-white font-medium disabled:opacity-60 dumb-button dumb-button--primary"
            :disabled="logTimestampSaving"
            @click="saveLogTimestampFormat"
          >
            Save
          </button>
          <button
            class="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded text-white font-medium disabled:opacity-60 dumb-button"
            :disabled="logTimestampSaving"
            @click="resetLogTimestampDraft"
          >
            Reset
          </button>
          <span v-if="logTimestampSaving" class="text-xs text-slate-400">Saving...</span>
          <span v-else-if="logTimestampSaved" class="text-xs text-emerald-300">Saved</span>
          <span v-else-if="logTimestampError" class="text-xs text-amber-300">{{ logTimestampError }}</span>
        </div>
      </div>
    </SettingsSection>

    <NotificationSettings />

    <SettingsSection section-id="service-policies" title="Service Policies" description="Manage update, restart and logging policies without starting or stopping services." lazy v-slot="{ open }">
      <ServicePoliciesPanel :active="open" :processes="processesStore.getProcessesList" />
    </SettingsSection>

    <SettingsSection
      section-id="onboarding"
      title="Onboarding"
      description="Run guided setup again to review or change the services in this deployment."
      lazy
    >
      <div class="px-2 space-y-4">
        <button
          class="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded text-white font-medium"
          @click="goToOnboarding"
        >
          Launch Onboarding
        </button>
        <div v-if="settingsCapabilities?.setup_arrangements === true" class="border-t border-slate-700 pt-4">
          <h3 class="mb-2 font-semibold">Saved setup checklist</h3>
          <SetupChecklistPreferences />
        </div>
      </div>
    </SettingsSection>

    <SettingsSection section-id="embedded-uis" title="Embedded UIs">
      <div class="px-2 flex flex-col gap-3">
        <label class="flex items-center gap-3 text-sm text-slate-200">
          <input
            type="checkbox"
            class="accent-emerald-400 h-4 w-4"
            :checked="uiEmbedEnabled"
            :disabled="uiEmbedLoading || !uiEmbedSupported"
            @change="toggleServiceUi"
          />
          <span>Enable embedded service iFrames</span>
        </label>
        <p v-if="uiEmbedLoading" class="text-xs text-slate-400">Updating embedded UI settings...</p>
        <p v-else-if="uiEmbedError" class="text-xs text-amber-300">{{ uiEmbedError }}</p>
        <p v-else-if="uiEmbedSupported" class="text-xs text-slate-400">
          Detected UI services: {{ uiEmbedServices.length }}
        </p>
      </div>
    </SettingsSection>

    <SettingsSection section-id="advanced" title="Advanced" description="Service utilities and optional diagnostic information.">
      <SettingsUtilitiesPanel :processes="utilityProcesses" :capabilities="settingsCapabilities" :global-config="utilityGlobalConfig" @open="openSettingsUtility" />
      <div class="px-2 flex flex-col gap-3">
        <label class="flex items-center gap-3 text-sm text-slate-200">
          <input
            type="checkbox"
            class="accent-emerald-400 h-4 w-4"
            :checked="geekModeEnabled"
            :disabled="geekModeLoading"
            @change="toggleGeekMode"
          />
          <span>Enable Geek Mode</span>
        </label>
        <p class="text-xs text-slate-400">
          Reveals power-user information across the UI: process and Database Health metrics on supported service pages; CPU, memory, disk I/O, and port details; resource badges on dashboard cards; dependency graph JSON export and API latency badges. Database Health collection remains opt-in per service.
          <a
            href="https://dumbarr.com/frontend/settings/#geek-mode"
            target="_blank"
            rel="noopener"
            class="text-sky-400 hover:text-sky-300 underline"
          >Learn more</a>
        </p>
        <p v-if="geekModeLoading" class="text-xs text-slate-400">Updating...</p>
        <p v-else-if="geekModeError" class="text-xs text-amber-300">{{ geekModeError }}</p>
      </div>
    </SettingsSection>

    <SettingsSection v-if="authStore.authSupported" section-id="authentication" title="Authentication">
      <div class="px-2 flex flex-col gap-6">
        <!-- Authentication Toggle -->
        <div class="bg-slate-800 rounded-lg p-6 border border-slate-700 dumb-panel">
          <div class="flex items-start justify-between">
            <div class="flex-1">
              <h3 class="text-lg font-semibold mb-2 flex items-center gap-2">
                <span class="material-symbols-rounded !text-[20px]">{{ authStore.isAuthEnabled ? 'lock' : 'lock_open' }}</span>
                <span>Authentication</span>
              </h3>
              <p class="text-sm text-slate-400 mb-4">
                {{ authStore.isAuthEnabled
                  ? 'Authentication is enabled. API access requires a valid token.'
                  : 'Authentication is disabled. API access is unrestricted.'
                }}
              </p>
              <div v-if="authActionError && !showDisableAuthWarning" class="workflow-inline-issue mb-4" role="alert" aria-live="polite">
                <span class="material-symbols-rounded" aria-hidden="true">error</span>
                <span class="min-w-0 flex-1">{{ authActionError }}</span>
                <button type="button" class="text-sm underline dumb-button" @click="authStore.isAuthEnabled ? handleDisableAuth() : handleEnableAuth()">Retry</button>
              </div>
              <div v-if="!authStore.isAuthEnabled && !authStore.hasUsers" class="bg-blue-900/30 border border-blue-700/50 rounded-lg p-4 mb-4">
                <div class="flex items-start gap-3">
                  <span class="material-symbols-rounded text-blue-400 text-xl">info</span>
                  <div class="text-sm text-blue-200 flex-1">
                    <p class="font-semibold mb-1">No users configured</p>
                    <p class="text-blue-300 mb-3">
                      Create your first user account to enable authentication and secure your dashboard.
                    </p>
                    <button
                      @click="openAddUserModal"
                      class="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded text-white font-medium transition-colors dumb-button dumb-button--primary"
                    >
                      <span class="material-symbols-rounded !text-[18px]">person_add</span>
                      <span>Create First User</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <div class="ml-4">
              <button
                v-if="authStore.isAuthEnabled"
                @click="showDisableAuthWarning = true"
                class="flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-500 rounded text-white font-medium transition-colors dumb-button"
              >
                <span class="material-symbols-rounded !text-[18px]">lock_open</span>
                <span>Disable Auth</span>
              </button>
              <button
                v-else
                @click="handleEnableAuth"
                :disabled="!authStore.hasUsers && !authStore.oidcLoginEnabled"
                :title="!authStore.hasUsers && !authStore.oidcLoginEnabled ? 'Create a local user or configure SSO first' : 'Enable authentication'"
                class="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 rounded text-white font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed dumb-button dumb-button--primary"
              >
                <span class="material-symbols-rounded !text-[18px]">lock</span>
                <span>Enable Auth</span>
              </button>
            </div>
          </div>
        </div>

        <AuthProviderSettings
          v-if="authOidcSupported"
          :hybrid-supported="authHybridSupported"
          :managed-authelia-supported="managedAutheliaSupported"
        />
        <div
          v-else-if="authCapabilitiesLoaded"
          class="rounded-lg border border-slate-700 bg-slate-800 p-4 text-sm text-slate-300 dumb-panel"
        >
          <p class="font-semibold text-slate-100">Single sign-on is unavailable on this DUMB backend</p>
          <p class="mt-1 text-slate-400">
            Local authentication remains available. Upgrade DUMB to a version that
            advertises the <code>auth_oidc</code> capability to configure Authelia
            or another OIDC provider here.
          </p>
        </div>
        <div
          v-else
          class="rounded-lg border border-slate-700 bg-slate-800 p-4 text-sm text-slate-400 dumb-panel"
        >
          Checking single sign-on support…
        </div>

        <!-- Logged in user info -->
        <div v-if="authStore.isAuthEnabled" class="flex flex-col items-start gap-3">
          <div class="flex items-center gap-2 text-sm text-slate-300">
            <span class="material-symbols-rounded !text-[18px] text-emerald-400">check_circle</span>
            <span>Logged in as <strong class="text-white">{{ authStore.user?.username }}</strong></span>
          </div>
          <button
            @click="handleLogout"
            class="flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-500 rounded text-white font-medium transition-colors dumb-button dumb-button--danger"
          >
            <span class="material-symbols-rounded !text-[18px]">logout</span>
            <span>Logout</span>
          </button>
        </div>

        <!-- User Management -->
        <div v-if="authStore.hasUsers" class="mt-4">
          <div class="flex items-center justify-between mb-4">
            <h3 class="text-xl font-semibold">User Management</h3>
            <button
              v-if="authStore.isAuthEnabled"
              @click="openAddUserModal"
              class="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 rounded text-white font-medium transition-colors dumb-button dumb-button--primary"
            >
              <span class="material-symbols-rounded !text-[18px]">add</span>
              <span>Add User</span>
            </button>
          </div>

          <p v-if="usersLoading" class="text-sm text-slate-400 mb-4">Loading users...</p>
          <div v-if="usersError" class="bg-red-900/30 border border-red-700/50 rounded-lg p-4 mb-4">
            <div class="flex items-start gap-3">
              <span class="material-symbols-rounded text-red-400 text-xl">error</span>
              <p class="text-sm text-red-200">{{ usersError }}</p>
            </div>
          </div>
          <div v-if="!usersLoading" class="bg-slate-800 rounded-lg overflow-hidden">
            <table class="w-full">
              <thead class="bg-slate-700">
                <tr>
                  <th class="px-4 py-3 text-left text-sm font-semibold">Username</th>
                  <th class="px-4 py-3 text-left text-sm font-semibold">Status</th>
                  <th class="px-4 py-3 text-right text-sm font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-700">
                <tr v-for="user in usersList" :key="user.username" class="hover:bg-slate-750">
                  <td class="px-4 py-3 text-sm">{{ user.username }}</td>
                  <td class="px-4 py-3 text-sm">
                    <span
                      :class="user.disabled ? 'text-red-400 bg-red-900/20 border-red-700/50' : 'text-emerald-400 bg-emerald-900/20 border-emerald-700/50'"
                      class="inline-flex items-center gap-1 px-2 py-1 rounded text-xs border"
                    >
                      <span class="material-symbols-rounded !text-[14px]">
                        {{ user.disabled ? 'block' : 'check_circle' }}
                      </span>
                      <span>{{ user.disabled ? 'Disabled' : 'Active' }}</span>
                    </span>
                  </td>
                  <td class="px-4 py-3 text-sm text-right">
                    <div class="flex items-center justify-end gap-2">
                      <button
                        @click="toggleUserStatus(user.username, user.disabled)"
                        :disabled="!!userActionLoading[user.username]"
                        class="flex items-center gap-1 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 rounded text-xs font-medium transition-colors disabled:opacity-50 dumb-button dumb-button--primary"
                      >
                        <span class="material-symbols-rounded !text-[14px]">
                          {{ user.disabled ? 'check' : 'block' }}
                        </span>
                        <span>{{ user.disabled ? 'Enable' : 'Disable' }}</span>
                      </button>
                      <button
                        v-if="showDeleteConfirm === user.username"
                        @click="handleDeleteUser(user.username)"
                        :disabled="!!userActionLoading[user.username] || user.username === authStore.user?.username"
                        class="flex items-center gap-1 px-3 py-1.5 bg-red-700 hover:bg-red-600 rounded text-xs font-medium transition-colors disabled:opacity-50 dumb-button dumb-button--danger"
                      >
                        <span class="material-symbols-rounded !text-[14px]">check</span>
                        <span>Confirm</span>
                      </button>
                      <button
                        v-else
                        @click="confirmDeleteUser(user.username)"
                        :disabled="!!userActionLoading[user.username] || user.username === authStore.user?.username"
                        :title="user.username === authStore.user?.username ? 'Cannot delete your own account' : 'Delete user'"
                        class="flex items-center gap-1 px-3 py-1.5 bg-red-600 hover:bg-red-500 rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed dumb-button dumb-button--danger"
                      >
                        <span class="material-symbols-rounded !text-[14px]">delete</span>
                        <span>Delete</span>
                      </button>
                      <button
                        v-if="showDeleteConfirm === user.username"
                        @click="cancelDelete"
                        class="flex items-center gap-1 px-3 py-1.5 bg-slate-600 hover:bg-slate-500 rounded text-xs font-medium transition-colors dumb-button"
                      >
                        <span class="material-symbols-rounded !text-[14px]">close</span>
                        <span>Cancel</span>
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </SettingsSection>

    <SettingsSection section-id="tokens" title="Tokens">
      <div class="px-2 flex flex-col gap-4">
        <label class="text-sm text-slate-200 flex flex-col gap-2">
          <span class="flex items-center gap-2">
            <span>Plex Token</span>
            <span
              class="material-symbols-rounded !text-[16px] text-slate-400"
              title="This token is used when installing Plex Media Server, and by Riven backend for interacting with your Plex account."
            >info</span>
          </span>
          <a
            href="https://dumbarr.com/features/configuration/?h=token#plex-integration"
            target="_blank"
            rel="noopener noreferrer"
            class="text-xs text-blue-400 underline w-fit"
          >
            Docs: Plex integration
          </a>
          <div class="flex items-center gap-2">
            <input
              v-model="tokenDraft.plex_token"
              :type="showPlexToken ? 'text' : 'password'"
              class="flex-1 text-sm bg-slate-900 text-slate-200 rounded px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
              placeholder="Enter Plex token"
            />
            <button
              type="button"
              class="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded text-slate-200"
              :aria-label="showPlexToken ? 'Hide Plex token' : 'Show Plex token'"
              @click="showPlexToken = !showPlexToken"
            >
              <span class="material-symbols-rounded !text-[18px]">
                {{ showPlexToken ? 'visibility_off' : 'visibility' }}
              </span>
            </button>
          </div>
        </label>
        <label class="text-sm text-slate-200 flex flex-col gap-2">
          <span class="flex items-center gap-2">
            <span>GitHub Token</span>
            <span
              class="material-symbols-rounded !text-[16px] text-slate-400"
              title="Used to increase GitHub API rate limits and unlock access to private/sponsored repositories such as zurg when associated with your GitHub account."
            >info</span>
          </span>
          <a
            href="https://dumbarr.com/features/configuration/?h=token#github-integration"
            target="_blank"
            rel="noopener noreferrer"
            class="text-xs text-blue-400 underline w-fit"
          >
            Docs: GitHub integration
          </a>
          <div class="flex items-center gap-2">
            <input
              v-model="tokenDraft.github_token"
              :type="showGithubToken ? 'text' : 'password'"
              class="flex-1 text-sm bg-slate-900 text-slate-200 rounded px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
              placeholder="Enter GitHub token"
            />
            <button
              type="button"
              class="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded text-slate-200"
              :aria-label="showGithubToken ? 'Hide GitHub token' : 'Show GitHub token'"
              @click="showGithubToken = !showGithubToken"
            >
              <span class="material-symbols-rounded !text-[18px]">
                {{ showGithubToken ? 'visibility_off' : 'visibility' }}
              </span>
            </button>
          </div>
        </label>
        <label class="text-sm text-slate-200 flex flex-col gap-2">
          <span class="flex items-center gap-2">
            <span>GitHub Username</span>
            <span
              class="material-symbols-rounded !text-[16px] text-slate-400"
              title="Reserved for future use. Will support additional GitHub-sourced services and contributor personalization."
            >info</span>
          </span>
          <input
            v-model="tokenDraft.github_username"
            type="text"
            class="text-sm bg-slate-900 text-slate-200 rounded px-3 py-2 border border-slate-600 focus:border-blue-500 outline-none"
            placeholder="Enter GitHub username"
          />
        </label>
        <div class="flex flex-wrap items-center gap-3">
          <button
            class="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded text-white font-medium disabled:opacity-60"
            :disabled="tokenSaving || tokenLoading"
            @click="saveTokens"
          >
            Save
          </button>
          <span v-if="tokenLoading" class="text-xs text-slate-400">Loading...</span>
          <span v-else-if="tokenSaving" class="text-xs text-slate-400">Saving...</span>
          <span v-else-if="tokenSaved" class="text-xs text-emerald-300">Saved</span>
          <span v-else-if="tokenError" class="text-xs text-amber-300">{{ tokenError }}</span>
        </div>
      </div>
    </SettingsSection>

    <SettingsSection v-slot="{ open }" section-id="backups" title="Backups and restore" description="Manage backup destinations, review installation coverage, schedule backups and restore retained archives." lazy>
      <InstallationBackupPanel :enabled="open" />
    </SettingsSection>

    <SettingsSection section-id="about" title="About">
      <div class="px-2 flex flex-col gap-4">
        <div v-for="(service, index) in services" :key="index" class="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-4">
          <p class="font-semibold sm:min-w-48">{{ service.process_name }}</p>
          <AboutServiceVersion :service="service" />
          <button
            v-if="projectUpdateNotice(service)"
            type="button"
            class="rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-xs font-medium text-amber-100 transition hover:border-amber-300/60 hover:bg-amber-500/20"
            :title="projectUpdateTitle(service)"
            @click="openProjectUpdates"
          >
            {{ projectUpdateBadge(service) }}
          </button>
          <a
            v-if="sponsorUrl(service)"
            :href="sponsorUrl(service)"
            target="_blank"
            rel="noopener noreferrer"
            class="flex items-center gap-1.5 px-3 py-2 rounded-md bg-pink-500/10 text-xs font-medium px-2 py-1 text-pink-300 border border-pink-500/30 hover:bg-pink-500/20 hover:text-pink-200 transition"
            aria-label="Sponsor this project"
            title="Sponsor this project"
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"
                class="h-3.5 w-3.5 fill-current" aria-hidden="true">
              <path d="M12 21s-6.716-4.324-9.193-7.04C1.02 11.972 1 9.558 2.64 7.918a5.01 5.01 0 0 1 7.09 0L12 10.187l2.27-2.27a5.01 5.01 0 0 1 7.09 0c1.64 1.64 1.62 4.054-.167 6.042C18.716 16.676 12 21 12 21z"/>
            </svg>
            <span>Sponsor</span>
          </a>
        </div>
      </div>
    </SettingsSection>

    <SettingsSection section-id="service-artwork" title="Service artwork and licenses">
      <div class="mt-2 space-y-2 [&_a]:underline">
        <p>Unmodified icons identify supported services. No affiliation or endorsement is implied.</p>
        <p>Plex, the Plex Play logo and Plex Media Server are trademarks of Plex and used under a license.</p>
        <p>Silo and the Silo logo are trademarks of Silo Media L.L.C. Icon © 2026 Silo Media L.L.C.</p>
        <p>Sonarr, Radarr, Lidarr, Readarr, Sportarr, Whisparr and Bazarr contributors · <a href="/licenses/GPL-3.0.txt">GPL v3</a> · <a href="/licenses/sonarr-copyright.md">Sonarr credits</a></p>
        <p>Cleanuparr, Chaptarr, Navidrome, Kavita, NeutArr, Audiobookshelf, Riven and Tautulli · GPL v3. AIOStreams, Profilarr and Pulsarr · <a href="/licenses/AGPL-3.0.txt">AGPL v3</a>.</p>
        <p>Prowlarr · <a href="https://www.freepik.com/vectors/box" target="_blank" rel="noopener noreferrer">Box vector created by Freepik</a>.</p>
        <p>Traefik Proxy Admin · <a href="/licenses/tpa-notice.txt">Contributor notice</a> · <a href="/licenses/AGPL-3.0.txt">AGPL 3.0 or later</a>.</p>
        <p>InfiniDysk, Seerr, Traefik, pgAdmin, Kometa, AltMount, Decypharr, FlareSolverr, Maintainerr, rclone, SABnzbd and Transmission · <a href="/licenses/service-artwork.txt">Project credits and license notices</a>.</p>
        <p>MediaStorm, Zilean and Zurg · project icons for identification; separate artwork permissions unconfirmed.</p>
        <p>Jellyfin Project · <a href="/licenses/jellyfin-artwork.txt">CC BY-SA 4.0</a></p>
        <p>© 2026 Authelia · <a href="/licenses/authelia-artwork.txt">Apache 2.0</a></p>
        <p>Deluge · Jakub Steiner and Tuomas Kuosmanen · <a href="https://creativecommons.org/licenses/by-sa/2.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 2.0</a></p>
        <p>qBittorrent contributors · <a href="/licenses/GPL-3.0.txt">GPL 3.0 or later</a></p>
        <a href="/images/service-logos/SOURCES.md" target="_blank" rel="noopener noreferrer">Artwork sources and notices</a>
      </div>
    </SettingsSection>

    <SettingsSection section-id="support" title="Support">
      <div class="px-2 flex flex-col gap-4 divide-y divide-slate-700">
        <div class="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-4">
          <p class="font-semibold sm:min-w-48">Discord</p>
          <a :href="Discord" class="underline break-all">{{ Discord }}</a>
        </div>

        <div class="flex flex-col items-start gap-1 pt-4 sm:flex-row sm:items-center sm:gap-4">
          <p class="font-semibold sm:min-w-48">Github</p>
          <a :href="githubRepo" class="underline break-all">{{ githubRepo }}</a>
        </div>

        <div class="flex flex-col items-start gap-1 pt-4 sm:flex-row sm:items-center sm:gap-4">
          <p class="font-semibold sm:min-w-48">Docs</p>
          <a :href="DocsUrl" class="underline break-all">{{ DocsUrl }}</a>
        </div>

        <div class="flex flex-col items-start gap-1 pt-4 sm:flex-row sm:items-center sm:gap-4">
          <p class="font-semibold sm:min-w-48">{{ projectName === 'DUMB' ? 'Container image' : 'DockerHub' }}</p>
          <a :href="containerImageUrl" class="underline break-all">{{ containerImageUrl }}</a>
        </div>
      </div>
    </SettingsSection>

    <SettingsSection section-id="contributors" title="Contributors" lazy @opened="getContributors">
      <p v-if="contributorsLoading" role="status">Loading contributors…</p>
      <button v-else-if="contributorsFailed" class="underline" @click="getContributors">Could not load contributors. Retry</button>
      <div class="px-2 flex flex-wrap gap-2 items-center">
        <button v-for="contributor in contributorsList" :key="contributor.id"
          class="rounded-full h-16 w-16 bg-slate-800 border border-slate-500"
          @click="goToContributor(contributor.html_url)">
          <img :src="contributor.avatar_url" :alt="contributor.login" class="object-cover object-center rounded-full">
        </button>
      </div>
    </SettingsSection>
    </SettingsWorkspace>

    <!-- Add User Modal -->
    <div
      v-if="showAddUserModal"
      class="fixed inset-0 bg-black/50 flex items-center justify-center z-50 px-4"
      @click.self="closeAddUserModal"
    >
      <div class="bg-slate-800 rounded-lg p-6 max-w-md w-full">
        <div class="flex items-center justify-between mb-4">
          <h3 class="text-xl font-semibold">Add New User</h3>
          <button
            @click="closeAddUserModal"
            class="text-slate-400 hover:text-white transition-colors dumb-button"
          >
            <span class="material-symbols-rounded">close</span>
          </button>
        </div>

        <form @submit.prevent="handleAddUser" class="flex flex-col gap-4">
          <div>
            <label for="new-username" class="block text-sm font-medium mb-1">Username</label>
            <input
              id="new-username"
              v-model="newUserForm.username"
              type="text"
              minlength="3"
              required
              class="w-full px-3 py-2 bg-slate-900 border border-slate-600 rounded text-white focus:border-blue-500 outline-none dumb-control"
              placeholder="Enter username (min 3 characters)"
            />
          </div>

          <div>
            <label for="new-password" class="block text-sm font-medium mb-1">Password</label>
            <div class="flex items-center gap-2">
              <input
                id="new-password"
                v-model="newUserForm.password"
                :type="showNewUserPassword ? 'text' : 'password'"
                minlength="8"
                maxlength="72"
                required
                class="flex-1 px-3 py-2 bg-slate-900 border border-slate-600 rounded text-white focus:border-blue-500 outline-none dumb-control"
                placeholder="Enter password (8-72 characters)"
              />
              <button
                type="button"
                class="px-3 py-2 bg-slate-700 border border-slate-600 rounded text-slate-200 hover:bg-slate-600 dumb-button"
                :aria-label="showNewUserPassword ? 'Hide password' : 'Show password'"
                @click="showNewUserPassword = !showNewUserPassword"
              >
                <span class="material-symbols-rounded !text-[18px]">
                  {{ showNewUserPassword ? 'visibility_off' : 'visibility' }}
                </span>
              </button>
            </div>
          </div>

          <div>
            <label for="confirm-password" class="block text-sm font-medium mb-1">Confirm Password</label>
            <div class="flex items-center gap-2">
              <input
                id="confirm-password"
                v-model="newUserForm.confirmPassword"
                :type="showNewUserConfirmPassword ? 'text' : 'password'"
                minlength="8"
                maxlength="72"
                required
                class="flex-1 px-3 py-2 bg-slate-900 border border-slate-600 rounded text-white focus:border-blue-500 outline-none dumb-control"
                placeholder="Confirm password"
              />
              <button
                type="button"
                class="px-3 py-2 bg-slate-700 border border-slate-600 rounded text-slate-200 hover:bg-slate-600 dumb-button"
                :aria-label="showNewUserConfirmPassword ? 'Hide confirm password' : 'Show confirm password'"
                @click="showNewUserConfirmPassword = !showNewUserConfirmPassword"
              >
                <span class="material-symbols-rounded !text-[18px]">
                  {{ showNewUserConfirmPassword ? 'visibility_off' : 'visibility' }}
                </span>
              </button>
            </div>
          </div>

          <p v-if="newUserError" class="text-sm text-red-400">{{ newUserError }}</p>

          <div class="flex gap-3 mt-2">
            <button
              type="submit"
              :disabled="newUserLoading"
              class="flex-1 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 rounded text-white font-medium transition-colors disabled:opacity-50 dumb-button dumb-button--primary"
            >
              {{ newUserLoading ? 'Creating...' : 'Create User' }}
            </button>
            <button
              type="button"
              @click="closeAddUserModal"
              :disabled="newUserLoading"
              class="px-4 py-2 bg-slate-600 hover:bg-slate-500 rounded text-white font-medium transition-colors disabled:opacity-50 dumb-button"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- Disable Auth Warning Modal -->
    <div
      v-if="showDisableAuthWarning"
      class="fixed inset-0 bg-black/50 flex items-center justify-center z-50 px-4"
      @click.self="showDisableAuthWarning = false"
    >
      <div class="bg-slate-800 rounded-lg p-6 max-w-md w-full border-2 border-amber-600 dumb-panel">
        <div class="flex items-start gap-4 mb-4">
          <span class="material-symbols-rounded text-amber-500 text-3xl">warning</span>
          <div class="flex-1">
            <h3 class="text-xl font-semibold mb-2 text-amber-400">Disable Authentication?</h3>
            <div class="text-sm text-slate-300 space-y-2">
              <p class="font-semibold">This will:</p>
              <ul class="list-disc list-inside space-y-1 ml-2">
                <li>Remove all authentication requirements</li>
                <li>Allow unrestricted API access</li>
                <li>Make your dashboard publicly accessible</li>
                <li>Log you out immediately</li>
              </ul>
              <p class="mt-3 text-amber-300 font-medium">
                ⚠️ Your user accounts will be preserved and you can re-enable authentication at any time.
              </p>
            </div>
          </div>
        </div>

        <div v-if="authActionError" class="workflow-inline-issue mb-4" role="alert" aria-live="polite">
          <span class="material-symbols-rounded" aria-hidden="true">error</span>
          <span class="min-w-0 flex-1">Disable authentication failed: {{ authActionError }}</span>
          <button type="button" class="text-sm underline dumb-button" :disabled="disableAuthLoading" @click="handleDisableAuth">Retry</button>
        </div>

        <div class="flex gap-3 mt-6">
          <button
            @click="handleDisableAuth"
            :disabled="disableAuthLoading"
            class="flex-1 px-4 py-2 bg-amber-600 hover:bg-amber-500 rounded text-white font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2 dumb-button"
          >
            <span v-if="!disableAuthLoading" class="material-symbols-rounded !text-[18px]">lock_open</span>
            <span>{{ disableAuthLoading ? 'Disabling...' : 'Yes, Disable Authentication' }}</span>
          </button>
          <button
            @click="showDisableAuthWarning = false"
            :disabled="disableAuthLoading"
            class="px-4 py-2 bg-slate-600 hover:bg-slate-500 rounded text-white font-medium transition-colors disabled:opacity-50 dumb-button"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  </main>
</template>

<style scoped>
.settings-page { color: var(--app-text); background: var(--app-bg); }
</style>
