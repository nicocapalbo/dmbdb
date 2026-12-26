<script setup>
import { canAddInstance } from '~/helper/instanceSetup.js'
import { openServiceUtility } from '~/helper/serviceUtilityNavigation.js'
import { isLocalServiceUiHost, serviceUiDefaultEmbedSrc, serviceUiDirectUrl } from '~/helper/serviceUiLaunch.js'
import SetupStatusPanel from '~/components/SetupStatusPanel.vue'
import CleanuparrTransitionPanel from '~/components/CleanuparrTransitionPanel.vue'
import CleanuparrNativeCredentials from '~/components/CleanuparrNativeCredentials.vue'
import { cleanuparrTransitionSupported } from '~/helper/cleanuparr.js'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import JsonEditorVue from 'json-editor-vue'
import 'vanilla-jsoneditor/themes/jse-theme-dark.css'
import useService from "~/services/useService.js"
import { performServiceAction } from "@/composables/serviceActions"
import { useAiProviderProfiles } from '~/composables/useAiProviderProfiles.js'
import { PROCESS_STATUS, SERVICE_ACTIONS } from "~/constants/enums.js"
import {
  AI_PROVIDER_OPTIONS,
  aiModelCompatibilityOptionPrefix,
  aiModelLifecycleOptionPrefix,
  aiProviderHasManagedEndpoint,
  aiProviderManagedEndpointLabel,
  aiProviderNeedsKey as providerNeedsApiKey,
  aiProviderSupportsModelDiscovery,
  applyAiProviderDefaults,
  isGeminiProvider,
  resolveAiModelCompatibility,
  resolveAiModelLifecycle,
} from '~/constants/aiProviders.js'
import SelectComponent from "~/components/SelectComponent.vue"
import { serviceTypeLP } from "~/helper/ServiceTypeLP.js"
import { isCliDebridIdentity, resolveCliDebridProcessName, serviceDisplayName } from '~/helper/cliDebridIdentity.js'
import { mergeProfilarrLogEntries } from '~/helper/attachedServiceLogsParser.js'
import { extractRestartInfo } from "~/helper/restartInfo.js"
import { configFromUpdateResponse, configUpdateErrorText, normalizeJsonEditorValue } from '~/helper/configEditor.js'
import WhisparrVersionPanel from '~/components/WhisparrVersionPanel.vue'
import BackupStorageSelector from '~/components/BackupStorageSelector.vue'
import { backupDestinationFields, backupStorageSupported, symlinkBackupPayload } from '~/helper/backupStorage.js'
import { selectWhisparrVersion, whisparrProfilesSupported } from '~/helper/whisparrProfiles.js'
import {
  normalizeServiceHealthStatus,
  serviceHealthBadgeClass,
  serviceHealthDotClass,
  serviceHealthLabel,
  serviceHealthTitle,
} from '~/helper/serviceHealth.js'
import { normalizeMediaStormCredentialKind } from '~/helper/mediastormCredentials.js'
import { isValidAioStreamsBaseUrl } from '~/helper/aiostreams.js'
import {
  configuredSourceTargetInstalled,
  resolveConfiguredSourceTarget,
} from '~/helper/configuredSourceTarget.js'
import { normalizeReleaseSelection } from '~/helper/sourceSelection.js'
import {
  normalizeRuntimeLogLevelState,
  runtimeDebugAction,
} from '~/helper/runtimeLogLevel.js'
import {
  sanitizeMermaidIdentifier,
  sanitizeMermaidLabel,
} from '~/helper/mermaidText.js'
import { useUiStore } from '~/stores/ui.js'
import {
  authCapabilitySupport,
  autheliaIntegrationSupported as supportsAutheliaIntegration,
  postgresMigrationSupported,
  resolvePostgresMigrationServiceKeys,
} from '~/helper/backendCapabilities.js'
import { isTpaServiceKey, selectTpaPublicRoute } from '~/helper/tpaPublicRoutes.js'
import { formatTimestamp } from '~/helper/formatTimestamp.js'
import {
  formatUpdateTiming,
  isDumbFrontendProcess,
  isUpdateTransportInterruption,
  mergeServiceUpdateOperation,
  mergeUpdateTiming,
  serviceUpdateOperationBusy,
  serviceUpdateOperationFor,
  waitForFrontendUpdateResult,
} from '~/helper/dashboardUpdates.js'
import { isNzbDavRcloneConfig } from '~/helper/rcloneOptimizer.js'
import { resolveInfiniDyskPostgresMigrationGate } from '~/helper/infinidyskMigration.js'
import {
  isActivePostgresMigrationJob,
  isSuccessfulPostgresCutover,
  resolveInfiniDyskPostgresRecovery,
} from '~/helper/postgresMigration.js'
import { useInfiniDyskMigrationState } from '~/composables/useInfiniDyskMigrationState.js'
import { useInfiniDyskV2State } from '~/composables/useInfiniDyskV2State.js'
import { infinidyskRcloneOptimizerAllowed, infinidyskV2ConfigChangeReason, infinidyskV2EmbeddedSupported, infinidyskV2NeedsAttention, infinidyskV2NoticeVisible, infinidyskV2Support } from '~/helper/infinidyskV2.js'
import axios from 'axios'
import { autheliaIntegrationRepository } from '~/services/autheliaIntegration.js'
import Ajv from 'ajv'
import addFormats from 'ajv-formats'

const ajv = new Ajv({ allErrors: true, strict: false, coerceTypes: true, useDefaults: true })
addFormats(ajv)

const toast = useToast()
const { processService, configService, seerrSyncService, aiService } = useService()
const route = useRoute()
import { useProcessesStore } from '~/stores/processes.js'
const processesStore = useProcessesStore()
const uiStore = useUiStore()
const { state: infinidyskMigrationState } = useInfiniDyskMigrationState()
const { state: infinidyskV2State, update: updateInfiniDyskV2State } = useInfiniDyskV2State()
const projectName = computed(() => processesStore.projectName)

const loading = ref(true)
const serviceLoadError = ref('')
const process_name_param = ref(null)
const service = ref(null)
const Config = ref(null)
const serviceConfig = ref(null)
import { useStatusStore } from '~/stores/status.js'
const sharedStatus = useStatusStore()
const serviceStatus = ref('Unknown')
const serviceHealth = ref(null)
const serviceHealthStatus = ref(null)
const serviceHealthReason = ref(null)
const serviceHealthDetails = ref(null)
const restartInfo = ref(null)
const serviceLogs = ref([]) // keep array to avoid .filter crashes
const dbrepairLogs = ref([]) // keep array to avoid .filter crashes
const traefikAccessLogs = ref([]) // keep array to avoid .filter crashes
const isProcessing = ref(false)
const configFormat = ref(null)
const filterText = ref('')
const selectedFilter = ref('')
const maxLength = ref(1000)
const logContainer = ref(null)
const dbrepairLogContainer = ref(null)
const traefikAccessLogContainer = ref(null)
const selectedTab = ref(0)
const defaultTabId = ref(0)
const defaultTabApplied = ref(false)
const defaultTabLoaded = ref(false)
const defaultTabWriteLocked = ref(false)
const processSchema = ref(null)
const validationErrors = ref([])
const processConfigBaseline = ref(null)
const processConfigRiskAck = ref(false)
const processConfigDiffExpanded = ref(true)
const PROCESS_CONFIG_DIFF_PREVIEW_LIMIT = 30
const logCursor = ref(null) // byte offset maintained by server
const logFileId = ref(null) // opaque generation used to detect log rotation
const logSizeBytes = ref(null)
const hasLogs = ref(false)
const serviceLogsKnown = ref(false)
const logsLoading = ref(false)
const dbrepairLogCursor = ref(null)
const dbrepairLogFileId = ref(null)
const dbrepairLogSizeBytes = ref(null)
const dbrepairHasLogs = ref(false)
const dbrepairLogsLoading = ref(false)
const traefikAccessLogCursor = ref(null)
const traefikAccessLogFileId = ref(null)
const traefikAccessLogSizeBytes = ref(null)
const traefikAccessHasLogs = ref(false)
const traefikAccessLogsLoading = ref(false)
const autoRestartSettingsOpen = ref(false)
const autoRestartLoading = ref(false)
const autoRestartError = ref('')
const autoRestartSaved = ref(false)
const autoRestartSupported = ref(null)
const autoRestartGlobalEnabled = ref(null)
const autoRestartAllowlist = ref([])
const serviceAutoRestartEnabled = ref(false)
const serviceAutoRestartOverridesEnabled = ref(false)
const updateStatus = ref(null)
const updateSupported = ref(false)
const updateError = ref('')
// Keep per-service update requests outside this modal/page instance. Closing the
// panel or navigating between service pages must not orphan progress and results.
const serviceUpdateOperations = useState('serviceUpdateOperations', () => ({}))
const backendCapabilities = ref(null)
const cleanuparrTransitionPanel = ref(null)
const cleanuparrNativeCredentials = ref(null)
const runtimeApiLogLevelSupported = ref(false)
const runtimeApiLogLevel = ref(null)
const runtimeApiLogLevelLoading = ref(false)
const runtimeApiLogLevelError = ref('')
const rcloneOptimizerSupported = ref(false)
const autheliaIntegrationSupported = ref(false)
const identityPublicUrls = reactive({ authelia: '', tpa: '' })
const tpaPublicRoutes = ref([])
const identityPublicUrlsLoading = ref(false)
const identityPublicUrlsError = ref('')
let identityPublicUrlsRetryTimer = null
let identityPublicUrlsRetryCount = 0
const authOidcSupported = ref(false)
const authHybridSupported = ref(false)
const mediaStormInitialAdminPasswordSupported = ref(false)
const mediaStormInitialAdminPasswordAvailable = ref(false)
const mediaStormInitialAdminPassword = ref('')
const mediaStormInitialAdminCredentialKind = ref(null)
const mediaStormInitialAdminPasswordVisible = ref(false)
const mediaStormInitialAdminPasswordLoading = ref(false)
const mediaStormInitialAdminPasswordError = ref('')
let mediaStormInitialAdminPasswordTimer = null
let mediaStormInitialAdminPasswordMissingChecksRemaining = 0
const arrPostgresMigrationSupported = ref(false)
const arrPostgresMigrationPanelOpen = ref(false)
const activePostgresMigrationJob = ref(null)
const completedPostgresMigrationJob = ref(null)
const postgresMigrationAttentionJob = ref(null)
let postgresMigrationMonitorTimer = null
let refreshedPostgresCutoverJobId = null
let postgresCutoverConfigRefreshPromise = null
const databaseHealthMetricsSupported = ref(false)
const databaseHealthPanelOpen = ref(false)
const plexStatusMetricSupported = ref(false)
const plexStatusPanelOpen = ref(false)
const mediaProtectionSupported = ref(false)
const plexLibrarySettingsSupported = ref(false)
const mediaProtectionPanelOpen = ref(false)
const serviceResetSupported = ref(false)
const serviceResetPanelOpen = ref(false)
const mediaProtectionPreflightLoading = ref(false)
const mediaProtectionDecision = ref(null)
const mediaProtectionStatus = ref(null)
let pendingMediaProtectionOperation = null
let mediaProtectionStatusTimer = null
const aiAssistantSupported = ref(false)
const aiProviderProfilesSupported = ref(false)
const aiSettings = reactive({
  enabled: false,
  provider: 'ollama',
  base_url: 'http://127.0.0.1:11434',
  model: '',
  model_lifecycle: null,
  model_compatibility: null,
  api_key: '',
  api_key_configured: false,
  active_profile_id: '',
  profiles: [],
  timeout_sec: 60,
  temperature: 0.2,
  max_log_chars: 20000,
  include_logs: true,
  include_service_config: true,
  include_dependency_graph: true,
  include_docs_context: true,
  include_process_list: false,
  max_docs_chars: 12000,
  diagnostic_window_hours: 24,
  comparison_mode: 'previous_period',
  deep_log_scan: true,
  max_log_scan_mb: 128,
  include_metrics: true,
  include_change_history: true,
  include_native_diagnostics: true,
})
const {
  selectedProfileId: aiSelectedProfileId,
  profileName: aiProfileName,
  profileBusy: aiProfileBusy,
  profileHydrating: aiProfileHydrating,
  profileOptions: aiProfileOptions,
  selectedProfile: aiSelectedProfile,
  editingProfile: aiEditingProfile,
  syncProfileSettings: syncAiProfileSettings,
  startNewProfile: startNewAiProfile,
  markProfileDirty: markAiProfileDirty,
  saveProfile: saveAiProfile,
  activateProfile: activateAiProfile,
  deleteProfile: deleteAiProfile,
} = useAiProviderProfiles(aiSettings, aiService)
const aiQuestion = ref('')
const aiSelectedPreset = ref('')
const aiPresets = ref([
  { id: 'health', label: 'Health check', question: 'How has this service been running in the selected window? Identify failures, restarts, new errors, and the most useful next action.' },
  { id: 'performance', label: 'Performance', question: 'Has performance improved or regressed versus the baseline? Use measured changes, explain evidence coverage, and suggest optimizations.' },
  { id: 'since_change', label: 'Since a change', question: 'What changed after the most recent recorded configuration change? Separate measured effects from correlations.' },
  { id: 'errors', label: 'Errors and recovery', question: 'Summarize recurring and newly introduced errors, whether the service recovered, and any unresolved impact.' },
])
const aiLoading = ref(false)
const aiSaving = ref(false)
const aiError = ref('')
const aiAnalysis = ref('')
const aiBundle = ref(null)
const aiDryRun = ref(true)
const aiLastProvider = ref('')
const aiUsage = ref(null)
const aiSessionId = ref('')
const aiFollowUpLoading = ref(false)
const aiTesting = ref(false)
const aiTestResult = ref(null)
const aiModelsLoading = ref(false)
const aiModelOptions = ref([])
const aiModelsStatus = ref('')
const aiApiKeyVisible = ref(false)
const dependencyGraphPanelOpen = ref(false)
const dependencyGraphLoading = ref(false)
const dependencyGraphError = ref('')
const dependencyGraphCoreServices = ref([])
const dependencyGraphProcesses = ref([])
const dependencyGraphStatusByProcess = ref({})
const dependencyGraphServer = ref(null)
const dependencyGraphScope = ref('runtime')
const dependencyGraphView = ref('details')
const dependencyGraphMermaidSvg = ref('')
const dependencyGraphMermaidError = ref('')
const dependencyGraphMermaidRendering = ref(false)
const dependencyGraphActionKey = ref('')
const dependencyGraphUpdatedAt = ref('')
const dependencyGraphFetchMs = ref(null)
const geekInfoPanelOpen = ref(false)
const openDatabaseHealthFromGeek = () => {
  geekInfoPanelOpen.value = false
  databaseHealthPanelOpen.value = true
}
const symlinkRepairSupported = ref(false)
const symlinkRepairAsyncSupported = ref(false)
const symlinkManifestBackupSupported = ref(false)
const symlinkManifestBackupAsyncSupported = ref(false)
const symlinkJobLatestSupported = ref(false)
const symlinkManifestRestoreSupported = ref(false)
const symlinkManifestRestoreAsyncSupported = ref(false)
const symlinkManifestCompareSupported = ref(false)
const symlinkBackupScheduleSupported = ref(false)
const symlinkBackupManifestListSupported = ref(false)
const symlinkManifestFileListSupported = ref(false)
const symlinkRepairPanelOpen = ref(false)
const symlinkRepairLoading = ref(false)
const symlinkRepairError = ref('')
const symlinkRepairResult = ref(null)
const symlinkRepairJobState = ref('')
const symlinkRepairJobProgress = ref(null)
const symlinkRepairPlaybook = ref('custom_prefix')
const symlinkRepairFromPrefix = ref('')
const symlinkRepairToPrefix = ref('')
const symlinkRepairFromRoot = ref('')
const symlinkRepairToRoot = ref('')
const symlinkRepairRoots = ref('')
const symlinkRepairIncludeBroken = ref(true)
const symlinkRepairBackupPath = ref('')
const symlinkRepairAutoBackup = ref(true)
const symlinkRepairOverwriteExisting = ref(false)
const symlinkRepairCopyInsteadOfMove = ref(false)
const symlinkRepairApplyConfirmed = ref(false)
const symlinkPanelSection = ref('repair')
const symlinkManifestPath = ref('/config/symlink-repair/snapshots/latest.json')
const symlinkBackupStorageCapabilities = ref(null)
const symlinkBackupDestination = ref('')
const symlinkManualBackupDestination = ref('')
const symlinkManualDestinationProcess = ref('')
const symlinkBackupStorageSupported = computed(() => backupStorageSupported(symlinkBackupStorageCapabilities.value, 'symlink_manifest'))
const symlinkManifestFiles = ref([])
const symlinkManifestFilesLoading = ref(false)
const symlinkManifestFilesError = ref('')
const CUSTOM_MANIFEST_PATH = '__custom__'
const symlinkManifestPathPick = ref('')
const symlinkManifestRoots = ref('')
const SNAPSHOT_ROOT_CURRENT = '__current__'
const SNAPSHOT_ROOT_ALL_DEFAULTS = '__all_defaults__'
const SNAPSHOT_ROOT_CUSTOM = '__custom__'
const symlinkManifestRootSelection = ref(SNAPSHOT_ROOT_CURRENT)
const symlinkManifestIncludeBroken = ref(true)
const symlinkManifestRestoreDryRun = ref(true)
const symlinkManifestRestoreOverwriteExisting = ref(false)
const symlinkManifestRestoreBroken = ref(true)
const symlinkManifestRestoreConfirmed = ref(false)
const symlinkManifestLoading = ref(false)
const symlinkManifestError = ref('')
const symlinkManifestResult = ref(null)
const symlinkManifestCompareLoading = ref(false)
const symlinkManifestCompareError = ref('')
const symlinkManifestCompareResult = ref(null)
const symlinkManifestJobId = ref('')
const symlinkManifestJobState = ref('')
const symlinkManifestJobProgress = ref(null)
const symlinkJobCenterOpen = ref(true)
const symlinkJobHistory = ref([])
const symlinkJobHistoryLoaded = ref(false)
const symlinkJobCenterRefreshing = ref(false)
const symlinkDiscoveredActiveJobs = ref([])
let symlinkJobCenterTimer = null
const SYMLINK_JOB_HISTORY_LIMIT = 40
const SYMLINK_JOB_HISTORY_GLOBAL_KEY = 'dumb:symlink-job-history:global'
const SYMLINK_JOB_HISTORY_PREFIX = 'dumb:symlink-job-history:'
const SYMLINK_SERVICE_KEYS = new Set(['decypharr', 'infinidysk', 'nzbdav', 'clidebrid', 'clyde', 'rivenbackend'])
const symlinkLastPayloadByOperation = reactive({
  symlink_repair: null,
  symlink_manifest_backup: null,
  symlink_manifest_restore: null,
})
const symlinkActiveJobs = reactive({
  symlink_repair: null,
  symlink_manifest_backup: null,
  symlink_manifest_restore: null,
})
const symlinkBackupScheduleEnabled = ref(false)
const symlinkBackupInterval = ref(168)
const symlinkBackupStartTime = ref('04:00')
const symlinkBackupPathTemplate = ref('/config/symlink-repair/snapshots/{process_slug}-{timestamp}.json')
const symlinkBackupIncludeBroken = ref(true)
const symlinkBackupRetentionCount = ref(1)
const symlinkBackupRoots = ref('')
const symlinkBackupSaving = ref(false)
const symlinkBackupStatus = ref(null)
const symlinkBackupManifests = ref([])
const symlinkBackupManifestsLoading = ref(false)
const symlinkBackupManifestsError = ref('')
const symlinkBackupSelectedManifest = ref('')
const CUSTOM_SYMLINK_PATH = '__custom__'
const symlinkRepairFromRootPick = ref(CUSTOM_SYMLINK_PATH)
const symlinkRepairToRootPick = ref(CUSTOM_SYMLINK_PATH)
const symlinkRepairFromPrefixPick = ref(CUSTOM_SYMLINK_PATH)
const symlinkRepairToPrefixPick = ref(CUSTOM_SYMLINK_PATH)
const symlinkRepairRootsPick = ref('')
const PLAYBOOK_CUSTOM_PREFIX = 'custom_prefix'
const PLAYBOOK_CUSTOM_ROOT_MIGRATION = 'custom_root_migration'
const PLAYBOOK_DECYPHARR_PRESET = 'decypharr_beta_consolidated'
const PLAYBOOK_MOVE_INDIVIDUAL_TO_COMBINED = 'move_individual_to_combined'
const PLAYBOOK_COPY_CLID_TO_DECYPHARR = 'copy_clid_to_decypharr'
const PLAYBOOK_MOVE_CLID_TO_DECYPHARR = 'move_clid_to_decypharr'
const PLAYBOOK_RETARGET_CLID_MOUNT_TO_DECYPHARR = 'retarget_clid_mount_to_decypharr'
let dependencyGraphMermaidEngine = null
const symlinkRootPathOptions = [
  '/mnt/debrid/decypharr_symlinks',
  '/mnt/debrid/infinidysk-symlinks',
  '/mnt/debrid/nzbdav-symlinks',
  '/mnt/debrid/combined_symlinks',
  '/mnt/debrid/clid_symlinks',
  '/mnt/debrid/riven_symlinks',
]
const symlinkPrefixPathOptions = [
  ...symlinkRootPathOptions,
  '/mnt/debrid/decypharr/realdebrid/__all__',
  '/mnt/debrid/decypharr/__all__',
  '/mnt/debrid/clid'
]
const symlinkRepairPlaybookOptions = [
  { value: PLAYBOOK_DECYPHARR_PRESET, label: 'Decypharr beta consolidated (preset rewrite)' },
  { value: PLAYBOOK_MOVE_INDIVIDUAL_TO_COMBINED, label: 'Move individual root -> combined root' },
  { value: PLAYBOOK_COPY_CLID_TO_DECYPHARR, label: 'Copy Clyde -> Decypharr tree' },
  { value: PLAYBOOK_MOVE_CLID_TO_DECYPHARR, label: 'Move Clyde -> Decypharr tree' },
  { value: PLAYBOOK_RETARGET_CLID_MOUNT_TO_DECYPHARR, label: 'Retarget Clyde mount targets -> Decypharr mount' },
  { value: PLAYBOOK_CUSTOM_ROOT_MIGRATION, label: 'Custom root migration' },
  { value: PLAYBOOK_CUSTOM_PREFIX, label: 'Custom prefix rewrite' },
]
const symlinkDocsUrl = 'https://dumbarr.com/features/symlinks/'
const autoRestartDocsUrl = 'https://dumbarr.com/features/auto-restart/'
const autoUpdateDocsUrl = 'https://dumbarr.com/features/auto-update/'
const seerrSyncDocsUrl = 'https://dumbarr.com/features/seerr-sync/'
const aiAssistantDocsUrl = 'https://dumbarr.com/features/ai-assistant/'
const servicePageDocsDependencyGraphUrl = 'https://dumbarr.com/frontend/service-pages/#dependency-graph-view'
const servicePageDocsSeerrSyncUrl = 'https://dumbarr.com/frontend/service-pages/#seerr-sync-panel'
const servicePageDocsAutoUpdateUrl = 'https://dumbarr.com/frontend/service-pages/#auto-update-settings'
const servicePageDocsAutoRestartUrl = 'https://dumbarr.com/frontend/service-pages/#auto-restart-policy'
const serviceDocsUrlByKey = {
  dumbapiservice: 'https://dumbarr.com/services/dumb/api/',
  dmbapiservice: 'https://dumbarr.com/services/dumb/api/',
  dumbfrontend: 'https://dumbarr.com/services/dumb/dumb-frontend/',
  dmbdb: 'https://dumbarr.com/services/dumb/dumb-frontend/',
  clidebrid: 'https://dumbarr.com/services/core/cli-debrid/',
  clyde: 'https://dumbarr.com/services/core/cli-debrid/',
  decypharr: 'https://dumbarr.com/services/core/decypharr/',
  infinidysk: 'https://dumbarr.com/services/core/infinidysk/',
  nzbdav: 'https://dumbarr.com/services/core/infinidysk/',
  altmount: 'https://dumbarr.com/services/core/altmount/',
  rivenbackend: 'https://dumbarr.com/services/core/riven-backend/',
  plex: 'https://dumbarr.com/services/core/plex-media-server/',
  jellyfin: 'https://dumbarr.com/services/core/jellyfin/',
  emby: 'https://dumbarr.com/services/core/emby/',
  silo: 'https://dumbarr.com/dev/services/core/silo/',
  sonarr: 'https://dumbarr.com/services/core/sonarr/',
  radarr: 'https://dumbarr.com/services/core/radarr/',
  sportarr: 'https://dumbarr.com/services/core/sportarr/',
  lidarr: 'https://dumbarr.com/services/core/lidarr/',
  prowlarr: 'https://dumbarr.com/services/core/prowlarr/',
  whisparr: 'https://dumbarr.com/services/core/whisparr/',
  seerr: 'https://dumbarr.com/services/core/seerr/',
  neutarr: 'https://dumbarr.com/services/core/neutarr/',
  cleanuparr: 'https://dumbarr.com/dev/services/core/cleanuparr/',
  profilarr: 'https://dumbarr.com/services/core/profilarr/',
  zilean: 'https://dumbarr.com/services/optional/zilean/',
  pgadmin: 'https://dumbarr.com/services/optional/pgadmin/',
  rivenfrontend: 'https://dumbarr.com/services/optional/riven-frontend/',
  tautulli: 'https://dumbarr.com/services/optional/tautulli/',
  sabnzbd: 'https://dumbarr.com/services/optional/sabnzbd/',
  bazarr: 'https://dumbarr.com/services/optional/bazarr/',
  pulsarr: 'https://dumbarr.com/services/optional/pulsarr/',
  maintainerr: 'https://dumbarr.com/services/optional/maintainerr/',
  mediastorm: 'https://dumbarr.com/services/optional/mediastorm/',
  aiostreams: 'https://dumbarr.com/services/optional/aiostreams/',
  audiobookshelf: 'https://dumbarr.com/services/optional/audiobookshelf/',
  kavita: 'https://dumbarr.com/services/optional/kavita/',
  chaptarr: 'https://dumbarr.com/dev/services/optional/chaptarr/',
  traefikproxyadmin: 'https://dumbarr.com/services/optional/traefik-proxy-admin/',
  authelia: 'https://dumbarr.com/services/optional/authelia/',
  cloudflared: 'https://dumbarr.com/services/optional/cloudflared/',
  postgres: 'https://dumbarr.com/services/dependent/postgres/',
  clibattery: 'https://dumbarr.com/services/dependent/cli-battery/',
  phalanxdb: 'https://dumbarr.com/services/dependent/phalanx-db/',
  rclone: 'https://dumbarr.com/services/dependent/rclone/',
  zurg: 'https://dumbarr.com/services/dependent/zurg/',
  traefik: 'https://dumbarr.com/architecture/traefik/',
}
const snapshotManifestBaseDir = '/config/symlink-repair/snapshots'
const snapshotRootServiceSlugMap = {
  '/mnt/debrid/decypharr_symlinks': 'decypharr',
  '/mnt/debrid/infinidysk-symlinks': 'infinidysk',
  '/mnt/debrid/nzbdav-symlinks': 'nzbdav',
  '/mnt/debrid/clid_symlinks': 'clid',
  '/mnt/debrid/riven_symlinks': 'riven',
  '/mnt/debrid/combined_symlinks': 'combined',
}
const autoUpdateEnabled = ref(false)
const autoUpdateMode = ref('install')
const autoUpdateInterval = ref(24)
const autoUpdateStartTime = ref('04:00')
const autoUpdateStartTimeSupported = ref(false)
const autoUpdateModeSupported = ref(false)
const autoUpdateSaving = ref(false)
const updatePanelOpen = ref(false)
const seerrSyncPanelOpen = ref(false)
const seerrSyncLoading = ref(false)
const seerrSyncSaving = ref(false)
const seerrSyncTestingPrimary = ref(false)
const seerrSyncTestingSubs = ref([])
const seerrInstanceRoleSaving = ref(false)
const seerrInstanceRole = ref('disabled')
const seerrInstances = ref([])
const seerrSyncStatus = ref(null)
const seerrSyncFailed = ref([])
const seerrSyncFailedCount = ref(0)
const seerrSyncStatusError = ref('')
const seerrSyncFailedError = ref('')
const seerrSyncPolling = ref(false)
const seerrSyncPrimaryKeyVisible = ref(false)
const seerrSyncPrimaryUrlVisible = ref(false)
const seerrSyncSubKeyVisible = ref([])
const seerrSyncSubUrlVisible = ref([])
let seerrSyncTimer = null
const seerrSyncSupported = ref(true)
const seerrSyncDraft = reactive({
  enabled: false,
  poll_interval_seconds: 60,
  external_primary: {
    enabled: false,
    url: '',
    api_key: ''
  },
  external_subordinates: [],
  options: {
    sync_pending: true,
    sync_approved: true,
    sync_declined: false,
    sync_deletes: true,
    sync_4k_separately: true,
    user_mapping: 'admin'
  }
})

const emptyServiceOverrides = {
  restart_on_unhealthy: null,
  healthcheck_interval: null,
  unhealthy_threshold: null,
  max_restarts: null,
  window_seconds: null,
  backoff_seconds: null,
  grace_period_seconds: null,
}
const serviceAutoRestartDraft = reactive({ ...emptyServiceOverrides })
const serviceBackoffSecondsInput = ref('')

const autoRestartDefaults = {
  enabled: false,
  restart_on_unhealthy: true,
  healthcheck_interval: 30,
  unhealthy_threshold: 3,
  max_restarts: 3,
  window_seconds: 300,
  backoff_seconds: [5, 15, 45, 120],
  grace_period_seconds: 30,
}

const autoRestartKeys = Object.keys(autoRestartDefaults)
const autoRestartConfig = reactive({ ...autoRestartDefaults })
const autoRestartDraft = reactive({ ...autoRestartDefaults })
const backoffSecondsInput = ref(autoRestartDefaults.backoff_seconds.join(', '))
const serviceLogsTabId = 2
const traefikAccessLogsTabId = 3
const dbrepairLogsTabId = 4
const serviceUiTabId = 5
const aiAssistantTabId = 6
const rcloneOptimizerTabId = 7
const dbrepairProcessName = 'Plex DBRepair'
const uiEmbedEnabled = ref(false)
const uiEmbedSupported = ref(false)
const uiEmbedLoading = ref(false)
const uiEmbedServices = ref([])
const logsProcessName = ref(null)
const traefikAccessProcessName = 'Traefik Access'
const uiPathSelection = ref('/')
const uiEmbedExpanded = ref(false)

const optionList = computed(() => {
  const options = [
    { icon: 'settings', text: `${projectName.value} Config`, value: 0 },
    ...(serviceConfig.value ? [{ icon: 'stacks', text: 'Service Config', value: 1 }] : []),
    ...(serviceLogsKnown.value && hasLogs.value ? [{ icon: 'data_object', text: 'Service Logs', value: serviceLogsTabId }] : []),
    ...(aiAssistantSupported.value ? [{ icon: 'psychology', text: 'AI Assist', value: aiAssistantTabId }] : [])
  ]
  if (showRcloneOptimizer.value) {
    options.push({ icon: 'speed', text: 'Rclone Optimizer', value: rcloneOptimizerTabId })
  }
  if (traefikAccessTabVisible.value) {
    options.push({ icon: 'data_object', text: 'Access Logs', value: traefikAccessLogsTabId })
  }
  if (dbrepairTabVisible.value) {
    options.push({ icon: 'data_object', text: 'DBRepair Logs', value: dbrepairLogsTabId })
  }
  if (showServiceUiTab.value) {
    options.push({ icon: 'web', text: 'Embedded UI', value: serviceUiTabId })
  }
  return options
})
const defaultTabOptions = computed(() =>
  optionList.value.map(({ value, text }) => ({ value, label: text }))
)

const aiProviderOptions = AI_PROVIDER_OPTIONS
const aiWindowOptions = [
  { value: 1, label: 'Last hour' },
  { value: 6, label: 'Last 6 hours' },
  { value: 24, label: 'Last 24 hours' },
  { value: 72, label: 'Last 3 days' },
  { value: 168, label: 'Last 7 days' },
  { value: 720, label: 'Last 30 days' },
]
const aiComparisonOptions = [
  { value: 'previous_period', label: 'Previous matching period' },
  { value: 'since_change', label: 'Before latest saved change' },
  { value: 'none', label: 'No comparison' },
]

const aiBundlePreview = computed(() => {
  if (!aiBundle.value) return ''
  try { return JSON.stringify(aiBundle.value, null, 2) }
  catch { return String(aiBundle.value) }
})

const aiProviderNeedsKey = computed(() => providerNeedsApiKey(aiSettings.provider))
const aiModelDiscoverySupported = computed(() => aiProviderSupportsModelDiscovery(aiSettings.provider))
const aiGeminiProviderSelected = computed(() => isGeminiProvider(aiSettings.provider))
const aiProviderEndpointManaged = computed(() => aiProviderHasManagedEndpoint(aiSettings.provider))
const aiManagedProviderEndpointLabel = computed(() => aiProviderManagedEndpointLabel(aiSettings.provider))
const aiSelectedModelLifecycle = computed(() =>
  resolveAiModelLifecycle(
    aiSettings.model,
    aiModelOptions.value,
    aiSettings.model_lifecycle
  )
)
const aiSelectedModelCompatibility = computed(() =>
  resolveAiModelCompatibility(
    aiSettings.model,
    aiModelOptions.value,
    aiSettings.model_compatibility
  )
)
const aiRetiredModelSelected = computed(() =>
  aiSelectedModelLifecycle.value?.status === 'retired'
)
const aiUnsupportedModelSelected = computed(() =>
  aiSelectedModelCompatibility.value?.status === 'unsupported'
)
const aiUnavailableModelSelected = computed(() =>
  aiRetiredModelSelected.value || aiUnsupportedModelSelected.value
)
const aiModelSourceLabel = (source) => {
  const value = String(source || '').toLowerCase()
  if (value === 'local') return 'local'
  if (value === 'external') return 'external'
  return value || 'unknown'
}
const formatAiModelOption = (model) => {
  const name = String(model?.name || '').trim()
  if (!name) return null
  const source = aiModelSourceLabel(model?.source)
  const detail = String(model?.source_detail || model?.owned_by || '').trim()
  const lifecycle = model?.lifecycle || null
  const compatibility = model?.compatibility || null
  const lifecyclePrefix = aiModelLifecycleOptionPrefix(lifecycle)
  const compatibilityPrefix = lifecyclePrefix
    ? ''
    : aiModelCompatibilityOptionPrefix(compatibility)
  const label = source === 'unknown'
    ? `${lifecyclePrefix}${compatibilityPrefix}${name}`
    : `${lifecyclePrefix}${compatibilityPrefix}[${source}] ${name}${detail && !name.toLowerCase().includes(detail.toLowerCase()) ? ` (${detail})` : ''}`
  return { value: name, label, source, lifecycle, compatibility }
}
const aiModelSourceSummary = (models) => {
  const counts = models.reduce((acc, model) => {
    const source = aiModelSourceLabel(model?.source)
    acc[source] = (acc[source] || 0) + 1
    return acc
  }, {})
  return Object.entries(counts)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([source, count]) => `${count} ${source}`)
    .join(', ')
}
const formatAiDurationNs = (value) => {
  const ns = Number(value)
  if (!Number.isFinite(ns) || ns <= 0) return ''
  const ms = ns / 1_000_000
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`
}
const aiUsageSummary = computed(() => {
  const data = aiUsage.value || {}
  const parts = []
  if (data.prompt_tokens != null) parts.push(`prompt ${data.prompt_tokens}`)
  if (data.completion_tokens != null) parts.push(`completion ${data.completion_tokens}`)
  if (data.total_tokens != null) parts.push(`total ${data.total_tokens}`)
  const duration = formatAiDurationNs(data.total_duration)
  if (duration) parts.push(duration)
  return parts.join(' · ')
})

watch(
  () => [aiSettings.provider, aiSettings.base_url, aiSettings.active_profile_id],
  () => {
    aiModelOptions.value = []
    aiModelsStatus.value = ''
    aiTestResult.value = null
  }
)
watch(
  () => aiSettings.provider,
  (provider, previousProvider) => {
    if (aiProfileHydrating.value) return
    applyAiProviderDefaults(aiSettings, provider, previousProvider)
    markAiProfileDirty({ newProvider: true })
  }
)

watch(
  () => [
    aiSettings.base_url,
    aiSettings.model,
    aiSettings.api_key,
    aiSettings.timeout_sec,
    aiSettings.temperature,
    aiProfileName.value,
  ],
  () => markAiProfileDirty(),
  { flush: 'post' }
)

const items = [
  { value: '', label: 'All Logs' },
  { value: 'INFO', label: 'Info' },
  { value: 'DEBUG', label: 'Debug' },
  { value: 'ERROR', label: 'Error' },
  { value: 'WARNING', label: 'Warning' }
]

const filterLogs = (logs) => {
  const safeLogs = Array.isArray(logs) ? logs : []
  const text = (filterText.value || '').toLowerCase()
  const levelFilter = (selectedFilter?.value || '').toLowerCase()
  const filtered = safeLogs.filter(log => {
    const lv = (log.level || '').toLowerCase()
    const msg = (log.message || '').toLowerCase()
    const matchesLevel = !levelFilter || lv.includes(levelFilter)
    const matchesText = !text || msg.includes(text)
    return matchesLevel && matchesText
  })
  const max = parseInt(maxLength.value, 10)
  return (!isNaN(max) && max > 0) ? filtered.slice(-max) : filtered
}

const filteredLogs = computed(() => filterLogs(serviceLogs.value))
const filteredDbrepairLogs = computed(() => filterLogs(dbrepairLogs.value))
const filteredTraefikAccessLogs = computed(() => filterLogs(traefikAccessLogs.value))

const formatLogTimestamp = (value) => formatTimestamp(value, uiStore.logTimestampFormat)

const dbrepairEnabled = computed(() => {
  const candidate = (() => { try { return normalizeToObject(Config.value) } catch { return null } })()
  return candidate?.dbrepair?.enabled === true
})

const dbrepairTabVisible = computed(() => dbrepairEnabled.value)
const traefikAccessTabVisible = computed(() => isTraefikService.value)

const normalizeName = (value) => String(value || '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '')

const normalizeUiServiceCookieValue = (value) => String(value || '')
  .toLowerCase()
  .replace(/\s+/g, '_')
  .replace(/\//g, '_')

const logServiceAllowlist = new Set([
  'traefik',
  'phalanxdb',
  'zurg',
  'dmbapiservice',
  'dumbapiservice',
  'dmbfrontend',
  'dumbfrontend',
  'altmount',
  'aiostreams'
])

const matchesName = (candidate, target) => {
  const a = normalizeName(candidate)
  const b = normalizeName(target)
  if (!a || !b) return false
  return a === b
}

const serviceHealthDisplayStatus = computed(() => normalizeServiceHealthStatus(
  serviceHealthStatus.value,
  serviceHealth.value,
))

const serviceStatusDotClass = computed(() => {
  if (serviceStatus.value === PROCESS_STATUS.RUNNING) {
    return serviceHealthDisplayStatus.value
      ? serviceHealthDotClass(serviceHealthDisplayStatus.value)
      : 'bg-green-400'
  }
  if (serviceStatus.value === PROCESS_STATUS.STOPPED) return 'bg-slate-500'
  return 'bg-blue-400'
})

const serviceStatusTitle = computed(() => {
  if (serviceStatus.value === PROCESS_STATUS.RUNNING && serviceHealthDisplayStatus.value) {
    return serviceHealthTitle(
      serviceHealthDisplayStatus.value,
      serviceHealthReason.value,
      serviceHealthDetails.value,
    )
  }
  return `Status: ${serviceStatus.value}`
})

const currentServiceName = computed(() => service.value?.process_name || process_name_param.value || '')
const currentServiceUpdateOperation = computed(() => serviceUpdateOperationFor(
  serviceUpdateOperations.value,
  currentServiceName.value,
))
const updateCheckLoading = computed(() => currentServiceUpdateOperation.value?.operation === 'checking')
const updateInstallLoading = computed(() => currentServiceUpdateOperation.value?.operation === 'installing')
const updateOperationBusy = computed(() => serviceUpdateOperationBusy(currentServiceUpdateOperation.value))
const updateOperationProgress = computed(() => currentServiceUpdateOperation.value?.progress || '')
const setServiceUpdateOperation = (processName, patch) => {
  serviceUpdateOperations.value = mergeServiceUpdateOperation(
    serviceUpdateOperations.value,
    processName,
    patch,
  )
}
const closeUpdatePanel = () => {
  if (
    updateOperationBusy.value
    && !window.confirm('The update operation will keep running in the background. Reopen Updates at any time to see its current progress. Close the progress panel?')
  ) return
  updatePanelOpen.value = false
}
const toggleUpdatePanel = () => {
  if (updatePanelOpen.value) closeUpdatePanel()
  else updatePanelOpen.value = true
}
const currentServiceConfigKey = computed(() => normalizeName(service.value?.config_key || ''))
const isDumbApiService = computed(() => (
  new Set(['dumb', 'dumbapiservice']).has(currentServiceConfigKey.value)
  || normalizeName(service.value?.process_name) === 'dumbapi'
))
const showRuntimeApiLogLevel = computed(() => (
  selectedTab.value === 0
  && isDumbApiService.value
  && runtimeApiLogLevelSupported.value
))
const runtimeApiLogLevelAction = computed(() => runtimeDebugAction(runtimeApiLogLevel.value))
const serviceResetAvailable = computed(() => (
  serviceResetSupported.value
  && !new Set(['dumb', 'dumbapiservice', 'dumbfrontend']).has(currentServiceConfigKey.value)
))
const mediaProtectionServiceKeys = computed(() => new Set(
  (backendCapabilities.value?.media_library_protection_service_keys || ['plex', 'jellyfin', 'emby'])
    .map((key) => normalizeName(key)),
))
const showMediaProtection = computed(() => (
  mediaProtectionSupported.value && mediaProtectionServiceKeys.value.has(currentServiceConfigKey.value)
))
const isMediaStormService = computed(() => currentServiceConfigKey.value === 'mediastorm')
const isAioStreamsService = computed(() => currentServiceConfigKey.value === 'aiostreams')
const isAutheliaService = computed(() => currentServiceConfigKey.value === 'authelia')
const isTpaService = computed(() => isTpaServiceKey(currentServiceConfigKey.value))
const isNzbDavService = computed(() => ['infinidysk', 'nzbdav'].includes(currentServiceConfigKey.value))
const isInfiniDyskV2 = computed(() => isNzbDavService.value && String(service.value?.config?.runtime_generation || '1') === '2')
const infinidyskV2EmbeddedUnavailable = computed(() => isInfiniDyskV2.value
  && !infinidyskV2EmbeddedSupported(infinidyskV2State.value.capabilities))
const infinidyskV2Capabilities = computed(() => infinidyskV2Support(infinidyskV2State.value.capabilities || backendCapabilities.value))
const isNzbDavRcloneService = computed(() => (
  isNzbDavRcloneConfig(currentServiceConfigKey.value, service.value?.config)
))
const infinidyskOptimizerAllowed = computed(() => infinidyskRcloneOptimizerAllowed(
  infinidyskV2State.value.capabilities || backendCapabilities.value,
  isNzbDavService.value
    ? { runtime_generation: String(service.value?.config?.runtime_generation || '1'), current: { mount_backend: service.value?.config?.mount_backend || 'rclone' } }
    : infinidyskV2State.value.major,
  isNzbDavService.value || infinidyskV2State.value.majorStatusConfirmed,
))
const showRcloneOptimizer = computed(() => rcloneOptimizerSupported.value && isNzbDavRcloneService.value && infinidyskOptimizerAllowed.value)
const postgresMigrationServiceKeys = computed(() => (
  resolvePostgresMigrationServiceKeys(backendCapabilities.value)
))
const isArrPostgresMigrationService = computed(() => postgresMigrationServiceKeys.value.has(currentServiceConfigKey.value))
const isInfiniDyskPostgresMigrationService = computed(() => currentServiceConfigKey.value === 'infinidysk')
const infinidyskPostgresMigrationGate = computed(() => (
  isInfiniDyskPostgresMigrationService.value
    ? resolveInfiniDyskPostgresMigrationGate(infinidyskMigrationState.value)
    : { allowed: true, state: 'not_applicable', reason: '' }
))
const postgresMigrationOrderingBlocked = computed(() => (
  isInfiniDyskPostgresMigrationService.value
  && !infinidyskPostgresMigrationGate.value.allowed
))
const hasActivePostgresMigration = computed(() =>
  isActivePostgresMigrationJob(activePostgresMigrationJob.value)
)
const postgresMigrationRecovery = computed(() => (
  resolveInfiniDyskPostgresRecovery(postgresMigrationAttentionJob.value)
))
const activePostgresMigrationPercent = computed(() =>
  Number(activePostgresMigrationJob.value?.progress?.percent || 0)
)
const activePostgresMigrationMessage = computed(() =>
  activePostgresMigrationJob.value?.progress?.message || 'Migration is running in the background.'
)
const databaseHealthFallbackServiceKeys = [
  'infinidysk', 'nzbdav', 'sonarr', 'radarr', 'lidarr', 'sportarr', 'prowlarr', 'whisparr', 'bazarr', 'plex',
]
const databaseHealthServiceKeys = computed(() => new Set(
  (backendCapabilities.value?.database_health_service_keys || databaseHealthFallbackServiceKeys)
    .map((key) => normalizeName(key)),
))
const showDatabaseHealth = computed(() => (
  databaseHealthMetricsSupported.value && databaseHealthServiceKeys.value.has(currentServiceConfigKey.value)
))
const showPlexStatus = computed(() => (
  plexStatusMetricSupported.value && currentServiceConfigKey.value === 'plex'
))
const isTraefikService = computed(() => matchesName(currentServiceName.value, 'Traefik'))
const isServiceRunning = computed(() => serviceStatus.value === PROCESS_STATUS.RUNNING)
const showServiceUiTab = computed(() => uiEmbedEnabled.value && uiServiceMatch.value && isServiceRunning.value)
const dependencyGraphInstanceScopedKeys = new Set(['rclone', 'zurg'])

const dependencyGraphCoreByKey = computed(() => {
  const map = new Map()
  for (const entry of Array.isArray(dependencyGraphCoreServices.value) ? dependencyGraphCoreServices.value : []) {
    const key = normalizeName(entry?.key || '')
    if (key) map.set(key, entry)
  }
  return map
})

const dependencyGraphReverseDependencies = computed(() => {
  const key = currentServiceConfigKey.value
  if (!key) return []
  return (Array.isArray(dependencyGraphCoreServices.value) ? dependencyGraphCoreServices.value : [])
    .filter((entry) => Array.isArray(entry?.dependencies) && entry.dependencies.some((dep) => normalizeName(dep) === key))
})

const dependencyGraphContext = computed(() => {
  if (dependencyGraphServer.value?.context) return dependencyGraphServer.value.context
  const key = currentServiceConfigKey.value
  if (!key) return null
  const core = dependencyGraphCoreByKey.value.get(key)
  if (core) return { mode: 'core', key, core }
  if (dependencyGraphReverseDependencies.value.length) {
    return { mode: 'dependency', key, dependents: dependencyGraphReverseDependencies.value }
  }
  return null
})

const dependencyGraphProcessGroups = computed(() => {
  const groups = new Map()
  for (const processEntry of Array.isArray(dependencyGraphProcesses.value) ? dependencyGraphProcesses.value : []) {
    const key = normalizeName(processEntry?.config_key || processEntry?.configKey || '')
    if (!key) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(processEntry)
  }
  return groups
})

const dependencyGraphProcessesByName = computed(() => {
  const map = new Map()
  for (const processEntry of Array.isArray(dependencyGraphProcesses.value) ? dependencyGraphProcesses.value : []) {
    const key = normalizeName(processEntry?.process_name || '')
    if (key) map.set(key, processEntry)
  }
  return map
})

const dependencyGraphCurrentProcessEntry = computed(() => {
  const processName = normalizeName(currentServiceName.value || '')
  if (!processName) return null
  return dependencyGraphProcessesByName.value.get(processName) || null
})

const dependencyGraphCoreRefsFromConfig = (config = {}) => {
  const refs = []
  const pushValue = (value) => {
    if (value == null) return
    if (typeof value === 'string') {
      value
        .split(',')
        .map((entry) => normalizeName(entry))
        .filter(Boolean)
        .forEach((entry) => refs.push(entry))
      return
    }
    if (Array.isArray(value)) {
      value.forEach((item) => pushValue(item))
    }
  }
  pushValue(config?.core_services)
  pushValue(config?.core_service)
  return Array.from(new Set(refs))
}

const dependencyGraphProcessPorts = (processEntry = null) => {
  const config = processEntry?.config || {}
  const keys = ['port', 'frontend_port', 'backend_port', 'web_port', 'ui_port', 'http_port', 'https_port', 'external_port']
  const ports = []
  for (const key of keys) {
    const value = Number(config?.[key])
    if (Number.isFinite(value) && value > 0) ports.push(value)
  }
  if (Array.isArray(config?.ports)) {
    for (const value of config.ports) {
      const parsed = Number(value)
      if (Number.isFinite(parsed) && parsed > 0) ports.push(parsed)
    }
  }
  return Array.from(new Set(ports))
}

const dependencyGraphPortToProcesses = computed(() => {
  const map = new Map()
  for (const processEntry of Array.isArray(dependencyGraphProcesses.value) ? dependencyGraphProcesses.value : []) {
    for (const port of dependencyGraphProcessPorts(processEntry)) {
      if (!map.has(port)) map.set(port, [])
      map.get(port).push(processEntry)
    }
  }
  return map
})

const dependencyGraphIsLocalHost = (host = '') => {
  const normalized = String(host || '').trim().toLowerCase()
  if (!normalized) return false
  return ['127.0.0.1', 'localhost', '0.0.0.0', '::1'].includes(normalized)
}

const dependencyGraphExtractRefsFromWaitEntries = (entries = []) => {
  const refs = []
  const addValue = (value) => {
    if (value == null) return
    if (typeof value === 'string') {
      value
        .split(',')
        .map((entry) => normalizeName(entry))
        .filter(Boolean)
        .forEach((entry) => refs.push(entry))
      return
    }
    if (Array.isArray(value)) {
      value.forEach((entry) => addValue(entry))
    }
  }
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || typeof entry !== 'object') continue
    addValue(entry.core_service)
    addValue(entry.core_services)
    addValue(entry.service)
    addValue(entry.process_name)
    const url = String(entry?.url || '').trim()
    if (!url) continue
    try {
      const parsed = new URL(url)
      if (!dependencyGraphIsLocalHost(parsed.hostname)) {
        addValue(parsed.hostname)
      }
      const pathMatch = parsed.pathname.match(/^\/ui\/([^/]+)/i)
      if (pathMatch?.[1]) addValue(decodeURIComponent(pathMatch[1]))
    } catch {}
  }
  return Array.from(new Set(refs))
}

const dependencyGraphExtractPortsFromWaitEntries = (entries = []) => {
  const ports = []
  for (const entry of Array.isArray(entries) ? entries : []) {
    const url = String(entry?.url || '').trim()
    if (!url) continue
    try {
      const parsed = new URL(url)
      if (!dependencyGraphIsLocalHost(parsed.hostname)) continue
      const port = Number(parsed.port || '')
      if (Number.isFinite(port) && port > 0) ports.push(port)
    } catch {}
  }
  return Array.from(new Set(ports))
}

const dependencyGraphProcessesForKey = (key = '') => {
  const normalized = normalizeName(key || '')
  if (!normalized) return []
  return dependencyGraphProcessGroups.value.get(normalized) || []
}

const dependencyGraphStateForEntries = (entries = []) => {
  if (!entries.length) return 'missing'
  const statuses = dependencyGraphStatusByProcess.value || {}
  const hasRunning = entries.some((entry) => normalizeName(statuses[entry.process_name]) === 'running')
  if (hasRunning) return 'running'
  const hasEnabled = entries.some((entry) => entry?.enabled !== false)
  if (hasEnabled) return 'stopped'
  return 'disabled'
}

const dependencyGraphNodeState = (key = '') => dependencyGraphStateForEntries(dependencyGraphProcessesForKey(key))

const dependencyGraphProcessState = (processName = '') => {
  const name = String(processName || '').trim()
  if (!name) return 'unknown'
  const statuses = dependencyGraphStatusByProcess.value || {}
  const status = normalizeName(statuses[name] || '')
  if (status === 'running') return 'running'
  const entry = dependencyGraphProcessesByName.value.get(normalizeName(name))
  if (entry?.enabled !== false) return 'stopped'
  return 'disabled'
}

const dependencyGraphStateClass = (state = '') => {
  const normalized = normalizeName(state || '')
  if (normalized === 'running') return 'border-emerald-600/40 bg-emerald-900/30 text-emerald-200'
  if (normalized === 'stopped') return 'border-amber-600/40 bg-amber-900/30 text-amber-200'
  if (normalized === 'disabled') return 'border-slate-600/40 bg-slate-900/30 text-slate-300'
  if (normalized === 'missing') return 'border-rose-600/40 bg-rose-900/30 text-rose-200'
  return 'border-slate-600/40 bg-slate-900/30 text-slate-300'
}

const dependencyGraphLabelForKey = (key = '') => {
  const normalized = normalizeName(key || '')
  if (!normalized) return 'Unknown'
  const coreEntry = dependencyGraphCoreByKey.value.get(normalized)
  if (coreEntry?.name) return coreEntry.name
  const processEntries = dependencyGraphProcessGroups.value.get(normalized) || []
  if (processEntries.length) return processEntries[0]?.name || processEntries[0]?.process_name || normalized
  return normalized
}

const SIGNAL_DISPLAY = {
  core_service_map:           { tag: 'Core',        color: 'amber', tip: 'Static core-service dependency used for startup ordering' },
  core_service_fields:        { tag: 'Config',      color: 'sky',   tip: 'Instance-level linkage from core_service/core_services config fields' },
  wait_for_url:               { tag: 'URL',         color: 'amber', tip: 'Startup blocks until a required HTTP endpoint responds' },
  wait_for_dir:               { tag: 'Directory',   color: 'amber', tip: 'Startup blocks until a required directory path exists' },
  wait_for_mounts:            { tag: 'Mount',       color: 'amber', tip: 'Startup blocks until a required mount path is available' },
  rclone_provider_zurg:       { tag: 'Provider',    color: 'amber', tip: 'rclone instance configured to use Zurg WebDAV' },
  rclone_provider_decypharr:  { tag: 'Provider',    color: 'amber', tip: 'rclone instance configured to use Decypharr' },
  rclone_provider_nzbdav:     { tag: 'Provider',    color: 'amber', tip: 'rclone instance configured to use InfiniDysk' },
  zilean_optional_integration:{ tag: 'Optional',    color: 'slate', tip: 'Optional Zilean integration, not startup-blocking' },
  non_core_dependency_map:    { tag: 'Startup',     color: 'amber', tip: 'Required for ordered startup of non-core services' },
  conditional_startup_map:    { tag: 'Startup',     color: 'amber', tip: 'Config-conditional startup dependency (active because upstream service is enabled)' },
  documented_integration:     { tag: 'Integration', color: 'slate', tip: 'Documented service integration, not startup-blocking' },
}
const signalDisplay = (signal) => SIGNAL_DISPLAY[signal] || { tag: signal, color: 'slate', tip: signal }
const signalTagClass = (color) => {
  if (color === 'amber') return 'border-amber-600/40 bg-amber-900/30 text-amber-200'
  if (color === 'sky') return 'border-sky-600/40 bg-sky-900/30 text-sky-200'
  return 'border-slate-600/40 bg-slate-900/30 text-slate-300'
}
const geekModeEnabled = computed(() => !!uiStore.sidebarPreferences?.geek_mode)

const dependencyGraphStarterForKey = (key = '') => {
  const entries = [...dependencyGraphProcessesForKey(key)]
  if (!entries.length) return null
  entries.sort((a, b) => Number(!!b?.enabled) - Number(!!a?.enabled))
  return entries[0]
}

const dependencyGraphCoreDependenciesForCurrentService = computed(() => {
  const context = dependencyGraphContext.value
  if (!context || context.mode !== 'core') return []
  const deps = (Array.isArray(context.core?.dependencies) ? context.core.dependencies : [])
    .map((dep) => normalizeName(dep || ''))
    .filter(Boolean)
  if (context.key === 'decypharr') {
    const branchName = normalizeName(service.value?.config?.branch || '')
    let mountType = normalizeName(service.value?.config?.mount_type || '')
    if (!mountType) mountType = branchName === 'beta' ? 'dfs' : 'rclone'
    if (['rclone', 'dfs', 'none'].includes(mountType)) {
      return deps.filter((dep) => dep !== 'rclone')
    }
  }
  return deps
})

const dependencyGraphDependencyEntriesForCore = (dependencyKey = '', coreKey = '') => {
  const depKey = normalizeName(dependencyKey || '')
  const core = normalizeName(coreKey || '')
  if (!depKey) return []
  const all = dependencyGraphProcessesForKey(depKey)
  if (!dependencyGraphInstanceScopedKeys.has(depKey)) return all
  if (!core) return all
  return all.filter((entry) => dependencyGraphCoreRefsFromConfig(entry?.config || {}).includes(core))
}

const dependencyGraphResolveRefsToEntries = (refs = [], sourceCoreRefs = []) => {
  const resolved = []
  const seen = new Set()
  const coreRefSet = new Set((Array.isArray(sourceCoreRefs) ? sourceCoreRefs : []).map((entry) => normalizeName(entry)).filter(Boolean))
  for (const ref of Array.isArray(refs) ? refs : []) {
    const normalized = normalizeName(ref || '')
    if (!normalized) continue
    const addEntry = (entry) => {
      if (!entry?.process_name) return
      const name = String(entry.process_name)
      if (seen.has(name)) return
      seen.add(name)
      resolved.push(entry)
    }
    if (dependencyGraphProcessesByName.value.has(normalized)) {
      addEntry(dependencyGraphProcessesByName.value.get(normalized))
      continue
    }
    const coreEntry = dependencyGraphCoreByKey.value.get(normalized)
    if (coreEntry) {
      const coreName = normalizeName(coreEntry?.name || '')
      let entries = dependencyGraphProcessesForKey(normalized)
      if (!entries.length && coreName) {
        const byProcessName = dependencyGraphProcessesByName.value.get(coreName)
        if (byProcessName) entries = [byProcessName]
      }
      entries.forEach(addEntry)
      if (entries.length) continue
    }
    if (dependencyGraphProcessGroups.value.has(normalized)) {
      let entries = dependencyGraphProcessesForKey(normalized)
      if (dependencyGraphInstanceScopedKeys.has(normalized) && coreRefSet.size) {
        entries = entries.filter((entry) => {
          const refs = dependencyGraphCoreRefsFromConfig(entry?.config || {})
          return refs.some((coreRef) => coreRefSet.has(coreRef))
        })
      }
      entries.forEach(addEntry)
    }
  }
  return resolved
}

const dependencyGraphLinkedRelationships = computed(() => {
  const source = dependencyGraphCurrentProcessEntry.value
  if (!source) return { outgoing: [], incoming: [] }

  const sourceConfig = source?.config || {}
  const sourceCoreRefs = Array.from(new Set([
    ...dependencyGraphCoreRefsFromConfig(sourceConfig),
    normalizeName(currentServiceConfigKey.value || ''),
  ].filter(Boolean)))
  const outgoingCandidates = [
    ...sourceCoreRefs,
    ...dependencyGraphExtractRefsFromWaitEntries(sourceConfig.wait_for_url),
    ...dependencyGraphExtractRefsFromWaitEntries(sourceConfig.wait_for_dir),
  ]
  const outgoingByRef = dependencyGraphResolveRefsToEntries(outgoingCandidates, sourceCoreRefs)
  const outgoingByPort = []
  for (const port of dependencyGraphExtractPortsFromWaitEntries(sourceConfig.wait_for_url)) {
    for (const entry of dependencyGraphPortToProcesses.value.get(port) || []) {
      if (!entry?.process_name || entry.process_name === source.process_name) continue
      outgoingByPort.push(entry)
    }
  }
  const outgoingMap = new Map()
  for (const entry of [...outgoingByRef, ...outgoingByPort]) {
    if (!entry?.process_name || entry.process_name === source.process_name) continue
    outgoingMap.set(entry.process_name, entry)
  }

  const incomingMap = new Map()
  for (const candidate of Array.isArray(dependencyGraphProcesses.value) ? dependencyGraphProcesses.value : []) {
    if (!candidate?.process_name || candidate.process_name === source.process_name) continue
    const candidateConfig = candidate?.config || {}
    const candidateCoreRefs = Array.from(new Set([
      ...dependencyGraphCoreRefsFromConfig(candidateConfig),
      normalizeName(candidate?.config_key || candidate?.configKey || ''),
    ].filter(Boolean)))
    const refs = [
      ...candidateCoreRefs,
      ...dependencyGraphExtractRefsFromWaitEntries(candidateConfig.wait_for_url),
      ...dependencyGraphExtractRefsFromWaitEntries(candidateConfig.wait_for_dir),
    ]
    const linked = dependencyGraphResolveRefsToEntries(refs, candidateCoreRefs)
    if (linked.some((entry) => entry?.process_name === source.process_name)) {
      incomingMap.set(candidate.process_name, candidate)
      continue
    }
    const ports = dependencyGraphExtractPortsFromWaitEntries(candidateConfig.wait_for_url)
    const sourcePorts = new Set(dependencyGraphProcessPorts(source))
    if (ports.some((port) => sourcePorts.has(port))) {
      incomingMap.set(candidate.process_name, candidate)
    }
  }

  return {
    outgoing: Array.from(outgoingMap.values()),
    incoming: Array.from(incomingMap.values()),
  }
})

const dependencyGraphStartupNodes = computed(() => {
  if (Array.isArray(dependencyGraphServer.value?.startup_order)) {
    return dependencyGraphServer.value.startup_order.map((entry) => ({
      key: normalizeName(entry?.key || ''),
      state: normalizeName(entry?.state || ''),
      label: String(entry?.label || ''),
    }))
  }
  const context = dependencyGraphContext.value
  if (!context) return []
  if (context.mode === 'core') {
    const deps = dependencyGraphCoreDependenciesForCurrentService.value.map((depKey) => ({
      key: depKey,
      state: dependencyGraphStateForEntries(dependencyGraphDependencyEntriesForCore(depKey, context.key)),
    }))
    return [...deps, { key: context.key, state: dependencyGraphNodeState(context.key) }]
  }
  const dependentKeys = dependencyGraphDependentRows.value.map((row) => row.key)
  return [
    { key: context.key, state: dependencyGraphNodeState(context.key) },
    ...dependentKeys.map((key) => ({ key, state: dependencyGraphNodeState(key) }))
  ]
})

const dependencyGraphDependencyRows = computed(() => {
  if (Array.isArray(dependencyGraphServer.value?.dependency_rows)) {
    return dependencyGraphServer.value.dependency_rows.map((row) => ({
      key: normalizeName(row?.key || ''),
      label: String(row?.label || row?.key || 'dependency'),
      state: normalizeName(row?.state || ''),
      starter: row?.starter_process_name ? { process_name: row.starter_process_name } : null,
      process_count: Number(row?.process_count || 0),
      scoped: !!row?.scoped,
      signals: Array.isArray(row?.signals) ? row.signals : [],
    }))
  }
  const context = dependencyGraphContext.value
  if (!context || context.mode !== 'core') return []
  return dependencyGraphCoreDependenciesForCurrentService.value.map((key) => {
    const entries = dependencyGraphDependencyEntriesForCore(key, context.key)
    const state = dependencyGraphStateForEntries(entries)
    const starter = entries.length
      ? [...entries].sort((a, b) => Number(!!b?.enabled) - Number(!!a?.enabled))[0]
      : null
    return {
      key,
      label: dependencyGraphLabelForKey(key),
      state,
      starter,
      process_count: entries.length,
      scoped: dependencyGraphInstanceScopedKeys.has(key),
    }
  })
})

const dependencyGraphDependentRows = computed(() => {
  if (Array.isArray(dependencyGraphServer.value?.dependent_rows)) {
    return dependencyGraphServer.value.dependent_rows.map((row) => ({
      key: normalizeName(row?.key || ''),
      label: String(row?.label || row?.key || 'core service'),
      state: normalizeName(row?.state || ''),
      missingDeps: Array.isArray(row?.missing_deps) ? row.missing_deps.map((dep) => normalizeName(dep || '')).filter(Boolean) : [],
      signals: Array.isArray(row?.signals) ? row.signals : [],
    }))
  }
  const context = dependencyGraphContext.value
  if (!context || context.mode !== 'dependency') return []
  let dependentKeys = []
  if (dependencyGraphInstanceScopedKeys.has(context.key)) {
    const serviceProcesses = dependencyGraphProcessesForKey(context.key)
    const attached = new Set()
    for (const processEntry of serviceProcesses) {
      dependencyGraphCoreRefsFromConfig(processEntry?.config || {}).forEach((entry) => attached.add(entry))
    }
    dependentKeys = Array.from(attached).filter(Boolean)
  } else {
    dependentKeys = context.dependents.map((entry) => normalizeName(entry?.key || '')).filter(Boolean)
  }
  return dependentKeys.map((coreKey) => {
    const coreEntry = dependencyGraphCoreByKey.value.get(coreKey)
    const dependencies = coreKey === currentServiceConfigKey.value
      ? dependencyGraphCoreDependenciesForCurrentService.value
      : (Array.isArray(coreEntry?.dependencies) ? coreEntry.dependencies.map((dep) => normalizeName(dep || '')).filter(Boolean) : [])
    const dependencyState = (depKey = '') => {
      if (dependencyGraphInstanceScopedKeys.has(depKey)) {
        return dependencyGraphStateForEntries(dependencyGraphDependencyEntriesForCore(depKey, coreKey))
      }
      return dependencyGraphNodeState(depKey)
    }
    const missingDeps = dependencies.filter((dep) => dependencyState(dep) !== 'running')
    return {
      key: coreKey,
      label: String(coreEntry?.name || coreKey || 'core service'),
      state: dependencyGraphNodeState(coreKey),
      missingDeps,
    }
  })
})

const dependencyGraphOutgoingRows = computed(() =>
  (Array.isArray(dependencyGraphServer.value?.linked_outgoing_rows)
    ? dependencyGraphServer.value.linked_outgoing_rows
    : dependencyGraphLinkedRelationships.value.outgoing).map((entry) => {
    const processName = String(entry?.process_name || '')
    const key = normalizeName(entry?.key || entry?.config_key || entry?.configKey || '')
    return {
      process_name: processName,
      key,
      label: entry?.label || entry?.name || processName || key,
      state: dependencyGraphProcessState(processName),
      signals: Array.isArray(entry?.signals) ? entry.signals : [],
      classification: String(entry?.classification || ''),
    }
  })
)

const dependencyGraphIncomingRows = computed(() =>
  (Array.isArray(dependencyGraphServer.value?.linked_incoming_rows)
    ? dependencyGraphServer.value.linked_incoming_rows
    : dependencyGraphLinkedRelationships.value.incoming).map((entry) => {
    const processName = String(entry?.process_name || '')
    const key = normalizeName(entry?.key || entry?.config_key || entry?.configKey || '')
    return {
      process_name: processName,
      key,
      label: entry?.label || entry?.name || processName || key,
      state: dependencyGraphProcessState(processName),
      signals: Array.isArray(entry?.signals) ? entry.signals : [],
      classification: String(entry?.classification || ''),
    }
  })
)
const dependencyGraphTruthTable = computed(() => {
  const table = dependencyGraphServer.value?.dependency_truth_table
  return Array.isArray(table) ? table : []
})
const dependencyGraphFlowNodes = computed(() => {
  const nodes = dependencyGraphServer.value?.nodes
  return Array.isArray(nodes) ? nodes : []
})
const dependencyGraphFlowEdges = computed(() => {
  const edges = dependencyGraphServer.value?.edges
  return Array.isArray(edges) ? edges : []
})
const dependencyGraphParallelGroups = computed(() => {
  const groups = dependencyGraphServer.value?.parallel_groups
  return Array.isArray(groups) ? groups : []
})
const dependencyGraphMermaidText = computed(() => {
  const nodes = dependencyGraphFlowNodes.value
  const edges = dependencyGraphFlowEdges.value
  if (!nodes.length || !edges.length) return 'graph LR\n  %% No flow edges in current scope'
  const nodeIdByProcess = new Map()
  nodes.forEach((node, idx) => {
    const nodeId = sanitizeMermaidIdentifier(node?.key || node?.label || node?.process_name)
    nodeIdByProcess.set(String(node?.process_name || ''), `${nodeId}_${idx}`)
  })
  const lines = ['graph LR']
  lines.push('  classDef running fill:#052e2b,stroke:#10b981,stroke-width:1px,color:#d1fae5')
  lines.push('  classDef stopped fill:#3f1d0f,stroke:#f59e0b,stroke-width:1px,color:#fde68a')
  lines.push('  classDef disabled fill:#1e293b,stroke:#64748b,stroke-width:1px,color:#cbd5e1')
  lines.push('  classDef unknown fill:#111827,stroke:#475569,stroke-width:1px,color:#cbd5e1')
  nodes.forEach((node) => {
    const processName = String(node?.process_name || '')
    const nodeId = nodeIdByProcess.get(processName)
    if (!nodeId) return
    const label = sanitizeMermaidLabel(node?.label || processName, 'service')
    lines.push(`  ${nodeId}["${label}"]`)
    const state = normalizeName(node?.state || 'unknown')
    const className = ['running', 'stopped', 'disabled'].includes(state) ? state : 'unknown'
    lines.push(`  class ${nodeId} ${className}`)
  })
  dependencyGraphParallelGroups.value.forEach((group, idx) => {
    const groupId = `${sanitizeMermaidIdentifier(group?.id || `group_${idx}`, 'group')}_${idx}`
    const label = sanitizeMermaidLabel(group?.label || group?.id, `Group ${idx + 1}`)
    const members = Array.isArray(group?.members) ? group.members : []
    const memberNodeIds = members.map((name) => nodeIdByProcess.get(String(name || ''))).filter(Boolean)
    if (!memberNodeIds.length) return
    lines.push(`  subgraph ${groupId}["${label}"]`)
    memberNodeIds.forEach((nodeId) => lines.push(`    ${nodeId}`))
    lines.push('  end')
  })
  edges.forEach((edge, idx) => {
    const source = nodeIdByProcess.get(String(edge?.source || ''))
    const target = nodeIdByProcess.get(String(edge?.target || ''))
    if (!source || !target) return
    const signals = Array.isArray(edge?.signals) ? edge.signals.join(', ') : ''
    const label = sanitizeMermaidLabel(signals || edge?.strength)
    lines.push(`  ${source} -->|${label}| ${target}`)
    const strength = normalizeName(edge?.strength || '')
    if (strength === 'hard_runtime') {
      lines.push(`  linkStyle ${idx} stroke:#f59e0b,stroke-width:2.4px`)
    } else if (strength === 'hard_configured') {
      lines.push(`  linkStyle ${idx} stroke:#38bdf8,stroke-width:2px`)
    } else {
      lines.push(`  linkStyle ${idx} stroke:#94a3b8,stroke-width:1.6px,stroke-dasharray:4 3`)
    }
  })
  return lines.join('\n')
})
const isApiService = computed(() => {
  const key = normalizeName(service.value?.config_key || '')
  return key === 'dumbapiservice' || key === 'dmbapiservice'
})
const serviceDocsUrl = computed(() => {
  const key = normalizeName(service.value?.config_key || '')
  if (key && serviceDocsUrlByKey[key]) return serviceDocsUrlByKey[key]
  const processName = normalizeName(service.value?.process_name || process_name_param.value || '')
  if (processName === 'dumbapi' || processName === 'dmbapi' || processName.includes('dumbapi')) {
    return 'https://dumbarr.com/services/dumb/api/'
  }
  if (processName.includes('frontend') || processName.includes('dmbdb')) {
    return 'https://dumbarr.com/services/dumb/dumb-frontend/'
  }
  return 'https://dumbarr.com/services/'
})
const serviceSponsorshipUrl = computed(() => {
  const value = String(service.value?.sponsorship_url || '').trim()
  return /^https?:\/\//i.test(value) ? value : ''
})
const showServiceControls = computed(() => !isApiService.value)
const isSeerrService = computed(() => {
  const key = normalizeName(service.value?.config_key || '')
  return key === 'seerr'
})
const isSymlinkService = computed(() => {
  const key = normalizeName(service.value?.config_key || '')
  return SYMLINK_SERVICE_KEYS.has(key) || isCliDebridIdentity(key)
})
const showSymlinkRepairToggle = computed(() => symlinkRepairSupported.value && isSymlinkService.value)
const showSymlinkManifestTools = computed(() =>
  showSymlinkRepairToggle.value && (symlinkManifestBackupSupported.value || symlinkManifestRestoreSupported.value)
)
const showSymlinkBackupScheduleSettings = computed(() =>
  showSymlinkRepairToggle.value && symlinkBackupScheduleSupported.value
)
const showSymlinkBackupManifestList = computed(() =>
  showSymlinkBackupScheduleSettings.value && symlinkBackupManifestListSupported.value
)
const currentSymlinkRootDefaults = computed(() => {
  const key = normalizeName(service.value?.config_key || '')
  if (key === 'decypharr') return ['/mnt/debrid/decypharr_symlinks']
  if (key === 'infinidysk') return ['/mnt/debrid/infinidysk-symlinks']
  if (key === 'nzbdav') return ['/mnt/debrid/nzbdav-symlinks']
  if (key === 'clidebrid' || isCliDebridIdentity(key)) return ['/mnt/debrid/clid_symlinks']
  if (key === 'rivenbackend') {
    const configured = String(service.value?.config?.symlink_library_path || '').trim()
    return configured ? [configured] : ['/mnt/debrid/riven_symlinks']
  }
  return []
})
const effectiveSymlinkPanelSection = computed(() => {
  if (symlinkPanelSection.value === 'snapshot' && !showSymlinkManifestTools.value) return 'repair'
  if (symlinkPanelSection.value === 'schedule' && !showSymlinkBackupScheduleSettings.value) return 'repair'
  return symlinkPanelSection.value
})
const symlinkRepairIsRootMigrationMode = computed(() =>
  [
    PLAYBOOK_CUSTOM_ROOT_MIGRATION,
    PLAYBOOK_MOVE_INDIVIDUAL_TO_COMBINED,
    PLAYBOOK_COPY_CLID_TO_DECYPHARR,
    PLAYBOOK_MOVE_CLID_TO_DECYPHARR,
  ].includes(String(symlinkRepairPlaybook.value || ''))
)
const symlinkRepairIsPrefixMode = computed(() =>
  [
    PLAYBOOK_CUSTOM_PREFIX,
    PLAYBOOK_RETARGET_CLID_MOUNT_TO_DECYPHARR,
  ].includes(String(symlinkRepairPlaybook.value || ''))
)
const symlinkRepairIsPresetMode = computed(() =>
  String(symlinkRepairPlaybook.value || '') === PLAYBOOK_DECYPHARR_PRESET
)
const symlinkSnapshotRootOptions = computed(() => {
  const defaults = currentSymlinkRootDefaults.value
  const commonRoots = Array.isArray(symlinkRootPathOptions) ? symlinkRootPathOptions : []
  const uniqueRoots = [...new Set([...defaults, ...commonRoots].filter(Boolean))]
  const options = [
    {
      value: SNAPSHOT_ROOT_CURRENT,
      label: defaults.length
        ? `Current service root (${defaults[0]})`
        : 'Current service root (none configured)'
    },
    { value: SNAPSHOT_ROOT_ALL_DEFAULTS, label: 'All default roots' },
  ]
  for (const path of uniqueRoots) {
    options.push({ value: path, label: path })
  }
  options.push({ value: SNAPSHOT_ROOT_CUSTOM, label: 'Custom roots' })
  return options
})
const symlinkManifestPathOptions = computed(() => {
  const options = []
  const seen = new Set()
  const currentPath = String(symlinkManifestPath.value || '').trim()
  if (currentPath) {
    options.push({ value: currentPath, label: currentPath })
    seen.add(currentPath)
  }
  for (const entry of symlinkManifestFiles.value) {
    const path = String(entry?.path || '').trim()
    if (!path || seen.has(path)) continue
    options.push({ value: path, label: path })
    seen.add(path)
  }
  return options
})

const currentServiceSnapshotSlug = computed(() => {
  const key = normalizeName(service.value?.config_key || '')
  if (key === 'decypharr') return 'decypharr'
  if (key === 'infinidysk') return 'infinidysk'
  if (key === 'nzbdav') return 'nzbdav'
  if (key === 'clidebrid') return 'clid'
  if (key === 'rivenbackend') return 'riven'
  return 'latest'
})

const updateCurrentVersion = computed(() => updateStatus.value?.current_version || service.value?.version || 'Unknown')
const updateAvailableVersion = computed(() => updateStatus.value?.available_version || null)
const updateLastCheckedDisplay = computed(() => {
  const ts = updateStatus.value?.checked_at
  return ts ? formatTimestamp(ts * 1000, uiStore.logTimestampFormat) : 'Not checked yet'
})
const updateNextCheckDisplay = computed(() => {
  const ts = updateStatus.value?.next_check_at
  return ts ? formatTimestamp(ts * 1000, uiStore.logTimestampFormat) : 'Not scheduled'
})
const updateStatusLabel = computed(() => updateStatus.value?.status || 'unknown')
const updateTimingSupported = computed(() => backendCapabilities.value?.update_timing_metrics === true)
const updateTimingDisplay = computed(() => formatUpdateTiming(updateStatus.value))
const infinidyskInstallInfo = computed(() => {
  const key = normalizeName(service.value?.config_key || '')
  if (!['nzbdav', 'infinidysk'].includes(key)) return null
  const info = service.value?.install_info
  return info && typeof info === 'object' ? info : null
})
const infinidyskInstallMethodLabel = computed(() => {
  if (infinidyskInstallInfo.value?.method === 'prebuilt') return 'Verified prebuilt archive'
  if (infinidyskInstallInfo.value?.method === 'source') return 'Source build'
  return ''
})
watch(currentServiceUpdateOperation, (operation) => {
  if (!operation) return
  if (operation.update_status && typeof operation.update_status === 'object') {
    updateStatus.value = operation.update_status
  }
  updateError.value = operation.error || ''
}, { immediate: true })
const configuredSourceInstallSupported = computed(() => backendCapabilities.value?.configured_source_install === true)
const configuredSavedTarget = computed(() => resolveConfiguredSourceTarget(
  service.value?.config,
  service.value?.config_key,
))
const configuredTargetKind = computed(() => (
  configuredSavedTarget.value?.kind
  || updateStatus.value?.configured_target_kind
  || null
))
const configuredTargetDisplay = computed(() => (
  configuredSavedTarget.value?.label
  || updateAvailableVersion.value
  || 'the configured source target'
))
const configuredTargetNeedsInstall = computed(() => (
  configuredSourceInstallSupported.value
  && !!configuredSavedTarget.value
  && !configuredSourceTargetInstalled(
    configuredSavedTarget.value,
    updateStatus.value,
    updateCurrentVersion.value,
  )
))
const configuredTargetActionLabel = computed(() => (
  configuredTargetKind.value
    ? `Install configured ${configuredTargetKind.value}`
    : 'Install configured target'
))
const configuredTargetTooltip = computed(() => {
  const targetKind = configuredTargetKind.value || 'source'
  const targetVersion = configuredTargetDisplay.value
  return `Install ${targetVersion} from the saved ${targetKind} selection and restart this service. The saved configuration remains active.`
})
const overrideLatestTooltip = computed(() => isInfiniDyskV2.value
  ? 'Temporarily ignore the saved version selection and install the latest official 2.x release (including beta releases). The saved configuration is restored afterward.'
  : 'Temporarily ignore the saved release, branch, commit, or version selection and install the latest stable release. The saved configuration is restored afterward.')

const seerrSyncStatusLabel = computed(() => seerrSyncStatus.value?.status || 'unknown')
const seerrSyncLastPoll = computed(() => {
  const value = seerrSyncStatus.value?.last_poll
  if (!value) return 'Not available'
  const ts = Date.parse(value)
  if (Number.isNaN(ts)) return value
  return formatTimestamp(ts, uiStore.logTimestampFormat)
})
const seerrSyncNextPoll = computed(() => {
  const value = seerrSyncStatus.value?.next_poll
  if (!value) return 'Not available'
  const ts = Date.parse(value)
  if (Number.isNaN(ts)) return value
  return formatTimestamp(ts, uiStore.logTimestampFormat)
})
const seerrSyncPollIntervalDisplay = computed(() => {
  const value = seerrSyncStatus.value?.poll_interval_seconds
  return value != null ? `${value}s` : 'Unknown'
})

const seerrSyncWarnings = computed(() => {
  if (!isSeerrService.value) return []
  const warnings = []
  const internalPrimaryCount = seerrInstances.value.filter((inst) => inst.sync_role === 'primary').length
  const internalSubCount = seerrInstances.value.filter((inst) => inst.sync_role === 'subordinate').length
  const externalPrimary = seerrSyncDraft.external_primary || {}
  const externalPrimaryEnabled = !!externalPrimary.enabled
  const externalSubordinates = Array.isArray(seerrSyncDraft.external_subordinates) ? seerrSyncDraft.external_subordinates : []
  const externalSubCount = externalSubordinates.filter((entry) => entry?.url && entry?.api_key).length

  if (internalPrimaryCount > 1) {
    warnings.push('Only one internal Seerr instance can be primary.')
  }
  if (externalPrimaryEnabled && internalPrimaryCount > 0) {
    warnings.push('External primary is enabled; no internal instance can be primary.')
  }
  if (!externalPrimaryEnabled && internalPrimaryCount === 0) {
    warnings.push('No primary defined. Choose one internal primary or enable an external primary.')
  }
  if (externalPrimaryEnabled && (!externalPrimary.url || !externalPrimary.api_key)) {
    warnings.push('External primary requires both URL and API key.')
  }
  if (internalSubCount + externalSubCount === 0) {
    warnings.push('At least one subordinate is required (internal or external).')
  }
  if (externalSubordinates.some((entry) => !entry?.url || !entry?.api_key)) {
    warnings.push('All external subordinates require both URL and API key.')
  }
  return warnings
})

const uiServiceMatch = computed(() => {
  if (!uiEmbedEnabled.value) return null
  const services = Array.isArray(uiEmbedServices.value) ? uiEmbedServices.value : []
  const target = currentServiceName.value
  if (!target) return null
  return services.find((entry) =>
    matchesName(entry?.process_name, target) || matchesName(entry?.name, target)
  )
})

const uiPathOptions = computed(() => {
  const match = uiServiceMatch.value
  if (!match?.name) return []
  if (match.name === 'zilean') {
    return [
      { label: 'Dashboard', value: '/' },
      { label: 'Scalar Docs', value: '/scalar/v2' },
    ]
  }
  return []
})

const uiEmbedSrc = computed(() => {
  const match = uiServiceMatch.value
  const defaultSrc = serviceUiDefaultEmbedSrc(match)
  if (!defaultSrc) return null
  // Kavita derives API and SignalR hub URLs from the document <base>.
  // Keep the embedded document under its configured /kavita/ prefix.
  if (normalizeName(match.name) === 'kavita') {
    return `/ui/${encodeURIComponent(normalizeUiServiceCookieValue(match.name))}/kavita/`
  }
  if (uiPathOptions.value.length) {
    const selection = uiPathSelection.value || '/'
    if (selection !== '/') return `/ui/${encodeURIComponent(match.name)}${selection}`
  }
  return defaultSrc
})

const isLocalAccessHost = computed(() => {
  if (!import.meta.client) return false
  return isLocalServiceUiHost(window.location.hostname)
})

const uiDirectUrl = computed(() => {
  if (!import.meta.client) return null
  return serviceUiDirectUrl({
    match: uiServiceMatch.value,
    service: service.value,
    location: window.location,
    embedSrc: uiEmbedSrc.value,
    nativeV2: isInfiniDyskV2.value,
  })
})

const safePublicHttpsUrl = (value) => {
  try {
    const parsed = new URL(String(value || ''))
    if (parsed.protocol !== 'https:' || !parsed.hostname) return ''
    if (parsed.username || parsed.password) return ''
    return parsed.origin
  } catch {
    return ''
  }
}

const identityPublicUrl = computed(() => {
  if (isAutheliaService.value) {
    return safePublicHttpsUrl(service.value?.config?.public_url)
      || safePublicHttpsUrl(identityPublicUrls.authelia)
  }
  if (isTpaService.value) return safePublicHttpsUrl(identityPublicUrls.tpa)
  return ''
})

const aioStreamsPublicUrl = computed(() => {
  const candidate = String(service.value?.config?.base_url || '').trim()
  if (!isAioStreamsService.value || !isValidAioStreamsBaseUrl(candidate)) return ''
  try {
    return new URL(candidate).href
  } catch {
    return ''
  }
})

const currentServiceTpaRoute = computed(() => selectTpaPublicRoute(
  tpaPublicRoutes.value,
  {
    names: [
      currentServiceName.value,
      currentServiceConfigKey.value,
      uiServiceMatch.value?.name,
      uiServiceMatch.value?.process_name,
    ],
    ports: [
      service.value?.config?.port,
      service.value?.port,
      service.value?.ui_port,
      service.value?.web_port,
      uiServiceMatch.value?.port,
      uiServiceMatch.value?.ui_port,
      uiServiceMatch.value?.web_port,
    ],
  },
))

const tpaPublicServiceUrl = computed(() => (
  safePublicHttpsUrl(currentServiceTpaRoute.value?.publicUrl)
))

const servicePublicPortalUrl = computed(() => (
  aioStreamsPublicUrl.value || identityPublicUrl.value || tpaPublicServiceUrl.value
))

const localUiDirectUrl = computed(() => (
  isLocalAccessHost.value ? uiDirectUrl.value : ''
))

const uiOpenLabel = computed(() => {
  if (aioStreamsPublicUrl.value) return 'Open AIOStreams URL'
  if (isAutheliaService.value) return 'Open Authelia Portal'
  if (isTpaService.value && identityPublicUrl.value) return 'Open TPA for SSO'
  if (tpaPublicServiceUrl.value) return 'Open Public URL'
  return 'Open in New Tab'
})

const uiTabDescription = computed(() => {
  if (isAutheliaService.value) {
    return 'Authelia sign-in opens securely at its public HTTPS portal.'
  }
  if (isTpaService.value) {
    return 'Embedded TPA supports local recovery access; use its public HTTPS URL for SSO.'
  }
  if (isAioStreamsService.value) {
    return 'Embedded AIOStreams is for local administration; Stremio manifests and OAuth use its configured public BASE_URL.'
  }
  return 'Embedded UI routes are served from the DUMB proxy.'
})

watch(
  () => uiServiceMatch.value?.name,
  () => {
    uiPathSelection.value = '/'
  }
)

watch(
  () => uiServiceMatch.value?.name,
  (name) => {
    if (!import.meta.client || !name) return
    const normalized = normalizeUiServiceCookieValue(name)
    if (!normalized) return
    document.cookie = `dumb_ui_service=${normalized}; path=/; SameSite=Lax`
  },
  { immediate: true }
)

const autoRestartAllowedForService = computed(() => {
  if (autoRestartGlobalEnabled.value !== true) return false
  const name = currentServiceName.value
  if (!name) return false
  const services = Array.isArray(autoRestartAllowlist.value) ? autoRestartAllowlist.value : []
  return services.some((entry) => entry?.process_name === name)
})

const pickRestartStat = (stats, keys) => {
  if (!stats || typeof stats !== 'object') return null
  for (const key of keys) {
    if (stats[key] != null) return stats[key]
  }
  return null
}

const toNumber = (value) => {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim().length) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

const formatRestartTime = (value) => {
  if (value == null) return null
  if (typeof value === 'string' && !value.trim()) return null
  const numeric = typeof value === 'number' || typeof value === 'string' ? Number(value) : null
  if (Number.isFinite(numeric)) {
    const ts = numeric < 1e12 ? numeric * 1000 : numeric
    return new Date(ts).toLocaleString()
  }
  const parsed = new Date(value)
  if (!Number.isNaN(parsed.getTime())) return parsed.toLocaleString()
  return null
}

const normalizeAjvPath = (rawPath = '') => {
  const path = String(rawPath || '').trim()
  if (!path) return '(root)'
  return path
    .replace(/^\//, '')
    .replace(/\//g, '.')
    .replace(/\.\[/g, '[') || '(root)'
}

const formatValidationErrorDetail = (error = {}) => {
  const keyword = String(error?.keyword || '').trim()
  const path = normalizeAjvPath(error?.instancePath || error?.dataPath || '')
  const params = error?.params || {}
  if (keyword === 'required') {
    return `Missing required field "${params?.missingProperty || 'unknown'}" at ${path}.`
  }
  if (keyword === 'additionalProperties') {
    return `Unknown field "${params?.additionalProperty || 'unknown'}" at ${path}.`
  }
  if (keyword === 'type') {
    return `Expected ${params?.type || 'the correct type'} at ${path}.`
  }
  if (keyword === 'enum') {
    return `Value at ${path} must match one of the allowed options.`
  }
  if (keyword === 'minimum') {
    return `Value at ${path} must be >= ${params?.limit}.`
  }
  if (keyword === 'maximum') {
    return `Value at ${path} must be <= ${params?.limit}.`
  }
  if (keyword === 'minLength') {
    return `Value at ${path} is too short (min ${params?.limit}).`
  }
  if (keyword === 'maxLength') {
    return `Value at ${path} is too long (max ${params?.limit}).`
  }
  if (keyword === 'pattern') {
    return `Value at ${path} does not match required pattern.`
  }
  if (keyword === 'format') {
    return `Value at ${path} is not a valid ${params?.format || 'format'}.`
  }
  return `${path}: ${error?.message || 'Invalid value.'}`
}

const validationErrorDetails = computed(() =>
  (Array.isArray(validationErrors.value) ? validationErrors.value : []).map((error) => ({
    summary: formatValidationErrorDetail(error),
    rawPath: normalizeAjvPath(error?.instancePath || error?.dataPath || ''),
    rawMessage: String(error?.message || 'Invalid value.'),
    keyword: String(error?.keyword || ''),
  }))
)

const toComparableConfigValue = (value) => {
  if (Array.isArray(value)) return value.map((entry) => toComparableConfigValue(entry))
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort((a, b) => a.localeCompare(b))
    const next = {}
    for (const key of keys) next[key] = toComparableConfigValue(value[key])
    return next
  }
  return value
}

const stableConfigSerialize = (value) => {
  try {
    return JSON.stringify(toComparableConfigValue(value))
  } catch {
    return String(value)
  }
}

const collectConfigLeaves = (value, path = '', depth = 0, output = []) => {
  const isArray = Array.isArray(value)
  const isObject = value && typeof value === 'object' && !isArray
  if (!isArray && !isObject) {
    output.push({ path: path || '(root)', value })
    return output
  }
  if (depth >= 3) {
    output.push({ path: path || '(root)', value })
    return output
  }
  if (isArray) {
    if (!value.length) {
      output.push({ path: path || '(root)', value: [] })
      return output
    }
    value.forEach((entry, idx) => collectConfigLeaves(entry, `${path}[${idx}]`, depth + 1, output))
    return output
  }
  const keys = Object.keys(value).sort((a, b) => a.localeCompare(b))
  if (!keys.length) {
    output.push({ path: path || '(root)', value: {} })
    return output
  }
  keys.forEach((key) => {
    const nextPath = path ? `${path}.${key}` : key
    collectConfigLeaves(value[key], nextPath, depth + 1, output)
  })
  return output
}

const processConfigCurrentDraft = computed(() => {
  try {
    const parsed = normalizeToObject(Config.value)
    return parsed && typeof parsed === 'object' ? clonePayload(parsed) : null
  } catch {
    return null
  }
})

const whisparrProfilesAvailable = computed(() => (
  currentServiceConfigKey.value === 'whisparr'
  && whisparrProfilesSupported(service.value?.config)
))

const setWhisparrVersion = (version) => {
  try {
    const draft = selectWhisparrVersion(normalizeToObject(Config.value), service.value?.config, version)
    onProcessChange({ json: draft })
  } catch (error) {
    toast.error({ title: 'Unable to select Whisparr version', message: error.message })
  }
}

const configRiskMatchers = [
  { pattern: /(^|\.)(whisparr_version|whisparr_profiles)($|\.|\[)/i, reason: 'Whisparr version or saved library changed.' },
  { pattern: /(^|\.)(enabled|disable|disabled)$/i, reason: 'Enable/disable behavior changed.' },
  { pattern: /(^|\.)(command|entrypoint|args?)($|\.|\[)/i, reason: 'Startup command changed.' },
  { pattern: /(^|\.)(env|environment)($|\.|\[)/i, reason: 'Environment variable changed.' },
  { pattern: /(^|\.)(mount|path|root|directory|folder|symlink)($|\.|\[)/i, reason: 'Filesystem path or root changed.' },
  { pattern: /(^|\.)(port|host|url|domain|proxy|websocket|ws)($|\.|\[)/i, reason: 'Network routing/binding changed.' },
  { pattern: /(^|\.)(commit_sha|release_version|branch)($|\.|\[)/i, reason: 'Installed source revision changed.' },
  { pattern: /(^|\.)(auto_restart|restart|auto_update|update)($|\.|\[)/i, reason: 'Update/restart behavior changed.' },
  { pattern: /(^|\.)(secret|token|password|api[_-]?key|credential)($|\.|\[)/i, reason: 'Sensitive credential field changed.' },
]

const riskReasonForPath = (path = '') => {
  for (const matcher of configRiskMatchers) {
    if (matcher.pattern.test(path)) return matcher.reason
  }
  return ''
}

const formatConfigPreviewValue = (value) => {
  const text = stableConfigSerialize(value)
  if (text.length <= 120) return text
  return `${text.slice(0, 117)}...`
}

const processConfigDiffEntries = computed(() => {
  const baseline = processConfigBaseline.value
  const current = processConfigCurrentDraft.value
  if (!baseline || !current) return []

  const baselineLeaves = collectConfigLeaves(baseline)
  const currentLeaves = collectConfigLeaves(current)
  const baselineMap = new Map(baselineLeaves.map((row) => [row.path, row.value]))
  const currentMap = new Map(currentLeaves.map((row) => [row.path, row.value]))
  const paths = Array.from(new Set([...baselineMap.keys(), ...currentMap.keys()])).sort((a, b) => a.localeCompare(b))

  return paths.flatMap((path) => {
    const hasBefore = baselineMap.has(path)
    const hasAfter = currentMap.has(path)
    if (!hasBefore && hasAfter) {
      const afterValue = currentMap.get(path)
      const riskReason = riskReasonForPath(path)
      return [{
        path,
        change: 'added',
        before: null,
        after: afterValue,
        beforeText: 'unset',
        afterText: formatConfigPreviewValue(afterValue),
        riskReason,
      }]
    }
    if (hasBefore && !hasAfter) {
      const beforeValue = baselineMap.get(path)
      const riskReason = riskReasonForPath(path)
      return [{
        path,
        change: 'removed',
        before: beforeValue,
        after: null,
        beforeText: formatConfigPreviewValue(beforeValue),
        afterText: 'unset',
        riskReason,
      }]
    }
    const beforeValue = baselineMap.get(path)
    const afterValue = currentMap.get(path)
    if (stableConfigSerialize(beforeValue) === stableConfigSerialize(afterValue)) return []
    const riskReason = riskReasonForPath(path)
    return [{
      path,
      change: 'changed',
      before: beforeValue,
      after: afterValue,
      beforeText: formatConfigPreviewValue(beforeValue),
      afterText: formatConfigPreviewValue(afterValue),
      riskReason,
    }]
  })
})

const processConfigDiffCounts = computed(() => {
  const rows = processConfigDiffEntries.value
  return {
    total: rows.length,
    added: rows.filter((entry) => entry.change === 'added').length,
    removed: rows.filter((entry) => entry.change === 'removed').length,
    changed: rows.filter((entry) => entry.change === 'changed').length,
    risky: rows.filter((entry) => !!entry.riskReason).length,
  }
})

const processConfigDiffPreview = computed(() =>
  processConfigDiffEntries.value.slice(0, PROCESS_CONFIG_DIFF_PREVIEW_LIMIT)
)

const processConfigNeedsRiskAck = computed(() =>
  selectedTab.value === 0 && processConfigDiffEntries.value.some((entry) => !!entry.riskReason)
)

const processConfigRiskSignature = computed(() =>
  processConfigDiffEntries.value
    .filter((entry) => !!entry.riskReason)
    .map((entry) => `${entry.change}:${entry.path}:${entry.beforeText}:${entry.afterText}`)
    .join('|')
)

const processConfigSaveBlocked = computed(() =>
  selectedTab.value === 0
  && (
    validationErrors.value.length > 0
    || (processConfigNeedsRiskAck.value && !processConfigRiskAck.value)
  )
)

const restartStats = computed(() => {
  const info = restartInfo.value
  if (!info || typeof info !== 'object') return null
  return info.stats || info.restart_stats || info.counters || null
})

const restartEnabled = computed(() => {
  if (!restartInfo.value || typeof restartInfo.value !== 'object') return null
  return typeof restartInfo.value.enabled === 'boolean' ? restartInfo.value.enabled : null
})
const restartEnabledDisplay = computed(() => {
  return autoRestartAllowedForService.value
})

const restartTotal = computed(() => {
  const value = pickRestartStat(restartStats.value, [
    'total_restarts',
    'total',
    'count',
    'restarts',
    'restart_attempts',
    'restart_successes',
  ])
  const number = toNumber(value)
  return Number.isFinite(number) ? number : null
})

const restartWindow = computed(() => {
  const value = pickRestartStat(restartStats.value, [
    'window_restarts',
    'window',
    'recent',
    'window_count',
    'recent_restart_attempts',
  ])
  const number = toNumber(value)
  return Number.isFinite(number) ? number : null
})

const unhealthyCount = computed(() => {
  const value = pickRestartStat(restartStats.value, ['unhealthy_count', 'unhealthy'])
  const number = toNumber(value)
  return Number.isFinite(number) ? number : null
})

const unhealthyThreshold = computed(() => {
  const value = pickRestartStat(restartStats.value, ['unhealthy_threshold', 'unhealthy_limit', 'unhealthy_max'])
  const number = toNumber(value)
  return Number.isFinite(number) ? number : null
})

const lastRestartDisplay = computed(() => {
  const value = pickRestartStat(
    restartStats.value,
    ['last_restart', 'last_restart_at', 'last_restart_ts', 'last_restart_time']
  )
  return formatRestartTime(value)
})

const lastRestartReason = computed(() =>
  pickRestartStat(restartStats.value, [
    'last_exit_reason',
    'last_failure_reason',
    'last_reason',
    'last_trigger',
  ])
)

const getLogLevelClass = (level) => {
  const l = String(level || '').toUpperCase()
  if (l.includes('ERROR')) return 'text-red-500'
  if (l.includes('WARN')) return 'text-yellow-400'
  if (l.includes('NOTICE')) return 'text-green-400'
  if (l.includes('INFO')) return 'text-green-400'
  if (l.includes('DEBUG')) return 'text-blue-400'
  return 'text-gray-400'
}

const getServiceStatus = async (processName, options = {}) => {
  try {
    const data = await sharedStatus.refreshService(processName, options)
    if (processName !== process_name_param.value) return
    serviceStatus.value = data.status ?? 'Unknown'
    serviceHealth.value = data.healthy
    serviceHealthStatus.value = data.health_status
    serviceHealthReason.value = data.health_reason
    serviceHealthDetails.value = data.health_details
    restartInfo.value = extractRestartInfo(data)
  } catch (error) {
    if (processName !== process_name_param.value || sharedStatus.statusForService({ process_name: processName }).status) return
    serviceStatus.value = 'Unknown'
    serviceHealth.value = null
    serviceHealthStatus.value = null
    serviceHealthReason.value = null
    serviceHealthDetails.value = null
    restartInfo.value = null
  }
}

const getConfig = async (processName) => {
  loading.value = true
  serviceLoadError.value = ''
  try {
    service.value = await processService.fetchProcess(processName)
    if (['kometa', 'neutarr', 'cleanuparr'].includes(service.value?.config_key)) await getBackendCapabilities()
    if (!service.value) throw new Error('The service was not returned by the API.')
    // If backend returns a raw string, keep it for the editor, but we'll parse on change/save
    Config.value = service.value?.config_raw ?? service.value?.config ?? {}
    const retainedUpdateOperation = serviceUpdateOperationFor(
      serviceUpdateOperations.value,
      service.value?.process_name,
    )
    updateStatus.value = retainedUpdateOperation?.update_status
      ?? service.value?.update_status
      ?? updateStatus.value
    updateError.value = retainedUpdateOperation?.error || ''
    updateSupported.value = !!service.value?.supports_manual_update
    autoUpdateEnabled.value = !!service.value?.config?.auto_update
    autoUpdateMode.value = service.value?.config?.auto_update_mode === 'check_only'
      ? 'check_only'
      : 'install'
    autoUpdateInterval.value = Number(service.value?.config?.auto_update_interval ?? 24)
    autoUpdateStartTime.value = String(service.value?.config?.auto_update_start_time || '04:00')
    symlinkBackupScheduleEnabled.value = !!service.value?.config?.symlink_backup_enabled
    symlinkBackupDestination.value = String(service.value?.config?.backup_destination_id || '')
    if (symlinkManualDestinationProcess.value !== service.value?.process_name) {
      symlinkManualBackupDestination.value = symlinkBackupDestination.value
      symlinkManualDestinationProcess.value = service.value?.process_name || ''
    }
    symlinkBackupInterval.value = Number(service.value?.config?.symlink_backup_interval ?? 168)
    symlinkBackupStartTime.value = String(service.value?.config?.symlink_backup_start_time || '04:00')
    symlinkBackupPathTemplate.value = String(
      service.value?.config?.symlink_backup_path || '/config/symlink-repair/snapshots/{process_slug}-{timestamp}.json'
    )
    symlinkBackupIncludeBroken.value = service.value?.config?.symlink_backup_include_broken !== false
    const parsedRetentionCount = Number(service.value?.config?.symlink_backup_retention_count ?? 1)
    symlinkBackupRetentionCount.value = Number.isFinite(parsedRetentionCount)
      ? Math.max(0, parsedRetentionCount)
      : 1
    if (Array.isArray(service.value?.config?.symlink_backup_roots)) {
      symlinkBackupRoots.value = service.value.config.symlink_backup_roots.join('\n')
    } else if (typeof service.value?.config?.symlink_backup_roots === 'string') {
      symlinkBackupRoots.value = service.value.config.symlink_backup_roots
    } else {
      symlinkBackupRoots.value = ''
    }
    symlinkBackupStatus.value = service.value?.symlink_backup_status ?? symlinkBackupStatus.value
    const parsedProcessConfig = (() => {
      try { return normalizeToObject(Config.value) } catch { return null }
    })()
    processConfigBaseline.value = parsedProcessConfig && typeof parsedProcessConfig === 'object'
      ? clonePayload(parsedProcessConfig)
      : null
    processConfigRiskAck.value = false
    updateServiceLogsAvailability()
  } catch (error) {
    console.error(`Failed to load ${projectName.value} config:`, error)
    serviceLoadError.value = error?.response?.data?.detail || error?.response?.data?.message || error?.message || 'The service details could not be loaded.'
  } finally { loading.value = false }
}

const refreshUpdateStatus = async () => {
  if (!updateSupported.value || !service.value?.process_name) return
  const processName = service.value.process_name
  if (serviceUpdateOperationBusy(serviceUpdateOperationFor(serviceUpdateOperations.value, processName))) return
  try {
    const response = await processService.getUpdateStatus(processName)
    const refreshedStatus = response?.update_status
    if (refreshedStatus && typeof refreshedStatus === 'object') {
      updateStatus.value = refreshedStatus
      setServiceUpdateOperation(processName, {
        update_status: refreshedStatus,
      })
    }
  } catch (error) {
    console.warn('Failed to fetch update status:', error)
  }
}

const runUpdateCheck = async () => {
  if (!updateSupported.value || !service.value?.process_name || updateOperationBusy.value) return
  const processName = service.value.process_name
  const startedAt = Date.now()
  updateError.value = ''
  setServiceUpdateOperation(processName, {
    operation: 'checking',
    progress: `Checking ${service.value?.name || processName} for updates...`,
    error: '',
    started_at: startedAt,
    completed_at: null,
  })
  try {
    const payload = await processService.runUpdateCheck(processName, true)
    updateStatus.value = payload
    setServiceUpdateOperation(processName, {
      operation: 'idle',
      progress: '',
      update_status: payload,
      error: '',
      completed_at: Date.now(),
    })
  } catch (error) {
    const message = String(
      error?.response?.data?.detail
      || error?.response?.data?.message
      || error?.message
      || 'Failed to check for updates.'
    )
    updateError.value = message
    setServiceUpdateOperation(processName, {
      operation: 'error',
      progress: '',
      error: message,
      completed_at: Date.now(),
    })
    console.error('Update check failed:', error)
  }
}

const executeUpdateInstall = async (allowOverride, target, protectionOverride) => {
  if (!service.value?.process_name || updateOperationBusy.value) return
  const processName = service.value.process_name
  const displayName = service.value?.name || processName
  const frontendSelfUpdate = isDumbFrontendProcess(processName, service.value?.config_key)
  setServiceUpdateOperation(processName, {
    operation: 'installing',
    progress: `Installing update for ${displayName}...`,
    error: '',
    started_at: Date.now(),
    completed_at: null,
  })
  try {
    const payload = await processService.runUpdateInstall(
      processName,
      allowOverride,
      target,
      protectionOverride,
    )
    if (payload?.status === 'protection_required') {
      setServiceUpdateOperation(processName, {
        operation: 'deferred',
        progress: '',
        update_status: payload,
        error: '',
        completed_at: Date.now(),
      })
      openMediaProtectionDecision(
        payload.media_protection,
        'install update',
        (override) => executeUpdateInstall(allowOverride, target, override),
      )
      return
    }
    if (payload?.status === 'updated') {
      updateStatus.value = payload
      setServiceUpdateOperation(processName, {
        operation: 'checking',
        progress: `Update installed. Confirming ${displayName}'s current version...`,
        update_status: payload,
        error: '',
      })
      let finalStatus = payload
      let confirmationError = ''
      try {
        const checkedStatus = await processService.runUpdateCheck(processName, true)
        finalStatus = mergeUpdateTiming(checkedStatus, payload)
      } catch (error) {
        confirmationError = 'The update installed, but the follow-up version check failed.'
        console.warn('Post-install update check failed:', error)
      }
      try {
        const refreshedService = await processService.fetchProcess(processName)
        service.value = {
          ...service.value,
          install_info: refreshedService?.install_info ?? service.value?.install_info,
        }
      } catch (error) {
        console.warn('Post-install service details refresh failed:', error)
      }
      updateStatus.value = finalStatus
      updateError.value = confirmationError
      setServiceUpdateOperation(processName, {
        operation: 'idle',
        progress: '',
        update_status: finalStatus,
        error: confirmationError,
        completed_at: Date.now(),
      })
      toast.success({ title: 'Update installed', message: payload?.message || 'Service updated successfully.' })
      if (frontendSelfUpdate) {
        window.setTimeout(() => window.location.reload(), 750)
      }
      return
    }
    updateStatus.value = payload
    let message = payload?.message || ''
    if (payload?.status === 'blocked') {
      message = 'Update blocked by pinned version, commit, or branch settings.'
    }
    updateError.value = message
    setServiceUpdateOperation(processName, {
      operation: message ? 'error' : 'idle',
      progress: '',
      update_status: payload,
      error: message,
      completed_at: Date.now(),
    })
  } catch (error) {
    if (frontendSelfUpdate && isUpdateTransportInterruption(error)) {
      setServiceUpdateOperation(processName, {
        operation: 'installing',
        progress: 'Frontend replacement ready. Reconnecting to confirm the update...',
        error: '',
      })
      try {
        const recoveredStatus = await waitForFrontendUpdateResult(
          () => processService.getUpdateStatus(processName),
        )
        updateStatus.value = recoveredStatus
        if (recoveredStatus?.status === 'updated') {
          updateError.value = ''
          setServiceUpdateOperation(processName, {
            operation: 'idle',
            progress: '',
            update_status: recoveredStatus,
            error: '',
            completed_at: Date.now(),
          })
          toast.success({
            title: 'Frontend updated',
            message: recoveredStatus?.message || 'The dashboard reconnected successfully and will now reload.',
          })
          window.setTimeout(() => window.location.reload(), 750)
        } else {
          const message = recoveredStatus?.message || 'The frontend update was not installed.'
          updateError.value = message
          setServiceUpdateOperation(processName, {
            operation: 'error',
            progress: '',
            update_status: recoveredStatus,
            error: message,
            completed_at: Date.now(),
          })
        }
      } catch (confirmationError) {
        const message = String(
          confirmationError?.message
          || 'The frontend restarted, but its update result could not be confirmed yet. Refresh the page to reconnect.',
        )
        updateError.value = message
        setServiceUpdateOperation(processName, {
          operation: 'error',
          progress: '',
          error: message,
          completed_at: Date.now(),
        })
      }
      return
    }
    const payload = error?.response?.data
    const message = String(
      payload?.detail
      || payload?.message
      || error?.message
      || 'Failed to install update.'
    )
    updateError.value = message
    setServiceUpdateOperation(processName, {
      operation: 'error',
      progress: '',
      update_status: payload && typeof payload === 'object' ? payload : updateStatus.value,
      error: message,
      completed_at: Date.now(),
    })
    console.error('Update install failed:', error)
  } finally {
    refreshMediaProtectionStatus()
  }
}

const runUpdateInstall = async (allowOverride = false, target = null) => {
  if (!updateSupported.value || !service.value?.process_name || updateOperationBusy.value) return
  updateError.value = ''
  if (target === 'configured') {
    const targetVersion = configuredTargetDisplay.value
    const targetKind = configuredTargetKind.value || 'source'
    const confirmed = window.confirm(`Install ${targetVersion} and restart this service? The saved ${targetKind} selection will remain active.`)
    if (!confirmed) return
  } else if (allowOverride) {
    const confirmed = window.confirm('This service is pinned to a version, commit, or branch. Override and install the latest update?')
    if (!confirmed) return
  }
  await requestMediaProtectionDecision(
    'update',
    'install update',
    (override) => executeUpdateInstall(allowOverride, target, override),
  )
}

const saveAutoUpdateSettings = async () => {
  if (!service.value?.process_name) return
  autoUpdateSaving.value = true
  updateError.value = ''
  try {
    let normalizedStartTime = null
    if (autoUpdateStartTimeSupported.value) {
      normalizedStartTime = normalizeAutoUpdateStartTime(autoUpdateStartTime.value)
      if (!normalizedStartTime) {
        throw new Error('Start time must be in 24-hour HH:MM format.')
      }
    }
    const baseConfig = service.value?.config && typeof service.value.config === 'object'
      ? JSON.parse(JSON.stringify(service.value.config))
      : {}
    const updates = {
      ...baseConfig,
      auto_update: !!autoUpdateEnabled.value,
      auto_update_interval: Number(autoUpdateInterval.value)
    }
    if (autoUpdateModeSupported.value) updates.auto_update_mode = autoUpdateMode.value
    if (autoUpdateStartTimeSupported.value) updates.auto_update_start_time = normalizedStartTime
    await configService.updateConfig(service.value.process_name, updates, true)
    await processService.rescheduleAutoUpdate(service.value.process_name)
    await getConfig(service.value.process_name)
    toast.success({ title: 'Auto-update saved', message: 'Auto-update settings updated.' })
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.response?.data?.message || error?.message
    updateError.value = detail ? `Failed to save auto-update settings. ${detail}` : 'Failed to save auto-update settings.'
    console.error('Auto-update save failed:', error)
    toast.error({ title: 'Auto-update failed', message: updateError.value })
  } finally {
    autoUpdateSaving.value = false
  }
}

const saveSymlinkBackupSettings = async () => {
  if (!service.value?.process_name) return
  symlinkBackupSaving.value = true
  symlinkManifestError.value = ''
  try {
    const normalizedStartTime = normalizeAutoUpdateStartTime(symlinkBackupStartTime.value)
    if (symlinkBackupDestination.value && !symlinkBackupStorageSupported.value) throw new Error('Refresh backup storage capabilities before changing this schedule.')
    if (!normalizedStartTime) {
      throw new Error('Symlink backup start time must be in 24-hour HH:MM format.')
    }
    const backupPath = String(symlinkBackupPathTemplate.value || '').trim()
    if (!backupPath && !(symlinkBackupStorageSupported.value && symlinkBackupDestination.value)) {
      throw new Error('Symlink backup path template is required.')
    }

    const baseConfig = service.value?.config && typeof service.value.config === 'object'
      ? JSON.parse(JSON.stringify(service.value.config))
      : {}
    const roots = parseSymlinkRoots(symlinkBackupRoots.value)
    const parsedRetentionCount = Number(symlinkBackupRetentionCount.value)
    const retentionCount = Number.isFinite(parsedRetentionCount)
      ? Math.max(0, Math.trunc(parsedRetentionCount))
      : 0

    const updates = {
      ...baseConfig,
      symlink_backup_enabled: !!symlinkBackupScheduleEnabled.value,
      symlink_backup_interval: Number(symlinkBackupInterval.value),
      symlink_backup_start_time: normalizedStartTime,
      symlink_backup_path: backupPath,
      symlink_backup_include_broken: !!symlinkBackupIncludeBroken.value,
      symlink_backup_retention_count: retentionCount,
      symlink_backup_roots: roots || []
    }
    if (symlinkBackupStorageSupported.value) updates.backup_destination_id = symlinkBackupDestination.value
    await configService.updateConfig(service.value.process_name, updates, true)
    await processService.rescheduleSymlinkBackup(service.value.process_name)
    await getConfig(service.value.process_name)
    await refreshSymlinkBackupStatus()
    await refreshSymlinkBackupManifests()
    toast.success({ title: 'Symlink backup schedule saved', message: 'Scheduled backup settings updated.' })
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.response?.data?.message || error?.message
    symlinkManifestError.value = detail
      ? `Failed to save symlink backup schedule. ${detail}`
      : 'Failed to save symlink backup schedule.'
    console.error('Symlink backup schedule save failed:', error)
    toast.error({ title: 'Symlink backup schedule failed', message: symlinkManifestError.value })
  } finally {
    symlinkBackupSaving.value = false
  }
}

const normalizeAutoUpdateStartTime = (value) => {
  const time = String(value || '').trim()
  const match = /^(\d{2}):(\d{2})$/.exec(time)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

const formatStatusTimestamp = (value) => {
  if (!value) return 'Not available'
  const ts = Number(value)
  if (!Number.isFinite(ts)) return String(value)
  return formatTimestamp(ts * 1000, uiStore.logTimestampFormat)
}

const parseTimestampToMs = (value) => {
  if (value == null || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value
  }
  const raw = String(value).trim()
  if (!raw) return null
  const numeric = Number(raw)
  if (Number.isFinite(numeric)) {
    return numeric < 1e12 ? numeric * 1000 : numeric
  }
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : null
}

const formatSymlinkJobTimestamp = (value) => {
  if (!value) return 'Not available'
  const parsed = parseTimestampToMs(value)
  if (!Number.isFinite(parsed)) return String(value)
  return formatTimestamp(parsed, uiStore.logTimestampFormat)
}

const formatSymlinkJobProgress = (progress) => {
  if (!progress || typeof progress !== 'object') return ''
  const parts = []
  if (progress.stage) parts.push(`Stage: ${progress.stage}`)
  if (progress.processed_symlinks != null || progress.total_symlinks != null) {
    const processed = Number(progress.processed_symlinks || 0)
    const total = progress.total_symlinks == null ? '?' : Number(progress.total_symlinks)
    parts.push(`Processed: ${processed}/${total}`)
  } else if (progress.processed_items != null || progress.total_items != null) {
    const processed = Number(progress.processed_items || 0)
    const total = progress.total_items == null ? '?' : Number(progress.total_items)
    parts.push(`Processed: ${processed}/${total}`)
  }
  if (progress.recorded_entries != null) parts.push(`Recorded: ${Number(progress.recorded_entries || 0)}`)
  if (progress.errors != null) parts.push(`Errors: ${Number(progress.errors || 0)}`)
  return parts.join(' | ')
}

const SYMLINK_STAGE_ORDER = ['queued', 'collecting', 'processing', 'writing', 'finalizing', 'completed']

const symlinkStageLabel = (stage = '') => {
  const normalized = String(stage || '').trim().toLowerCase()
  if (normalized === 'queued') return 'Queued'
  if (normalized === 'collecting') return 'Collecting'
  if (normalized === 'processing') return 'Processing'
  if (normalized === 'writing') return 'Writing'
  if (normalized === 'finalizing') return 'Finalizing'
  if (normalized === 'completed') return 'Completed'
  if (normalized === 'error') return 'Error'
  return 'Unknown'
}

const normalizeSymlinkStage = (rawStage = '', status = '') => {
  const stage = String(rawStage || '').trim().toLowerCase()
  const normalizedStatus = String(status || '').trim().toLowerCase()
  if (normalizedStatus === 'queued' || normalizedStatus === 'pending') return 'queued'
  if (normalizedStatus === 'completed') return 'completed'
  if (normalizedStatus === 'error' || normalizedStatus === 'failed') return 'error'
  if (!stage) return normalizedStatus === 'running' ? 'processing' : 'unknown'
  if (stage.includes('queue') || stage.includes('pending')) return 'queued'
  if (stage.includes('collect') || stage.includes('scan') || stage.includes('enumerat')) return 'collecting'
  if (stage.includes('write') || stage.includes('save') || stage.includes('record') || stage.includes('persist')) return 'writing'
  if (stage.includes('final') || stage.includes('complete') || stage.includes('finish') || stage.includes('cleanup')) return 'finalizing'
  if (
    stage.includes('process')
    || stage.includes('apply')
    || stage.includes('repair')
    || stage.includes('restore')
    || stage.includes('backup')
    || stage.includes('relink')
    || stage.includes('migrat')
  ) return 'processing'
  return 'unknown'
}

const symlinkJobCurrentStage = (progress, status = '') =>
  normalizeSymlinkStage(progress?.stage, status)

const symlinkJobProgressHint = (progress, status = '') => {
  const stage = symlinkJobCurrentStage(progress, status)
  if (stage === 'queued') return 'Queued jobs are waiting for a worker slot.'
  if (stage === 'collecting') return 'Collecting scans symlink trees first; counts may stay at 0 until scan completes.'
  if (stage === 'processing') return 'Processing applies symlink rules and updates links.'
  if (stage === 'writing') return 'Writing saves manifest/repair output to disk.'
  if (stage === 'finalizing') return 'Finalizing verifies results and cleans up.'
  if (stage === 'completed') return 'Completed successfully.'
  if (stage === 'error') return 'Job failed before completion.'
  return 'Stage reported by backend is in progress.'
}

const symlinkJobStageSteps = (progress, status = '') => {
  const current = symlinkJobCurrentStage(progress, status)
  const effectiveCurrent = SYMLINK_STAGE_ORDER.includes(current) ? current : 'processing'
  const activeIndex = SYMLINK_STAGE_ORDER.indexOf(effectiveCurrent)
  return SYMLINK_STAGE_ORDER.map((stage, idx) => ({
    key: stage,
    label: symlinkStageLabel(stage),
    state: idx < activeIndex ? 'done' : idx === activeIndex ? 'active' : 'todo',
  }))
}

const symlinkJobStageStepClass = (state = 'todo') => {
  if (state === 'done') return 'border-emerald-600/40 bg-emerald-900/30 text-emerald-200'
  if (state === 'active') return 'border-sky-600/40 bg-sky-900/30 text-sky-200'
  return 'border-slate-700/60 bg-slate-900/25 text-slate-400'
}

const symlinkJobStatusBadgeClass = (status = '') => {
  const normalized = String(status || '').trim().toLowerCase()
  if (normalized === 'completed') return 'border-emerald-600/40 bg-emerald-900/30 text-emerald-200'
  if (normalized === 'queued' || normalized === 'running') return 'border-sky-600/40 bg-sky-900/30 text-sky-200'
  if (normalized === 'error') return 'border-rose-600/40 bg-rose-900/30 text-rose-200'
  return 'border-slate-600/40 bg-slate-800/50 text-slate-200'
}

const getProcessSchema = async (processName) => {
  try { processSchema.value = await configService.getProcessConfigSchema(processName) }
  catch (e) { console.warn('Process schema unavailable; backend will validate on save.', e); processSchema.value = null }
}

const getServiceConfig = async (processName) => {
  try {
    const response = await configService.fetchServiceConfig(processName)
    serviceConfig.value = response?.config
    configFormat.value = response?.config_format
  } catch (error) { console.error('Failed to load service-specific config:', error) }
}

const loadServiceUiStatus = async () => {
  uiEmbedLoading.value = true
  try {
    const data = await configService.getServiceUiStatus()
    uiEmbedSupported.value = true
    uiEmbedEnabled.value = !!data?.enabled
    uiEmbedServices.value = Array.isArray(data?.services) ? data.services : []
  } catch (error) {
    uiEmbedSupported.value = false
    uiEmbedEnabled.value = false
    uiEmbedServices.value = []
  } finally {
    uiEmbedLoading.value = false
  }
}

const loadSeerrSyncConfig = async () => {
  if (!isSeerrService.value) return
  seerrSyncLoading.value = true
  try {
    const config = await configService.getConfig()
    const sync = config?.seerr_sync || {}
    seerrSyncDraft.enabled = !!sync.enabled
    seerrSyncDraft.poll_interval_seconds = Number(sync.poll_interval_seconds ?? 60)
    seerrSyncDraft.external_primary = {
      enabled: !!sync.external_primary?.enabled,
      url: sync.external_primary?.url || '',
      api_key: sync.external_primary?.api_key || ''
    }
  seerrSyncDraft.external_subordinates = Array.isArray(sync.external_subordinates)
      ? sync.external_subordinates.map((entry) => ({
          url: entry?.url || '',
          api_key: entry?.api_key || ''
        }))
      : []
    seerrSyncSubKeyVisible.value = seerrSyncDraft.external_subordinates.map(() => false)
    seerrSyncSubUrlVisible.value = seerrSyncDraft.external_subordinates.map(() => false)
    seerrSyncTestingSubs.value = seerrSyncDraft.external_subordinates.map(() => false)
    seerrSyncDraft.options = {
      sync_pending: sync.options?.sync_pending ?? true,
      sync_approved: sync.options?.sync_approved ?? true,
      sync_declined: sync.options?.sync_declined ?? false,
      sync_deletes: sync.options?.sync_deletes ?? true,
      sync_4k_separately: sync.options?.sync_4k_separately ?? true,
      user_mapping: sync.options?.user_mapping ?? 'admin'
    }
    const instances = config?.seerr?.instances || {}
    seerrInstances.value = Object.entries(instances).map(([name, instance]) => ({
      name,
      process_name: instance?.process_name,
      sync_role: instance?.sync_role || 'disabled'
    }))
  } catch (error) {
    console.error('Failed to load Seerr sync config:', error)
  } finally {
    seerrSyncLoading.value = false
  }
}

const loadSeerrSyncStatus = async () => {
  if (!isSeerrService.value) return
  seerrSyncStatusError.value = ''
  try {
    seerrSyncStatus.value = await seerrSyncService.getStatus()
  } catch (error) {
    seerrSyncStatusError.value = error?.response?.data?.detail || 'Failed to load Seerr sync status.'
  }
}

const loadSeerrSyncFailed = async () => {
  if (!isSeerrService.value) return
  seerrSyncFailedError.value = ''
  try {
    const data = await seerrSyncService.getFailed()
    seerrSyncFailedCount.value = data?.count ?? 0
    seerrSyncFailed.value = Array.isArray(data?.failed_requests) ? data.failed_requests : []
  } catch (error) {
    seerrSyncFailedError.value = error?.response?.data?.detail || 'Failed to load failed requests.'
  }
}

const forgettingSubordinate = ref(false)
const forgetSeerrSubordinate = async (label) => {
  if (forgettingSubordinate.value || seerrSyncStatus.value?.subordinates?.[label]?.stale !== true) return
  if (!window.confirm('Forget local sync history and failed entries for ' + label + '? No requests will be deleted from either Seerr instance.')) return
  forgettingSubordinate.value = true
  try {
    await seerrSyncService.forgetSubordinate(label)
    await Promise.all([loadSeerrSyncStatus(), loadSeerrSyncFailed()])
  } catch (error) {
    toast.error({ title: 'Could not forget history', message: error?.response?.data?.detail || 'Refresh sync status and try again.' })
  } finally {
    forgettingSubordinate.value = false
  }
}

const clearSeerrSyncFailed = async (fingerprint = null) => {
  if (!isSeerrService.value) return
  try {
    await seerrSyncService.clearFailed(fingerprint)
    await loadSeerrSyncFailed()
  } catch (error) {
    toast.error({ title: 'Failed to clear', message: error?.response?.data?.detail || 'Failed to clear failed requests.' })
  }
}

const startSeerrSyncPolling = () => {
  if (seerrSyncTimer) return
  seerrSyncPolling.value = true
  seerrSyncTimer = setInterval(async () => {
    if (!document.hidden) await loadSeerrSyncStatus()
  }, 30000)
}

const stopSeerrSyncPolling = () => {
  if (!seerrSyncTimer) return
  clearInterval(seerrSyncTimer)
  seerrSyncTimer = null
  seerrSyncPolling.value = false
}

const saveSeerrSync = async (persist = true) => {
  if (!isSeerrService.value) return
  seerrSyncSaving.value = true
  try {
    const payload = {
      seerr_sync: JSON.parse(JSON.stringify(seerrSyncDraft))
    }
    await configService.updateConfig(null, payload, persist)
    await loadSeerrSyncConfig()
    toast.success({ title: 'Seerr sync saved', message: persist ? 'Seerr sync saved to file.' : 'Seerr sync applied in memory.' })
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.message
    toast.error({ title: 'Seerr sync failed', message: detail || 'Failed to save Seerr sync settings.' })
  } finally {
    seerrSyncSaving.value = false
  }
}

const saveSeerrInstanceRole = async (persist = true) => {
  if (!isSeerrService.value || !service.value?.process_name) return
  seerrInstanceRoleSaving.value = true
  try {
    const baseConfig = service.value?.config && typeof service.value.config === 'object'
      ? JSON.parse(JSON.stringify(service.value.config))
      : {}
    baseConfig.sync_role = seerrInstanceRole.value
    await configService.updateConfig(service.value.process_name, baseConfig, persist)
    await getConfig(service.value.process_name)
    await loadSeerrSyncConfig()
    toast.success({ title: 'Seerr role saved', message: persist ? 'Instance role saved to file.' : 'Instance role applied in memory.' })
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.message
    toast.error({ title: 'Seerr role failed', message: detail || 'Failed to save sync role.' })
  } finally {
    seerrInstanceRoleSaving.value = false
  }
}

const testSeerrSyncEndpoint = async (url, apiKey, context = 'endpoint') => {
  if (!url || !apiKey) {
    toast.error({ title: 'Missing details', message: 'Provide both URL and API key before testing.' })
    return false
  }
  try {
    await seerrSyncService.testConnection(url, apiKey)
    toast.success({ title: 'Connection OK', message: `Successfully reached ${context}.` })
    return true
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.message || 'Connection failed.'
    toast.error({ title: 'Test failed', message: detail })
    return false
  }
}

const testSeerrSyncPrimary = async () => {
  if (seerrSyncTestingPrimary.value) return
  seerrSyncTestingPrimary.value = true
  await testSeerrSyncEndpoint(
    seerrSyncDraft.external_primary?.url,
    seerrSyncDraft.external_primary?.api_key,
    'external primary'
  )
  seerrSyncTestingPrimary.value = false
}

const testSeerrSyncSubordinate = async (entry, idx) => {
  if (seerrSyncTestingSubs.value[idx]) return
  seerrSyncTestingSubs.value[idx] = true
  await testSeerrSyncEndpoint(entry?.url, entry?.api_key, `subordinate ${idx + 1}`)
  seerrSyncTestingSubs.value[idx] = false
}

watch(() => sharedStatus.statusForService({ process_name: process_name_param.value }), entry => {
  if (!entry?.status) return
  serviceStatus.value = entry.status
  serviceHealth.value = entry.healthy
  serviceHealthStatus.value = entry.health_status
  serviceHealthReason.value = entry.health_reason
  serviceHealthDetails.value = entry.health_details
  restartInfo.value = entry.restart
}, { immediate: true })

const getLogTailBytes = () => Math.min(
  8_388_608,
  Math.max(262_144, (parseInt(maxLength.value, 10) || 1000) * 400)
)

const getLogs = async (processName, initial = false) => {
  logsLoading.value = true
  try {
    const { logsService } = useService()
    const params = {
      tail_bytes: getLogTailBytes(),
      ...(initial ? {} : (typeof logCursor.value === 'number' ? { cursor: logCursor.value } : {})),
      ...(initial ? {} : (typeof logFileId.value === 'string' ? { file_id: logFileId.value } : {}))
    }

    const resp = await logsService.fetchServiceLogs(processName, params)

    // --- Legacy backend: raw string OR legacy object { log: "..." } ---
    if (
      typeof resp === 'string' ||
      (resp && typeof resp.log === 'string' && !('chunk' in resp) && !('cursor' in resp))
    ) {
      const text = typeof resp === 'string' ? resp : resp.log
      if (!hasLogs.value && text.trim().length) hasLogs.value = true
      logSizeBytes.value = null
      serviceLogs.value = []
      appendParsedLogs(text, serviceLogs)
      return
    }

    // --- New backend: { cursor, chunk, reset[, log] } ---
    if (!resp) return

    if (typeof resp.size === 'number') logSizeBytes.value = resp.size
    if (typeof resp.cursor === 'number') logCursor.value = resp.cursor
    if (typeof resp.file_id === 'string') logFileId.value = resp.file_id
    else if ('file_id' in resp) logFileId.value = null

    const text = (resp.chunk || resp.log || '')
    if (!hasLogs.value && text.trim().length) hasLogs.value = true

    if (resp.reset) {
      serviceLogs.value = []
      appendParsedLogs(text, serviceLogs)
    } else {
      if (resp.chunk) appendParsedLogs(resp.chunk, serviceLogs)
    }
  } catch (e) {
    console.error('Error fetching logs:', e)
  } finally {
    logsLoading.value = false
  }
}

const getDbrepairLogs = async (initial = false) => {
  if (!dbrepairEnabled.value) return
  dbrepairLogsLoading.value = true
  try {
    const { logsService } = useService()
    const params = {
      tail_bytes: getLogTailBytes(),
      ...(initial ? {} : (typeof dbrepairLogCursor.value === 'number' ? { cursor: dbrepairLogCursor.value } : {})),
      ...(initial ? {} : (typeof dbrepairLogFileId.value === 'string' ? { file_id: dbrepairLogFileId.value } : {}))
    }

    const resp = await logsService.fetchServiceLogs(dbrepairProcessName, params)

    if (
      typeof resp === 'string' ||
      (resp && typeof resp.log === 'string' && !('chunk' in resp) && !('cursor' in resp))
    ) {
      const text = typeof resp === 'string' ? resp : resp.log
      const hasText = text.trim().length > 0
      if (!dbrepairHasLogs.value && hasText) dbrepairHasLogs.value = true
      dbrepairLogSizeBytes.value = null
      dbrepairLogs.value = []
      if (hasText) appendParsedLogs(text, dbrepairLogs, { processName: dbrepairProcessName })
      return
    }

    if (!resp) return

    if (typeof resp.size === 'number') dbrepairLogSizeBytes.value = resp.size
    if (typeof resp.cursor === 'number') dbrepairLogCursor.value = resp.cursor
    if (typeof resp.file_id === 'string') dbrepairLogFileId.value = resp.file_id
    else if ('file_id' in resp) dbrepairLogFileId.value = null

    const text = (resp.chunk || resp.log || '')
    if (!dbrepairHasLogs.value && (text.trim().length > 0 || (resp.size || 0) > 0)) {
      dbrepairHasLogs.value = true
    }

    if (resp.reset) {
      dbrepairLogs.value = []
      if (text.trim().length) appendParsedLogs(text, dbrepairLogs, { processName: dbrepairProcessName })
    } else if (resp.chunk) {
      appendParsedLogs(resp.chunk, dbrepairLogs, { processName: dbrepairProcessName })
    }
  } catch (e) {
    console.error('Error fetching DBRepair logs:', e)
  } finally {
    dbrepairLogsLoading.value = false
  }
}

const getTraefikAccessLogs = async (initial = false) => {
  if (!isTraefikService.value) return
  traefikAccessLogsLoading.value = true
  try {
    const { logsService } = useService()
    const params = {
      tail_bytes: getLogTailBytes(),
      ...(initial ? {} : (typeof traefikAccessLogCursor.value === 'number' ? { cursor: traefikAccessLogCursor.value } : {})),
      ...(initial ? {} : (typeof traefikAccessLogFileId.value === 'string' ? { file_id: traefikAccessLogFileId.value } : {}))
    }

    const resp = await logsService.fetchServiceLogs(traefikAccessProcessName, params)

    if (
      typeof resp === 'string' ||
      (resp && typeof resp.log === 'string' && !('chunk' in resp) && !('cursor' in resp))
    ) {
      const text = typeof resp === 'string' ? resp : resp.log
      const hasText = text.trim().length > 0
      if (!traefikAccessHasLogs.value && hasText) traefikAccessHasLogs.value = true
      traefikAccessLogSizeBytes.value = null
      traefikAccessLogs.value = []
      if (hasText) appendParsedLogs(text, traefikAccessLogs, { processName: traefikAccessProcessName })
      return
    }

    if (!resp) return

    if (typeof resp.size === 'number') traefikAccessLogSizeBytes.value = resp.size
    if (typeof resp.cursor === 'number') traefikAccessLogCursor.value = resp.cursor
    if (typeof resp.file_id === 'string') traefikAccessLogFileId.value = resp.file_id
    else if ('file_id' in resp) traefikAccessLogFileId.value = null

    const text = (resp.chunk || resp.log || '')
    if (!traefikAccessHasLogs.value && (text.trim().length > 0 || (resp.size || 0) > 0)) {
      traefikAccessHasLogs.value = true
    }

    if (resp.reset) {
      traefikAccessLogs.value = []
      if (text.trim().length) appendParsedLogs(text, traefikAccessLogs, { processName: traefikAccessProcessName })
    } else if (resp.chunk) {
      appendParsedLogs(resp.chunk, traefikAccessLogs, { processName: traefikAccessProcessName })
    }
  } catch (e) {
    console.error('Error fetching Traefik access logs:', e)
  } finally {
    traefikAccessLogsLoading.value = false
  }
}

const downloadLogs = () => {
  const rows = (Array.isArray(filteredLogs.value) ? filteredLogs.value : []).map(({ timestamp, level, process, message }) => {
    const date = formatLogTimestamp(timestamp)
    return `[${date}] [${level}] [${process}] ${message}`
  })
  const blob = new Blob([rows.join('\n')], { type: 'text/plain' })
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = `logs_${service.value?.process_name || 'service'}.log`; a.click(); window.URL.revokeObjectURL(url)
}

const downloadDbrepairLogs = () => {
  const rows = (Array.isArray(filteredDbrepairLogs.value) ? filteredDbrepairLogs.value : []).map(({ timestamp, level, process, message }) => {
    const date = formatLogTimestamp(timestamp)
    return `[${date}] [${level}] [${process}] ${message}`
  })
  const blob = new Blob([rows.join('\n')], { type: 'text/plain' })
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = 'logs_Plex_DBRepair.log'; a.click(); window.URL.revokeObjectURL(url)
}

const downloadTraefikAccessLogs = () => {
  const rows = (Array.isArray(filteredTraefikAccessLogs.value) ? filteredTraefikAccessLogs.value : []).map(({ timestamp, level, process, message }) => {
    const date = formatLogTimestamp(timestamp)
    return `[${date}] [${level}] [${process}] ${message}`
  })
  const blob = new Blob([rows.join('\n')], { type: 'text/plain' })
  const url = window.URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = 'logs_Traefik_Access.log'; a.click(); window.URL.revokeObjectURL(url)
}

// --- Validation helpers (PROCESS TAB ONLY) ---
function validateAndCoerce(schema, data) {
  if (!schema || typeof schema !== 'object') return { ok: true, data, errors: [] }
  let validator
  try {
    const hasId = typeof schema.$id === 'string' && schema.$id.length > 0
    if (hasId) validator = ajv.getSchema(schema.$id)
    if (!validator) validator = ajv.compile(schema)
  } catch (e) {
    console.warn('Schema compile failed; skipping client validation', e)
    return { ok: true, data, errors: [] }
  }
  const draft = JSON.parse(JSON.stringify(data))
  const ok = validator(draft)
  return { ok, data: draft, errors: ok ? [] : (validator.errors || []) }
}

// Parse the editor text into an object when in text mode
function normalizeToObject(value) {
  return normalizeJsonEditorValue(value)
}

const updateServiceLogsAvailability = () => {
  let candidate = null
  try { candidate = normalizeToObject(Config.value) } catch { candidate = null }
  const raw = candidate?.log_file ?? candidate?.logging?.log_file ?? null
  const logFile = typeof raw === 'string' ? raw.trim() : ''
  const key = normalizeName(service.value?.config_key || '')
  const proc = normalizeName(currentServiceName.value)
  const allowlisted = logServiceAllowlist.has(key) || logServiceAllowlist.has(proc) || isTraefikService.value
  hasLogs.value = !!logFile || allowlisted
  serviceLogsKnown.value = true
}

function onProcessChange({ json, text }) {
  if (selectedTab.value !== 0) return
  let draft = json
  if (json === undefined) { // text mode
    try { draft = JSON.parse(text ?? '') }
    catch (e) { validationErrors.value = [{ instancePath: '', message: e.message }]; return }
  }
  Config.value = draft
  const { ok, errors } = validateAndCoerce(processSchema.value, draft)
  validationErrors.value = ok ? [] : errors
}

watch([processSchema, selectedTab], () => {
  if (selectedTab.value !== 0) return
  if (!processSchema.value || Config.value == null) return
  const candidate = (() => { try { return normalizeToObject(Config.value) } catch { return null } })()
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) { validationErrors.value = [{ instancePath: '', message: 'root must be object' }]; return }
  const { ok, errors } = validateAndCoerce(processSchema.value, candidate)
  validationErrors.value = ok ? [] : errors
})

const updateConfig = async (persist) => {
  isProcessing.value = true
  try {
    if (selectedTab.value === 0) {
      // Defensively parse if user pasted in text mode
      let candidate
      try { candidate = normalizeToObject(Config.value) }
      catch (e) { validationErrors.value = [{ instancePath: '', message: e.message }]; toast.error({ title: 'Invalid JSON', message: 'Fix JSON before saving.' }); return }

      candidate = normalizeReleaseSelection(candidate)
      if (['infinidysk', 'nzbdav'].includes(service.value?.config_key)) {
        const reason = infinidyskV2ConfigChangeReason(service.value?.config, candidate)
        if (reason) { toast.error({ title: 'Guarded migration required', message: reason }); return }
      }
      const { ok, data, errors } = validateAndCoerce(processSchema.value, candidate)
      if (!ok) { validationErrors.value = errors; toast.error({ title: 'Invalid config', message: 'Fix validation errors before saving.' }); return }
      if (processConfigNeedsRiskAck.value && !processConfigRiskAck.value) {
        toast.error({ title: 'Risk review required', message: 'Review risky config changes and confirm before apply/save.' })
        return
      }

      const response = await configService.updateConfig(service.value.process_name, data, persist)
      const normalizedConfig = configFromUpdateResponse(response)
      if (normalizedConfig) {
        // Use the backend's resolved paths immediately, even if the refresh fails.
        Config.value = clonePayload(normalizedConfig)
        service.value = { ...service.value, config: clonePayload(normalizedConfig) }
        processConfigBaseline.value = clonePayload(normalizedConfig)
        processConfigRiskAck.value = false
      }
      await getConfig(service.value.process_name)
      if (runtimeApiLogLevelSupported.value) await refreshRuntimeApiLogLevel()
      toast.success({ title: 'Success!', message: persist ? `${projectName.value} config for ${service.value.process_name} saved successfully` : `${projectName.value} config for ${service.value.process_name} applied to memory successfully` })
    } else {
      if (!serviceConfig.value || !configFormat.value) return
      let serviceUpdates
      try { serviceUpdates = normalizeJsonEditorValue(serviceConfig.value) }
      catch (e) {
        toast.error({ title: 'Invalid JSON', message: 'Fix JSON before saving the service config.' })
        return
      }
      if (!serviceUpdates || typeof serviceUpdates !== 'object' || Array.isArray(serviceUpdates)) {
        toast.error({ title: 'Invalid config', message: 'Service config must be a JSON object.' })
        return
      }
      await configService.updateServiceConfig(service.value.process_name, serviceUpdates, configFormat.value)
      await getServiceConfig(service.value.process_name)
      toast.success({ title: 'Success!', message: `Service config for ${service.value.process_name} saved successfully` })
    }
  } catch (error) {
    toast.error({ title: 'Failed to update config', message: configUpdateErrorText(error) })
    console.error('Failed to update config:', error)
  } finally { isProcessing.value = false }
}

watch(processConfigRiskSignature, () => {
  processConfigRiskAck.value = false
})

const setAutoRestartPolicy = (config) => {
  const autoRestart = config?.dumb?.auto_restart ?? null
  if (!autoRestart) {
    autoRestartGlobalEnabled.value = false
    autoRestartAllowlist.value = []
    return
  }
  autoRestartGlobalEnabled.value = autoRestart.enabled === true
  autoRestartAllowlist.value = Array.isArray(autoRestart.services) ? autoRestart.services : []
}

const detectAutoRestartSupport = async () => {
  if (autoRestartSupported.value !== null) return autoRestartSupported.value
  let hasConfig = false
  let hasSchema = false

  try {
    const config = await configService.getConfig()
    hasConfig = config?.dumb?.auto_restart != null
    setAutoRestartPolicy(config)
  } catch (error) {
    console.warn('Auto-restart support check (config) failed:', error)
  }

  try {
    const schema = await configService.getConfigSchema()
    hasSchema = !!schema?.properties?.dumb?.properties?.auto_restart
  } catch (error) {
    hasSchema = false
  }

  autoRestartSupported.value = hasConfig || hasSchema
  return autoRestartSupported.value
}

const getBackendCapabilities = async () => {
  if (backendCapabilities.value) return backendCapabilities.value
  try {
    backendCapabilities.value = await processService.getCapabilities()
  } catch (error) {
    // Do not cache a transient auth/startup failure as a permanently old
    // backend. Capability-gated service tools must be able to retry once the
    // authenticated API is ready.
    return {}
  }
  return backendCapabilities.value
}

const refreshRuntimeApiLogLevel = async () => {
  if (!runtimeApiLogLevelSupported.value) return
  runtimeApiLogLevelLoading.value = true
  runtimeApiLogLevelError.value = ''
  try {
    runtimeApiLogLevel.value = normalizeRuntimeLogLevelState(
      await processService.getRuntimeLogLevel(),
    )
  } catch (error) {
    runtimeApiLogLevelError.value = 'Could not load the running DUMB API log level.'
  } finally {
    runtimeApiLogLevelLoading.value = false
  }
}

const detectRuntimeApiLogLevelSupport = async () => {
  if (!isDumbApiService.value) {
    runtimeApiLogLevelSupported.value = false
    runtimeApiLogLevel.value = null
    return false
  }
  const capabilities = await getBackendCapabilities()
  runtimeApiLogLevelSupported.value = capabilities?.runtime_api_log_level === true
  if (runtimeApiLogLevelSupported.value) await refreshRuntimeApiLogLevel()
  return runtimeApiLogLevelSupported.value
}

const toggleRuntimeDebugLogging = async () => {
  if (!runtimeApiLogLevelSupported.value || runtimeApiLogLevelLoading.value) return
  const action = runtimeDebugAction(runtimeApiLogLevel.value)
  if (action.disabled) return
  runtimeApiLogLevelLoading.value = true
  runtimeApiLogLevelError.value = ''
  try {
    runtimeApiLogLevel.value = normalizeRuntimeLogLevelState(
      await processService.setRuntimeDebugLogging(action.enable),
    )
    toast.success({
      title: action.enable ? 'DEBUG logging enabled' : 'DEBUG logging disabled',
      message: action.enable
        ? 'The temporary DUMB API DEBUG override is active until disabled or the container restarts.'
        : `The DUMB API restored its configured ${runtimeApiLogLevel.value.configured_level} level.`,
    })
  } catch (error) {
    runtimeApiLogLevelError.value = action.enable
      ? 'Could not enable runtime DEBUG logging.'
      : 'Could not disable runtime DEBUG logging.'
  } finally {
    runtimeApiLogLevelLoading.value = false
  }
}

const detectAutoUpdateStartTimeSupport = async () => {
  try {
    const caps = await getBackendCapabilities()
    autoUpdateStartTimeSupported.value = !!caps?.auto_update_start_time
    autoUpdateModeSupported.value = !!caps?.auto_update_mode
  } catch (error) {
    autoUpdateStartTimeSupported.value = false
    autoUpdateModeSupported.value = false
  }
  return autoUpdateStartTimeSupported.value
}

const detectRcloneOptimizerSupport = async () => {
  const capabilities = await getBackendCapabilities()
  rcloneOptimizerSupported.value = capabilities?.rclone_optimizer_infinidysk === true
    || capabilities?.rclone_optimizer_nzbdav === true
  return rcloneOptimizerSupported.value
}

const detectMediaProtectionSupport = async () => {
  const capabilities = await getBackendCapabilities()
  mediaProtectionSupported.value = capabilities?.media_library_protection === true
  plexLibrarySettingsSupported.value = capabilities?.plex_library_settings === true
  return mediaProtectionSupported.value
}

const detectServiceResetSupport = async () => {
  const capabilities = await getBackendCapabilities()
  serviceResetSupported.value = capabilities?.service_reset === true
  return serviceResetSupported.value
}

const refreshMediaProtectionStatus = async () => {
  if (mediaProtectionStatusTimer) {
    window.clearTimeout(mediaProtectionStatusTimer)
    mediaProtectionStatusTimer = null
  }
  if (!mediaProtectionSupported.value || !service.value?.process_name) return
  try {
    mediaProtectionStatus.value = await processService.getMediaProtectionStatus(
      service.value.process_name,
    )
  } catch (error) {
    console.warn('Failed to refresh Media Library Protection status:', error)
    return
  }
  if ((mediaProtectionStatus.value?.active || []).length) {
    mediaProtectionStatusTimer = window.setTimeout(refreshMediaProtectionStatus, 5000)
  }
}

const detectAutheliaIntegrationSupport = async () => {
  if (!isAutheliaService.value) {
    autheliaIntegrationSupported.value = false
    authOidcSupported.value = false
    authHybridSupported.value = false
    return false
  }
  const capabilities = await getBackendCapabilities()
  const authSupport = authCapabilitySupport(capabilities)
  autheliaIntegrationSupported.value = supportsAutheliaIntegration(capabilities)
  authOidcSupported.value = authSupport.oidc
  authHybridSupported.value = authSupport.hybrid
  return autheliaIntegrationSupported.value
}

const clearIdentityPublicUrlsRetry = () => {
  if (!identityPublicUrlsRetryTimer) return
  window.clearTimeout(identityPublicUrlsRetryTimer)
  identityPublicUrlsRetryTimer = null
}

const scheduleIdentityPublicUrlsRetry = () => {
  if (!import.meta.client || identityPublicUrlsRetryCount >= 4) return
  clearIdentityPublicUrlsRetry()
  identityPublicUrlsRetryCount += 1
  identityPublicUrlsRetryTimer = window.setTimeout(() => {
    identityPublicUrlsRetryTimer = null
    loadIdentityPublicUrls({ reset: false })
  }, identityPublicUrlsRetryCount * 1500)
}

const loadIdentityPublicUrls = async ({ reset = true } = {}) => {
  if (reset) {
    clearIdentityPublicUrlsRetry()
    identityPublicUrlsRetryCount = 0
    identityPublicUrls.authelia = ''
    identityPublicUrls.tpa = ''
    tpaPublicRoutes.value = []
    identityPublicUrlsError.value = ''
  }

  const capabilities = await getBackendCapabilities()
  if (!supportsAutheliaIntegration(capabilities)) {
    // A null cache means the capability request failed rather than proving
    // that the backend lacks this feature. Retry the complete discovery flow
    // instead of leaving public service links absent for the page lifetime.
    if (!backendCapabilities.value) scheduleIdentityPublicUrlsRetry()
    return
  }

  let requestFailed = false
  identityPublicUrlsLoading.value = true
  if (isAutheliaService.value || isTpaService.value) {
    try {
      const status = await autheliaIntegrationRepository.getStatus()
      identityPublicUrls.authelia = safePublicHttpsUrl(status?.managed?.public_url)
      identityPublicUrls.tpa = safePublicHttpsUrl(status?.tpa?.public_url)
    } catch (error) {
      requestFailed = true
      identityPublicUrlsError.value = 'Public identity URL could not be loaded from DUMB.'
    }
  }
  try {
    const discovery = await autheliaIntegrationRepository.getTpaDomains()
    tpaPublicRoutes.value = Array.isArray(discovery?.public_routes)
      ? discovery.public_routes
      : []
  } catch (error) {
    requestFailed = true
  } finally {
    identityPublicUrlsLoading.value = false
    if (requestFailed) scheduleIdentityPublicUrlsRetry()
    else {
      clearIdentityPublicUrlsRetry()
      identityPublicUrlsRetryCount = 0
    }
  }
}

watch(currentServiceConfigKey, (configKey, previousConfigKey) => {
  if (!configKey || configKey === previousConfigKey) return
  loadIdentityPublicUrls()
})

const detectMediaStormInitialAdminPasswordSupport = async () => {
  if (!isMediaStormService.value) {
    mediaStormInitialAdminPasswordSupported.value = false
    return false
  }
  try {
    const caps = await getBackendCapabilities()
    mediaStormInitialAdminPasswordSupported.value = !!caps?.mediastorm_initial_admin_password
  } catch (error) {
    mediaStormInitialAdminPasswordSupported.value = false
  }
  return mediaStormInitialAdminPasswordSupported.value
}

const clearMediaStormInitialAdminPasswordTimer = () => {
  if (mediaStormInitialAdminPasswordTimer) window.clearTimeout(mediaStormInitialAdminPasswordTimer)
  mediaStormInitialAdminPasswordTimer = null
}

const scheduleMediaStormInitialAdminPasswordRefresh = (delay = 5000) => {
  clearMediaStormInitialAdminPasswordTimer()
  if (
    document.hidden ||
    (!mediaStormInitialAdminPasswordAvailable.value && mediaStormInitialAdminPasswordMissingChecksRemaining <= 0)
  ) return
  mediaStormInitialAdminPasswordTimer = window.setTimeout(
    () => refreshMediaStormInitialAdminPassword({ silent: true }),
    delay
  )
}

const refreshMediaStormInitialAdminPassword = async ({ silent = false } = {}) => {
  clearMediaStormInitialAdminPasswordTimer()
  if (!isMediaStormService.value || !mediaStormInitialAdminPasswordSupported.value) {
    mediaStormInitialAdminPasswordAvailable.value = false
    mediaStormInitialAdminPassword.value = ''
    mediaStormInitialAdminCredentialKind.value = null
    mediaStormInitialAdminPasswordVisible.value = false
    mediaStormInitialAdminPasswordMissingChecksRemaining = 0
    return
  }

  if (!silent) mediaStormInitialAdminPasswordLoading.value = true
  mediaStormInitialAdminPasswordError.value = ''
  try {
    const result = await processService.getMediaStormInitialAdminPassword()
    const available = result?.available === true && typeof result?.password === 'string' && result.password.length > 0
    mediaStormInitialAdminPasswordAvailable.value = available
    mediaStormInitialAdminPassword.value = available ? result.password : ''
    mediaStormInitialAdminCredentialKind.value = normalizeMediaStormCredentialKind(result)
    if (available) {
      mediaStormInitialAdminPasswordMissingChecksRemaining = 0
    } else {
      mediaStormInitialAdminPasswordVisible.value = false
      mediaStormInitialAdminPasswordMissingChecksRemaining = Math.max(
        0,
        mediaStormInitialAdminPasswordMissingChecksRemaining - 1
      )
    }
  } catch (error) {
    mediaStormInitialAdminPasswordAvailable.value = false
    mediaStormInitialAdminPassword.value = ''
    mediaStormInitialAdminCredentialKind.value = null
    mediaStormInitialAdminPasswordVisible.value = false
    mediaStormInitialAdminPasswordMissingChecksRemaining = 0
    mediaStormInitialAdminPasswordError.value = 'DUMB could not read mediastorm’s initial admin password.'
  } finally {
    mediaStormInitialAdminPasswordLoading.value = false
    scheduleMediaStormInitialAdminPasswordRefresh()
  }
}

const copyMediaStormInitialAdminPassword = async () => {
  if (!mediaStormInitialAdminPassword.value) return
  try {
    await navigator.clipboard.writeText(mediaStormInitialAdminPassword.value)
    toast.success({ title: 'Copied', message: 'mediastorm initial admin password copied.' })
  } catch (error) {
    toast.error({ title: 'Copy failed', message: 'Could not copy the mediastorm initial admin password.' })
  }
}

const detectSeerrSyncSupport = async () => {
  if (!isSeerrService.value) {
    seerrSyncSupported.value = false
    return false
  }
  try {
    const caps = await getBackendCapabilities()
    seerrSyncSupported.value = !!caps?.seerr_sync
  } catch (error) {
    seerrSyncSupported.value = false
  }
  return seerrSyncSupported.value
}

const detectArrPostgresMigrationSupport = async () => {
  try {
    const caps = await getBackendCapabilities()
    arrPostgresMigrationSupported.value = postgresMigrationSupported(
      caps,
      currentServiceConfigKey.value,
    )
  } catch (error) {
    arrPostgresMigrationSupported.value = false
  }
  return arrPostgresMigrationSupported.value
}

const detectDatabaseHealthMetricsSupport = async () => {
  try {
    const caps = await getBackendCapabilities()
    databaseHealthMetricsSupported.value = !!caps?.database_health_metrics
  } catch (error) {
    databaseHealthMetricsSupported.value = false
  }
  return databaseHealthMetricsSupported.value
}

const detectPlexStatusMetricSupport = async () => {
  if (currentServiceConfigKey.value !== 'plex') {
    plexStatusMetricSupported.value = false
    return false
  }
  try {
    const caps = await getBackendCapabilities()
    plexStatusMetricSupported.value = !!caps?.plex_status_metric
  } catch (error) {
    plexStatusMetricSupported.value = false
  }
  return plexStatusMetricSupported.value
}

const detectAiAssistantSupport = async () => {
  try {
    const caps = await getBackendCapabilities()
    aiAssistantSupported.value = !!caps?.ai_diagnostics
    aiProviderProfilesSupported.value = !!caps?.ai_provider_profiles
  } catch (error) {
    aiAssistantSupported.value = false
    aiProviderProfilesSupported.value = false
  }
  return aiAssistantSupported.value
}

const loadAiSettings = async () => {
  const supported = await detectAiAssistantSupport()
  if (!supported) return
  try {
    const [settings, presetResult] = await Promise.all([
      aiService.getSettings(),
      aiService.getPresets().catch(() => null),
    ])
    syncAiProfileSettings(settings)
    if (Array.isArray(presetResult?.service)) aiPresets.value = presetResult.service
  } catch (error) {
    console.warn('Failed to load AI settings:', error)
    aiAssistantSupported.value = false
  }
}

const buildAiProviderPayload = () => {
  const payload = {
    provider: aiSettings.provider,
    base_url: aiSettings.base_url || '',
    model: aiSettings.model || '',
    timeout_sec: Number(aiSettings.timeout_sec) || 60,
    temperature: Number(aiSettings.temperature) || 0.2,
  }
  if (String(aiSettings.api_key || '').trim()) payload.api_key = String(aiSettings.api_key).trim()
  return payload
}

const saveAiSettings = async () => {
  aiSaving.value = true
  aiError.value = ''
  try {
    const updates = {
      enabled: aiSettings.enabled === true,
      provider: aiSettings.provider,
      base_url: aiSettings.base_url || '',
      model: aiSettings.model || '',
      timeout_sec: Number(aiSettings.timeout_sec) || 60,
      temperature: Number(aiSettings.temperature) || 0.2,
      max_log_chars: Number(aiSettings.max_log_chars) || 20000,
      include_logs: aiSettings.include_logs === true,
      include_service_config: aiSettings.include_service_config === true,
      include_dependency_graph: aiSettings.include_dependency_graph === true,
      include_docs_context: aiSettings.include_docs_context === true,
      include_process_list: aiSettings.include_process_list === true,
      max_docs_chars: Number(aiSettings.max_docs_chars) || 12000,
      diagnostic_window_hours: Number(aiSettings.diagnostic_window_hours) || 24,
      comparison_mode: aiSettings.comparison_mode || 'previous_period',
      deep_log_scan: aiSettings.deep_log_scan === true,
      max_log_scan_mb: Number(aiSettings.max_log_scan_mb) || 128,
      include_metrics: aiSettings.include_metrics === true,
      include_change_history: aiSettings.include_change_history === true,
      include_native_diagnostics: aiSettings.include_native_diagnostics === true,
    }
    if (aiProviderProfilesSupported.value) updates.active_profile_id = aiSettings.active_profile_id || ''
    if (String(aiSettings.api_key || '').trim()) updates.api_key = String(aiSettings.api_key).trim()
    const saved = await aiService.updateSettings(updates)
    syncAiProfileSettings(saved)
    toast.success({ title: 'AI settings saved', message: 'Provider settings updated.' })
  } catch (error) {
    aiError.value = String(error?.data?.detail || error?.response?.data?.detail || error?.message || 'Failed to save AI settings.')
  } finally {
    aiSaving.value = false
  }
}

const saveAiProviderProfile = async () => {
  aiError.value = ''
  try {
    await saveAiProfile(buildAiProviderPayload())
    toast.success({
      title: 'Provider profile saved',
      message: `${aiProfileName.value} is now the active AI provider.`,
    })
  } catch (error) {
    aiError.value = String(error?.data?.detail || error?.response?.data?.detail || error?.message || 'Failed to save provider profile.')
  }
}

const switchAiProviderProfile = async (profileId) => {
  if (!profileId) {
    startNewAiProfile()
    return
  }
  aiError.value = ''
  try {
    await activateAiProfile(profileId)
    toast.success({
      title: 'Provider profile activated',
      message: `${aiProfileName.value} is now active.`,
    })
  } catch (error) {
    aiError.value = String(error?.data?.detail || error?.response?.data?.detail || error?.message || 'Failed to activate provider profile.')
  }
}

const removeAiProviderProfile = async () => {
  if (!aiSelectedProfile.value) return
  if (!window.confirm(`Delete the saved provider profile "${aiSelectedProfile.value.name}"?`)) return
  aiError.value = ''
  try {
    await deleteAiProfile()
    toast.success({ title: 'Provider profile deleted', message: 'The saved provider was removed.' })
  } catch (error) {
    aiError.value = String(error?.data?.detail || error?.response?.data?.detail || error?.message || 'Failed to delete provider profile.')
  }
}

const loadAiModels = async () => {
  aiModelsLoading.value = true
  aiError.value = ''
  aiModelsStatus.value = ''
  try {
    const result = await aiService.listModels(buildAiProviderPayload())
    const models = Array.isArray(result?.models) ? result.models : []
    aiModelOptions.value = models.map(formatAiModelOption).filter(Boolean)
    const sourceSummary = aiModelSourceSummary(models)
    const flagged = aiModelOptions.value.filter(model =>
      model.lifecycle?.status === 'retired'
      || model.compatibility?.status === 'unsupported'
    ).length
    aiModelsStatus.value = aiModelOptions.value.length
      ? `${aiModelOptions.value.length} model${aiModelOptions.value.length === 1 ? '' : 's'} found${sourceSummary ? ` (${sourceSummary})` : ''}.${flagged ? ` ${flagged} unavailable or non-diagnostic models marked.` : ''}`
      : 'No models returned by provider.'
  } catch (error) {
    aiModelOptions.value = []
    aiModelsStatus.value = ''
    aiError.value = String(error?.data?.detail || error?.response?.data?.detail || error?.message || 'Failed to load AI models.')
  } finally {
    aiModelsLoading.value = false
  }
}

const testAiProvider = async () => {
  aiTesting.value = true
  aiError.value = ''
  aiTestResult.value = null
  try {
    const result = await aiService.testProvider(buildAiProviderPayload())
    aiTestResult.value = result || null
    toast.success({ title: 'AI provider test passed', message: result?.response || 'Provider responded.' })
  } catch (error) {
    aiError.value = String(error?.data?.detail || error?.response?.data?.detail || error?.message || 'AI provider test failed.')
  } finally {
    aiTesting.value = false
  }
}

const runAiDiagnosis = async (dryRun = false) => {
  if (!currentServiceName.value) return
  aiLoading.value = true
  aiError.value = ''
  aiAnalysis.value = ''
  aiUsage.value = null
  aiSessionId.value = ''
  try {
    const result = await aiService.diagnose({
      process_name: currentServiceName.value,
      question: aiQuestion.value || '',
      preset: aiSelectedPreset.value || null,
      dry_run: dryRun,
      include_logs: aiSettings.include_logs === true,
      include_service_config: aiSettings.include_service_config === true,
      include_dependency_graph: aiSettings.include_dependency_graph === true,
      include_docs_context: aiSettings.include_docs_context === true,
      include_process_list: aiSettings.include_process_list === true,
      max_log_chars: Number(aiSettings.max_log_chars) || 20000,
      max_docs_chars: Number(aiSettings.max_docs_chars) || 12000,
      window_hours: Number(aiSettings.diagnostic_window_hours) || 24,
      comparison: aiSettings.comparison_mode,
      deep_log_scan: aiSettings.deep_log_scan === true,
      max_log_scan_mb: Number(aiSettings.max_log_scan_mb) || 128,
      include_metrics: aiSettings.include_metrics === true,
      include_change_history: aiSettings.include_change_history === true,
      include_native_diagnostics: aiSettings.include_native_diagnostics === true,
    })
    aiBundle.value = result?.bundle || null
    aiAnalysis.value = result?.analysis || ''
    aiUsage.value = result?.usage || null
    aiSessionId.value = result?.session_id || ''
    aiDryRun.value = result?.dry_run !== false
    aiLastProvider.value = [result?.provider, result?.model].filter(Boolean).join(' / ')
  } catch (error) {
    aiError.value = String(error?.data?.detail || error?.response?.data?.detail || error?.message || 'AI diagnosis failed.')
  } finally {
    aiLoading.value = false
  }
}

const applyAiPreset = (preset) => {
  aiSelectedPreset.value = preset.id
  aiQuestion.value = preset.question
  if (preset.id === 'since_change') aiSettings.comparison_mode = 'since_change'
}

const askAiFollowUp = async (question) => {
  aiFollowUpLoading.value = true
  aiError.value = ''
  try {
    const result = await aiService.followUp({
      session_id: aiSessionId.value,
      question,
    })
    aiAnalysis.value = `${aiAnalysis.value}\n\n---\n\n## Follow-up\n\n**Question:** ${question}\n\n${result?.analysis || ''}`
    aiUsage.value = result?.usage || aiUsage.value
  } catch (error) {
    aiError.value = String(error?.data?.detail || error?.response?.data?.detail || error?.message || 'AI follow-up failed.')
  } finally {
    aiFollowUpLoading.value = false
  }
}

const detectSymlinkRepairSupport = async () => {
  try {
    const caps = await getBackendCapabilities()
    symlinkBackupStorageCapabilities.value = caps
    symlinkRepairSupported.value = !!caps?.symlink_repair
    symlinkRepairAsyncSupported.value = !!caps?.symlink_repair_async
    symlinkManifestBackupSupported.value = !!caps?.symlink_manifest_backup
    symlinkManifestBackupAsyncSupported.value = !!caps?.symlink_manifest_backup_async
    symlinkJobLatestSupported.value = !!caps?.symlink_job_latest
    symlinkManifestRestoreSupported.value = !!caps?.symlink_manifest_restore
    symlinkManifestRestoreAsyncSupported.value = !!caps?.symlink_manifest_restore_async
    symlinkManifestCompareSupported.value = !!caps?.symlink_manifest_compare
    symlinkBackupScheduleSupported.value = !!caps?.symlink_backup_schedule
    symlinkBackupManifestListSupported.value = !!caps?.symlink_backup_manifest_list
    symlinkManifestFileListSupported.value = !!caps?.symlink_manifest_file_list
  } catch (error) {
    symlinkRepairSupported.value = false
    symlinkBackupStorageCapabilities.value = null
    symlinkRepairAsyncSupported.value = false
    symlinkManifestBackupSupported.value = false
    symlinkManifestBackupAsyncSupported.value = false
    symlinkJobLatestSupported.value = false
    symlinkManifestRestoreSupported.value = false
    symlinkManifestRestoreAsyncSupported.value = false
    symlinkManifestCompareSupported.value = false
    symlinkBackupScheduleSupported.value = false
    symlinkBackupManifestListSupported.value = false
    symlinkManifestFileListSupported.value = false
  }
  return symlinkRepairSupported.value
}

const refreshDependencyGraph = async ({ forceCoreReload = false } = {}) => {
  const configKey = currentServiceConfigKey.value
  if (!configKey) return
  dependencyGraphLoading.value = true
  dependencyGraphError.value = ''
  try {
    const processName = currentServiceName.value
    if (processName) {
      const _t0 = performance.now()
      const graphResponse = await processService.getDependencyGraph(processName, dependencyGraphScope.value)
      dependencyGraphFetchMs.value = Math.round(performance.now() - _t0)
      dependencyGraphServer.value = graphResponse || null
      if (graphResponse?.scope) {
        dependencyGraphScope.value = String(graphResponse.scope)
      }
      if (Array.isArray(graphResponse?.core_services)) {
        dependencyGraphCoreServices.value = graphResponse.core_services
      }
      if (Array.isArray(graphResponse?.processes)) {
        dependencyGraphProcesses.value = graphResponse.processes
      }
      if (graphResponse?.statuses && typeof graphResponse.statuses === 'object') {
        dependencyGraphStatusByProcess.value = graphResponse.statuses
      }
      dependencyGraphUpdatedAt.value = graphResponse?.updated_at || new Date().toISOString()
      dependencyGraphLoading.value = false
      return
    }
  } catch (error) {
    dependencyGraphServer.value = null
    const serverDetail = error?.response?.data?.detail || ''
    if (serverDetail) {
      console.warn('Dependency graph backend resolver failed, falling back to client resolver:', serverDetail)
    }
  }

  try {
    const needCore = forceCoreReload || !Array.isArray(dependencyGraphCoreServices.value) || !dependencyGraphCoreServices.value.length
    if (needCore) {
      const coreResponse = await processService.getCoreServices()
      dependencyGraphCoreServices.value = Array.isArray(coreResponse?.core_services) ? coreResponse.core_services : []
    }
    const processesResponse = await processService.fetchProcesses()
    const processes = Array.isArray(processesResponse) ? processesResponse : []
    dependencyGraphProcesses.value = processes

    const relevantProcesses = processes

    const statuses = {}
    await Promise.all(
      relevantProcesses.map(async (entry) => {
        try {
          const detail = await processService.fetchProcessStatusDetails(entry.process_name)
          statuses[entry.process_name] = detail?.status || 'unknown'
        } catch {
          statuses[entry.process_name] = 'unknown'
        }
      })
    )
    dependencyGraphStatusByProcess.value = statuses
    dependencyGraphUpdatedAt.value = new Date().toISOString()
  } catch (error) {
    dependencyGraphServer.value = null
    dependencyGraphError.value = error?.response?.data?.detail || 'Failed to load dependency graph data.'
  } finally {
    dependencyGraphLoading.value = false
  }
}

const copyDependencyGraphJson = async () => {
  if (!dependencyGraphServer.value) return
  try {
    await navigator.clipboard.writeText(JSON.stringify(dependencyGraphServer.value, null, 2))
    toast.success({ title: 'Copied dependency graph JSON to clipboard' })
  } catch {
    toast.error({ title: 'Failed to copy to clipboard' })
  }
}

const renderDependencyGraphMermaid = async () => {
  if (!process.client) return
  if (!dependencyGraphPanelOpen.value || dependencyGraphView.value !== 'flow') return

  dependencyGraphMermaidError.value = ''
  dependencyGraphMermaidRendering.value = true
  try {
    if (!dependencyGraphFlowEdges.value.length) {
      dependencyGraphMermaidSvg.value = ''
      return
    }
    if (!dependencyGraphMermaidEngine) {
      const mod = await import('mermaid')
      dependencyGraphMermaidEngine = mod?.default || mod
      dependencyGraphMermaidEngine.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'dark',
        layout: 'dagre',
        look: 'classic',
      })
    }
    const graphId = `dep-graph-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const rendered = await dependencyGraphMermaidEngine.render(graphId, dependencyGraphMermaidText.value)
    dependencyGraphMermaidSvg.value = rendered?.svg || ''
    if (!dependencyGraphMermaidSvg.value) {
      dependencyGraphMermaidError.value = 'Mermaid returned an empty graph.'
    }
  } catch (error) {
    dependencyGraphMermaidSvg.value = ''
    dependencyGraphMermaidError.value = error?.message || 'Failed to render Mermaid graph.'
  } finally {
    dependencyGraphMermaidRendering.value = false
  }
}

const startDependencyService = async (key = '', processName = '') => {
  const normalized = normalizeName(key || '')
  if (!normalized) return
  const starter = processName
    ? { process_name: processName }
    : dependencyGraphStarterForKey(normalized)
  if (!starter?.process_name) {
    toast.error({ title: 'Dependency start failed', message: 'No process mapped for this dependency.' })
    return
  }
  dependencyGraphActionKey.value = normalized
  try {
    await processService.startProcess(starter.process_name)
    await refreshDependencyGraph({ forceCoreReload: false })
    await getServiceStatus(currentServiceName.value, { includeHealth: true })
    toast.success({ title: 'Dependency started', message: `${starter.process_name} start requested.` })
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.message || 'Start request failed.'
    toast.error({ title: 'Dependency start failed', message: detail })
  } finally {
    dependencyGraphActionKey.value = ''
  }
}

const refreshSymlinkBackupStatus = async () => {
  if (!symlinkBackupScheduleSupported.value || !service.value?.process_name) return
  try {
    const response = await processService.getSymlinkBackupStatus(service.value.process_name)
    symlinkBackupStatus.value = response?.symlink_backup_status ?? symlinkBackupStatus.value
  } catch (error) {
    console.warn('Failed to fetch symlink backup status:', error)
  }
}

const refreshSymlinkBackupManifests = async () => {
  if (!showSymlinkBackupManifestList.value || !service.value?.process_name) return
  symlinkBackupManifestsLoading.value = true
  symlinkBackupManifestsError.value = ''
  try {
    const response = await processService.getSymlinkBackupManifests(service.value.process_name)
    const manifests = Array.isArray(response?.manifests) ? response.manifests : []
    symlinkBackupManifests.value = manifests
    const selected = String(symlinkBackupSelectedManifest.value || '').trim()
    if (!selected || !manifests.some((entry) => entry?.path === selected)) {
      symlinkBackupSelectedManifest.value = manifests[0]?.path || ''
    }
  } catch (error) {
    symlinkBackupManifestsError.value = 'Failed to load scheduled backup manifests.'
    symlinkBackupManifests.value = []
    symlinkBackupSelectedManifest.value = ''
  } finally {
    symlinkBackupManifestsLoading.value = false
  }
}

const refreshSymlinkManifestFiles = async () => {
  symlinkManifestFilesLoading.value = true
  symlinkManifestFilesError.value = ''
  try {
    const context = symlinkBackupStorageSupported.value ? {
      process_name: service.value?.process_name || process_name_param.value,
      ...backupDestinationFields(symlinkBackupStorageCapabilities.value, symlinkManualBackupDestination.value),
    } : {}
    const response = await processService.getSymlinkManifestFiles(context.backup_destination_id ? null : symlinkManifestPath.value, context)
    const files = Array.isArray(response?.files) ? response.files : []
    symlinkManifestFiles.value = files
    const currentPath = String(symlinkManifestPath.value || '').trim()
    if (currentPath && files.some((entry) => entry?.path === currentPath)) {
      symlinkManifestPathPick.value = currentPath
    } else {
      symlinkManifestPathPick.value = CUSTOM_MANIFEST_PATH
    }
  } catch (error) {
    const status = Number(error?.response?.status || 0)
    if (status === 404 || status === 405) {
      // Older backend: keep picker usable with current path + custom only.
      symlinkManifestFileListSupported.value = false
      symlinkManifestFilesError.value = ''
    } else {
      symlinkManifestFilesError.value = 'Failed to load manifest files from this directory.'
    }
    symlinkManifestFiles.value = []
    symlinkManifestPathPick.value = CUSTOM_MANIFEST_PATH
  } finally {
    symlinkManifestFilesLoading.value = false
  }
}

watch(symlinkManualBackupDestination, () => {
  if (String(symlinkManifestPath.value).startsWith('dumb-backup://')) symlinkManifestPath.value = ''
  symlinkManifestRestoreConfirmed.value = false
  symlinkManifestCompareResult.value = null
  symlinkManifestFiles.value = []
  if (symlinkRepairPanelOpen.value && symlinkBackupStorageSupported.value) refreshSymlinkManifestFiles()
})

const parseSymlinkRoots = (value) => {
  const raw = String(value || '')
  const roots = raw
    .split(/[\n,]/g)
    .map((entry) => entry.trim())
    .filter(Boolean)
  return roots.length ? roots : null
}

const getSnapshotRootSlug = (root) => {
  const normalized = String(root || '').trim()
  if (!normalized) return ''
  if (snapshotRootServiceSlugMap[normalized]) return snapshotRootServiceSlugMap[normalized]
  if (normalized.includes('/decypharr')) return 'decypharr'
  if (normalized.includes('/infinidysk')) return 'infinidysk'
  if (normalized.includes('/nzbdav')) return 'nzbdav'
  if (normalized.includes('/clid')) return 'clid'
  if (normalized.includes('/riven')) return 'riven'
  return ''
}

const getSuggestedSnapshotManifestPath = () => {
  const selected = String(symlinkManifestRootSelection.value || '').trim()
  if (selected === SNAPSHOT_ROOT_ALL_DEFAULTS) {
    return `${snapshotManifestBaseDir}/latest.json`
  }
  if (selected === SNAPSHOT_ROOT_CURRENT) {
    const fromCurrentRoot = getSnapshotRootSlug(currentSymlinkRootDefaults.value?.[0] || '')
    const slug = fromCurrentRoot || currentServiceSnapshotSlug.value || 'latest'
    return `${snapshotManifestBaseDir}/${slug}.json`
  }
  if (selected === SNAPSHOT_ROOT_CUSTOM) {
    const customRoots = parseSymlinkRoots(symlinkManifestRoots.value) || []
    if (customRoots.length === 1) {
      const slug = getSnapshotRootSlug(customRoots[0])
      if (slug) return `${snapshotManifestBaseDir}/${slug}.json`
    }
    return `${snapshotManifestBaseDir}/latest.json`
  }
  const slug = getSnapshotRootSlug(selected)
  return `${snapshotManifestBaseDir}/${slug || 'latest'}.json`
}

const isManagedSnapshotManifestPath = (path) =>
  /^\/config\/symlink-repair\/snapshots\/(latest|decypharr|infinidysk|nzbdav|clid|riven|combined)\.json$/i.test(
    String(path || '').trim()
  )

const buildSnapshotRoots = () => {
  const selected = String(symlinkManifestRootSelection.value || '').trim()
  if (selected === SNAPSHOT_ROOT_ALL_DEFAULTS) return null
  if (selected === SNAPSHOT_ROOT_CURRENT) {
    return currentSymlinkRootDefaults.value.length ? currentSymlinkRootDefaults.value : null
  }
  if (selected === SNAPSHOT_ROOT_CUSTOM) {
    const customRoots = parseSymlinkRoots(symlinkManifestRoots.value)
    if (customRoots?.length) return customRoots
    return currentSymlinkRootDefaults.value.length ? currentSymlinkRootDefaults.value : null
  }
  if (selected) return [selected]
  return currentSymlinkRootDefaults.value.length ? currentSymlinkRootDefaults.value : null
}

const resetSymlinkManifestCompare = () => {
  symlinkManifestCompareError.value = ''
  symlinkManifestCompareResult.value = null
}

const symlinkManifestCompareActionLabel = (action = '') => {
  const value = String(action || '').trim().toLowerCase()
  if (value === 'create') return 'Create'
  if (value === 'overwrite') return 'Overwrite'
  if (value === 'skip_unchanged') return 'Skip unchanged'
  if (value === 'skip_existing') return 'Skip existing'
  if (value === 'skip_missing_target') return 'Skip missing target'
  return value || 'Unknown'
}

const symlinkManifestCompareActionClass = (action = '') => {
  const value = String(action || '').trim().toLowerCase()
  if (value === 'create' || value === 'overwrite') return 'border-emerald-600/40 bg-emerald-900/30 text-emerald-200'
  if (value === 'skip_unchanged') return 'border-sky-600/40 bg-sky-900/30 text-sky-200'
  if (value === 'skip_existing') return 'border-amber-600/40 bg-amber-900/30 text-amber-200'
  if (value === 'skip_missing_target') return 'border-rose-600/40 bg-rose-900/30 text-rose-200'
  return 'border-slate-600/40 bg-slate-900/30 text-slate-200'
}

const symlinkJobStorageKey = (operation = 'symlink_manifest_backup') => {
  const processName = String(service.value?.process_name || process_name_param.value || '').trim()
  return processName ? `dumb:symlink-job:${operation}:${processName}` : ''
}

const getCurrentProcessName = () =>
  String(service.value?.process_name || process_name_param.value || '').trim()

const setStoredSymlinkJobId = (jobId, operation = 'symlink_manifest_backup') => {
  if (typeof window === 'undefined') return
  const key = symlinkJobStorageKey(operation)
  if (!key) return
  if (!jobId) {
    window.localStorage.removeItem(key)
    return
  }
  window.localStorage.setItem(key, String(jobId))
}

const getStoredSymlinkJobId = (operation = 'symlink_manifest_backup') => {
  if (typeof window === 'undefined') return ''
  const key = symlinkJobStorageKey(operation)
  if (!key) return ''
  return String(window.localStorage.getItem(key) || '').trim()
}

const normalizeSymlinkOperation = (operation = '') => {
  const op = String(operation || '').trim().toLowerCase()
  if (op === 'symlink_repair') return 'symlink_repair'
  if (op === 'symlink_manifest_restore') return 'symlink_manifest_restore'
  return 'symlink_manifest_backup'
}

const symlinkOperationLabel = (operation = '') => {
  const op = normalizeSymlinkOperation(operation)
  if (op === 'symlink_repair') return 'Symlink repair'
  if (op === 'symlink_manifest_restore') return 'Manifest restore'
  return 'Manifest backup'
}

const clonePayload = (value) => {
  if (value == null) return null
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return null
  }
}

const symlinkJobHistoryEntryKey = (entry = {}) => {
  return [
    normalizeSymlinkOperation(entry?.operation),
    String(entry?.process_name || '').trim(),
    String(entry?.job_id || '').trim(),
    String(entry?.status || '').trim().toLowerCase(),
    String(entry?.updated_at_iso || '').trim(),
  ].join('::')
}

const persistSymlinkJobHistory = () => {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      SYMLINK_JOB_HISTORY_GLOBAL_KEY,
      JSON.stringify((Array.isArray(symlinkJobHistory.value) ? symlinkJobHistory.value : []).slice(0, SYMLINK_JOB_HISTORY_LIMIT))
    )
  } catch {}
}

const loadSymlinkJobHistory = () => {
  if (typeof window === 'undefined') return
  const merged = []
  const seen = new Set()
  const pushEntries = (entries) => {
    if (!Array.isArray(entries)) return
    for (const rawEntry of entries) {
      if (!rawEntry || typeof rawEntry !== 'object') continue
      const key = symlinkJobHistoryEntryKey(rawEntry)
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(rawEntry)
    }
  }
  try {
    const globalRaw = window.localStorage.getItem(SYMLINK_JOB_HISTORY_GLOBAL_KEY)
    if (globalRaw) {
      pushEntries(JSON.parse(globalRaw))
    }
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i)
      if (!key || key === SYMLINK_JOB_HISTORY_GLOBAL_KEY) continue
      if (!key.startsWith(SYMLINK_JOB_HISTORY_PREFIX)) continue
      const raw = window.localStorage.getItem(key)
      if (!raw) continue
      try {
        pushEntries(JSON.parse(raw))
      } catch {}
    }
    merged.sort((a, b) =>
      Date.parse(String(b?.updated_at_iso || '')) - Date.parse(String(a?.updated_at_iso || ''))
    )
    symlinkJobHistory.value = merged.slice(0, SYMLINK_JOB_HISTORY_LIMIT)
    // Write migrated view back to the canonical global key.
    persistSymlinkJobHistory()
  } catch {
    symlinkJobHistory.value = []
  }
  symlinkJobHistoryLoaded.value = true
}

const addSymlinkJobHistoryEntry = (entry = {}) => {
  const normalizedOperation = normalizeSymlinkOperation(entry.operation)
  const now = new Date().toISOString()
  const next = {
    operation: normalizedOperation,
    operation_label: symlinkOperationLabel(normalizedOperation),
    process_name: String(entry.process_name || getCurrentProcessName()).trim(),
    status: String(entry.status || 'unknown').trim().toLowerCase() || 'unknown',
    message: String(entry.message || '').trim(),
    job_id: String(entry.job_id || '').trim(),
    error: entry.error ? String(entry.error) : '',
    payload: clonePayload(entry.payload),
    progress: clonePayload(entry.progress),
    result: clonePayload(entry.result),
    updated_at_iso: String(entry.updated_at_iso || now),
  }
  symlinkJobHistory.value = [next, ...(Array.isArray(symlinkJobHistory.value) ? symlinkJobHistory.value : [])]
    .slice(0, SYMLINK_JOB_HISTORY_LIMIT)
  persistSymlinkJobHistory()
}

const setSymlinkActiveJob = (operation = '', job = null) => {
  const normalizedOperation = normalizeSymlinkOperation(operation)
  if (!job) {
    symlinkActiveJobs[normalizedOperation] = null
    return
  }
  symlinkActiveJobs[normalizedOperation] = {
    operation: normalizedOperation,
    operation_label: symlinkOperationLabel(normalizedOperation),
    process_name: String(job?.process_name || getCurrentProcessName()).trim(),
    job_id: String(job?.job_id || '').trim(),
    status: String(job?.status || '').trim().toLowerCase() || 'unknown',
    progress: clonePayload(job?.progress || null),
    updated_at_iso: new Date().toISOString(),
  }
}

const isSymlinkCapableProcess = (processEntry = {}) => {
  const configKey = normalizeName(processEntry?.config_key || processEntry?.configKey || '')
  if (configKey) return SYMLINK_SERVICE_KEYS.has(configKey)
  const processName = normalizeName(processEntry?.process_name || processEntry?.name || processEntry?.display_name || '')
  if (!processName) return false
  return processName.includes('decypharr')
    || processName.includes('infinidysk')
    || processName.includes('nzbdav')
    || processName.includes('riven')
    || processName.includes('clid')
    || processName.includes('clidebrid')
    || processName.includes('clyde')
}

const discoverGlobalSymlinkActiveJobs = async () => {
  const operations = ['symlink_repair', 'symlink_manifest_backup', 'symlink_manifest_restore']
    .filter((operation) => isSymlinkOperationAsyncSupported(operation))
  if (!operations.length) {
    symlinkDiscoveredActiveJobs.value = []
    return
  }

  let processes = []
  try {
    processes = await processService.fetchProcesses()
  } catch {
    symlinkDiscoveredActiveJobs.value = []
    return
  }
  const processNames = (Array.isArray(processes) ? processes : [])
    .filter((entry) => isSymlinkCapableProcess(entry))
    .map((entry) => String(entry?.process_name || entry?.name || '').trim())
    .filter(Boolean)
  if (!processNames.length) {
    symlinkDiscoveredActiveJobs.value = []
    return
  }

  const jobLookups = []
  for (const processName of processNames) {
    for (const operation of operations) {
      jobLookups.push(
        processService.getLatestSymlinkJob(processName, operation, true)
          .then((response) => ({ processName, operation, response }))
          .catch(() => null)
      )
    }
  }

  const resolved = await Promise.all(jobLookups)
  const nextRows = []
  for (const lookup of resolved) {
    if (!lookup?.response) continue
    const normalizedOperation = normalizeSymlinkOperation(lookup.operation)
    const candidate = lookup.response?.job && typeof lookup.response.job === 'object'
      ? lookup.response.job
      : lookup.response
    const status = String(candidate?.status || '').trim().toLowerCase()
    if (!['queued', 'running'].includes(status)) continue
    nextRows.push({
      operation: normalizedOperation,
      operation_label: symlinkOperationLabel(normalizedOperation),
      process_name: String(candidate?.process_name || lookup.processName || '').trim(),
      job_id: String(candidate?.job_id || '').trim(),
      status,
      progress: clonePayload(candidate?.progress || null),
      updated_at_iso: String(
        candidate?.updated_at_iso
        || candidate?.updated_at
        || candidate?.last_updated
        || new Date().toISOString()
      ),
    })
  }

  nextRows.sort((a, b) => {
    const bTs = parseTimestampToMs(b?.updated_at_iso) || 0
    const aTs = parseTimestampToMs(a?.updated_at_iso) || 0
    return bTs - aTs
  })
  symlinkDiscoveredActiveJobs.value = nextRows
}

const clearSymlinkFailedHistory = () => {
  symlinkJobHistory.value = (Array.isArray(symlinkJobHistory.value) ? symlinkJobHistory.value : [])
    .filter((entry) => String(entry?.status || '').toLowerCase() !== 'error')
  persistSymlinkJobHistory()
}

const clearSymlinkJobHistory = () => {
  symlinkJobHistory.value = []
  persistSymlinkJobHistory()
}

const runSymlinkJobRetry = async (entry = null) => {
  const operation = normalizeSymlinkOperation(entry?.operation)
  if (operation === 'symlink_repair') {
    await runSymlinkRepair(false)
    return
  }
  if (operation === 'symlink_manifest_restore') {
    await runSymlinkManifestRestore()
    return
  }
  await runSymlinkManifestBackup()
}

const symlinkActiveJobList = computed(() =>
  (() => {
    const live = ['symlink_repair', 'symlink_manifest_backup', 'symlink_manifest_restore']
    .map((op) => symlinkActiveJobs[op])
    .filter((entry) => entry && ['queued', 'running'].includes(String(entry.status || '').toLowerCase()))
    const discovered = (Array.isArray(symlinkDiscoveredActiveJobs.value) ? symlinkDiscoveredActiveJobs.value : [])
      .filter((entry) => ['queued', 'running'].includes(String(entry?.status || '').toLowerCase()))
    const historic = (Array.isArray(symlinkJobHistory.value) ? symlinkJobHistory.value : [])
      .filter((entry) => ['queued', 'running'].includes(String(entry?.status || '').toLowerCase()))
      .map((entry) => ({
        operation: normalizeSymlinkOperation(entry.operation),
        operation_label: symlinkOperationLabel(entry.operation),
        process_name: String(entry.process_name || '').trim(),
        job_id: String(entry.job_id || '').trim(),
        status: String(entry.status || '').trim().toLowerCase(),
        progress: clonePayload(entry.progress || null),
        updated_at_iso: entry.updated_at_iso,
      }))
    const dedup = new Map()
    for (const row of [...live, ...discovered, ...historic]) {
      const key = row.job_id
        ? `job:${row.job_id}`
        : `${row.operation}:${row.process_name}:${row.updated_at_iso || ''}`
      if (!dedup.has(key)) dedup.set(key, row)
    }
    return Array.from(dedup.values()).sort((a, b) => {
      const bTs = parseTimestampToMs(b?.updated_at_iso) || 0
      const aTs = parseTimestampToMs(a?.updated_at_iso) || 0
      return bTs - aTs
    })
  })()
)

const symlinkRecentJobHistory = computed(() =>
  (Array.isArray(symlinkJobHistory.value) ? symlinkJobHistory.value : [])
    .filter((entry) => {
      const status = String(entry?.status || '').toLowerCase()
      return status === 'completed' || status === 'error'
    })
    .slice(0, 10)
)

const symlinkHasJobErrors = computed(() =>
  (Array.isArray(symlinkJobHistory.value) ? symlinkJobHistory.value : [])
    .some((entry) => String(entry?.status || '').toLowerCase() === 'error')
)

const refreshSymlinkJobCenter = async () => {
  if (symlinkJobCenterRefreshing.value) return
  symlinkJobCenterRefreshing.value = true
  try {
    await discoverGlobalSymlinkActiveJobs()
    const entries = Array.isArray(symlinkJobHistory.value) ? symlinkJobHistory.value : []
    const nextEntries = []
    for (const entry of entries) {
      const status = String(entry?.status || '').toLowerCase()
      if (!['queued', 'running'].includes(status) || !entry?.job_id) {
        nextEntries.push(entry)
        continue
      }
      try {
        const job = await processService.getSymlinkJobStatus(entry.job_id)
        const nextStatus = String(job?.status || status).toLowerCase()
        nextEntries.push({
          ...entry,
          status: nextStatus,
          progress: clonePayload(job?.progress || entry?.progress || null),
          result: clonePayload(job?.result || entry?.result || null),
          error: job?.error?.message || entry?.error || '',
          updated_at_iso: new Date().toISOString(),
        })
      } catch {
        nextEntries.push(entry)
      }
    }
    symlinkJobHistory.value = nextEntries
      .sort((a, b) => Date.parse(String(b?.updated_at_iso || '')) - Date.parse(String(a?.updated_at_iso || '')))
      .slice(0, SYMLINK_JOB_HISTORY_LIMIT)
    persistSymlinkJobHistory()
  } finally {
    symlinkJobCenterRefreshing.value = false
  }
}

const clearSymlinkJobCenterTimer = () => {
  if (!symlinkJobCenterTimer) return
  clearInterval(symlinkJobCenterTimer)
  symlinkJobCenterTimer = null
}

const startSymlinkJobCenterTimer = () => {
  if (symlinkJobCenterTimer) return
  symlinkJobCenterTimer = setInterval(() => {
    if (document.hidden || !symlinkRepairPanelOpen.value || !symlinkJobCenterOpen.value) return
    if (!symlinkActiveJobList.value.length) return
    refreshSymlinkJobCenter()
  }, 5000)
}

const isSymlinkOperationAsyncSupported = (operation = 'symlink_manifest_backup') => {
  if (operation === 'symlink_manifest_backup') return symlinkManifestBackupAsyncSupported.value
  if (operation === 'symlink_manifest_restore') return symlinkManifestRestoreAsyncSupported.value
  if (operation === 'symlink_repair') return symlinkRepairAsyncSupported.value
  return false
}

const applySymlinkJobState = (job, operation = 'symlink_manifest_backup') => {
  const normalizedOperation = normalizeSymlinkOperation(operation)
  setSymlinkActiveJob(normalizedOperation, job)
  if (operation === 'symlink_repair') {
    symlinkRepairJobState.value = String(job?.status || '').trim()
    symlinkRepairJobProgress.value = job?.progress || null
    return
  }
  symlinkManifestJobId.value = String(job?.job_id || '').trim()
  symlinkManifestJobState.value = String(job?.status || '').trim()
  symlinkManifestJobProgress.value = job?.progress || null
}

const pollSymlinkManifestJob = async (jobId, operation = 'symlink_manifest_backup', timeoutMs = 60 * 60 * 1000) => {
  const normalizedOperation = normalizeSymlinkOperation(operation)
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    const job = await processService.getSymlinkJobStatus(jobId)
    applySymlinkJobState(job, operation)
    const status = String(job?.status || '').toLowerCase()
    if (status === 'queued' || status === 'running') {
      await new Promise((resolve) => setTimeout(resolve, 2000))
      continue
    }
        if (status === 'error') {
          setStoredSymlinkJobId('', operation)
          setSymlinkActiveJob(normalizedOperation, null)
          addSymlinkJobHistoryEntry({
            operation: normalizedOperation,
            status,
            job_id: jobId,
            error: job?.error?.message || 'Symlink job failed.',
            progress: job?.progress,
            result: job?.result,
            updated_at_iso: new Date().toISOString(),
          })
          const fallbackMessage = operation === 'symlink_repair'
            ? 'Symlink repair job failed.'
            : operation === 'symlink_manifest_restore'
              ? 'Symlink manifest restore job failed.'
              : 'Symlink manifest backup job failed.'
          throw new Error(job?.error?.message || fallbackMessage)
        }
        if (status === 'completed') {
          setStoredSymlinkJobId('', operation)
          setSymlinkActiveJob(normalizedOperation, null)
          addSymlinkJobHistoryEntry({
            operation: normalizedOperation,
            status,
            job_id: jobId,
            message: 'Background job completed.',
            progress: job?.progress,
            result: job?.result || job,
            updated_at_iso: new Date().toISOString(),
          })
          return job?.result || job
        }
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
  const timeoutMessage = operation === 'symlink_repair'
    ? 'Timed out waiting for symlink repair to complete.'
    : operation === 'symlink_manifest_restore'
      ? 'Timed out waiting for symlink manifest restore to complete.'
      : 'Timed out waiting for symlink manifest backup to complete.'
  setSymlinkActiveJob(normalizedOperation, null)
  addSymlinkJobHistoryEntry({
    operation: normalizedOperation,
    status: 'error',
    job_id: jobId,
    error: timeoutMessage,
    updated_at_iso: new Date().toISOString(),
  })
  throw new Error(timeoutMessage)
}

const resumeSymlinkManifestJob = async (operation = 'symlink_manifest_backup') => {
  const isBackup = operation === 'symlink_manifest_backup'
  const isRestore = operation === 'symlink_manifest_restore'
  const isRepair = operation === 'symlink_repair'
  const asyncSupported = isSymlinkOperationAsyncSupported(operation)
  if (!asyncSupported || !service.value?.process_name) return
  let jobId = getStoredSymlinkJobId(operation)
  if (!jobId && symlinkJobLatestSupported.value) {
    try {
      const latest = await processService.getLatestSymlinkJob(
        service.value.process_name,
        operation,
        true
      )
      jobId = String(latest?.job?.job_id || '').trim()
    } catch {
      jobId = ''
    }
  }
  if (!jobId) return
  setStoredSymlinkJobId(jobId, operation)
  addSymlinkJobHistoryEntry({
    operation,
    status: 'running',
    job_id: jobId,
    message: 'Resumed polling existing background job.',
    updated_at_iso: new Date().toISOString(),
  })
  if (isRepair) {
    symlinkRepairLoading.value = true
    symlinkRepairError.value = ''
  } else {
    symlinkManifestLoading.value = true
    symlinkManifestError.value = ''
  }
  try {
    const result = await pollSymlinkManifestJob(jobId, operation)
    if (isRepair) {
      symlinkRepairResult.value = result
      const changedCount = Number((result?.changed || 0) + (result?.moved || 0) + (result?.copied || 0))
      const dryRun = !!result?.dry_run
      toast.success({
        title: dryRun ? 'Repair dry run complete' : 'Repair apply complete',
        message: `${changedCount} symlink${changedCount === 1 ? '' : 's'} ${dryRun ? 'would be changed' : 'changed'}.`
      })
    } else if (isBackup) {
      symlinkManifestResult.value = result
      await refreshSymlinkManifestFiles()
      await refreshSymlinkBackupManifests()
      toast.success({
        title: 'Manifest backup complete',
        message: `${Number(result?.recorded_entries || 0)} symlink entries written.`
      })
    } else if (isRestore) {
      symlinkManifestResult.value = result
      await refreshSymlinkManifestFiles()
      await refreshSymlinkBackupManifests()
      const dryRun = !!result?.dry_run
      toast.success({
        title: dryRun ? 'Restore dry run complete' : 'Manifest restore complete',
        message: `${Number(result?.restored || 0)} symlink${Number(result?.restored || 0) === 1 ? '' : 's'} ${dryRun ? 'would be restored' : 'restored'}.`
      })
    }
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.message
    if (isRepair) {
      symlinkRepairError.value = detail || 'Symlink repair failed.'
      toast.error({ title: 'Symlink repair failed', message: symlinkRepairError.value })
    } else if (isBackup) {
      symlinkManifestError.value = detail || 'Symlink manifest backup failed.'
      toast.error({ title: 'Manifest backup failed', message: symlinkManifestError.value })
    } else if (isRestore) {
      symlinkManifestError.value = detail || 'Symlink manifest restore failed.'
      toast.error({ title: 'Manifest restore failed', message: symlinkManifestError.value })
    }
  } finally {
    if (isRepair) {
      symlinkRepairLoading.value = false
    } else {
      symlinkManifestLoading.value = false
    }
  }
}

const applySymlinkPathPick = (pickRef, targetRef) => {
  const selected = String(pickRef.value || '').trim()
  if (!selected || selected === CUSTOM_SYMLINK_PATH) return
  targetRef.value = selected
}

const setSymlinkValueAndPick = (value, options, pickRef, targetRef) => {
  const nextValue = String(value || '').trim()
  targetRef.value = nextValue
  pickRef.value = options.includes(nextValue) ? nextValue : CUSTOM_SYMLINK_PATH
}

const applySymlinkRepairPlaybookDefaults = (playbook) => {
  const selected = String(playbook || '').trim()
  if (selected === PLAYBOOK_MOVE_INDIVIDUAL_TO_COMBINED) {
    setSymlinkValueAndPick(currentSymlinkRootDefaults.value?.[0] || '', symlinkRootPathOptions, symlinkRepairFromRootPick, symlinkRepairFromRoot)
    setSymlinkValueAndPick('/mnt/debrid/combined_symlinks', symlinkRootPathOptions, symlinkRepairToRootPick, symlinkRepairToRoot)
    symlinkRepairCopyInsteadOfMove.value = false
    return
  }
  if (selected === PLAYBOOK_COPY_CLID_TO_DECYPHARR) {
    setSymlinkValueAndPick('/mnt/debrid/clid_symlinks', symlinkRootPathOptions, symlinkRepairFromRootPick, symlinkRepairFromRoot)
    setSymlinkValueAndPick('/mnt/debrid/decypharr_symlinks', symlinkRootPathOptions, symlinkRepairToRootPick, symlinkRepairToRoot)
    symlinkRepairCopyInsteadOfMove.value = true
    return
  }
  if (selected === PLAYBOOK_MOVE_CLID_TO_DECYPHARR) {
    setSymlinkValueAndPick('/mnt/debrid/clid_symlinks', symlinkRootPathOptions, symlinkRepairFromRootPick, symlinkRepairFromRoot)
    setSymlinkValueAndPick('/mnt/debrid/decypharr_symlinks', symlinkRootPathOptions, symlinkRepairToRootPick, symlinkRepairToRoot)
    symlinkRepairCopyInsteadOfMove.value = false
    return
  }
  if (selected === PLAYBOOK_RETARGET_CLID_MOUNT_TO_DECYPHARR) {
    setSymlinkValueAndPick('/mnt/debrid/clid', symlinkPrefixPathOptions, symlinkRepairFromPrefixPick, symlinkRepairFromPrefix)
    setSymlinkValueAndPick('/mnt/debrid/decypharr/__all__', symlinkPrefixPathOptions, symlinkRepairToPrefixPick, symlinkRepairToPrefix)
    symlinkRepairRoots.value = '/mnt/debrid/clid_symlinks'
    return
  }
}

const addSymlinkRootFromPick = () => {
  const selected = String(symlinkRepairRootsPick.value || '').trim()
  if (!selected) return
  const roots = parseSymlinkRoots(symlinkRepairRoots.value) || []
  if (!roots.includes(selected)) roots.push(selected)
  symlinkRepairRoots.value = roots.join('\n')
  symlinkRepairRootsPick.value = ''
}

const createDefaultRepairBackupPath = () => {
  const name = String(service.value?.process_name || process_name_param.value || 'service')
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'service'
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`
  return `/config/symlink-repair/repair-manifests/${slug}-${stamp}.json`
}

watch(symlinkRepairPlaybook, (playbook) => {
  applySymlinkRepairPlaybookDefaults(playbook)
}, { immediate: true })

watch(currentSymlinkRootDefaults, () => {
  if (String(symlinkRepairPlaybook.value || '') !== PLAYBOOK_MOVE_INDIVIDUAL_TO_COMBINED) return
  applySymlinkRepairPlaybookDefaults(PLAYBOOK_MOVE_INDIVIDUAL_TO_COMBINED)
})

watch(currentSymlinkRootDefaults, (defaults) => {
  const hasCurrent = Array.isArray(defaults) && defaults.length > 0
  const selected = String(symlinkManifestRootSelection.value || '').trim()
  if (!selected || selected === SNAPSHOT_ROOT_CURRENT || selected === SNAPSHOT_ROOT_ALL_DEFAULTS) {
    symlinkManifestRootSelection.value = hasCurrent ? SNAPSHOT_ROOT_CURRENT : SNAPSHOT_ROOT_ALL_DEFAULTS
  }
}, { immediate: true })

watch(symlinkManifestPathPick, (path) => {
  const nextPath = String(path || '').trim()
  if (!nextPath || nextPath === CUSTOM_MANIFEST_PATH) return
  symlinkManifestPath.value = nextPath
})

watch(symlinkManifestPath, (path) => {
  const nextPath = String(path || '').trim()
  if (!nextPath) {
    symlinkManifestPathPick.value = CUSTOM_MANIFEST_PATH
    return
  }
  if (!symlinkManifestFiles.value.some((entry) => entry?.path === nextPath)) {
    symlinkManifestPathPick.value = CUSTOM_MANIFEST_PATH
  } else {
    symlinkManifestPathPick.value = nextPath
  }
})

watch([symlinkManifestPath, symlinkManifestRestoreOverwriteExisting, symlinkManifestRestoreBroken], () => {
  resetSymlinkManifestCompare()
})

watch(
  [symlinkManifestRootSelection, currentSymlinkRootDefaults, symlinkManifestRoots],
  () => {
    const currentPath = String(symlinkManifestPath.value || '').trim()
    if (currentPath && !isManagedSnapshotManifestPath(currentPath)) return
    symlinkManifestPath.value = getSuggestedSnapshotManifestPath()
  },
  { immediate: true }
)

const buildSymlinkRepairPayload = (dryRun) => {
  const payload = {
    dry_run: !!dryRun,
    include_broken: !!symlinkRepairIncludeBroken.value
  }

  const playbook = String(symlinkRepairPlaybook.value || '').trim()
  if (symlinkRepairIsRootMigrationMode.value) {
    const fromRoot = String(symlinkRepairFromRoot.value || '').trim()
    const toRoot = String(symlinkRepairToRoot.value || '').trim()
    if (!fromRoot || !toRoot) {
      throw new Error('Both from/to roots are required for root migration.')
    }
    payload.root_migrations = [{ from_root: fromRoot, to_root: toRoot }]
    payload.overwrite_existing = !!symlinkRepairOverwriteExisting.value
    payload.copy_instead_of_move = !!symlinkRepairCopyInsteadOfMove.value
  } else if (symlinkRepairIsPresetMode.value) {
    const roots = parseSymlinkRoots(symlinkRepairRoots.value)
    payload.roots = roots || currentSymlinkRootDefaults.value
    payload.presets = [PLAYBOOK_DECYPHARR_PRESET]
  } else if (symlinkRepairIsPrefixMode.value) {
    const roots = parseSymlinkRoots(symlinkRepairRoots.value)
    payload.roots = roots || currentSymlinkRootDefaults.value
    const fromPrefix = String(symlinkRepairFromPrefix.value || '').trim()
    const toPrefix = String(symlinkRepairToPrefix.value || '').trim()
    if (!fromPrefix || !toPrefix) {
      throw new Error('Both from/to prefixes are required for a custom rule.')
    }
    payload.rewrite_rules = [{ from_prefix: fromPrefix, to_prefix: toPrefix }]
  } else {
    throw new Error(`Unsupported symlink repair playbook: ${playbook || 'none'}`)
  }

  if (!dryRun && symlinkRepairAutoBackup.value) {
    const backupPath = String(symlinkRepairBackupPath.value || '').trim() || createDefaultRepairBackupPath()
    payload.backup_path = backupPath
  } else {
    const backupPath = String(symlinkRepairBackupPath.value || '').trim()
    if (backupPath) payload.backup_path = backupPath
  }
  return payload
}

const runSymlinkRepair = async (dryRun) => {
  symlinkRepairError.value = ''
  symlinkRepairResult.value = null
  symlinkRepairJobState.value = ''
  symlinkRepairJobProgress.value = null
  symlinkRepairLoading.value = true
  try {
    if (!dryRun && !symlinkRepairApplyConfirmed.value) {
      throw new Error('Enable "I understand this will relink symlinks" before apply.')
    }
    const payload = buildSymlinkRepairPayload(dryRun)
    payload.process_name = service.value?.process_name || process_name_param.value
    symlinkLastPayloadByOperation.symlink_repair = clonePayload(payload)
    const useAsyncApply = !dryRun && symlinkRepairAsyncSupported.value
    const result = useAsyncApply
      ? await (async () => {
          const queued = await processService.runSymlinkRepairAsync(payload)
          const jobId = String(queued?.job_id || '').trim()
          if (!jobId) throw new Error('Symlink repair job did not return a job id.')
          setStoredSymlinkJobId(jobId, 'symlink_repair')
          setSymlinkActiveJob('symlink_repair', { job_id: jobId, status: 'queued', progress: null })
          addSymlinkJobHistoryEntry({
            operation: 'symlink_repair',
            status: 'queued',
            job_id: jobId,
            message: dryRun ? 'Dry-run repair queued.' : 'Repair apply queued.',
            payload,
            updated_at_iso: new Date().toISOString(),
          })
          return pollSymlinkManifestJob(jobId, 'symlink_repair')
        })()
      : await processService.runSymlinkRepair(payload)
    if (!useAsyncApply) {
      addSymlinkJobHistoryEntry({
        operation: 'symlink_repair',
        status: 'completed',
        message: dryRun ? 'Dry-run repair completed.' : 'Repair apply completed.',
        payload,
        result,
        updated_at_iso: new Date().toISOString(),
      })
    }
    symlinkRepairResult.value = result
    const changed = Number((result?.changed || 0) + (result?.moved || 0) + (result?.copied || 0))
    const mode = dryRun ? 'Dry run' : 'Repair apply'
    toast.success({
      title: `${mode} complete`,
      message: `${changed} symlink${changed === 1 ? '' : 's'} ${dryRun ? 'would be changed' : 'changed'}.`
    })
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.message
    symlinkRepairError.value = detail || 'Symlink repair request failed.'
    addSymlinkJobHistoryEntry({
      operation: 'symlink_repair',
      status: 'error',
      error: symlinkRepairError.value,
      payload: symlinkLastPayloadByOperation.symlink_repair,
      updated_at_iso: new Date().toISOString(),
    })
    toast.error({ title: 'Symlink repair failed', message: symlinkRepairError.value })
  } finally {
    symlinkRepairLoading.value = false
  }
}

const runSymlinkManifestBackup = async () => {
  symlinkManifestError.value = ''
  symlinkManifestResult.value = null
  symlinkManifestJobState.value = ''
  symlinkManifestJobProgress.value = null
  symlinkManifestLoading.value = true
  try {
    const roots = buildSnapshotRoots()
    const payload = symlinkBackupPayload({ capabilities: symlinkBackupStorageCapabilities.value,
      destination: symlinkManualBackupDestination.value, processName: service.value?.process_name || process_name_param.value,
      path: symlinkManifestPath.value, includeBroken: !!symlinkManifestIncludeBroken.value, roots })
    symlinkLastPayloadByOperation.symlink_manifest_backup = clonePayload(payload)
    let result = null
    if (symlinkManifestBackupAsyncSupported.value) {
      const queued = await processService.runSymlinkManifestBackupAsync(payload)
      const jobId = String(queued?.job_id || '').trim()
      if (!jobId) throw new Error('Symlink backup job did not return a job id.')
      setStoredSymlinkJobId(jobId, 'symlink_manifest_backup')
      setSymlinkActiveJob('symlink_manifest_backup', { job_id: jobId, status: 'queued', progress: null })
      addSymlinkJobHistoryEntry({
        operation: 'symlink_manifest_backup',
        status: 'queued',
        job_id: jobId,
        message: 'Manifest backup queued.',
        payload,
        updated_at_iso: new Date().toISOString(),
      })
      result = await pollSymlinkManifestJob(jobId, 'symlink_manifest_backup')
    } else {
      result = await processService.runSymlinkManifestBackup(payload)
      addSymlinkJobHistoryEntry({
        operation: 'symlink_manifest_backup',
        status: 'completed',
        message: 'Manifest backup completed.',
        payload,
        result,
        updated_at_iso: new Date().toISOString(),
      })
    }
    symlinkManifestResult.value = result
    if (typeof result?.backup_manifest === 'string') symlinkManifestPath.value = result.backup_manifest
    await refreshSymlinkManifestFiles()
    await refreshSymlinkBackupManifests()
    toast.success({
      title: 'Manifest backup complete',
      message: `${Number(result?.recorded_entries || 0)} symlink entries written.`
    })
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.message
    symlinkManifestError.value = detail || 'Symlink manifest backup failed.'
    addSymlinkJobHistoryEntry({
      operation: 'symlink_manifest_backup',
      status: 'error',
      error: symlinkManifestError.value,
      payload: symlinkLastPayloadByOperation.symlink_manifest_backup,
      updated_at_iso: new Date().toISOString(),
    })
    toast.error({ title: 'Manifest backup failed', message: symlinkManifestError.value })
  } finally {
    symlinkManifestLoading.value = false
  }
}

const runSymlinkManifestRestore = async (manifestPathOverride = null) => {
  symlinkManifestError.value = ''
  symlinkManifestResult.value = null
  symlinkManifestLoading.value = true
  try {
    const overridePath = typeof manifestPathOverride === 'string'
      ? manifestPathOverride
      : null
    const manifestPath = String(overridePath || symlinkManifestPath.value || '').trim()
    if (!manifestPath) throw new Error('Manifest path is required for restore.')
    symlinkManifestPath.value = manifestPath
    const dryRun = !!symlinkManifestRestoreDryRun.value
    if (!dryRun && !symlinkManifestRestoreConfirmed.value) {
      throw new Error('Enable restore confirmation before apply restore.')
    }
    const payload = {
      process_name: service.value?.process_name || process_name_param.value,
      manifest_path: manifestPath,
      dry_run: dryRun,
      overwrite_existing: !!symlinkManifestRestoreOverwriteExisting.value,
      restore_broken: !!symlinkManifestRestoreBroken.value
    }
    Object.assign(payload, backupDestinationFields(symlinkBackupStorageCapabilities.value,
      overridePath ? service.value?.config?.backup_destination_id : symlinkManualBackupDestination.value))
    symlinkLastPayloadByOperation.symlink_manifest_restore = clonePayload(payload)
    let result = null
    if (symlinkManifestRestoreAsyncSupported.value) {
      const queued = await processService.runSymlinkManifestRestoreAsync(payload)
      const jobId = String(queued?.job_id || '').trim()
      if (!jobId) throw new Error('Symlink restore job did not return a job id.')
      setStoredSymlinkJobId(jobId, 'symlink_manifest_restore')
      setSymlinkActiveJob('symlink_manifest_restore', { job_id: jobId, status: 'queued', progress: null })
      addSymlinkJobHistoryEntry({
        operation: 'symlink_manifest_restore',
        status: 'queued',
        job_id: jobId,
        message: dryRun ? 'Manifest restore dry run queued.' : 'Manifest restore apply queued.',
        payload,
        updated_at_iso: new Date().toISOString(),
      })
      result = await pollSymlinkManifestJob(jobId, 'symlink_manifest_restore')
    } else {
      result = await processService.runSymlinkManifestRestore(payload)
      addSymlinkJobHistoryEntry({
        operation: 'symlink_manifest_restore',
        status: 'completed',
        message: dryRun ? 'Manifest restore dry run completed.' : 'Manifest restore apply completed.',
        payload,
        result,
        updated_at_iso: new Date().toISOString(),
      })
    }
    symlinkManifestResult.value = result
    await refreshSymlinkManifestFiles()
    await refreshSymlinkBackupManifests()
    toast.success({
      title: dryRun ? 'Restore dry run complete' : 'Manifest restore complete',
      message: `${Number(result?.restored || 0)} symlink${Number(result?.restored || 0) === 1 ? '' : 's'} ${dryRun ? 'would be restored' : 'restored'}.`
    })
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.message
    symlinkManifestError.value = detail || 'Symlink manifest restore failed.'
    addSymlinkJobHistoryEntry({
      operation: 'symlink_manifest_restore',
      status: 'error',
      error: symlinkManifestError.value,
      payload: symlinkLastPayloadByOperation.symlink_manifest_restore,
      updated_at_iso: new Date().toISOString(),
    })
    toast.error({ title: 'Manifest restore failed', message: symlinkManifestError.value })
  } finally {
    symlinkManifestLoading.value = false
  }
}

const runSymlinkManifestCompare = async () => {
  if (!symlinkManifestCompareSupported.value) return
  symlinkManifestCompareError.value = ''
  symlinkManifestCompareResult.value = null
  symlinkManifestCompareLoading.value = true
  try {
    const manifestPath = String(symlinkManifestPath.value || '').trim()
    if (!manifestPath) throw new Error('Manifest path is required for compare.')
    const result = await processService.getSymlinkManifestCompare({
      manifest_path: manifestPath,
      ...(symlinkBackupStorageSupported.value ? { process_name: service.value?.process_name || process_name_param.value, ...backupDestinationFields(symlinkBackupStorageCapabilities.value, symlinkManualBackupDestination.value) } : {}),
      overwrite_existing: !!symlinkManifestRestoreOverwriteExisting.value,
      restore_broken: !!symlinkManifestRestoreBroken.value,
      sample_limit: 50,
    })
    symlinkManifestCompareResult.value = result
  } catch (error) {
    const detail = error?.response?.data?.detail || error?.message
    symlinkManifestCompareError.value = detail || 'Failed to compare manifest against current symlinks.'
  } finally {
    symlinkManifestCompareLoading.value = false
  }
}

const syncAutoRestartDraft = (values) => {
  autoRestartKeys.forEach((key) => {
    const value = values && values[key] != null ? values[key] : autoRestartDefaults[key]
    autoRestartConfig[key] = value
    autoRestartDraft[key] = value
  })
  if (!Array.isArray(autoRestartDraft.backoff_seconds)) {
    autoRestartDraft.backoff_seconds = [...autoRestartDefaults.backoff_seconds]
  }
  backoffSecondsInput.value = Array.isArray(autoRestartDraft.backoff_seconds)
    ? autoRestartDraft.backoff_seconds.join(', ')
    : ''
}

const findServiceOverride = (services, name) => {
  if (!Array.isArray(services) || !name) return null
  return services.find((entry) => entry?.process_name === name) || null
}

const syncServiceAutoRestartDraft = (services) => {
  const entry = findServiceOverride(services, currentServiceName.value)
  serviceAutoRestartEnabled.value = !!entry
  serviceAutoRestartOverridesEnabled.value = false

  Object.keys(emptyServiceOverrides).forEach((key) => {
    serviceAutoRestartDraft[key] = entry && entry[key] != null ? entry[key] : null
  })

  const hasOverrides = entry && Object.keys(emptyServiceOverrides).some((key) => entry[key] != null)
  serviceAutoRestartOverridesEnabled.value = !!hasOverrides

  const backoff = Array.isArray(serviceAutoRestartDraft.backoff_seconds)
    ? serviceAutoRestartDraft.backoff_seconds
    : []
  serviceBackoffSecondsInput.value = backoff.join(', ')
}

const loadAutoRestartSettings = async () => {
  const supported = await detectAutoRestartSupport()
  if (!supported) {
    autoRestartError.value = 'Auto-restart settings are not available on this backend.'
    return
  }
  autoRestartLoading.value = true
  autoRestartError.value = ''
  autoRestartSaved.value = false
  try {
    const config = await configService.getConfig()
    const autoRestart = config?.dumb?.auto_restart || {}
    setAutoRestartPolicy(config)
    syncAutoRestartDraft(autoRestart)
    syncServiceAutoRestartDraft(autoRestart?.services || [])
  } catch (error) {
    console.error('Failed to load auto-restart settings:', error)
    autoRestartError.value = 'Failed to load auto-restart settings.'
  } finally {
    autoRestartLoading.value = false
  }
}

const parseBackoffInput = () => {
  if (!backoffSecondsInput.value.trim()) return []
  const values = backoffSecondsInput.value
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  const parsed = values.map((value) => Number(value))
  if (parsed.some((value) => !Number.isFinite(value) || value < 0)) {
    return null
  }
  return parsed
}

const parseServiceBackoffInput = () => {
  if (!serviceBackoffSecondsInput.value.trim()) return []
  const values = serviceBackoffSecondsInput.value
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
  const parsed = values.map((value) => Number(value))
  if (parsed.some((value) => !Number.isFinite(value) || value < 0)) {
    return null
  }
  return parsed
}

const buildServiceOverrides = (base) => {
  if (!serviceAutoRestartOverridesEnabled.value) return {}
  const overrides = {}
  Object.keys(emptyServiceOverrides).forEach((key) => {
    if (key === 'backoff_seconds') return
    if (serviceAutoRestartDraft[key] == null) return
    if (serviceAutoRestartDraft[key] !== base[key]) {
      overrides[key] = serviceAutoRestartDraft[key]
    }
  })

  const backoff = parseServiceBackoffInput()
  if (backoff == null) return null
  if (backoff.length && JSON.stringify(backoff) !== JSON.stringify(base.backoff_seconds)) {
    overrides.backoff_seconds = backoff
  }
  return overrides
}

const saveAutoRestartSettings = async (persist) => {
  autoRestartLoading.value = true
  autoRestartError.value = ''
  autoRestartSaved.value = false

  const backoffSeconds = parseBackoffInput()
  if (!backoffSeconds) {
    autoRestartLoading.value = false
    autoRestartError.value = 'Backoff seconds must be a comma-separated list of non-negative numbers.'
    return
  }

  const updates = {
    ...autoRestartDraft,
    backoff_seconds: backoffSeconds,
  }

  try {
    const config = await configService.getConfig()
    const existing = config?.dumb?.auto_restart || {}
    const services = Array.isArray(existing.services) ? [...existing.services] : []
    const serviceName = currentServiceName.value

    if (serviceName) {
      const existingIndex = services.findIndex((entry) => entry?.process_name === serviceName)
      if (serviceAutoRestartEnabled.value) {
        const overrides = buildServiceOverrides(updates)
        if (overrides === null) {
          autoRestartLoading.value = false
          autoRestartError.value = 'Service backoff seconds must be a comma-separated list of non-negative numbers.'
          return
        }
        const entry = { process_name: serviceName, ...overrides }
        if (existingIndex >= 0) {
          services.splice(existingIndex, 1, entry)
        } else {
          services.push(entry)
        }
      } else if (existingIndex >= 0) {
        services.splice(existingIndex, 1)
      }
    }

    await configService.updateConfig(null, { dumb: { auto_restart: { ...updates, services } } }, persist)
    syncAutoRestartDraft(updates)
    syncServiceAutoRestartDraft(services)
    setAutoRestartPolicy({ dumb: { auto_restart: { ...updates, services } } })
    autoRestartSaved.value = true
    setTimeout(() => {
      autoRestartSaved.value = false
    }, 2000)
  } catch (error) {
    console.error('Failed to save auto-restart settings:', error)
    autoRestartError.value = 'Failed to save auto-restart settings.'
  } finally {
    autoRestartLoading.value = false
  }
}

const openAutoRestartSettings = async () => {
  const supported = await detectAutoRestartSupport()
  if (!supported) {
    toast.error({ title: 'Unavailable', message: 'Auto-restart settings are not supported by this backend.' })
    return
  }
  autoRestartSettingsOpen.value = true
  await loadAutoRestartSettings()
}

const openMediaProtectionDecision = (preflight, actionLabel, operation) => {
  mediaProtectionDecision.value = { preflight, actionLabel }
  pendingMediaProtectionOperation = operation
}

const closeMediaProtectionDecision = () => {
  mediaProtectionDecision.value = null
  pendingMediaProtectionOperation = null
}

const chooseMediaProtectionOverride = async (override) => {
  const operation = pendingMediaProtectionOperation
  mediaProtectionDecision.value = null
  pendingMediaProtectionOperation = null
  if (operation) await operation(override)
}

const requestMediaProtectionDecision = async (action, actionLabel, operation) => {
  if (!mediaProtectionSupported.value || !service.value?.process_name) {
    await operation(null)
    return
  }
  mediaProtectionPreflightLoading.value = true
  try {
    const preflight = await processService.getMediaProtectionPreflight(
      service.value.process_name,
      action,
    )
    if (preflight?.protected) {
      openMediaProtectionDecision(preflight, actionLabel, operation)
      return
    }
    await operation(null)
  } catch (error) {
    console.error('Media protection preflight failed:', error)
    toast.error({
      title: 'Protection check failed',
      message: 'The operation was not started because downstream activity could not be checked.',
    })
  } finally {
    mediaProtectionPreflightLoading.value = false
  }
}

const executeServiceAction = async (action, protectionOverride) => {
  isProcessing.value = true
  try {
    const response = await performServiceAction(
      service.value.process_name,
      action,
      () => { getServiceStatus(service.value.process_name, { includeHealth: true }) },
      { protectionOverride },
    )
    if (response?.status === 'protection_required') {
      const actionName = action === SERVICE_ACTIONS.STOP ? 'stop' : 'restart'
      openMediaProtectionDecision(
        response.media_protection,
        actionName,
        (override) => executeServiceAction(action, override),
      )
      return
    }
    if (
      whisparrProfilesAvailable.value
      && [SERVICE_ACTIONS.START, SERVICE_ACTIONS.RESTART].includes(action)
      && processConfigDiffCounts.value.total === 0
    ) {
      // Setup may initialize a profile and resolve its command after the save.
      await getConfig(service.value.process_name)
    }
    if (
      isMediaStormService.value &&
      mediaStormInitialAdminPasswordSupported.value &&
      [SERVICE_ACTIONS.START, SERVICE_ACTIONS.RESTART].includes(action)
    ) {
      mediaStormInitialAdminPasswordMissingChecksRemaining = 12
      clearMediaStormInitialAdminPasswordTimer()
      mediaStormInitialAdminPasswordTimer = window.setTimeout(
        () => refreshMediaStormInitialAdminPassword({ silent: true }),
        1500,
      )
    }
  } catch (error) {
    toast.error({ title: 'Error!', message: error.message })
    console.error(`Failed to ${action} service:`, error)
  } finally {
    isProcessing.value = false
    refreshMediaProtectionStatus()
  }
}

const handleServiceAction = async (action, skipIfStatus) => {
  if (serviceStatus.value === skipIfStatus) return
  if (action === SERVICE_ACTIONS.START) {
    await executeServiceAction(action, null)
    return
  }
  const actionName = action === SERVICE_ACTIONS.STOP ? 'stop' : 'restart'
  await requestMediaProtectionDecision(
    actionName,
    actionName,
    (override) => executeServiceAction(action, override),
  )
}

const scrollToBottom = (target = logContainer.value) => {
  if (target) target.scrollTo({ top: target.scrollHeight, behavior: 'smooth' })
}
const setSelectedTab = (tabId) => {
  selectedTab.value = tabId
  if (tabId === serviceLogsTabId) nextTick(() => { scrollToBottom(logContainer.value) })
  if (tabId === traefikAccessLogsTabId) nextTick(() => { scrollToBottom(traefikAccessLogContainer.value) })
  if (tabId === dbrepairLogsTabId) nextTick(() => { scrollToBottom(dbrepairLogContainer.value) })
}

const stopPostgresMigrationMonitor = () => {
  if (postgresMigrationMonitorTimer) window.clearTimeout(postgresMigrationMonitorTimer)
  postgresMigrationMonitorTimer = null
}

const schedulePostgresMigrationMonitor = (delay = 2000) => {
  stopPostgresMigrationMonitor()
  if (!hasActivePostgresMigration.value || arrPostgresMigrationPanelOpen.value) return
  postgresMigrationMonitorTimer = window.setTimeout(refreshActivePostgresMigration, delay)
}

const refreshConfigAfterPostgresCutover = async (candidate) => {
  if (!isSuccessfulPostgresCutover(candidate)) return
  if (candidate?.process_name !== currentServiceName.value) return

  const jobId = String(candidate?.job_id || '')
  if (jobId && refreshedPostgresCutoverJobId === jobId) {
    return postgresCutoverConfigRefreshPromise
  }
  refreshedPostgresCutoverJobId = jobId || null
  postgresCutoverConfigRefreshPromise = getConfig(candidate.process_name)
  try {
    await postgresCutoverConfigRefreshPromise
  } finally {
    postgresCutoverConfigRefreshPromise = null
  }
}

const handlePostgresMigrationJobStatus = (candidate) => {
  const belongsToService = candidate?.process_name === currentServiceName.value
  const priorActiveJobId = activePostgresMigrationJob.value?.job_id
  if (belongsToService && isActivePostgresMigrationJob(candidate)) {
    activePostgresMigrationJob.value = candidate
    completedPostgresMigrationJob.value = null
    postgresMigrationAttentionJob.value = null
    schedulePostgresMigrationMonitor()
    return
  }
  const recovery = belongsToService
    ? resolveInfiniDyskPostgresRecovery(candidate)
    : null
  if (recovery) {
    postgresMigrationAttentionJob.value = candidate
    completedPostgresMigrationJob.value = null
    activePostgresMigrationJob.value = null
    stopPostgresMigrationMonitor()
    return
  }
  if (
    belongsToService &&
    isSuccessfulPostgresCutover(candidate) &&
    priorActiveJobId === candidate?.job_id
  ) {
    completedPostgresMigrationJob.value = candidate
    void refreshConfigAfterPostgresCutover(candidate)
  }
  postgresMigrationAttentionJob.value = null
  activePostgresMigrationJob.value = null
  stopPostgresMigrationMonitor()
}

const refreshActivePostgresMigration = async () => {
  if (!arrPostgresMigrationSupported.value || !currentServiceName.value) return
  try {
    const response = await processService.getLatestPostgresMigration(currentServiceName.value)
    handlePostgresMigrationJobStatus(response?.job || null)
  } catch (error) {
    schedulePostgresMigrationMonitor(5000)
  }
}

const handleArrPostgresMigrationCompleted = async (completedJob) => {
  handlePostgresMigrationJobStatus(completedJob)
  await Promise.all([
    refreshConfigAfterPostgresCutover(completedJob),
    getServiceConfig(process_name_param.value),
    getServiceStatus(process_name_param.value, { includeHealth: true })
  ])
}

const handleServiceResetCompleted = async (result) => {
  serviceResetPanelOpen.value = false
  const removedCount = Array.isArray(result?.removed_paths) ? result.removed_paths.length : 0
  toast.success({
    title: result?.config_action === 'remove_instance' ? 'Instance removed' : result?.action === 'remove' ? 'Service removed' : 'Service reset',
    message: result?.action === 'detach'
      ? 'DUMB removed the custom instance and kept its application files and data.'
      : result?.action === 'remove'
      ? `DUMB reset the selected configuration and cleared ${removedCount} managed path${removedCount === 1 ? '' : 's'}.`
      : 'DUMB restored the selected configuration to disabled defaults and kept application files.',
  })
  await navigateTo('/')
}

const getDefaultTabStorageKey = (serviceName) => `serviceDefaultTab:${serviceName}`

const loadDefaultTabPreference = () => {
  if (!process.client) return
  const name = currentServiceName.value || process_name_param.value
  if (!name) return
  defaultTabWriteLocked.value = true
  const raw = window.localStorage.getItem(getDefaultTabStorageKey(name))
  const parsed = Number(raw)
  defaultTabId.value = Number.isFinite(parsed) ? parsed : 0
  defaultTabLoaded.value = true
  defaultTabWriteLocked.value = false
}

const persistDefaultTabPreference = () => {
  if (!process.client) return
  const name = currentServiceName.value || process_name_param.value
  if (!name) return
  window.localStorage.setItem(getDefaultTabStorageKey(name), String(defaultTabId.value))
}

const applyDefaultTabIfReady = () => {
  if (!defaultTabLoaded.value || defaultTabApplied.value) return
  const available = optionList.value.map((option) => option.value)
  if (!available.length) return
  let nextTab = route.query.tab === 'rclone-optimizer' && showRcloneOptimizer.value
    ? rcloneOptimizerTabId
    : defaultTabId.value
  if (!available.includes(nextTab)) return
  setSelectedTab(nextTab)
  defaultTabApplied.value = true
}

const openRcloneOptimizer = () => setSelectedTab(rcloneOptimizerTabId)

const serviceToolGroups = computed(() => [
  {
    id: 'instances',
    label: 'Instances',
    items: [{
      id: 'add-instance',
      icon: 'add_circle',
      label: 'Add instance',
      description: 'Configure and review a separate instance of this service.',
      visible: canAddInstance(currentServiceConfigKey.value, backendCapabilities.value),
      onSelect: () => navigateTo({ path: '/onboarding', query: { instance: currentServiceConfigKey.value } }),
    }],
  },
  {
    id: 'automation',
    label: 'Automation',
    items: [
      {
        id: 'auto-restart',
        icon: 'settings_backup_restore',
        label: 'Auto-restart',
        description: 'Configure automatic health recovery for this service.',
        visible: autoRestartSupported.value !== false,
        status: autoRestartAllowedForService.value ? 'On' : '',
        statusClass: 'text-emerald-300',
        onSelect: openAutoRestartSettings,
      },
      {
        id: 'library-protection',
        icon: 'shield',
        label: 'Library Protection',
        description: 'Protect downstream media libraries during storage operations.',
        visible: showMediaProtection.value,
        onSelect: () => { mediaProtectionPanelOpen.value = true },
      },
      {
        id: 'seerr-sync',
        icon: 'sync',
        label: seerrSyncPanelOpen.value ? 'Hide Seerr Sync' : 'Seerr Sync',
        description: 'Configure and inspect Seerr synchronization.',
        visible: isSeerrService.value && seerrSyncSupported.value,
        status: seerrSyncPanelOpen.value ? 'Open' : '',
        onSelect: () => { seerrSyncPanelOpen.value = !seerrSyncPanelOpen.value },
      },
      {
        id: 'symlinks',
        icon: 'link',
        label: symlinkRepairPanelOpen.value ? 'Hide Symlinks' : 'Symlinks',
        description: 'Repair, migrate, back up, or restore service symlinks.',
        visible: showSymlinkRepairToggle.value,
        status: symlinkRepairPanelOpen.value ? 'Open' : '',
        onSelect: () => { symlinkRepairPanelOpen.value = !symlinkRepairPanelOpen.value },
      },
    ],
  },
  {
    id: 'data',
    label: 'Data',
    items: [
      {
        id: 'cleanuparr-native-signin',
        icon: 'key',
        label: 'Native Cleanuparr sign-in',
        description: 'Open the original bootstrap sign-in helper without revealing credentials or resetting the account.',
        visible: currentServiceConfigKey.value === 'cleanuparr' && backendCapabilities.value?.cleanuparr_native_credentials === true,
        onSelect: () => { void nextTick(() => cleanuparrNativeCredentials.value?.open()) },
      },
      {
        id: 'cleanuparr-migration',
        icon: 'swap_horiz',
        label: 'Migration to Cleanuparr',
        description: 'Review the optional replacement or open its saved migration and recovery controls.',
        visible: currentServiceConfigKey.value === 'neutarr' && cleanuparrTransitionSupported(backendCapabilities.value),
        status: cleanuparrTransitionPanel.value?.status || '',
        onSelect: () => { void nextTick(() => cleanuparrTransitionPanel.value?.open()) },
      },
      {
        id: 'database-migration',
        icon: 'database',
        label: 'Database Migration',
        description: postgresMigrationRecovery.value?.message || (
          postgresMigrationOrderingBlocked.value
            ? infinidyskPostgresMigrationGate.value.reason
            : 'Rehearse or perform a guarded SQLite-to-PostgreSQL migration.'
        ),
        visible: arrPostgresMigrationSupported.value && isArrPostgresMigrationService.value && !isInfiniDyskV2.value,
        disabled: postgresMigrationOrderingBlocked.value && !postgresMigrationRecovery.value,
        status: hasActivePostgresMigration.value
          ? 'Running'
          : (postgresMigrationRecovery.value
              ? 'Recovery required'
              : (postgresMigrationOrderingBlocked.value
                  ? (infinidyskPostgresMigrationGate.value.state === 'checking' ? 'Checking' : 'Namespace first')
                  : '')),
        onSelect: () => { arrPostgresMigrationPanelOpen.value = true },
      },
      {
        id: 'infinidysk-v2-migration',
        icon: 'upgrade',
        label: 'InfiniDysk 2 migration',
        description: 'Review a fresh installation, guarded major upgrade, or retained recovery state.',
        visible: isNzbDavService.value && (infinidyskV2Capabilities.value.migration || Boolean(infinidyskV2State.value.majorJob)),
        status: infinidyskV2NeedsAttention(infinidyskV2State.value.majorJob) ? 'Review progress / recovery' : '',
        onSelect: () => updateInfiniDyskV2State({ majorOpen: true, postgresOpen: false }),
      },
      {
        id: 'infinidysk-v2-postgres',
        icon: 'database',
        label: 'InfiniDysk 2 database conversion',
        description: 'Use the native copy, sync and guarded PostgreSQL cutover workflow.',
        visible: isNzbDavService.value && ((isInfiniDyskV2.value && infinidyskV2Capabilities.value.postgres) || Boolean(infinidyskV2State.value.postgresJob)),
        status: infinidyskV2State.value.postgresJob?.cleanup_required ? 'Cleanup review' : (infinidyskV2NeedsAttention(infinidyskV2State.value.postgresJob) ? 'Review progress / recovery' : ''),
        onSelect: () => updateInfiniDyskV2State({ postgresOpen: true, majorOpen: false }),
      },
      {
        id: 'database-health',
        icon: 'monitor_heart',
        label: 'Database Health',
        description: 'View and configure read-only database pressure monitoring.',
        visible: showDatabaseHealth.value,
        onSelect: () => { databaseHealthPanelOpen.value = true },
      },
      {
        id: 'plex-status',
        icon: 'cloud',
        label: 'Plex Status',
        description: 'View cached Plex-operated cloud service status.',
        visible: showPlexStatus.value,
        onSelect: () => { plexStatusPanelOpen.value = true },
      },
    ],
  },
  {
    id: 'observability',
    label: 'Observability',
    items: [
      {
        id: 'dependencies',
        icon: 'account_tree',
        label: dependencyGraphPanelOpen.value ? 'Hide Dependencies' : 'Dependencies',
        description: 'Inspect startup order and service relationships.',
        visible: selectedTab.value === 0,
        status: dependencyGraphPanelOpen.value ? 'Open' : '',
        onSelect: () => { dependencyGraphPanelOpen.value = !dependencyGraphPanelOpen.value },
      },
      {
        id: 'metrics',
        icon: 'monitoring',
        label: geekInfoPanelOpen.value ? 'Hide Metrics' : 'Metrics',
        description: 'Inspect process resources and advanced service telemetry.',
        visible: geekModeEnabled.value,
        status: geekInfoPanelOpen.value ? 'Open' : '',
        onSelect: () => { geekInfoPanelOpen.value = !geekInfoPanelOpen.value },
      },
    ],
  },
  {
    id: 'maintenance',
    label: 'Maintenance',
    items: [
      {
        id: 'updates',
        icon: updateOperationBusy.value ? 'sync' : 'system_update',
        iconClass: updateOperationBusy.value ? 'text-sky-300' : '',
        spin: updateOperationBusy.value,
        label: updatePanelOpen.value ? 'Hide Updates' : 'Updates',
        description: updateOperationBusy.value
          ? (updateOperationProgress.value || 'An update operation is running in the background.')
          : 'Check versions and install supported service updates.',
        visible: updateSupported.value,
        status: updateOperationBusy.value ? 'Running' : '',
        onSelect: toggleUpdatePanel,
      },
      {
        id: 'service-reset',
        icon: 'delete_sweep',
        iconClass: 'text-rose-300',
        tone: 'danger',
        label: 'Reset / Remove',
        description: 'Reset DUMB configuration or remove scoped DUMB-managed files.',
        visible: serviceResetAvailable.value,
        onSelect: () => { serviceResetPanelOpen.value = true },
      },
    ],
  },
  {
    id: 'project',
    label: 'Project',
    items: [
      {
        id: 'sponsor',
        icon: 'favorite',
        iconClass: 'text-pink-300',
        tone: 'support',
        label: 'Sponsor',
        description: 'Support this service\'s developers.',
        visible: !!serviceSponsorshipUrl.value,
        href: serviceSponsorshipUrl.value,
      },
    ],
  },
])

const utilityNavigationNotice = ref('')
let openedUtilityQuery = ''
watch(
  () => [route.query.utility, route.params.serviceId, currentServiceName.value, loading.value,
    serviceToolGroups.value, showRcloneOptimizer.value],
  ([utility, processName, currentName, isLoading]) => {
    if (isLoading || !processName || processName !== currentName) return
    if (utility === 'cleanuparr-migration' && !backendCapabilities.value) return
    const key = `${processName}:${typeof utility === 'string' ? utility : ''}`
    if (key === openedUtilityQuery) return
    const groups = [...serviceToolGroups.value, { items: [{ id: 'rclone-optimizer', visible: showRcloneOptimizer.value, onSelect: openRcloneOptimizer }] }]
    const result = openServiceUtility(utility, groups, () => {
      // Several original dialogs live inside the configuration tab. Revealing
      // them must not depend on the user's preferred landing tab.
      if (utility !== 'rclone-optimizer') setSelectedTab(0)
    })
    utilityNavigationNotice.value = result.message || ''
    if (result.status === 'opened') openedUtilityQuery = key
    else if (result.status === 'unknown') openedUtilityQuery = ''
  },
  { immediate: true },
)

const serviceToolsNeedAttention = computed(() => (
  cleanuparrTransitionPanel.value?.needsAttention || updateOperationBusy.value || hasActivePostgresMigration.value || Boolean(postgresMigrationRecovery.value)
  || (isNzbDavService.value && (infinidyskV2NeedsAttention(infinidyskV2State.value.majorJob) || infinidyskV2NoticeVisible(infinidyskV2State.value.postgresJob)))
))

// --- Logs auto-refresh state ---
const autoRefreshMs = ref(0)        // 0 = Off
const customRefreshMs = ref(0)      // when user selects "Custom"
const followTail = ref(true)        // auto-scroll when already near bottom
let logsTimer = null
const logsFetchInFlight = ref(false)
const dbrepairFetchInFlight = ref(false)
const traefikAccessFetchInFlight = ref(false)

const refreshOptions = [
  { value: 0, label: 'Off' },
  { value: 5000, label: 'Every 5s' },
  { value: 10000, label: 'Every 10s' },
  { value: 30000, label: 'Every 30s' },
  { value: 60000, label: 'Every 60s' },
  { value: -1, label: 'Custom (ms)' }
]

const normalizeEntry = (e, fallbackProcess) => ({
  timestamp: e?.timestamp ?? Date.now(),
  level: e?.level ?? 'INFO',
  process: e?.process ?? fallbackProcess ?? '',
  message: e?.message ?? ''
})

const normalizeProcessName = (value) => String(value || '')
  .toLowerCase()
  .replace(/_/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

const appendParsedLogs = (textChunk, targetLogs, options = {}) => {
  if (!textChunk) return

  const fallbackProcess = options.processName ?? service.value?.process_name ?? process_name_param.value
  const serviceKey = options.serviceKey ?? service.value?.config_key ?? fallbackProcess

  // Try the service-specific parser
  const parsedResult = serviceTypeLP({
    logsRaw: textChunk,
    serviceKey,
    processName: fallbackProcess,
    projectName: projectName.value
  })

  let parsed = []
  let allowFallback = true
  let processMatch = ''
  if (Array.isArray(parsedResult)) {
    parsed = parsedResult
  } else if (parsedResult && typeof parsedResult === 'object') {
    parsed = Array.isArray(parsedResult.entries) ? parsedResult.entries : []
    if (parsedResult.allowFallback !== undefined) allowFallback = parsedResult.allowFallback
    if (typeof parsedResult.processMatch === 'string') processMatch = parsedResult.processMatch
  }

  // If the parser yields nothing, still show *something*:
  // either 1 row with the whole chunk, or split by lines if that looks better.
  if (!parsed.length) {
    if (allowFallback === false) return
    if (allowFallback === 'if-none') {
      const match = normalizeProcessName(processMatch || fallbackProcess)
      const hasProcessLogs = (targetLogs.value || []).some((entry) => (
        normalizeProcessName(entry?.process) === match
      ))
      if (hasProcessLogs) return
    }
    const lines = textChunk.includes('\n')
      ? textChunk.split('\n').filter(Boolean)
      : [textChunk]

    parsed = lines.map(line =>
      ({ timestamp: Date.now(), level: 'INFO', process: fallbackProcess, message: line })
    )
  }

  if (allowFallback === 'if-none' && parsed.length) {
    const match = normalizeProcessName(processMatch || fallbackProcess)
    targetLogs.value = (targetLogs.value || []).filter((entry) => (
      normalizeProcessName(entry?.process) === match
    ))
  }

  // Normalize (defensive, keeps table happy even if any field is missing)
  parsed = parsed.map(e => normalizeEntry(e, fallbackProcess))

  const normalizedServiceKey = normalizeProcessName(serviceKey)
  const normalizedFallbackProcess = normalizeProcessName(fallbackProcess)
  if (normalizedServiceKey.includes('profilarr') || normalizedFallbackProcess.includes('profilarr')) {
    targetLogs.value = mergeProfilarrLogEntries(
      targetLogs.value,
      parsed,
      fallbackProcess
    )
  } else {
    targetLogs.value = (targetLogs.value || []).concat(parsed)
  }
  const max = parseInt(maxLength.value, 10)
  if (!isNaN(max) && max > 0 && targetLogs.value.length > max) {
    targetLogs.value = targetLogs.value.slice(-max)
  }
}

const setLogsProcessName = () => {
  const baseName = currentServiceName.value || process_name_param.value
  logsProcessName.value = baseName
}

const resetLogsState = () => {
  logCursor.value = null
  logFileId.value = null
  logSizeBytes.value = null
  hasLogs.value = false
  serviceLogsKnown.value = false
  serviceLogs.value = []
}

const resetTraefikAccessLogsState = () => {
  traefikAccessLogCursor.value = null
  traefikAccessLogFileId.value = null
  traefikAccessLogSizeBytes.value = null
  traefikAccessHasLogs.value = false
  traefikAccessLogs.value = []
}

const formatBytes = (bytes) => {
  if (typeof bytes !== 'number' || isNaN(bytes)) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  if (bytes < 1024) return `${bytes} ${units[0]}`
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / Math.pow(1024, i)
  return `${value.toFixed(value >= 10 || i === 0 ? 0 : 1)} ${units[i]}`
}


function isNearBottom(el, threshold = 120) {
  if (!el) return false
  const distance = el.scrollHeight - (el.scrollTop + el.clientHeight)
  return distance <= threshold
}

async function refreshLogsIfVisible() {
  if (selectedTab.value !== serviceLogsTabId || document.hidden || logsFetchInFlight.value || !hasLogs.value) return
  logsFetchInFlight.value = true
  try {
    const hadLogs = (serviceLogs.value || []).length > 0
    const shouldAutoScroll = followTail.value && (isNearBottom(logContainer.value) || !hadLogs)
    await getLogs(logsProcessName.value, /*initial=*/false)
    if (shouldAutoScroll) nextTick(() => scrollToBottom())
  } finally {
    logsFetchInFlight.value = false
  }
}

async function refreshDbrepairLogsIfVisible() {
  if (selectedTab.value !== dbrepairLogsTabId || document.hidden || dbrepairFetchInFlight.value || !dbrepairHasLogs.value) return
  dbrepairFetchInFlight.value = true
  try {
    const shouldAutoScroll = followTail.value && isNearBottom(dbrepairLogContainer.value)
    await getDbrepairLogs(/*initial=*/false)
    if (shouldAutoScroll) nextTick(() => scrollToBottom(dbrepairLogContainer.value))
  } finally {
    dbrepairFetchInFlight.value = false
  }
}

async function refreshTraefikAccessLogsIfVisible() {
  if (selectedTab.value !== traefikAccessLogsTabId || document.hidden || traefikAccessFetchInFlight.value || !traefikAccessHasLogs.value) return
  traefikAccessFetchInFlight.value = true
  try {
    const shouldAutoScroll = followTail.value && isNearBottom(traefikAccessLogContainer.value)
    await getTraefikAccessLogs(/*initial=*/false)
    if (shouldAutoScroll) nextTick(() => scrollToBottom(traefikAccessLogContainer.value))
  } finally {
    traefikAccessFetchInFlight.value = false
  }
}

async function refreshActiveLogsIfVisible() {
  if (selectedTab.value === serviceLogsTabId) {
    await refreshLogsIfVisible()
  } else if (selectedTab.value === traefikAccessLogsTabId) {
    await refreshTraefikAccessLogsIfVisible()
  } else if (selectedTab.value === dbrepairLogsTabId) {
    await refreshDbrepairLogsIfVisible()
  }
}

function startLogsTimer() {
  clearLogsTimer()
  const effective = autoRefreshMs.value === -1 ? Number(customRefreshMs.value) : Number(autoRefreshMs.value)
  if (!effective || isNaN(effective) || effective <= 0) return
  logsTimer = setInterval(refreshActiveLogsIfVisible, effective)
}

function clearLogsTimer() {
  if (logsTimer) {
    clearInterval(logsTimer)
    logsTimer = null
  }
}

// Restart timer whenever tab/interval changes or land on Logs tab
watch([selectedTab, autoRefreshMs, customRefreshMs], () => {
  if (selectedTab.value === serviceLogsTabId || selectedTab.value === traefikAccessLogsTabId || selectedTab.value === dbrepairLogsTabId) startLogsTimer()
  else clearLogsTimer()
})

// Also pause/resume on page visibility changes
function onVisibilityChange() {
  if (document.hidden) {
    clearLogsTimer()
    clearSymlinkJobCenterTimer()
    clearMediaStormInitialAdminPasswordTimer()
    return
  }
  if (selectedTab.value === serviceLogsTabId || selectedTab.value === traefikAccessLogsTabId || selectedTab.value === dbrepairLogsTabId) {
    startLogsTimer()
  }
  if (symlinkRepairPanelOpen.value && symlinkJobCenterOpen.value && symlinkActiveJobList.value.length) {
    startSymlinkJobCenterTimer()
  }
  if (
    mediaStormInitialAdminPasswordAvailable.value ||
    mediaStormInitialAdminPasswordMissingChecksRemaining > 0
  ) {
    refreshMediaStormInitialAdminPassword({ silent: true })
  }
  if (!identityPublicUrl.value && !tpaPublicServiceUrl.value) {
    loadIdentityPublicUrls({ reset: false })
  }
}
onMounted(() => document.addEventListener('visibilitychange', onVisibilityChange))
onUnmounted(() => {
  clearLogsTimer()
  clearSymlinkJobCenterTimer()
  clearMediaStormInitialAdminPasswordTimer()
  clearIdentityPublicUrlsRetry()
  stopPostgresMigrationMonitor()
  if (mediaProtectionStatusTimer) window.clearTimeout(mediaProtectionStatusTimer)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})

watch(selectedTab, async (t) => {
  await refreshActiveLogsIfVisible()
})

watch(effectiveSymlinkPanelSection, async (section) => {
  if (section !== 'schedule') return
  await refreshSymlinkBackupManifests()
})

async function refreshNow() {
  await refreshActiveLogsIfVisible()
}

watch(dbrepairEnabled, async (enabled) => {
  if (enabled) {
    dbrepairHasLogs.value = true
  } else {
    dbrepairHasLogs.value = false
    dbrepairLogs.value = []
    dbrepairLogCursor.value = null
    dbrepairLogFileId.value = null
    dbrepairLogSizeBytes.value = null
    if (selectedTab.value === dbrepairLogsTabId) selectedTab.value = serviceLogsTabId
  }
})

watch(isTraefikService, (isTraefik) => {
  traefikAccessHasLogs.value = isTraefik
  if (!isTraefik) resetTraefikAccessLogsState()
})

watch(Config, () => {
  updateServiceLogsAvailability()
})

watch(dbrepairTabVisible, (visible) => {
  if (!visible && selectedTab.value === dbrepairLogsTabId) selectedTab.value = serviceLogsTabId
})

watch(traefikAccessTabVisible, (visible) => {
  if (!visible && selectedTab.value === traefikAccessLogsTabId) selectedTab.value = serviceLogsTabId
})

watch(currentServiceName, async () => {
  activePostgresMigrationJob.value = null
  completedPostgresMigrationJob.value = null
  postgresMigrationAttentionJob.value = null
  stopPostgresMigrationMonitor()
  setLogsProcessName()
  resetLogsState()
  resetTraefikAccessLogsState()
  if (selectedTab.value === serviceLogsTabId) {
    await getLogs(logsProcessName.value, /*initial=*/true)
  }
  if (isTraefikService.value && selectedTab.value === traefikAccessLogsTabId) {
    await getTraefikAccessLogs(/*initial=*/true)
  }
  traefikAccessHasLogs.value = isTraefikService.value
  dependencyGraphCoreServices.value = []
  dependencyGraphProcesses.value = []
  dependencyGraphStatusByProcess.value = {}
  dependencyGraphServer.value = null
  dependencyGraphUpdatedAt.value = ''
  if (selectedTab.value === 0 && dependencyGraphPanelOpen.value) {
    await refreshDependencyGraph({ forceCoreReload: true })
  }
})

watch(() => route.params.serviceId, async (serviceId) => {
  if (serviceId) process_name_param.value = serviceId
  defaultTabApplied.value = false
  loadDefaultTabPreference()
  symlinkJobHistoryLoaded.value = false
  loadSymlinkJobHistory()
  setSymlinkActiveJob('symlink_repair', null)
  setSymlinkActiveJob('symlink_manifest_backup', null)
  setSymlinkActiveJob('symlink_manifest_restore', null)
  symlinkDiscoveredActiveJobs.value = []
  await refreshSymlinkJobCenter()
})

watch(optionList, () => {
  applyDefaultTabIfReady()
})

watch(defaultTabId, () => {
  if (!defaultTabLoaded.value || defaultTabWriteLocked.value) return
  persistDefaultTabPreference()
})

watch(showServiceUiTab, (isVisible) => {
  if (!isVisible && selectedTab.value === serviceUiTabId) {
    selectedTab.value = 0
  }
})

watch(aiAssistantSupported, (isVisible) => {
  if (!isVisible && selectedTab.value === aiAssistantTabId) {
    selectedTab.value = 0
  }
})
watch(showRcloneOptimizer, (isVisible) => {
  if (!isVisible && selectedTab.value === rcloneOptimizerTabId) {
    selectedTab.value = 0
  }
})
watch(selectedTab, (tab) => {
  if (tab !== serviceUiTabId) uiEmbedExpanded.value = false
  if (tab !== 0) dependencyGraphPanelOpen.value = false
})

watch(dependencyGraphPanelOpen, async (open) => {
  if (!open) {
    dependencyGraphView.value = 'details'
    dependencyGraphMermaidSvg.value = ''
    dependencyGraphMermaidError.value = ''
    return
  }
  await refreshDependencyGraph({ forceCoreReload: true })
  if (dependencyGraphView.value === 'flow') {
    await renderDependencyGraphMermaid()
  }
})

watch(dependencyGraphScope, async () => {
  if (!dependencyGraphPanelOpen.value) return
  await refreshDependencyGraph({ forceCoreReload: false })
  if (dependencyGraphView.value === 'flow') {
    await renderDependencyGraphMermaid()
  }
})

watch(
  () => [dependencyGraphView.value, dependencyGraphMermaidText.value, dependencyGraphPanelOpen.value],
  async ([view, _text, open]) => {
    if (!open || view !== 'flow') return
    await renderDependencyGraphMermaid()
  }
)

watch(seerrSyncPanelOpen, async (open) => {
  if (!open) {
    stopSeerrSyncPolling()
    return
  }
  if (!seerrSyncSupported.value) return
  await loadSeerrSyncStatus()
  await loadSeerrSyncFailed()
  startSeerrSyncPolling()
})

watch(symlinkRepairPanelOpen, async (open) => {
  if (!open) {
    clearSymlinkJobCenterTimer()
    return
  }
  await refreshSymlinkJobCenter()
  if (symlinkJobCenterOpen.value && symlinkActiveJobList.value.length) {
    startSymlinkJobCenterTimer()
  }
})

watch(arrPostgresMigrationPanelOpen, (open) => {
  if (open) {
    stopPostgresMigrationMonitor()
    return
  }
  schedulePostgresMigrationMonitor(300)
})

watch([symlinkJobCenterOpen, symlinkActiveJobList], ([open, activeJobs]) => {
  if (!symlinkRepairPanelOpen.value || !open || !Array.isArray(activeJobs) || !activeJobs.length) {
    clearSymlinkJobCenterTimer()
    return
  }
  startSymlinkJobCenterTimer()
})

watch(isSeerrService, async (isSeerr) => {
  if (!isSeerr) return
  await detectSeerrSyncSupport()
  if (!seerrSyncSupported.value) return
  seerrInstanceRole.value = service.value?.config?.sync_role || 'disabled'
  loadSeerrSyncConfig()
})


onMounted(async () => {
  uiStore.loadLogTimestampFormat()
  uiStore.getSidebarPreferences()
  const requestedServiceId = String(route.params.serviceId || '')
  process_name_param.value = requestedServiceId
  if (isCliDebridIdentity(requestedServiceId)) {
    let inventory = processesStore.getProcessesList
    if (!processesStore.processesLoaded) {
      try {
        inventory = await processesStore.getProcesses()
      } catch {
        // Keep the requested alias so the existing service error panel can report
        // the backend response if no inventory is available.
      }
    }
    process_name_param.value = resolveCliDebridProcessName(requestedServiceId, inventory) || requestedServiceId
  }
  loadDefaultTabPreference()
  loadSymlinkJobHistory()
  // Load service first; others can run in parallel afterwards
  await getConfig(process_name_param.value)
  setLogsProcessName()
  const initialLoads = [
    getProcessSchema(process_name_param.value),
    getServiceConfig(process_name_param.value),
    getServiceStatus(process_name_param.value, { includeHealth: true }),
    refreshUpdateStatus(),
    detectAutoRestartSupport(),
    detectAutoUpdateStartTimeSupport(),
    detectRuntimeApiLogLevelSupport(),
    detectRcloneOptimizerSupport(),
    detectMediaProtectionSupport(),
    detectServiceResetSupport(),
    detectAutheliaIntegrationSupport(),
    loadIdentityPublicUrls(),
    detectMediaStormInitialAdminPasswordSupport(),
    detectSeerrSyncSupport(),
    detectArrPostgresMigrationSupport(),
    detectDatabaseHealthMetricsSupport(),
    detectPlexStatusMetricSupport(),
    detectAiAssistantSupport(),
    detectSymlinkRepairSupport(),
    loadServiceUiStatus(),
    loadAiSettings()
  ]
  await Promise.all(initialLoads)
  await refreshMediaProtectionStatus()
  if (mediaStormInitialAdminPasswordSupported.value) {
    mediaStormInitialAdminPasswordMissingChecksRemaining = 12
  }
  await refreshMediaStormInitialAdminPassword()
  await refreshActivePostgresMigration()
  await refreshSymlinkBackupStatus()
  await refreshSymlinkBackupManifests()
  await refreshSymlinkManifestFiles()
  await resumeSymlinkManifestJob('symlink_repair')
  await resumeSymlinkManifestJob('symlink_manifest_backup')
  await resumeSymlinkManifestJob('symlink_manifest_restore')
  await refreshSymlinkJobCenter()
  if (isSeerrService.value && seerrSyncSupported.value) {
    seerrInstanceRole.value = service.value?.config?.sync_role || 'disabled'
    await loadSeerrSyncConfig()
    if (seerrSyncPanelOpen.value) {
      await loadSeerrSyncStatus()
      await loadSeerrSyncFailed()
      startSeerrSyncPolling()
    }
  }
  applyDefaultTabIfReady()
  loading.value = false
})
</script>

<template>
  <div class="dumb-page h-full">
    <LazyServiceResetModal
      v-if="serviceResetPanelOpen"
      :process-name="currentServiceName"
      @close="serviceResetPanelOpen = false"
      @completed="handleServiceResetCompleted"
    />
    <div v-if="loading" class="mx-auto flex gap-2 items-center mt-24">
      <span class="animate-spin material-symbols-rounded text-gray-400">progress_activity</span>
      <span class="text-center text-xl text-gray-400">Loading configuration...</span>
    </div>

    <section v-else-if="serviceLoadError" class="mx-auto mt-12 w-full max-w-2xl rounded-2xl border border-rose-400/30 bg-rose-950/25 p-6" role="alert" aria-live="assertive">
      <div class="flex items-start gap-3">
        <span class="material-symbols-rounded text-rose-300" aria-hidden="true">error</span>
        <div class="min-w-0 flex-1">
          <h1 class="text-lg font-semibold text-slate-100">Could not open {{ process_name_param }}</h1>
          <p class="mt-2 break-words text-sm text-rose-100/80">{{ serviceLoadError }}</p>
          <div class="mt-5 flex flex-wrap gap-3">
            <button type="button" class="button-primary" @click="getConfig(process_name_param)">Try again</button>
            <NuxtLink to="/" class="button-secondary">Back to dashboard</NuxtLink>
          </div>
        </div>
      </div>
    </section>
    <div v-else class="h-full flex flex-col">
      <SetupStatusPanel :service-key="currentServiceConfigKey" :process-name="currentServiceName" />
      <CleanuparrNativeCredentials ref="cleanuparrNativeCredentials" v-if="currentServiceConfigKey === 'cleanuparr' && backendCapabilities?.cleanuparr_native_credentials === true" :key="currentServiceName" :instance-name="service?.instance_name || service?.config?.instance_name || ''" :notice-subject="service?.native_signin_notice_subject || ''" :capabilities="backendCapabilities" />
      <p v-if="utilityNavigationNotice" role="status" class="mx-4 my-2 rounded border border-amber-500/40 p-3 text-sm" data-testid="service-utility-notice">{{ utilityNavigationNotice }}</p>
      <ArrPostgresMigrationPanel
        :open="arrPostgresMigrationPanelOpen"
        :process-name="currentServiceName"
        :service-key="currentServiceConfigKey"
        :namespace-ordering-blocked="postgresMigrationOrderingBlocked"
        :namespace-ordering-reason="infinidyskPostgresMigrationGate.reason"
        @close="arrPostgresMigrationPanelOpen = false"
        @completed="handleArrPostgresMigrationCompleted"
        @job-status="handlePostgresMigrationJobStatus"
      />
      <header class="dumb-page-head mx-4 mt-2">
        <div class="dumb-page-head__copy flex flex-col gap-1">
          <div class="flex items-center gap-3">
            <h1 class="dumb-page-title min-w-0 break-words">{{ serviceDisplayName(service) }}</h1>
            <div :class="serviceStatusDotClass" :title="serviceStatusTitle" class="w-3 h-3 rounded-full" />
            <span
              v-if="serviceHealthDisplayStatus"
              class="dumb-badge"
              :class="serviceHealthBadgeClass(serviceHealthDisplayStatus)"
              :title="serviceStatusTitle"
            >
              {{ serviceHealthLabel(serviceHealthDisplayStatus) }}
            </span>
            <span v-if="geekModeEnabled && service?.config_key" class="dumb-badge font-mono !text-[10px]">
              {{ service.config_key }}:{{ service.process_name }}
            </span>
          </div>
          <div v-if="restartEnabledDisplay === true" class="dumb-page-description flex flex-wrap items-center gap-2 text-xs">
            <span
              v-if="restartTotal !== null"
              class="dumb-badge"
            >
              Restarts: {{ restartTotal }}
            </span>
            <span
              v-if="restartWindow !== null"
              class="dumb-badge"
            >
              Window: {{ restartWindow }}
            </span>
            <span v-if="unhealthyCount !== null && unhealthyThreshold !== null" class="text-slate-400">
              Unhealthy: {{ unhealthyCount }}/{{ unhealthyThreshold }}
            </span>
            <span v-if="lastRestartDisplay" class="text-slate-400">
              Last: {{ lastRestartDisplay }}
            </span>
            <span v-if="lastRestartReason" class="text-slate-400">
              Reason: {{ lastRestartReason }}
            </span>
          </div>
        </div>
        <div class="dumb-page-actions">
          <a
            :href="serviceDocsUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="dumb-button shrink-0"
            title="Open service documentation"
          >
            <span class="material-symbols-rounded !text-[18px]">help</span>
            <span>Docs</span>
          </a>
          <a
            v-if="localUiDirectUrl"
            :href="localUiDirectUrl"
            class="dumb-button shrink-0"
            target="_blank"
            rel="noopener noreferrer"
            title="Open the service directly at its local address"
          >
            <span class="material-symbols-rounded !text-[18px]">open_in_new</span>
            <span>Open in New Tab</span>
          </a>
          <a
            v-if="servicePublicPortalUrl"
            :href="servicePublicPortalUrl"
            class="dumb-button shrink-0"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span class="material-symbols-rounded !text-[18px]">open_in_new</span>
            <span>{{ uiOpenLabel }}</span>
          </a>
        </div>
      </header>

      <RcloneOptimizerJobBanner
        v-if="showRcloneOptimizer"
        :process-name="currentServiceName"
        @open="openRcloneOptimizer"
      />

      <div v-if="mediaProtectionStatus?.active?.length" class="px-4 pb-2">
        <div class="dumb-panel dumb-panel--quiet flex flex-wrap items-center justify-between gap-3 !border-[var(--app-warning)] px-3 py-2">
          <span class="flex min-w-0 items-center gap-2">
            <span class="material-symbols-rounded text-[var(--app-warning)]">shield</span>
            <span>
              <span class="block font-semibold text-[var(--app-warning)]">Media Library Protection is active</span>
              <span class="block text-xs text-[var(--app-text-muted)]">{{ mediaProtectionStatus.active[0].target_process }} · {{ mediaProtectionStatus.active[0].status }}. Recovery waits for stable storage before restoring scans and DUMB-stopped servers.</span>
            </span>
          </span>
          <button v-if="showMediaProtection" class="dumb-button !min-h-8 !px-3 !py-1.5" @click="mediaProtectionPanelOpen = true">Open protection</button>
          <a v-else href="https://dumbarr.com/features/media-library-protection/" target="_blank" rel="noopener noreferrer" class="text-xs text-[var(--app-accent)] hover:underline">Recovery guide ↗</a>
        </div>
      </div>
      <RcloneOptimizerJobBanner
        v-else-if="rcloneOptimizerSupported && isNzbDavService && infinidyskOptimizerAllowed"
        source-page
      />

      <div v-if="updateSupported && updateOperationBusy" class="px-4 pb-2">
        <button
          class="flex w-full items-center justify-between gap-3 rounded border border-sky-500/50 bg-sky-950/35 px-3 py-2 text-left text-sky-100 hover:bg-sky-900/45"
          title="The update continues while this panel is closed or you visit another service page."
          @click="updatePanelOpen = true"
        >
          <span class="flex min-w-0 items-center gap-2">
            <span class="material-symbols-rounded animate-spin text-sky-300">progress_activity</span>
            <span class="min-w-0">
              <span class="block font-semibold">Service update running in the background</span>
              <span class="block truncate text-xs text-sky-200/80">{{ updateOperationProgress || 'Waiting for the update operation...' }}</span>
            </span>
          </span>
          <span class="shrink-0 text-xs font-medium">Open progress</span>
        </button>
      </div>

      <div v-if="hasActivePostgresMigration" class="px-4 pb-2">
        <button
          class="flex w-full items-center justify-between gap-3 rounded border border-sky-500/50 bg-sky-950/35 px-3 py-2 text-left text-sky-100 hover:bg-sky-900/45"
          title="The migration continues in the backend even when its progress panel is closed."
          @click="arrPostgresMigrationPanelOpen = true"
        >
          <span class="flex min-w-0 items-center gap-2">
            <span class="material-symbols-rounded animate-spin text-sky-300">progress_activity</span>
            <span class="min-w-0">
              <span class="block font-semibold">Database migration running in the background · {{ activePostgresMigrationPercent }}%</span>
              <span class="block truncate text-xs text-sky-200/80">{{ activePostgresMigrationMessage }}</span>
            </span>
          </span>
          <span class="shrink-0 text-xs font-medium">Open progress</span>
        </button>
      </div>

      <div v-if="postgresMigrationRecovery && !hasActivePostgresMigration" class="px-4 pb-2" role="alert">
        <button
          class="flex w-full items-center justify-between gap-3 rounded border border-rose-500/55 bg-rose-950/35 px-3 py-2 text-left text-rose-100 hover:bg-rose-900/45"
          title="Open the persisted migration result and guarded recovery controls."
          @click="arrPostgresMigrationPanelOpen = true"
        >
          <span class="flex min-w-0 items-start gap-2">
            <span class="material-symbols-rounded mt-0.5 text-rose-300">error</span>
            <span class="min-w-0">
              <span class="block font-semibold">{{ postgresMigrationRecovery.title }}</span>
              <span class="mt-0.5 block text-xs leading-5 text-rose-200/90">{{ postgresMigrationRecovery.message }}</span>
            </span>
          </span>
          <span class="shrink-0 text-xs font-medium">Open recovery</span>
        </button>
      </div>

      <div v-if="completedPostgresMigrationJob && !hasActivePostgresMigration" class="px-4 pb-2">
        <div class="flex items-center justify-between gap-3 rounded border border-emerald-500/50 bg-emerald-950/35 px-3 py-2 text-emerald-100">
          <button class="flex min-w-0 flex-1 items-center gap-2 text-left" @click="arrPostgresMigrationPanelOpen = true">
            <span class="material-symbols-rounded text-emerald-300">task_alt</span>
            <span class="min-w-0">
              <span class="block font-semibold">Database migration completed successfully</span>
              <span class="block truncate text-xs text-emerald-200/80">PostgreSQL cutover is complete. Verify service health, application data, and integrations.</span>
            </span>
          </button>
          <button class="material-symbols-rounded shrink-0 text-emerald-200 hover:text-white" title="Dismiss migration completion notice" @click="completedPostgresMigrationJob = null">close</button>
        </div>
      </div>

      <div
        v-if="isAutheliaService"
        class="min-w-0 shrink-0 px-2 pb-3 sm:px-4"
      >
        <AutheliaIntegrationPanel
          v-if="autheliaIntegrationSupported"
          :oidc-supported="authOidcSupported"
          :hybrid-supported="authHybridSupported"
        />
        <div
          v-else
          class="rounded-lg border border-amber-500/40 bg-amber-950/20 p-3 text-sm text-amber-100 sm:p-4"
        >
          <p class="font-semibold">Managed Authelia controls are unavailable</p>
          <p class="mt-1 text-slate-300">
            This DUMB backend does not advertise the
            <code>authelia_integration</code> capability. The normal service controls
            remain available below; upgrade DUMB before using the managed bootstrap
            and linking wizard.
          </p>
        </div>
      </div>

      <div class="mb-2 flex min-w-0 items-center gap-2 px-4">
        <TabBar
          class="min-w-0 flex-1"
          :selected-tab="selectedTab"
          :option-list="optionList"
          @selected-tab="setSelectedTab"
        />
        <ServiceToolsMenu
          class="shrink-0"
          v-model:default-tab="defaultTabId"
          :groups="serviceToolGroups"
          :attention="serviceToolsNeedAttention"
          :default-tab-options="defaultTabOptions"
          :current-tab="selectedTab"
        />
      </div>

      <CleanuparrTransitionPanel ref="cleanuparrTransitionPanel" v-if="currentServiceConfigKey === 'neutarr' && cleanuparrTransitionSupported(backendCapabilities)" :key="currentServiceName" :source-instance="service?.instance_name || service?.config?.instance_name || ''" :process-name="currentServiceName" :capabilities="backendCapabilities" />

      <div
        v-if="isMediaStormService && mediaStormInitialAdminPasswordSupported && (mediaStormInitialAdminPasswordAvailable || mediaStormInitialAdminPasswordError)"
        class="px-4 pb-2"
        aria-live="polite"
      >
        <div
          v-if="mediaStormInitialAdminPasswordAvailable"
          class="rounded border border-amber-500/50 bg-amber-950/35 p-3 text-amber-50"
        >
          <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div class="flex min-w-0 items-start gap-3">
              <span class="material-symbols-rounded mt-0.5 text-amber-300">key</span>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <div class="font-semibold">mediastorm first-login credentials</div>
                  <span
                    v-if="mediaStormInitialAdminCredentialKind === 'default'"
                    class="rounded-full border border-amber-300/30 bg-amber-900/50 px-2 py-0.5 text-[11px] uppercase tracking-wide"
                  >
                    Public default
                  </span>
                </div>
                <p
                  v-if="mediaStormInitialAdminCredentialKind === 'default'"
                  class="mt-1 text-sm text-amber-100/85"
                >
                  Current mediastorm builds start with <code class="rounded bg-black/30 px-1 py-0.5">admin</code> /
                  <code class="rounded bg-black/30 px-1 py-0.5">admin</code>. The first-login form requires you to
                  choose and confirm a replacement password before mediastorm creates the admin session. If a pinned
                  build does not show those fields, sign in and change it under
                  <strong>Admin UI → Accounts → Change Password</strong> immediately.
                </p>
                <p v-else class="mt-1 text-sm text-amber-100/85">
                  This mediastorm build supplied an installation-specific password for
                  <code class="rounded bg-black/30 px-1 py-0.5">admin</code>. Follow the login form's password-change
                  prompt when present; otherwise change it under <strong>Admin UI → Accounts → Change Password</strong>.
                </p>
                <p class="mt-1 text-xs text-amber-100/65">
                  This notice disappears automatically when mediastorm removes its bootstrap credential file.
                </p>
                <div class="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span class="text-amber-100/70">Username</span>
                  <code class="rounded bg-black/35 px-2 py-1 text-white">admin</code>
                  <span class="ml-1 text-amber-100/70">Password</span>
                  <code class="max-w-full break-all rounded bg-black/35 px-2 py-1 text-white">{{ mediaStormInitialAdminPasswordVisible ? mediaStormInitialAdminPassword : '••••••••••••' }}</code>
                </div>
              </div>
            </div>
            <div class="flex shrink-0 flex-wrap items-center gap-2">
              <button
                class="button-small border border-amber-300/30 !px-3 !py-1.5 hover:bg-amber-900/60"
                @click="mediaStormInitialAdminPasswordVisible = !mediaStormInitialAdminPasswordVisible"
              >
                <span class="material-symbols-rounded !text-[18px]">{{ mediaStormInitialAdminPasswordVisible ? 'visibility_off' : 'visibility' }}</span>
                <span>{{ mediaStormInitialAdminPasswordVisible ? 'Hide' : 'Reveal' }}</span>
              </button>
              <button
                class="button-small border border-amber-300/30 !px-3 !py-1.5 hover:bg-amber-900/60"
                @click="copyMediaStormInitialAdminPassword"
              >
                <span class="material-symbols-rounded !text-[18px]">content_copy</span>
                <span>Copy</span>
              </button>
            </div>
          </div>
        </div>
        <div
          v-else
          class="flex items-center justify-between gap-3 rounded border border-red-500/40 bg-red-950/30 px-3 py-2 text-sm text-red-100"
        >
          <span>{{ mediaStormInitialAdminPasswordError }}</span>
          <button
            class="button-small border border-red-300/30 !px-3 !py-1.5 hover:bg-red-900/60"
            :disabled="mediaStormInitialAdminPasswordLoading"
            @click="refreshMediaStormInitialAdminPassword()"
          >
            Retry
          </button>
        </div>
      </div>

      <div class="grow flex overflow-hidden">
        <div class="flex-1 flex flex-col overflow-hidden">
          <div v-if="selectedTab === 0 || selectedTab === 1">
            <div class="flex flex-wrap items-center justify-between gap-2 py-2 px-4">
              <div v-if="showServiceControls" class="flex items-center">
                <button @click="handleServiceAction(SERVICE_ACTIONS.START, PROCESS_STATUS.RUNNING)" :disabled="isProcessing || serviceStatus === PROCESS_STATUS.RUNNING" class="dumb-button dumb-button--primary !rounded-r-none !py-2 !pr-4 !gap-1">
                  <span class="material-symbols-rounded !text-[20px] font-fill">play_arrow</span>
                  Start
                </button>
                <button @click="handleServiceAction(SERVICE_ACTIONS.STOP, PROCESS_STATUS.STOPPED)" :disabled="isProcessing || serviceStatus === PROCESS_STATUS.STOPPED" class="dumb-button dumb-button--danger !rounded-none !px-4 !py-2 !gap-1">
                  <span class="material-symbols-rounded !text-[20px] font-fill">stop</span>
                  Stop
                </button>
                <button @click="handleServiceAction(SERVICE_ACTIONS.RESTART, null)" :disabled="isProcessing" class="dumb-button !rounded-l-none !py-2 !pl-4 !gap-1">
                  <span class="material-symbols-rounded !text-[20px] font-fill">refresh</span>
                  Restart
                </button>
              </div>

                <div class="flex items-center gap-2">
                  <ServiceConfigActions
                    :disabled="isProcessing || processConfigSaveBlocked"
                    :busy="isProcessing"
                    :process-config="selectedTab === 0"
                    @apply-memory="updateConfig(false)"
                    @save-file="updateConfig(true)"
                  />
                </div>
              </div>
            </div>

          <!-- PROCESS CONFIG TAB (uses processSchema) -->
          <div v-if="selectedTab === 0" class="grow flex flex-col overflow-y-auto gap-3 px-4">
            <WhisparrVersionPanel
              v-if="whisparrProfilesAvailable"
              :config="processConfigCurrentDraft"
              :saved-config="service?.config"
              :disabled="isProcessing"
              @select-version="setWhisparrVersion"
            />
            <div
              v-if="showRuntimeApiLogLevel"
              class="rounded-lg border border-sky-500/35 bg-sky-950/20 p-4 text-sm text-slate-200"
            >
              <div class="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div class="space-y-2">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-semibold text-slate-100">DUMB API Logging</span>
                    <span
                      v-if="runtimeApiLogLevel"
                      class="rounded px-2 py-0.5 text-xs font-medium"
                      :class="runtimeApiLogLevel.debug_enabled
                        ? 'bg-amber-500/15 text-amber-200'
                        : 'bg-emerald-500/15 text-emerald-200'"
                    >
                      {{ runtimeApiLogLevel.effective_level }}
                      <template v-if="runtimeApiLogLevel.override_active"> · temporary</template>
                    </span>
                  </div>
                  <p class="max-w-3xl text-xs leading-5 text-slate-300">
                    Temporarily increase the running DUMB API and Uvicorn loggers to DEBUG without restarting the container. Disabling the override restores the configured levels; a container restart also clears it.
                  </p>
                  <p v-if="runtimeApiLogLevel" class="text-xs text-slate-400">
                    Configured DUMB level: <span class="text-slate-200">{{ runtimeApiLogLevel.configured_level }}</span>
                    <span class="px-1 text-slate-600">·</span>
                    Configured Uvicorn level: <span class="text-slate-200">{{ runtimeApiLogLevel.configured_uvicorn_level }}</span>
                  </p>
                  <p class="text-xs text-amber-200">
                    DEBUG can substantially increase log volume and expose additional operational details. Existing DUMB secret redaction remains active. Managed-service log-level settings are not changed.
                  </p>
                  <p v-if="runtimeApiLogLevelError" class="text-xs text-rose-300">{{ runtimeApiLogLevelError }}</p>
                </div>
                <div class="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    class="button-small border border-sky-300/30 hover:apply !px-3 !py-2"
                    :disabled="runtimeApiLogLevelLoading || runtimeApiLogLevelAction.disabled"
                    :title="runtimeApiLogLevelAction.disabled
                      ? 'DEBUG is configured persistently; change the configured log level to disable it.'
                      : runtimeApiLogLevelAction.label"
                    @click="toggleRuntimeDebugLogging"
                  >
                    <span v-if="runtimeApiLogLevelLoading" class="material-symbols-rounded animate-spin !text-[17px]">progress_activity</span>
                    <span v-else class="material-symbols-rounded !text-[17px]">bug_report</span>
                    <span>{{ runtimeApiLogLevelLoading ? 'Applying...' : runtimeApiLogLevelAction.label }}</span>
                  </button>
                  <button
                    type="button"
                    class="button-small border border-slate-50/15 hover:apply !px-3 !py-2"
                    :disabled="runtimeApiLogLevelLoading"
                    title="Refresh the effective runtime log level"
                    @click="refreshRuntimeApiLogLevel"
                  >
                    <span class="material-symbols-rounded !text-[17px]">refresh</span>
                    <span>Refresh</span>
                  </button>
                </div>
              </div>
            </div>
            <div v-if="!processSchema" class="text-xs text-amber-300 bg-amber-900/30 border border-amber-700 rounded p-2">
              Live validation unavailable (no schema). The backend will still validate on save.
            </div>
            <div v-if="processConfigDiffCounts.total > 0" class="rounded border border-slate-700/60 bg-slate-900/30 p-2 text-xs space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="text-slate-200 font-semibold">Config Diff Preview</div>
                <button
                  class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                  :title="processConfigDiffExpanded ? 'Hide diff details' : 'Show diff details'"
                  @click="processConfigDiffExpanded = !processConfigDiffExpanded"
                >
                  <span class="material-symbols-rounded !text-[14px]">{{ processConfigDiffExpanded ? 'expand_less' : 'expand_more' }}</span>
                  <span>{{ processConfigDiffExpanded ? 'Collapse' : 'Expand' }}</span>
                </button>
              </div>
              <div class="flex flex-wrap items-center gap-3 text-slate-300">
                <span>Total: <span class="text-slate-100">{{ processConfigDiffCounts.total }}</span></span>
                <span>Added: <span class="text-emerald-300">{{ processConfigDiffCounts.added }}</span></span>
                <span>Changed: <span class="text-amber-300">{{ processConfigDiffCounts.changed }}</span></span>
                <span>Removed: <span class="text-rose-300">{{ processConfigDiffCounts.removed }}</span></span>
                <span v-if="processConfigDiffCounts.risky > 0" class="text-amber-300">
                  Risky: {{ processConfigDiffCounts.risky }}
                </span>
              </div>
              <div v-if="processConfigNeedsRiskAck" class="rounded border border-amber-600/40 bg-amber-900/20 p-2 text-amber-200 space-y-2">
                <div>Risky settings changed. Review these diffs before apply/save.</div>
                <label class="flex items-center gap-2">
                  <input v-model="processConfigRiskAck" type="checkbox" class="accent-amber-400" />
                  <span>I reviewed the risky config changes.</span>
                </label>
              </div>
              <div v-if="processConfigDiffExpanded" class="space-y-1 max-h-56 overflow-y-auto pr-1">
                <div
                  v-for="(entry, idx) in processConfigDiffPreview"
                  :key="`config-diff-${idx}-${entry.path}`"
                  class="rounded border border-slate-700/60 bg-slate-900/25 p-2 space-y-1"
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="font-mono text-slate-200 break-all">{{ entry.path }}</span>
                    <span
                      class="text-[11px] px-2 py-0.5 rounded-full border"
                      :class="entry.change === 'added'
                        ? 'border-emerald-600/40 bg-emerald-900/30 text-emerald-200'
                        : entry.change === 'removed'
                          ? 'border-rose-600/40 bg-rose-900/30 text-rose-200'
                          : 'border-amber-600/40 bg-amber-900/30 text-amber-200'"
                    >
                      {{ entry.change }}
                    </span>
                  </div>
                  <div class="font-mono text-slate-400 break-all">Before: <span class="text-slate-300">{{ entry.beforeText }}</span></div>
                  <div class="font-mono text-slate-400 break-all">After: <span class="text-slate-200">{{ entry.afterText }}</span></div>
                  <div v-if="entry.riskReason" class="text-amber-300">{{ entry.riskReason }}</div>
                </div>
                <div v-if="processConfigDiffCounts.total > processConfigDiffPreview.length" class="text-slate-400">
                  Showing first {{ processConfigDiffPreview.length }} of {{ processConfigDiffCounts.total }} diff entries.
                </div>
              </div>
            </div>
            <div
              v-if="geekModeEnabled && geekInfoPanelOpen"
              class="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/80 p-3"
              @click.self="geekInfoPanelOpen = false"
            >
              <div class="relative bg-slate-900 border border-slate-700 rounded-lg shadow-lg w-full max-w-[800px] max-h-[90vh] overflow-hidden">
                <button
                  class="absolute right-2 top-2 material-symbols-rounded text-slate-300 hover:text-white z-10"
                  title="Close Process Metrics panel."
                  @click="geekInfoPanelOpen = false"
                >
                  close
                </button>
                <div class="p-4 overflow-y-auto max-h-[90vh]">
                  <LazyGeekInfoPanel
                    :process-name="currentServiceName"
                    :enabled="geekModeEnabled"
                    :restart-info="restartInfo"
                    :database-health-supported="showDatabaseHealth"
                    @open-database-health="openDatabaseHealthFromGeek"
                  />
                </div>
              </div>
            </div>
            <LazyDatabaseHealthPanel
              v-if="databaseHealthPanelOpen"
              :process-name="currentServiceName"
              @close="databaseHealthPanelOpen = false"
            />
            <LazyPlexStatusPanel
              v-if="plexStatusPanelOpen"
              @close="plexStatusPanelOpen = false"
            />
            <LazyMediaProtectionPanel
              v-if="mediaProtectionPanelOpen && showMediaProtection"
              :process-name="currentServiceName"
              :service-key="currentServiceConfigKey"
              :plex-settings-supported="plexLibrarySettingsSupported"
              @close="mediaProtectionPanelOpen = false"
            />
            <MediaProtectionDecisionModal
              v-if="mediaProtectionDecision"
              :preflight="mediaProtectionDecision.preflight"
              :action-label="mediaProtectionDecision.actionLabel"
              @choose="chooseMediaProtectionOverride"
              @cancel="closeMediaProtectionDecision"
            />
            <div
              v-if="selectedTab === 0 && dependencyGraphPanelOpen"
              class="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/80 p-3"
              @click.self="dependencyGraphPanelOpen = false"
            >
              <div class="relative bg-slate-900 border border-slate-700 rounded-lg shadow-lg w-full max-w-[1800px] max-h-[90vh] overflow-hidden">
                <button
                  class="absolute right-2 top-2 material-symbols-rounded text-slate-300 hover:text-white z-10"
                  title="Close Dependency graph panel."
                  @click="dependencyGraphPanelOpen = false"
                >
                  close
                </button>
                <div class="p-3 text-xs text-slate-300 space-y-2 overflow-y-auto max-h-[90vh]">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                      <div class="text-slate-200 font-semibold">Dependency graph</div>
                      <span
                        v-if="geekModeEnabled && dependencyGraphFetchMs != null"
                        class="text-[10px] font-mono px-1.5 py-0.5 rounded-full border border-slate-600/60 bg-slate-700/40 text-slate-300"
                      >
                        {{ dependencyGraphFetchMs }}ms
                      </span>
                    </div>
                    <div class="flex items-center gap-2">
                      <label class="text-slate-400 text-[11px] uppercase tracking-wide">Scope</label>
                      <select
                        v-model="dependencyGraphScope"
                        class="bg-slate-900 border border-slate-600 rounded px-2 py-1 text-xs text-slate-200"
                        :disabled="dependencyGraphLoading"
                      >
                        <option value="runtime">Runtime</option>
                        <option value="all">All</option>
                      </select>
                      <a
                        :href="servicePageDocsDependencyGraphUrl"
                        target="_blank"
                        rel="noopener"
                        class="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 text-[11px]"
                        title="Dependency flow explains startup ordering and what can safely run in parallel"
                      >
                        <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
                        <span>Docs</span>
                      </a>
                      <button
                        v-if="geekModeEnabled && dependencyGraphServer"
                        class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                        @click="copyDependencyGraphJson"
                      >
                        <span class="material-symbols-rounded !text-[14px]">content_copy</span>
                        <span>Copy JSON</span>
                      </button>
                      <button
                        class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                        :disabled="dependencyGraphLoading"
                        @click="refreshDependencyGraph({ forceCoreReload: true })"
                      >
                        <span class="material-symbols-rounded !text-[14px]">refresh</span>
                        <span>{{ dependencyGraphLoading ? 'Refreshing...' : 'Refresh' }}</span>
                      </button>
                    </div>
                  </div>
                  <div class="space-y-2">
                    <div v-if="dependencyGraphUpdatedAt" class="text-slate-500">
                      Last refreshed: {{ formatSymlinkJobTimestamp(dependencyGraphUpdatedAt) }}
                    </div>
                    <div class="flex items-center gap-2">
                      <button
                        class="button-small border border-slate-50/20 !py-1 !px-2 !gap-1"
                        :class="dependencyGraphView === 'details' ? 'hover:apply' : ''"
                        @click="dependencyGraphView = 'details'"
                      >
                        Details
                      </button>
                      <button
                        class="button-small border border-slate-50/20 !py-1 !px-2 !gap-1"
                        :class="dependencyGraphView === 'flow' ? 'hover:apply' : ''"
                        @click="dependencyGraphView = 'flow'"
                      >
                        Flow
                      </button>
                    </div>
                    <div v-if="dependencyGraphError" class="workflow-inline-issue" role="alert" aria-live="polite"><span class="material-symbols-rounded" aria-hidden="true">error</span><span>Dependency workflow failed for {{ currentServiceName }}: {{ dependencyGraphError }}</span></div>
                    <div v-else-if="dependencyGraphLoading" class="text-slate-400">Loading dependency relationships...</div>
                    <div
                      v-else-if="!dependencyGraphContext && !dependencyGraphOutgoingRows.length && !dependencyGraphIncomingRows.length"
                      class="text-slate-400"
                    >
                      No dependency relationships detected for this service.
                    </div>
                    <template v-else-if="dependencyGraphView === 'details'">
                      <div class="text-slate-300">
                        <span class="font-semibold text-slate-200">Startup order:</span>
                        dependencies first, then dependent core services.
                      </div>
                      <div class="flex flex-wrap items-center gap-2">
                        <div
                          v-for="(node, idx) in dependencyGraphStartupNodes"
                          :key="`dep-order-${idx}-${node.key}`"
                          class="flex items-center gap-2"
                        >
                          <span class="rounded border px-2 py-0.5" :class="dependencyGraphStateClass(node.state)">
                            {{ node.label || dependencyGraphLabelForKey(node.key) }}
                          </span>
                          <span v-if="idx < dependencyGraphStartupNodes.length - 1" class="text-slate-500">→</span>
                        </div>
                      </div>
                      <div
                        v-if="dependencyGraphContext && dependencyGraphContext.mode === 'core'"
                        class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-2"
                      >
                        <div class="font-semibold text-slate-200">{{ dependencyGraphContext.core?.name || currentServiceName }} depends on</div>
                        <div v-if="!dependencyGraphDependencyRows.length" class="text-slate-400">
                          No dependencies detected.
                        </div>
                        <div v-else class="space-y-2">
                          <div
                            v-for="row in dependencyGraphDependencyRows"
                            :key="`dep-row-${row.key}`"
                            class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-1"
                          >
                            <div class="flex flex-wrap items-center justify-between gap-2">
                              <div class="text-slate-200">{{ row.label }}</div>
                              <span class="rounded border px-2 py-0.5" :class="dependencyGraphStateClass(row.state)">
                                {{ row.state }}
                              </span>
                            </div>
                            <div v-if="row.signals && row.signals.length" class="flex flex-wrap gap-1 mt-1">
                              <span
                                v-for="sig in row.signals"
                                :key="sig"
                                :title="signalDisplay(sig).tip"
                                class="rounded border px-1.5 py-0 text-[10px] cursor-default"
                                :class="signalTagClass(signalDisplay(sig).color)"
                              >
                                {{ signalDisplay(sig).tag }}
                              </span>
                            </div>
                            <div v-if="Number(row.process_count || 0) > 1" class="text-slate-400">
                              {{ Number(row.process_count).toLocaleString() }} matched processes
                            </div>
                            <div v-if="row.scoped && !row.process_count" class="text-rose-300">
                              No dependency instance is currently linked to this core service.
                            </div>
                            <div v-if="row.state !== 'running'" class="text-amber-200">
                              Remediation: start {{ row.label }} before restarting {{ dependencyGraphContext.core?.name || currentServiceName }}.
                            </div>
                            <button
                              v-if="row.state !== 'running' && row.starter"
                              class="button-small border border-slate-50/20 hover:start !py-1 !px-2 !gap-1"
                              :disabled="dependencyGraphActionKey === row.key"
                              @click="startDependencyService(row.key, row.starter.process_name)"
                            >
                              <span class="material-symbols-rounded !text-[14px]">play_arrow</span>
                              <span>{{ dependencyGraphActionKey === row.key ? 'Starting...' : `Fix now: start ${row.starter.process_name}` }}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                      <div
                        v-else-if="dependencyGraphContext"
                        class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-2"
                      >
                        <div class="font-semibold text-slate-200">Services that depend on {{ dependencyGraphLabelForKey(dependencyGraphContext.key) }}</div>
                        <div v-if="!dependencyGraphDependentRows.length" class="text-slate-400">
                          No services currently depend on this.
                        </div>
                        <div v-else class="space-y-2">
                          <div
                            v-for="row in dependencyGraphDependentRows"
                            :key="`dependent-row-${row.key}`"
                            class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-1"
                          >
                            <div class="flex flex-wrap items-center justify-between gap-2">
                              <div class="text-slate-200">{{ row.label }}</div>
                              <span class="rounded border px-2 py-0.5" :class="dependencyGraphStateClass(row.state)">
                                {{ row.state }}
                              </span>
                            </div>
                            <div v-if="row.signals && row.signals.length" class="flex flex-wrap gap-1 mt-1">
                              <span
                                v-for="sig in row.signals"
                                :key="sig"
                                :title="signalDisplay(sig).tip"
                                class="rounded border px-1.5 py-0 text-[10px] cursor-default"
                                :class="signalTagClass(signalDisplay(sig).color)"
                              >
                                {{ signalDisplay(sig).tag }}
                              </span>
                            </div>
                            <div v-if="row.missingDeps.length" class="text-amber-200">
                              Missing dependencies: {{ row.missingDeps.map((dep) => dependencyGraphLabelForKey(dep)).join(', ') }}
                            </div>
                            <div v-else class="text-slate-400">
                              Dependency chain looks satisfied.
                            </div>
                          </div>
                        </div>
                      </div>
                      <div class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-2">
                        <div class="font-semibold text-slate-200">Related services</div>
                        <div v-if="!dependencyGraphOutgoingRows.length && !dependencyGraphIncomingRows.length" class="text-slate-400">
                          No related service links detected.
                        </div>
                        <template v-else>
                          <div class="space-y-1">
                            <div class="text-slate-300">This service depends on</div>
                            <div v-if="!dependencyGraphOutgoingRows.length" class="text-slate-500">None detected.</div>
                            <div v-else class="space-y-1">
                              <div
                                v-for="row in dependencyGraphOutgoingRows"
                                :key="`linked-out-${row.process_name}`"
                                class="rounded border border-slate-700/60 bg-slate-900/20 p-2"
                              >
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                  <div class="text-slate-200">{{ row.label }}</div>
                                  <span class="rounded border px-2 py-0.5" :class="dependencyGraphStateClass(row.state)">
                                    {{ row.state }}
                                  </span>
                                </div>
                                <div v-if="row.process_name !== row.label" class="text-slate-500">{{ row.process_name }}</div>
                                <div v-if="Array.isArray(row.signals) && row.signals.length" class="flex flex-wrap gap-1 mt-1">
                                  <span
                                    v-for="sig in row.signals"
                                    :key="sig"
                                    :title="signalDisplay(sig).tip"
                                    class="rounded border px-1.5 py-0 text-[10px] cursor-default"
                                    :class="signalTagClass(signalDisplay(sig).color)"
                                  >
                                    {{ signalDisplay(sig).tag }}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                          <div class="space-y-1 pt-1">
                            <div class="text-slate-300">Services that depend on this</div>
                            <div v-if="!dependencyGraphIncomingRows.length" class="text-slate-500">None detected.</div>
                            <div v-else class="space-y-1">
                              <div
                                v-for="row in dependencyGraphIncomingRows"
                                :key="`linked-in-${row.process_name}`"
                                class="rounded border border-slate-700/60 bg-slate-900/20 p-2"
                              >
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                  <div class="text-slate-200">{{ row.label }}</div>
                                  <span class="rounded border px-2 py-0.5" :class="dependencyGraphStateClass(row.state)">
                                    {{ row.state }}
                                  </span>
                                </div>
                                <div v-if="row.process_name !== row.label" class="text-slate-500">{{ row.process_name }}</div>
                                <div v-if="Array.isArray(row.signals) && row.signals.length" class="flex flex-wrap gap-1 mt-1">
                                  <span
                                    v-for="sig in row.signals"
                                    :key="sig"
                                    :title="signalDisplay(sig).tip"
                                    class="rounded border px-1.5 py-0 text-[10px] cursor-default"
                                    :class="signalTagClass(signalDisplay(sig).color)"
                                  >
                                    {{ signalDisplay(sig).tag }}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        </template>
                      </div>
                    </template>
                    <template v-else>
                      <div class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-2">
                        <div class="font-semibold text-slate-200">Parallel groups</div>
                        <div v-if="!dependencyGraphParallelGroups.length" class="text-slate-400">
                          No explicit parallel groups for this service.
                        </div>
                        <div v-else class="space-y-1">
                          <div
                            v-for="(group, idx) in dependencyGraphParallelGroups"
                            :key="`dep-group-${idx}-${group.id || group.label}`"
                            class="rounded border border-slate-700/60 bg-slate-900/20 p-2"
                          >
                            <div class="text-slate-200">{{ group.label || group.id || `Group ${idx + 1}` }}</div>
                            <div class="text-slate-500">Type: {{ group.type || 'parallel' }}</div>
                            <div class="text-slate-500">Members: {{ (group.members || []).join(', ') || 'None' }}</div>
                          </div>
                        </div>
                      </div>
                      <div class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-2">
                        <div class="font-semibold text-slate-200">Mermaid flow</div>
                        <div v-if="dependencyGraphMermaidRendering" class="text-slate-400">Rendering flow graph...</div>
                        <div v-else-if="dependencyGraphMermaidError" class="workflow-inline-issue" role="alert" aria-live="polite"><span class="material-symbols-rounded" aria-hidden="true">error</span><span>Dependency flow visualization failed: {{ dependencyGraphMermaidError }}</span></div>
                        <div
                          v-else-if="dependencyGraphMermaidSvg"
                          class="overflow-auto rounded border border-slate-700/60 bg-slate-950/40 p-2"
                          v-html="dependencyGraphMermaidSvg"
                        ></div>
                        <div v-else class="text-slate-400">No Mermaid graph available for current scope.</div>
                      </div>
                      <div class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-2">
                        <div class="font-semibold text-slate-200">Flow edges</div>
                        <div v-if="!dependencyGraphFlowEdges.length" class="text-slate-400">
                          No flow edges in current scope.
                        </div>
                        <div v-else class="space-y-1">
                          <div
                            v-for="(edge, idx) in dependencyGraphFlowEdges"
                            :key="`dep-edge-${idx}-${edge.source}-${edge.target}`"
                            class="rounded border border-slate-700/60 bg-slate-900/20 p-2"
                          >
                            <div class="flex flex-wrap items-center justify-between gap-2">
                              <div class="text-slate-200">{{ edge.source }} → {{ edge.target }}</div>
                              <span
                                class="rounded border px-1.5 py-0 text-[10px] cursor-default"
                                :class="signalTagClass(edge.strength === 'hard_runtime' || edge.strength === 'hard_configured' ? 'amber' : 'slate')"
                                :title="edge.strength || 'unknown'"
                              >
                                {{ edge.strength === 'hard_runtime' ? 'Hard' : edge.strength === 'hard_configured' ? 'Config' : edge.strength === 'soft_linkage' ? 'Soft' : edge.strength || 'unknown' }}
                              </span>
                            </div>
                            <div v-if="Array.isArray(edge.signals) && edge.signals.length" class="flex flex-wrap gap-1 mt-1">
                              <span
                                v-for="sig in edge.signals"
                                :key="sig"
                                :title="signalDisplay(sig).tip"
                                class="rounded border px-1.5 py-0 text-[10px] cursor-default"
                                :class="signalTagClass(signalDisplay(sig).color)"
                              >
                                {{ signalDisplay(sig).tag }}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div v-if="geekModeEnabled" class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-2">
                        <div class="font-semibold text-slate-200">Mermaid graph source</div>
                        <pre class="text-[11px] leading-5 text-slate-300 whitespace-pre-wrap">{{ dependencyGraphMermaidText }}</pre>
                      </div>
                    </template>
                  </div>
                </div>
              </div>
            </div>
            <div
              v-if="isSeerrService && seerrSyncPanelOpen"
              class="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/80 p-3"
              @click.self="seerrSyncPanelOpen = false"
            >
              <div class="relative bg-slate-900 border border-slate-700 rounded-lg shadow-lg w-full max-w-[1800px] max-h-[90vh] overflow-hidden">
                <button
                  class="absolute right-2 top-2 material-symbols-rounded text-slate-300 hover:text-white z-10"
                  title="Close Seerr Sync panel."
                  @click="seerrSyncPanelOpen = false"
                >
                  close
                </button>
                <div class="p-3 text-xs text-slate-300 space-y-3 overflow-y-auto max-h-[90vh]">
              <div class="flex flex-wrap items-center justify-between gap-3">
                <div class="flex items-center gap-2">
                  <div class="text-sm font-semibold text-slate-200">Seerr sync</div>
                  <a
                    :href="seerrSyncDocsUrl"
                    target="_blank"
                    rel="noopener"
                    class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                    title="Open Seerr Sync docs."
                  >
                    <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
                    <span>Docs</span>
                  </a>
                </div>
              <div class="flex flex-wrap items-center gap-2">
                <button
                  class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-3 !gap-1"
                  :disabled="seerrSyncSaving"
                    @click="saveSeerrSync(false)"
                  >
                    <span class="material-symbols-rounded !text-[18px]">memory</span>
                    <span>Apply in memory</span>
                  </button>
                  <button
                    class="button-small border border-slate-50/20 hover:start !py-1.5 !px-3 !gap-1"
                    :disabled="seerrSyncSaving"
                    @click="saveSeerrSync(true)"
                  >
                    <span class="material-symbols-rounded !text-[18px]">save</span>
                  <span>Save to file</span>
                </button>
              </div>
            </div>
            <div class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-1">
              <div class="font-semibold text-slate-200">Why this matters</div>
              <div class="text-slate-400">
                Correct sync wiring prevents cross-instance request drift and keeps approvals/deletions consistent between Seerr nodes.
              </div>
              <a
                :href="servicePageDocsSeerrSyncUrl"
                target="_blank"
                rel="noopener"
                class="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200"
              >
                <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
                <span>Read docs section</span>
              </a>
            </div>

              <div v-if="seerrSyncWarnings.length" class="rounded border border-amber-600/40 bg-amber-900/20 p-2 text-amber-200">
                <div class="font-semibold mb-1">Validation warnings</div>
                <ul class="list-disc list-inside space-y-0.5">
                  <li v-for="(warning, idx) in seerrSyncWarnings" :key="idx">{{ warning }}</li>
                </ul>
              </div>

              <div class="grid gap-3 md:grid-cols-2">
                <label class="flex items-center gap-2">
                  <input type="checkbox" v-model="seerrSyncDraft.enabled" class="accent-slate-400" />
                  <span>Enable sync</span>
                </label>
                <label class="flex items-center gap-2">
                  <span>Poll interval (seconds)</span>
                  <Input v-model="seerrSyncDraft.poll_interval_seconds" type="number" min="10" placeholder="60" class="w-28" />
                </label>
              </div>

              <div class="rounded border border-slate-700/60 bg-slate-950/30 p-3 space-y-2">
                <div class="flex items-center justify-between">
                  <div class="font-semibold text-slate-200">External primary</div>
                  <label class="flex items-center gap-2 text-sm">
                    <input type="checkbox" v-model="seerrSyncDraft.external_primary.enabled" class="accent-slate-400" />
                    <span>Use external</span>
                  </label>
                </div>
                <div v-if="seerrSyncDraft.external_primary.enabled" class="grid gap-2 md:grid-cols-[1fr_auto_1fr_auto_auto]">
                  <Input
                    v-model="seerrSyncDraft.external_primary.url"
                    :type="seerrSyncPrimaryUrlVisible ? 'text' : 'password'"
                    placeholder="https://seerr.example.com"
                  />
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                    @click="seerrSyncPrimaryUrlVisible = !seerrSyncPrimaryUrlVisible"
                  >
                    <span class="material-symbols-rounded !text-[18px]">
                      {{ seerrSyncPrimaryUrlVisible ? 'visibility_off' : 'visibility' }}
                    </span>
                  </button>
                  <Input
                    v-model="seerrSyncDraft.external_primary.api_key"
                    :type="seerrSyncPrimaryKeyVisible ? 'text' : 'password'"
                    placeholder="API key"
                  />
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                    @click="seerrSyncPrimaryKeyVisible = !seerrSyncPrimaryKeyVisible"
                  >
                    <span class="material-symbols-rounded !text-[18px]">
                      {{ seerrSyncPrimaryKeyVisible ? 'visibility_off' : 'visibility' }}
                    </span>
                  </button>
                  <button
                    class="button-small border border-emerald-400/30 hover:apply !py-1 !px-2 !gap-1 md:col-span-4 justify-self-start"
                    :disabled="seerrSyncTestingPrimary"
                    @click="testSeerrSyncPrimary"
                  >
                    <span class="material-symbols-rounded !text-[18px]">wifi_tethering</span>
                    <span>{{ seerrSyncTestingPrimary ? 'Testing...' : 'Test connection' }}</span>
                  </button>
                </div>
              </div>

              <div class="rounded border border-slate-700/60 bg-slate-950/30 p-3 space-y-2">
                <div class="flex items-center justify-between">
                  <div class="font-semibold text-slate-200">External subordinates</div>
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                    @click="() => { seerrSyncDraft.external_subordinates.push({ url: '', api_key: '' }); seerrSyncSubKeyVisible.push(false); seerrSyncSubUrlVisible.push(false); seerrSyncTestingSubs.push(false) }"
                  >
                    <span class="material-symbols-rounded !text-[18px]">add</span>
                    <span>Add</span>
                  </button>
                </div>
                <div v-if="!seerrSyncDraft.external_subordinates.length" class="text-slate-400">
                  No external subordinates configured.
                </div>
                <div
                  v-for="(entry, idx) in seerrSyncDraft.external_subordinates"
                  :key="idx"
                  class="grid gap-2 md:grid-cols-[1fr_auto_1fr_auto_auto]"
                >
                  <Input
                    v-model="entry.url"
                    :type="seerrSyncSubUrlVisible[idx] ? 'text' : 'password'"
                    placeholder="https://seerr.example.com"
                  />
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                    @click="seerrSyncSubUrlVisible[idx] = !seerrSyncSubUrlVisible[idx]"
                  >
                    <span class="material-symbols-rounded !text-[18px]">
                      {{ seerrSyncSubUrlVisible[idx] ? 'visibility_off' : 'visibility' }}
                    </span>
                  </button>
                  <Input
                    v-model="entry.api_key"
                    :type="seerrSyncSubKeyVisible[idx] ? 'text' : 'password'"
                    placeholder="API key"
                  />
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                    @click="seerrSyncSubKeyVisible[idx] = !seerrSyncSubKeyVisible[idx]"
                  >
                    <span class="material-symbols-rounded !text-[18px]">
                      {{ seerrSyncSubKeyVisible[idx] ? 'visibility_off' : 'visibility' }}
                    </span>
                  </button>
                  <button
                    class="button-small border border-rose-400/30 hover:stop !py-1 !px-2 !gap-1"
                    @click="() => { seerrSyncDraft.external_subordinates.splice(idx, 1); seerrSyncSubKeyVisible.splice(idx, 1); seerrSyncSubUrlVisible.splice(idx, 1); seerrSyncTestingSubs.splice(idx, 1) }"
                  >
                    <span class="material-symbols-rounded !text-[18px]">delete</span>
                  </button>
                  <button
                    class="button-small border border-emerald-400/30 hover:apply !py-1 !px-2 !gap-1 md:col-span-5 justify-self-start"
                    :disabled="seerrSyncTestingSubs[idx]"
                    @click="testSeerrSyncSubordinate(entry, idx)"
                  >
                    <span class="material-symbols-rounded !text-[18px]">wifi_tethering</span>
                    <span>{{ seerrSyncTestingSubs[idx] ? 'Testing...' : 'Test connection' }}</span>
                  </button>
                </div>
              </div>

              <div class="rounded border border-slate-700/60 bg-slate-950/30 p-3 space-y-2">
                <div class="font-semibold text-slate-200">Sync options</div>
                <div class="grid gap-2 md:grid-cols-2">
                  <label class="flex items-center gap-2">
                    <input type="checkbox" v-model="seerrSyncDraft.options.sync_pending" class="accent-slate-400" />
                    <span>Sync pending requests</span>
                  </label>
                  <label class="flex items-center gap-2">
                    <input type="checkbox" v-model="seerrSyncDraft.options.sync_approved" class="accent-slate-400" />
                    <span>Sync approved requests</span>
                  </label>
                  <label class="flex items-center gap-2">
                    <input type="checkbox" v-model="seerrSyncDraft.options.sync_declined" class="accent-slate-400" />
                    <span>Sync declined requests</span>
                  </label>
                  <label class="flex items-center gap-2">
                    <input type="checkbox" v-model="seerrSyncDraft.options.sync_deletes" class="accent-slate-400" />
                    <span>Sync deletions</span>
                  </label>
                  <label class="flex items-center gap-2">
                    <input type="checkbox" v-model="seerrSyncDraft.options.sync_4k_separately" class="accent-slate-400" />
                    <span>Sync 4K separately</span>
                  </label>
                  <label class="flex items-center gap-2">
                    <span>User mapping</span>
                    <SelectComponent
                      v-model="seerrSyncDraft.options.user_mapping"
                      :items="[{ label: 'Admin', value: 'admin' }, { label: 'Email match', value: 'email_match' }]"
                      class="min-w-[160px]"
                    />
                  </label>
                </div>
              </div>

              <div class="rounded border border-slate-700/60 bg-slate-950/30 p-3 space-y-2">
                <div class="font-semibold text-slate-200">Instance role</div>
                <div class="flex flex-wrap items-center gap-2">
                  <SelectComponent
                    v-model="seerrInstanceRole"
                    :items="[
                      { label: 'Disabled', value: 'disabled' },
                      { label: 'Primary', value: 'primary' },
                      { label: 'Subordinate', value: 'subordinate' }
                    ]"
                    class="min-w-[180px]"
                  />
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-3 !gap-1"
                    :disabled="seerrInstanceRoleSaving"
                    @click="saveSeerrInstanceRole(false)"
                  >
                    <span class="material-symbols-rounded !text-[18px]">memory</span>
                    <span>Apply in memory</span>
                  </button>
                  <button
                    class="button-small border border-slate-50/20 hover:start !py-1.5 !px-3 !gap-1"
                    :disabled="seerrInstanceRoleSaving"
                    @click="saveSeerrInstanceRole(true)"
                  >
                    <span class="material-symbols-rounded !text-[18px]">save</span>
                    <span>Save role</span>
                  </button>
                </div>
                <p class="text-slate-400">
                  Choose how this instance participates in Seerr sync.
                </p>
              </div>

              <div class="rounded border border-slate-700/60 bg-slate-950/30 p-3 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="font-semibold text-slate-200">Sync status</div>
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                    :disabled="seerrSyncPolling"
                    @click="loadSeerrSyncStatus"
                  >
                    <span class="material-symbols-rounded !text-[18px]">refresh</span>
                    <span>Refresh</span>
                  </button>
                </div>
                <div v-if="seerrSyncStatusError" class="text-amber-200">{{ seerrSyncStatusError }}</div>
                <div class="grid gap-2 md:grid-cols-2 text-slate-200">
                  <div>Status: <span class="text-slate-100">{{ seerrSyncStatusLabel }}</span></div>
                  <div>Poll interval: <span class="text-slate-100">{{ seerrSyncPollIntervalDisplay }}</span></div>
                  <div>Last sync: <span class="text-slate-100">{{ seerrSyncLastPoll }}</span></div>
                  <div>Next sync: <span class="text-slate-100">{{ seerrSyncNextPoll }}</span></div>
                  <div>Total tracked: <span class="text-slate-100">{{ seerrSyncStatus?.total_requests_tracked ?? '—' }}</span></div>
                  <div>Failed: <span class="text-slate-100">{{ seerrSyncStatus?.total_failed ?? seerrSyncFailedCount }}</span></div>
                </div>
                <div v-if="seerrSyncStatus?.subordinates" class="space-y-1 text-slate-300">
                  <div class="text-slate-200">Subordinates</div>
                  <div
                    v-for="(entry, key) in seerrSyncStatus.subordinates"
                    :key="key"
                    class="flex flex-wrap items-center gap-2"
                  >
                    <span class="break-all text-slate-100">{{ key }}</span>
                    <button v-if="entry?.stale === true" type="button" class="button-small border border-slate-50/20"
                      :disabled="forgettingSubordinate" @click="forgetSeerrSubordinate(key)">
                      Removed · Forget history
                    </button>
                    <span class="text-emerald-300">✓ {{ entry?.synced ?? 0 }}</span>
                    <span v-if="entry?.duplicates" class="text-slate-300">{{ entry.duplicates }} already present</span>
                    <span v-if="entry?.failed" class="text-amber-300">⚠ {{ entry.failed }}</span>
                  </div>
                </div>
              </div>

              <div class="rounded border border-slate-700/60 bg-slate-950/30 p-3 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="font-semibold text-slate-200">Failed requests</div>
                  <div class="flex flex-wrap items-center gap-2">
                    <button
                      class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                      @click="loadSeerrSyncFailed"
                    >
                      <span class="material-symbols-rounded !text-[18px]">refresh</span>
                      <span>Refresh</span>
                    </button>
                    <button
                      class="button-small border border-rose-400/30 hover:stop !py-1 !px-2 !gap-1"
                      @click="clearSeerrSyncFailed()"
                    >
                      <span class="material-symbols-rounded !text-[18px]">delete</span>
                      <span>Clear all</span>
                    </button>
                  </div>
                </div>
                <div v-if="seerrSyncFailedError" class="text-amber-200">{{ seerrSyncFailedError }}</div>
                <div v-if="!seerrSyncFailed.length" class="text-slate-400">No failed requests.</div>
                <div v-else class="space-y-2 max-h-80 overflow-y-auto pr-2">
                  <div
                    v-for="entry in seerrSyncFailed"
                    :key="`${entry.fingerprint}-${entry.subordinate}`"
                    class="rounded border border-slate-700/60 bg-slate-900/40 p-2"
                  >
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="text-slate-200">
                        <span class="uppercase text-slate-400">{{ entry.media_type }}</span>
                        <a
                          v-if="entry.tmdb_id"
                          :href="`https://www.themoviedb.org/${entry.media_type}/${entry.tmdb_id}`"
                          target="_blank"
                          rel="noopener"
                          class="ml-2 text-blue-300 hover:underline"
                        >
                          {{ entry.tmdb_id }}
                        </a>
                        <span class="ml-2 text-slate-400">{{ entry.subordinate }}</span>
                      </div>
                      <button
                        class="button-small border border-rose-400/30 hover:stop !py-1 !px-2 !gap-1"
                        @click="clearSeerrSyncFailed(entry.fingerprint)"
                      >
                        <span class="material-symbols-rounded !text-[18px]">delete</span>
                        <span>Clear</span>
                      </button>
                    </div>
                    <div class="text-slate-300 mt-1">
                      {{ entry.error }}
                    </div>
                    <div class="text-slate-500 mt-1">
                      Failed at: {{ entry.failed_at || 'Unknown' }}
                    </div>
                  </div>
                </div>
              </div>
                </div>
              </div>
            </div>
            <div
              v-if="showSymlinkRepairToggle && symlinkRepairPanelOpen"
              class="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/80 p-3"
              @click.self="symlinkRepairPanelOpen = false"
            >
              <div class="relative bg-slate-900 border border-slate-700 rounded-lg shadow-lg w-full max-w-[1800px] max-h-[90vh] overflow-hidden">
                <button
                  class="absolute right-2 top-2 material-symbols-rounded text-slate-300 hover:text-white z-10"
                  title="Close Symlinks panel."
                  @click="symlinkRepairPanelOpen = false"
                >
                  close
                </button>
                <div class="p-3 text-xs text-slate-300 overflow-y-auto max-h-[90vh]">
                <div class="flex flex-col gap-3">
                  <div class="flex flex-wrap items-start justify-between gap-3">
                    <div class="space-y-1">
                      <div class="flex items-center gap-2">
                        <div class="text-sm font-semibold text-slate-200" title="Symlink tools.">Symlinks</div>
                        <a
                          :href="symlinkDocsUrl"
                          target="_blank"
                          rel="noopener"
                          class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                          title="Open Symlink docs."
                        >
                          <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
                          <span>Docs</span>
                        </a>
                      </div>
                      <div title="Repair, snapshot, and schedule symlink operations.">Manage repair, snapshot backup/restore, and backup scheduling for service symlink roots.</div>
                      <div title="Used when roots override is empty." class="text-slate-400">Defaults include Decypharr, InfiniDysk, Clyde, and Riven roots.</div>
                    </div>
                </div>
                <div
                  v-if="effectiveSymlinkPanelSection === 'repair' && symlinkRepairLoading && symlinkRepairAsyncSupported"
                  class="rounded border border-slate-700/60 bg-slate-900/30 p-2 text-slate-300"
                >
                  <div>
                    Status:
                    <span class="text-slate-100">{{ symlinkRepairJobState || 'running' }}</span>
                  </div>
                  <div v-if="symlinkRepairJobProgress">
                    Progress:
                    <span class="text-slate-100">
                      {{ Number(symlinkRepairJobProgress.processed_items || 0).toLocaleString() }}
                      <template v-if="symlinkRepairJobProgress.total_items != null">
                        / {{ Number(symlinkRepairJobProgress.total_items).toLocaleString() }}
                      </template>
                    </span>
                  </div>
                  <div v-if="symlinkRepairJobProgress?.changed != null">
                    Changed:
                    <span class="text-slate-100">{{ Number(symlinkRepairJobProgress.changed || 0).toLocaleString() }}</span>
                  </div>
                  <div v-if="symlinkRepairJobProgress?.moved != null">
                    Moved:
                    <span class="text-slate-100">{{ Number(symlinkRepairJobProgress.moved || 0).toLocaleString() }}</span>
                  </div>
                  <div v-if="symlinkRepairJobProgress?.copied != null">
                    Copied:
                    <span class="text-slate-100">{{ Number(symlinkRepairJobProgress.copied || 0).toLocaleString() }}</span>
                  </div>
                  <div v-if="symlinkRepairJobProgress?.errors != null">
                    Errors:
                    <span class="text-slate-100">{{ Number(symlinkRepairJobProgress.errors || 0).toLocaleString() }}</span>
                  </div>
                </div>

                <div class="rounded border border-slate-700/60 bg-slate-900/25 p-2 space-y-2">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="text-slate-200 font-semibold">Job Center</div>
                    <div class="flex items-center gap-2">
                      <button
                        class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                        :disabled="!symlinkHasJobErrors"
                        title="Clear failed job entries and their diagnostics."
                        @click="clearSymlinkFailedHistory"
                      >
                        <span class="material-symbols-rounded !text-[14px]">error</span>
                        <span>Clear failures</span>
                      </button>
                      <button
                        class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                        title="Clear all job history entries."
                        @click="clearSymlinkJobHistory"
                      >
                        <span class="material-symbols-rounded !text-[14px]">delete</span>
                        <span>Clear history</span>
                      </button>
                      <button
                        class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                        :disabled="symlinkJobCenterRefreshing"
                        title="Refresh active and recent jobs."
                        @click="refreshSymlinkJobCenter"
                      >
                        <span class="material-symbols-rounded !text-[14px]">refresh</span>
                        <span>{{ symlinkJobCenterRefreshing ? 'Refreshing...' : 'Refresh' }}</span>
                      </button>
                      <button
                        class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                        :title="symlinkJobCenterOpen ? 'Collapse job center' : 'Expand job center'"
                        @click="symlinkJobCenterOpen = !symlinkJobCenterOpen"
                      >
                        <span class="material-symbols-rounded !text-[14px]">{{ symlinkJobCenterOpen ? 'expand_less' : 'expand_more' }}</span>
                        <span>{{ symlinkJobCenterOpen ? 'Collapse' : 'Expand' }}</span>
                      </button>
                    </div>
                  </div>

                  <div v-if="symlinkJobCenterOpen" class="grid gap-2 lg:grid-cols-2">
                    <div class="rounded border border-slate-700/60 bg-slate-900/30 p-2 space-y-2">
                      <div class="font-semibold text-slate-200">Active jobs</div>
                      <div class="text-slate-400">Queued/running jobs across symlink-capable services.</div>
                      <div v-if="symlinkActiveJobList.length" class="space-y-2">
                        <div
                          v-for="activeJob in symlinkActiveJobList"
                          :key="`active-${activeJob.operation}-${activeJob.process_name || 'service'}-${activeJob.job_id || activeJob.updated_at_iso}`"
                          class="rounded border border-slate-700/60 bg-slate-900/25 p-2"
                        >
                          <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="text-slate-100">{{ activeJob.operation_label }}</span>
                            <span class="text-[11px] px-2 py-0.5 rounded-full border" :class="symlinkJobStatusBadgeClass(activeJob.status)">
                              {{ activeJob.status }}
                            </span>
                          </div>
                          <div class="text-slate-400">
                            <span v-if="activeJob.process_name">Service: <span class="text-slate-200">{{ activeJob.process_name }}</span></span>
                            <span v-if="activeJob.job_id" class="ml-2">Job: <span class="text-slate-200">{{ activeJob.job_id }}</span></span>
                            <span v-if="activeJob.updated_at_iso" class="ml-2">Updated: <span class="text-slate-200">{{ formatSymlinkJobTimestamp(activeJob.updated_at_iso) }}</span></span>
                          </div>
                          <div class="text-slate-400 mt-1">
                            Stage: <span class="text-slate-200">{{ symlinkStageLabel(symlinkJobCurrentStage(activeJob.progress, activeJob.status)) }}</span>
                          </div>
                          <div class="flex flex-wrap items-center gap-1 mt-1">
                            <span
                              v-for="step in symlinkJobStageSteps(activeJob.progress, activeJob.status)"
                              :key="`step-${activeJob.job_id || activeJob.updated_at_iso}-${step.key}`"
                              class="text-[10px] px-1.5 py-0.5 rounded border"
                              :class="symlinkJobStageStepClass(step.state)"
                            >
                              {{ step.label }}
                            </span>
                          </div>
                          <div v-if="activeJob.progress" class="text-slate-400 mt-1">
                            {{ formatSymlinkJobProgress(activeJob.progress) || 'Progress details unavailable.' }}
                          </div>
                          <div v-if="symlinkJobProgressHint(activeJob.progress, activeJob.status)" class="text-slate-500 mt-1">
                            {{ symlinkJobProgressHint(activeJob.progress, activeJob.status) }}
                          </div>
                        </div>
                      </div>
                      <div v-else class="text-slate-400">No active symlink jobs.</div>
                    </div>

                    <div class="rounded border border-slate-700/60 bg-slate-900/30 p-2 space-y-2">
                      <div class="font-semibold text-slate-200">Recent history</div>
                      <div class="text-slate-400">Completed or failed jobs (most recent first).</div>
                      <div v-if="symlinkRecentJobHistory.length" class="space-y-2 max-h-64 overflow-y-auto pr-1">
                        <div
                          v-for="(entry, idx) in symlinkRecentJobHistory"
                          :key="`history-${idx}-${entry.operation}-${entry.updated_at_iso}`"
                          class="rounded border border-slate-700/60 bg-slate-900/25 p-2 space-y-1"
                        >
                          <div class="flex flex-wrap items-center justify-between gap-2">
                            <span class="text-slate-100">{{ entry.operation_label }}</span>
                            <span class="text-[11px] px-2 py-0.5 rounded-full border" :class="symlinkJobStatusBadgeClass(entry.status)">
                              {{ entry.status }}
                            </span>
                          </div>
                          <div class="text-slate-400">
                            <span>{{ formatSymlinkJobTimestamp(entry.updated_at_iso) }}</span>
                            <span v-if="entry.process_name" class="ml-2">Service: <span class="text-slate-200">{{ entry.process_name }}</span></span>
                            <span v-if="entry.job_id" class="ml-2">Job: <span class="text-slate-200">{{ entry.job_id }}</span></span>
                          </div>
                          <div v-if="entry.message" class="text-slate-300">{{ entry.message }}</div>
                          <div v-if="entry.error" class="text-rose-300">Error: {{ entry.error }}</div>
                          <div class="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                              title="Retry this operation using current panel settings."
                              @click="runSymlinkJobRetry(entry)"
                            >
                              <span class="material-symbols-rounded !text-[14px]">refresh</span>
                              <span>Retry</span>
                            </button>
                          </div>
                        </div>
                      </div>
                      <div v-else class="text-slate-400">No symlink job history yet.</div>
                    </div>
                  </div>
                </div>

                <div class="flex flex-wrap gap-2">
                  <button
                    class="button-small border !py-1.5 !px-3 !gap-1"
                    :class="effectiveSymlinkPanelSection === 'repair' ? 'border-slate-200/70 bg-slate-700/40 text-slate-100' : 'border-slate-50/20 hover:apply'"
                    @click="symlinkPanelSection = 'repair'"
                  >
                    Repair
                  </button>
                  <button
                    v-if="showSymlinkManifestTools"
                    class="button-small border !py-1.5 !px-3 !gap-1"
                    :class="effectiveSymlinkPanelSection === 'snapshot' ? 'border-slate-200/70 bg-slate-700/40 text-slate-100' : 'border-slate-50/20 hover:apply'"
                    @click="symlinkPanelSection = 'snapshot'"
                  >
                    Snapshot
                  </button>
                  <button
                    v-if="showSymlinkBackupScheduleSettings"
                    class="button-small border !py-1.5 !px-3 !gap-1"
                    :class="effectiveSymlinkPanelSection === 'schedule' ? 'border-slate-200/70 bg-slate-700/40 text-slate-100' : 'border-slate-50/20 hover:apply'"
                    @click="symlinkPanelSection = 'schedule'"
                  >
                    Schedule
                  </button>
                </div>

                <div v-if="effectiveSymlinkPanelSection === 'repair'" class="grid gap-3 lg:grid-cols-2">
                  <div class="space-y-2">
                    <label class="flex flex-col gap-1">
                      <span>Playbook</span>
                      <select
                        v-model="symlinkRepairPlaybook"
                        title="Prebuilt migration workflows. Choose custom for manual control."
                        class="rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                      >
                        <option
                          v-for="option in symlinkRepairPlaybookOptions"
                          :key="`repair-playbook-${option.value}`"
                          :value="option.value"
                        >
                          {{ option.label }}
                        </option>
                      </select>
                    </label>
                    <div v-if="symlinkRepairIsRootMigrationMode" class="grid gap-2">
                      <label class="flex flex-col gap-1">
                        <span>From root</span>
                        <select
                          v-model="symlinkRepairFromRootPick"
                          title="Source symlink root. Select Custom to type manually."
                          class="rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                          @change="applySymlinkPathPick(symlinkRepairFromRootPick, symlinkRepairFromRoot)"
                        >
                          <option :value="CUSTOM_SYMLINK_PATH">Custom</option>
                          <option v-for="path in symlinkRootPathOptions" :key="`from-root-${path}`" :value="path">{{ path }}</option>
                        </select>
                        <Input v-if="symlinkRepairFromRootPick === CUSTOM_SYMLINK_PATH" v-model="symlinkRepairFromRoot" placeholder="/mnt/debrid/decypharr_symlinks" title="Exact source symlink root path." />
                      </label>
                      <label class="flex flex-col gap-1">
                        <span>To root</span>
                        <select
                          v-model="symlinkRepairToRootPick"
                          title="Destination symlink root. Select Custom to type manually."
                          class="rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                          @change="applySymlinkPathPick(symlinkRepairToRootPick, symlinkRepairToRoot)"
                        >
                          <option :value="CUSTOM_SYMLINK_PATH">Custom</option>
                          <option v-for="path in symlinkRootPathOptions" :key="`to-root-${path}`" :value="path">{{ path }}</option>
                        </select>
                        <Input v-if="symlinkRepairToRootPick === CUSTOM_SYMLINK_PATH" v-model="symlinkRepairToRoot" placeholder="/mnt/debrid/combined_symlinks" title="Exact destination symlink root path." />
                      </label>
                    <label class="flex items-center gap-2">
                        <input v-model="symlinkRepairOverwriteExisting" type="checkbox" class="accent-slate-400" title="Replace existing destination symlink entries." />
                        <span>Overwrite destination symlink when already present</span>
                      </label>
                      <label class="flex items-center gap-2">
                        <input v-model="symlinkRepairCopyInsteadOfMove" type="checkbox" class="accent-slate-400" title="Copy entries and keep source symlinks." />
                        <span>Copy entries instead of moving (keep source symlinks)</span>
                      </label>
                    </div>
                    <div v-else-if="symlinkRepairIsPrefixMode" class="grid gap-2">
                      <label class="flex flex-col gap-1">
                        <span>From prefix</span>
                        <select
                          v-model="symlinkRepairFromPrefixPick"
                          title="Target prefix to replace. Select Custom to type manually."
                          class="rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                          @change="applySymlinkPathPick(symlinkRepairFromPrefixPick, symlinkRepairFromPrefix)"
                        >
                          <option :value="CUSTOM_SYMLINK_PATH">Custom</option>
                          <option v-for="path in symlinkPrefixPathOptions" :key="`from-prefix-${path}`" :value="path">{{ path }}</option>
                        </select>
                        <Input v-if="symlinkRepairFromPrefixPick === CUSTOM_SYMLINK_PATH" v-model="symlinkRepairFromPrefix" placeholder="/mnt/debrid/old/path" title="Prefix to search for in symlink targets." />
                      </label>
                      <label class="flex flex-col gap-1">
                        <span>To prefix</span>
                        <select
                          v-model="symlinkRepairToPrefixPick"
                          title="Replacement prefix path. Select Custom to type manually."
                          class="rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                          @change="applySymlinkPathPick(symlinkRepairToPrefixPick, symlinkRepairToPrefix)"
                        >
                          <option :value="CUSTOM_SYMLINK_PATH">Custom</option>
                          <option v-for="path in symlinkPrefixPathOptions" :key="`to-prefix-${path}`" :value="path">{{ path }}</option>
                        </select>
                        <Input v-if="symlinkRepairToPrefixPick === CUSTOM_SYMLINK_PATH" v-model="symlinkRepairToPrefix" placeholder="/mnt/debrid/new/path" title="Prefix written into matching symlink targets." />
                      </label>
                    </div>
                    <div v-else-if="symlinkRepairIsPresetMode" class="text-slate-400 text-[11px]">
                      Built-in preset rewrite will be used with service-scoped roots by default.
                    </div>
                  </div>

                  <div class="space-y-2">
                    <label v-if="symlinkRepairIsPrefixMode" class="flex flex-col gap-1">
                      <span>Add root from common paths</span>
                      <div class="flex items-center gap-2">
                        <select
                          v-model="symlinkRepairRootsPick"
                          title="Pick a root to append to Roots override."
                          class="flex-1 rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                        >
                          <option value="">Select path</option>
                          <option v-for="path in symlinkRootPathOptions" :key="`roots-pick-${path}`" :value="path">{{ path }}</option>
                        </select>
                        <button
                          title="Append selected path into Roots override."
                          class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                          type="button"
                          @click="addSymlinkRootFromPick"
                        >
                          <span class="material-symbols-rounded !text-[16px]">add</span>
                          <span>Add</span>
                        </button>
                      </div>
                    </label>
                    <label v-if="symlinkRepairIsPrefixMode" class="flex flex-col gap-1">
                      <span>Roots override (optional, comma/newline separated)</span>
                      <textarea
                        v-model="symlinkRepairRoots"
                        title="Replaces default scoped roots for this run."
                        class="min-h-20 rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                        placeholder="/mnt/debrid/decypharr_symlinks&#10;/mnt/debrid/clid_symlinks"
                      />
                    </label>
                    <div v-if="symlinkRepairIsPresetMode" class="text-slate-400 text-[11px]">
                      Preset runs use service-scoped roots by default for this page.
                    </div>
                    <label class="flex flex-col gap-1">
                      <span>Backup manifest path (optional override, used on apply)</span>
                      <Input v-model="symlinkRepairBackupPath" placeholder="/config/symlink-repair/repair-manifests/{service}-{timestamp}.json" title="Optional explicit backup manifest path for apply runs." />
                    </label>
                    <label class="flex items-center gap-2">
                      <input v-model="symlinkRepairAutoBackup" type="checkbox" class="accent-slate-400" title="Auto-create backup manifest on apply." />
                      <span>Auto-create backup manifest on apply</span>
                    </label>
                    <label class="flex items-center gap-2">
                      <input v-model="symlinkRepairIncludeBroken" type="checkbox" class="accent-slate-400" title="Include symlinks whose targets are currently missing." />
                      <span>Include currently broken symlinks</span>
                    </label>
                    <label class="flex items-center gap-2">
                      <input v-model="symlinkRepairApplyConfirmed" type="checkbox" class="accent-slate-400" title="Required before apply runs." />
                      <span>I understand this will relink symlinks when using Apply repair</span>
                    </label>
                  </div>
                </div>
                <div v-if="effectiveSymlinkPanelSection === 'repair'" class="flex flex-wrap items-center justify-end gap-2 border-t border-slate-700/60 pt-2">
                  <button
                    title="Preview changes only. No symlinks are modified."
                    class="button-small border border-slate-50/20 hover:apply !py-2 !px-3 !gap-1"
                    :disabled="symlinkRepairLoading"
                    @click="runSymlinkRepair(true)"
                  >
                    <span class="material-symbols-rounded !text-[18px]">preview</span>
                    <span>{{ symlinkRepairLoading ? 'Running...' : 'Dry run' }}</span>
                  </button>
                  <button
                    title="Apply selected migration and repair changes."
                    class="button-small border border-amber-500/40 hover:apply !py-2 !px-3 !gap-1"
                    :disabled="symlinkRepairLoading"
                    @click="runSymlinkRepair(false)"
                  >
                    <span class="material-symbols-rounded !text-[18px]">build</span>
                    <span>{{ symlinkRepairLoading ? 'Applying...' : 'Apply repair' }}</span>
                  </button>
                </div>

                <div v-if="showSymlinkManifestTools && effectiveSymlinkPanelSection === 'snapshot'" class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-3">
                  <div class="flex items-center justify-between gap-2">
                    <div class="text-sm font-semibold text-slate-200" title="Snapshot backup and restore.">Symlink Snapshot Backup / Restore</div>
                    <a
                      :href="symlinkDocsUrl"
                      target="_blank"
                      rel="noopener"
                      class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                      title="Open Snapshot docs."
                    >
                      <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
                      <span>Docs</span>
                    </a>
                  </div>
                  <label class="flex flex-col gap-1">
                    <span>Manifest path</span>
                    <div class="flex items-center gap-2">
                      <select
                        v-model="symlinkManifestPathPick"
                        title="Select existing manifest path or choose Custom path."
                        class="flex-1 rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                      >
                        <option
                          v-for="option in symlinkManifestPathOptions"
                          :key="`snapshot-manifest-path-${option.value}`"
                          :value="option.value"
                        >
                          {{ option.label }}
                        </option>
                        <option :value="CUSTOM_MANIFEST_PATH">Custom path</option>
                      </select>
                      <button
                        title="Re-scan the manifest directory."
                        class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-3 !gap-1"
                        :disabled="symlinkManifestFilesLoading"
                        @click="refreshSymlinkManifestFiles"
                      >
                        <span class="material-symbols-rounded !text-[16px]">refresh</span>
                        <span>{{ symlinkManifestFilesLoading ? 'Loading...' : 'Refresh' }}</span>
                      </button>
                    </div>
                    <Input
                      v-if="symlinkManifestPathPick === CUSTOM_MANIFEST_PATH"
                      v-model="symlinkManifestPath"
                      placeholder="/config/symlink-repair/snapshots/latest.json"
                      title="Backup destination and restore source path."
                    />
                  </label>
                  <div v-if="symlinkManifestFilesError" class="text-amber-200">{{ symlinkManifestFilesError }}</div>

                  <div class="grid gap-3 lg:grid-cols-2">
                    <div class="rounded border border-slate-700/60 bg-slate-900/25 p-2 space-y-2">
                      <div class="font-semibold text-slate-200">Backup Snapshot</div>
                      <BackupStorageSelector v-model="symlinkManualBackupDestination" :capabilities="symlinkBackupStorageCapabilities" :disabled="symlinkManifestLoading" />
                      <p v-if="symlinkBackupStorageSupported && symlinkManualBackupDestination" class="text-slate-300">New backups use the selected destination. Choose a stored backup from the list for compare or restore.</p>
                      <label v-if="symlinkManifestBackupSupported" class="flex flex-col gap-1">
                        <span>Snapshot roots</span>
                        <select
                          v-model="symlinkManifestRootSelection"
                          title="Choose current root, all defaults, specific root, or custom."
                          class="rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                        >
                          <option
                            v-for="option in symlinkSnapshotRootOptions"
                            :key="`snapshot-root-${option.value}`"
                            :value="option.value"
                          >
                            {{ option.label }}
                          </option>
                        </select>
                      </label>
                      <label v-if="symlinkManifestBackupSupported && symlinkManifestRootSelection === SNAPSHOT_ROOT_CUSTOM" class="flex flex-col gap-1">
                        <span>Custom snapshot roots (comma/newline separated)</span>
                        <textarea
                          v-model="symlinkManifestRoots"
                          title="Used only when Snapshot roots is set to Custom."
                          class="min-h-20 rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                          placeholder="/mnt/debrid/decypharr_symlinks&#10;/mnt/debrid/clid_symlinks"
                        />
                      </label>
                      <label v-if="symlinkManifestBackupSupported" class="flex items-center gap-2">
                        <input v-model="symlinkManifestIncludeBroken" type="checkbox" class="accent-slate-400" title="Include entries whose targets do not exist." />
                        <span>Include currently broken symlinks in backup snapshot</span>
                      </label>
                      <button
                        v-if="symlinkManifestBackupSupported"
                        title="Create a standalone snapshot manifest."
                        class="button-small border border-slate-50/20 hover:apply !py-2 !px-3 !gap-1"
                        :disabled="symlinkManifestLoading"
                        @click="runSymlinkManifestBackup"
                      >
                        <span class="material-symbols-rounded !text-[18px]">save</span>
                        <span>{{ symlinkManifestLoading ? 'Working...' : 'Backup snapshot now' }}</span>
                      </button>
                      <div
                        v-if="symlinkManifestLoading && symlinkManifestBackupAsyncSupported"
                        class="rounded border border-slate-700/60 bg-slate-900/30 p-2 text-slate-300"
                      >
                        <div>
                          Status:
                          <span class="text-slate-100">{{ symlinkManifestJobState || 'running' }}</span>
                        </div>
                        <div v-if="symlinkManifestJobProgress">
                          Progress:
                          <span class="text-slate-100">
                            {{ Number(symlinkManifestJobProgress.processed_symlinks || 0).toLocaleString() }}
                            <template v-if="symlinkManifestJobProgress.total_symlinks != null">
                              / {{ Number(symlinkManifestJobProgress.total_symlinks).toLocaleString() }}
                            </template>
                          </span>
                        </div>
                        <div v-if="symlinkManifestJobProgress?.recorded_entries != null">
                          Recorded entries:
                          <span class="text-slate-100">{{ Number(symlinkManifestJobProgress.recorded_entries || 0).toLocaleString() }}</span>
                        </div>
                        <div v-if="symlinkManifestJobProgress?.errors != null">
                          Errors:
                          <span class="text-slate-100">{{ Number(symlinkManifestJobProgress.errors || 0).toLocaleString() }}</span>
                        </div>
                      </div>
                    </div>

                    <div class="rounded border border-slate-700/60 bg-slate-900/25 p-2 space-y-2">
                      <div class="font-semibold text-slate-200">Restore Snapshot</div>
                      <div v-if="symlinkManifestRestoreSupported" class="grid gap-2">
                        <label class="flex items-center gap-2">
                          <input v-model="symlinkManifestRestoreDryRun" type="checkbox" class="accent-slate-400" title="Preview restore only." />
                          <span>Restore dry run</span>
                        </label>
                        <label class="flex items-center gap-2">
                          <input v-model="symlinkManifestRestoreOverwriteExisting" type="checkbox" class="accent-slate-400" title="Replace existing destination paths during restore." />
                          <span>Overwrite existing destination paths during restore</span>
                        </label>
                        <label class="flex items-center gap-2">
                          <input v-model="symlinkManifestRestoreBroken" type="checkbox" class="accent-slate-400" title="Restore entries with missing targets." />
                          <span>Restore entries with missing targets</span>
                        </label>
                        <button
                          v-if="symlinkManifestCompareSupported"
                          title="Preview what this restore would change with current options."
                          class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-2 !gap-1"
                          :disabled="symlinkManifestCompareLoading || symlinkManifestLoading"
                          @click="runSymlinkManifestCompare"
                        >
                          <span class="material-symbols-rounded !text-[16px]">rule_settings</span>
                          <span>{{ symlinkManifestCompareLoading ? 'Comparing...' : 'Preview changes' }}</span>
                        </button>
                        <div v-if="symlinkManifestCompareError" class="text-amber-200">{{ symlinkManifestCompareError }}</div>
                        <div v-if="symlinkManifestCompareResult" class="rounded border border-slate-700/60 bg-slate-900/30 p-2 space-y-2">
                          <div class="text-slate-200 font-semibold">Restore preview summary</div>
                          <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                            <div class="rounded border border-emerald-600/30 bg-emerald-900/20 px-2 py-1">
                              Restore: {{ Number(symlinkManifestCompareResult.projected_restored || 0).toLocaleString() }}
                            </div>
                            <div class="rounded border border-amber-600/30 bg-amber-900/20 px-2 py-1">
                              Skip existing: {{ Number(symlinkManifestCompareResult.projected_skipped_existing || 0).toLocaleString() }}
                            </div>
                            <div class="rounded border border-sky-600/30 bg-sky-900/20 px-2 py-1">
                              Skip unchanged: {{ Number(symlinkManifestCompareResult.projected_skipped_unchanged || 0).toLocaleString() }}
                            </div>
                            <div class="rounded border border-rose-600/30 bg-rose-900/20 px-2 py-1">
                              Skip missing target: {{ Number(symlinkManifestCompareResult.projected_skipped_nonexistent_target || 0).toLocaleString() }}
                            </div>
                            <div class="rounded border border-slate-600/30 bg-slate-900/20 px-2 py-1">
                              Invalid entries: {{ Number(symlinkManifestCompareResult.projected_skipped_invalid_entries || 0).toLocaleString() }}
                            </div>
                            <div class="rounded border border-slate-600/30 bg-slate-900/20 px-2 py-1">
                              Total entries: {{ Number(symlinkManifestCompareResult.total_entries || 0).toLocaleString() }}
                            </div>
                          </div>
                          <div v-if="Array.isArray(symlinkManifestCompareResult.sample_changes) && symlinkManifestCompareResult.sample_changes.length" class="space-y-1">
                            <div class="text-slate-300">
                              Sample actions (up to {{ Number(symlinkManifestCompareResult.sample_limit || 0).toLocaleString() }}):
                            </div>
                            <div class="max-h-40 overflow-y-auto space-y-1 pr-1">
                              <div
                                v-for="(entry, idx) in symlinkManifestCompareResult.sample_changes"
                                :key="`manifest-compare-sample-${idx}-${entry.link_path || entry.target || idx}`"
                                class="rounded border border-slate-700/60 bg-slate-900/20 p-2"
                              >
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                  <span class="text-[11px] px-2 py-0.5 rounded-full border" :class="symlinkManifestCompareActionClass(entry.action)">
                                    {{ symlinkManifestCompareActionLabel(entry.action) }}
                                  </span>
                                  <span class="text-slate-300 font-mono break-all">{{ entry.link_path }}</span>
                                </div>
                                <div class="text-slate-400 mt-1 break-all">Target: {{ entry.target }}</div>
                                <div v-if="entry.current_target" class="text-slate-500 mt-0.5 break-all">Current: {{ entry.current_target }}</div>
                              </div>
                            </div>
                          </div>
                        </div>
                        <label v-if="!symlinkManifestRestoreDryRun" class="flex items-center gap-2">
                          <input v-model="symlinkManifestRestoreConfirmed" type="checkbox" class="accent-slate-400" title="Required before apply restore." />
                          <span>I understand apply restore will relink symlinks from the manifest</span>
                        </label>
                        <button
                          title="Restore from selected manifest path."
                          class="button-small border border-amber-500/40 hover:apply !py-2 !px-3 !gap-1"
                          :disabled="symlinkManifestLoading"
                          @click="runSymlinkManifestRestore()"
                        >
                          <span class="material-symbols-rounded !text-[18px]">restore</span>
                          <span>{{ symlinkManifestLoading ? 'Working...' : (symlinkManifestRestoreDryRun ? 'Restore dry run' : 'Apply restore') }}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                </div>

                <div v-if="showSymlinkBackupScheduleSettings && effectiveSymlinkPanelSection === 'schedule'" class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <div class="text-slate-200 font-semibold" title="Scheduled snapshot backups.">
                      Scheduled Snapshot Backup
                    </div>
                    <a
                      :href="symlinkDocsUrl"
                      target="_blank"
                      rel="noopener"
                      class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                      title="Open Schedule docs."
                    >
                      <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
                      <span>Docs</span>
                    </a>
                  </div>
                  <div class="flex flex-wrap gap-4 text-slate-400">
                    <span title="Current scheduler state.">Status: <span class="text-slate-200">{{ symlinkBackupStatus?.status || 'unknown' }}</span></span>
                    <span title="Most recent scheduled backup run timestamp.">Last run: <span class="text-slate-200">{{ formatStatusTimestamp(symlinkBackupStatus?.last_backup_at) }}</span></span>
                    <span title="Next planned scheduled backup run timestamp.">Next run: <span class="text-slate-200">{{ formatStatusTimestamp(symlinkBackupStatus?.next_backup_at) }}</span></span>
                    <span title="Configured manifest retention count.">Retention: <span class="text-slate-200">{{ Number(symlinkBackupStatus?.symlink_backup_retention_count ?? symlinkBackupRetentionCount) || 0 }}</span></span>
                  </div>
                  <div class="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                    <label class="flex items-center gap-2">
                      <input v-model="symlinkBackupScheduleEnabled" type="checkbox" class="accent-slate-400" title="Enable internal scheduled symlink backup." />
                      <span>Enable scheduled symlink backup</span>
                    </label>
                    <label class="flex items-center gap-2">
                      <span title="24-hour schedule anchor time.">Start time</span>
                      <Input v-model="symlinkBackupStartTime" type="time" class="w-32" title="24-hour schedule anchor time." />
                    </label>
                    <label class="flex items-center gap-2">
                      <span title="Hours between runs. Minimum 1.">Interval (hours)</span>
                      <Input v-model="symlinkBackupInterval" type="number" min="1" placeholder="168" class="w-24" title="Hours between runs. Minimum 1." />
                    </label>
                    <label class="flex items-center gap-2">
                      <input v-model="symlinkBackupIncludeBroken" type="checkbox" class="accent-slate-400" title="Include entries whose targets are currently missing." />
                      <span>Include broken entries</span>
                    </label>
                    <label class="flex items-center gap-2">
                      <span title="Newest manifests to keep. 0 disables pruning.">Retention (count)</span>
                      <Input v-model="symlinkBackupRetentionCount" type="number" min="0" placeholder="0" class="w-24" />
                    </label>
                  </div>
                  <BackupStorageSelector v-model="symlinkBackupDestination" :capabilities="symlinkBackupStorageCapabilities" :disabled="symlinkBackupSaving" />
                  <label class="flex flex-col gap-1">
                    <span>Scheduled backup path template{{ symlinkBackupStorageSupported && symlinkBackupDestination ? ' (retained, inactive for selected destination)' : '' }}</span>
                    <Input
                      v-model="symlinkBackupPathTemplate"
                      :disabled="symlinkBackupStorageSupported && !!symlinkBackupDestination"
                      placeholder="/config/symlink-repair/snapshots/{process_slug}-{timestamp}.json"
                      title="Supports tokens: {timestamp}, {date}, {time}, {process_name}, {process_slug}."
                    />
                  </label>
                  <label class="flex flex-col gap-1">
                    <span>Scheduled roots override (optional, comma/newline separated)</span>
                    <textarea
                      v-model="symlinkBackupRoots"
                      title="Limit scheduled scan to specific roots; empty uses defaults."
                      class="min-h-20 rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                      placeholder="/mnt/debrid/decypharr_symlinks&#10;/mnt/debrid/clid_symlinks"
                    />
                  </label>
                  <button
                    title="Save schedule settings and reschedule backend jobs."
                    class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-3 !gap-1"
                    :disabled="symlinkBackupSaving"
                    @click="saveSymlinkBackupSettings"
                  >
                    <span class="material-symbols-rounded !text-[18px]">save</span>
                    <span>{{ symlinkBackupSaving ? 'Saving...' : 'Save backup schedule' }}</span>
                  </button>
                  <div v-if="showSymlinkBackupManifestList" class="rounded border border-slate-700/60 bg-slate-900/25 p-2 space-y-2">
                    <div class="text-slate-200 font-semibold" title="Restore using scheduled backup manifests.">Restore Scheduled Backup</div>
                    <div class="flex items-center gap-2">
                      <select
                        v-model="symlinkBackupSelectedManifest"
                        title="Choose a scheduled backup manifest to restore from."
                        class="flex-1 rounded border border-slate-600 bg-slate-900/60 px-2 py-1"
                      >
                        <option value="">Select backup manifest</option>
                        <option
                          v-for="entry in symlinkBackupManifests"
                          :key="entry.path"
                          :value="entry.path"
                        >
                          {{ entry.path }}
                        </option>
                      </select>
                      <button
                        title="Re-scan manifests matching this template."
                        class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-3 !gap-1"
                        :disabled="symlinkBackupManifestsLoading"
                        @click="refreshSymlinkBackupManifests"
                      >
                        <span class="material-symbols-rounded !text-[16px]">refresh</span>
                        <span>{{ symlinkBackupManifestsLoading ? 'Loading...' : 'Refresh' }}</span>
                      </button>
                    </div>
                    <div v-if="symlinkBackupManifestsError" class="text-amber-200">{{ symlinkBackupManifestsError }}</div>
                    <div v-else-if="!symlinkBackupManifestsLoading && !symlinkBackupManifests.length" class="text-slate-400">
                      No scheduled backup manifests found for the current template.
                    </div>
                    <div class="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                      <label class="flex items-center gap-2">
                        <input v-model="symlinkManifestRestoreDryRun" type="checkbox" class="accent-slate-400" title="Preview restore only." />
                        <span>Restore dry run</span>
                      </label>
                      <label class="flex items-center gap-2">
                        <input v-model="symlinkManifestRestoreOverwriteExisting" type="checkbox" class="accent-slate-400" title="Replace existing destination paths during restore." />
                        <span>Overwrite existing</span>
                      </label>
                      <label class="flex items-center gap-2">
                        <input v-model="symlinkManifestRestoreBroken" type="checkbox" class="accent-slate-400" title="Restore entries with missing targets." />
                        <span>Restore missing targets</span>
                      </label>
                      <label v-if="!symlinkManifestRestoreDryRun" class="flex items-center gap-2">
                        <input v-model="symlinkManifestRestoreConfirmed" type="checkbox" class="accent-slate-400" title="Required before apply restore." />
                        <span>Confirm apply restore</span>
                      </label>
                    </div>
                    <button
                      title="Run restore for selected manifest with current options."
                      class="button-small border border-amber-500/40 hover:apply !py-1.5 !px-3 !gap-1"
                      :disabled="symlinkManifestLoading || !symlinkBackupSelectedManifest"
                      @click="runSymlinkManifestRestore(symlinkBackupSelectedManifest)"
                    >
                      <span class="material-symbols-rounded !text-[18px]">restore</span>
                      <span>{{ symlinkManifestLoading ? 'Working...' : (symlinkManifestRestoreDryRun ? 'Restore selected (dry run)' : 'Apply restore selected') }}</span>
                    </button>
                  </div>
                </div>

                <div v-if="symlinkRepairError" class="text-amber-200">{{ symlinkRepairError }}</div>
                <div v-if="symlinkManifestError" class="text-amber-200">{{ symlinkManifestError }}</div>

                <div v-if="symlinkRepairResult" class="rounded border border-slate-700/60 bg-slate-900/30 p-2 space-y-2">
                  <div class="flex flex-wrap gap-3 text-slate-300">
                    <span>Scanned: <span class="text-slate-100">{{ symlinkRepairResult.scanned_symlinks }}</span></span>
                    <span>Changed: <span class="text-slate-100">{{ symlinkRepairResult.changed }}</span></span>
                    <span>Errors: <span class="text-slate-100">{{ (symlinkRepairResult.errors || []).length }}</span></span>
                  </div>
                  <pre class="overflow-auto max-h-64 text-[11px] leading-5 text-slate-200">{{ JSON.stringify(symlinkRepairResult, null, 2) }}</pre>
                </div>
                <div v-if="symlinkManifestResult" class="rounded border border-slate-700/60 bg-slate-900/30 p-2 space-y-2">
                  <pre class="overflow-auto max-h-64 text-[11px] leading-5 text-slate-200">{{ JSON.stringify(symlinkManifestResult, null, 2) }}</pre>
                </div>
              </div>
                </div>
              </div>
            </div>
            <div
              v-if="updateSupported && updatePanelOpen"
              class="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/80 p-3"
              @click.self="closeUpdatePanel"
            >
              <div class="relative bg-slate-900 border border-slate-700 rounded-lg shadow-lg w-full max-w-5xl max-h-[90vh] overflow-hidden">
                <button
                  class="absolute right-2 top-2 material-symbols-rounded text-slate-300 hover:text-white z-10"
                  title="Close Updates panel."
                  @click="closeUpdatePanel"
                >
                  close
                </button>
                <div class="p-3 text-xs text-slate-300 overflow-y-auto max-h-[90vh]">
              <div class="flex flex-col gap-3">
                <div class="flex flex-wrap items-start justify-between gap-3 pr-10">
                  <div class="space-y-1">
                    <div class="flex items-center gap-2">
                      <div class="text-sm font-semibold text-slate-200">Updates</div>
                      <a
                        :href="autoUpdateDocsUrl"
                        target="_blank"
                        rel="noopener"
                        class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
                        title="Open Auto-update docs."
                      >
                        <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
                        <span>Docs</span>
                      </a>
                    </div>
                    <div>Current version: <span class="text-slate-100">{{ updateCurrentVersion }}</span></div>
                    <div>Last check: <span class="text-slate-100">{{ updateLastCheckedDisplay }}</span></div>
                    <div v-if="updateAvailableVersion">Available: <span class="text-slate-100">{{ updateAvailableVersion }}</span></div>
                    <div>Status: <span class="text-slate-100">{{ updateStatusLabel }}</span></div>
                    <div
                      v-if="infinidyskInstallMethodLabel"
                      class="mt-2 rounded border border-slate-700/60 bg-slate-950/40 p-2 space-y-1"
                    >
                      <div>
                        Installed using:
                        <span class="font-medium text-slate-100">{{ infinidyskInstallMethodLabel }}</span>
                      </div>
                      <div v-if="infinidyskInstallInfo?.resolved_release">
                        Resolved release:
                        <span class="text-slate-100">{{ infinidyskInstallInfo.resolved_release }}</span>
                      </div>
                      <div v-if="infinidyskInstallInfo?.asset_name" class="break-all">
                        Archive: <span class="text-slate-100">{{ infinidyskInstallInfo.asset_name }}</span>
                      </div>
                      <div v-if="infinidyskInstallInfo?.source_commit" class="break-all">
                        Source commit: <span class="text-slate-100">{{ infinidyskInstallInfo.source_commit }}</span>
                      </div>
                      <div
                        v-if="infinidyskInstallInfo?.fallback_reason"
                        class="text-amber-200"
                      >
                        Prebuilt fallback: {{ infinidyskInstallInfo.fallback_reason }}
                      </div>
                    </div>
                    <div
                      v-if="updateTimingSupported && updateTimingDisplay"
                      class="font-medium"
                      :class="updateStatus?.downtime_status === 'ongoing' ? 'text-rose-200' : 'text-emerald-200'"
                      title="Install is the complete update operation. Downtime is measured from stopping the old service until an application readiness probe succeeds."
                    >
                      {{ updateTimingDisplay }}
                    </div>
                    <div v-if="updateError" class="text-amber-200">{{ updateError }}</div>
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    <button
                      class="button-small border border-slate-50/20 hover:apply !py-2 !px-3 !gap-1"
                      :disabled="updateOperationBusy"
                      @click="runUpdateCheck"
                    >
                      <span class="material-symbols-rounded !text-[18px]" :class="updateCheckLoading ? 'animate-spin' : ''">sync</span>
                      <span>{{ updateCheckLoading ? 'Checking...' : 'Check for updates' }}</span>
                    </button>
                    <button
                      v-if="updateStatusLabel === 'update_available' && !configuredSavedTarget"
                      class="button-small border border-slate-50/20 hover:start !py-2 !px-3 !gap-1"
                      :disabled="updateOperationBusy"
                      @click="runUpdateInstall(false)"
                    >
                      <span class="material-symbols-rounded !text-[18px]">download</span>
                      <span>{{ updateInstallLoading ? 'Installing...' : 'Install update' }}</span>
                    </button>
                    <button
                      v-if="configuredTargetNeedsInstall"
                      class="button-small border border-emerald-500/40 hover:start !py-2 !px-3 !gap-1"
                      :disabled="updateOperationBusy"
                      :title="configuredTargetTooltip"
                      @click="runUpdateInstall(false, 'configured')"
                    >
                      <span class="material-symbols-rounded !text-[18px]">download</span>
                      <span>{{ updateInstallLoading ? 'Installing...' : configuredTargetActionLabel }}</span>
                    </button>
                    <button
                      v-if="configuredSourceInstallSupported && configuredSavedTarget"
                      class="button-small border border-amber-500/40 hover:apply !py-2 !px-3 !gap-1"
                      :disabled="updateOperationBusy"
                      :title="overrideLatestTooltip"
                      @click="runUpdateInstall(true)"
                    >
                      <span class="material-symbols-rounded !text-[18px]">warning</span>
                      <span>Override + latest</span>
                    </button>
                  </div>
                </div>
                <div
                  v-if="updateOperationBusy"
                  class="flex items-center gap-2 rounded border border-sky-500/40 bg-sky-950/30 px-3 py-2 text-sky-100"
                  aria-live="polite"
                >
                  <span class="material-symbols-rounded animate-spin text-sky-300">progress_activity</span>
                  <span>{{ updateOperationProgress || 'Update operation is running...' }}</span>
                </div>
                <div class="flex flex-wrap items-center gap-3">
                  <label class="flex items-center gap-2">
                    <input type="checkbox" v-model="autoUpdateEnabled" class="accent-slate-400" />
                    <span>Scheduled update checks</span>
                  </label>
                  <label v-if="autoUpdateModeSupported && autoUpdateEnabled" class="flex items-center gap-2">
                    <span>When available</span>
                    <select
                      v-model="autoUpdateMode"
                      class="rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-sm text-slate-100"
                    >
                      <option value="check_only">Show on dashboard</option>
                      <option value="install">Install automatically</option>
                    </select>
                  </label>
                  <label v-if="autoUpdateStartTimeSupported" class="flex items-center gap-2">
                    <span>Start time</span>
                    <Input v-model="autoUpdateStartTime" type="time" class="w-32" />
                  </label>
                  <label class="flex items-center gap-2">
                    <span>Interval (hours)</span>
                    <Input v-model="autoUpdateInterval" type="number" min="1" placeholder="24" class="w-24" />
                  </label>
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-3 !gap-1"
                    :disabled="autoUpdateSaving"
                    @click="saveAutoUpdateSettings"
                  >
                    <span class="material-symbols-rounded !text-[18px]">save</span>
                    <span>{{ autoUpdateSaving ? 'Saving...' : 'Save auto-update' }}</span>
                  </button>
                  <span class="text-slate-400">Next check: {{ updateNextCheckDisplay }}</span>
                </div>
                <div class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-1">
                  <div class="font-semibold text-slate-200">Why this matters</div>
                  <div class="text-slate-400">
                    Choose whether the schedule only reports pending updates on the dashboard or installs them automatically.
                  </div>
                  <a
                    :href="servicePageDocsAutoUpdateUrl"
                    target="_blank"
                    rel="noopener"
                    class="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200"
                  >
                    <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
                    <span>Read docs section</span>
                  </a>
                </div>
              </div>
                </div>
              </div>
            </div>
            <JsonEditorVue v-model="Config" @change="onProcessChange" :schema="processSchema" class="jse-theme-dark grow overflow-auto" />
            <div v-if="validationErrors.length" class="mt-1 p-2 rounded bg-red-900/30 border border-red-700 text-red-200 text-xs space-y-1">
              <div class="font-semibold text-red-100">Why invalid</div>
              <div v-for="(entry, i) in validationErrorDetails" :key="`validation-${i}`" class="space-y-0.5">
                <div class="break-all">• {{ entry.summary }}</div>
                <div class="font-mono text-red-300/80 break-all">
                  raw: {{ entry.rawPath }} ({{ entry.keyword || 'validation' }}) - {{ entry.rawMessage }}
                </div>
              </div>
            </div>
          </div>

          <!-- SERVICE CONFIG TAB (no schema) -->
          <div v-if="selectedTab === 1" class="grow flex flex-col overflow-hidden gap-4">
            <JsonEditorVue v-model="serviceConfig" class="jse-theme-dark overflow-y-auto grow" />
          </div>

          <!-- EMBEDDED UI TAB -->
          <div v-if="selectedTab === serviceUiTabId" class="grow flex flex-col overflow-hidden">
            <div class="px-4 py-2 text-xs text-slate-400 flex items-center justify-between gap-3">
              {{ uiTabDescription }}
              <div class="flex items-center gap-2">
                <a
                  v-if="localUiDirectUrl"
                  :href="localUiDirectUrl"
                  class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-2 !gap-1"
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open the service directly at its local address"
                >
                  <span class="material-symbols-rounded !text-[18px]">open_in_new</span>
                  <span>Open in New Tab</span>
                </a>
                <a
                  v-if="servicePublicPortalUrl"
                  :href="servicePublicPortalUrl"
                  class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-2 !gap-1"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span class="material-symbols-rounded !text-[18px]">open_in_new</span>
                  <span>{{ uiOpenLabel }}</span>
                </a>
                <button
                  v-if="uiEmbedSrc && !infinidyskV2EmbeddedUnavailable"
                  class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-2 !gap-1"
                  @click="uiEmbedExpanded = !uiEmbedExpanded"
                >
                  <span class="material-symbols-rounded !text-[18px]">
                    {{ uiEmbedExpanded ? 'fullscreen_exit' : 'fullscreen' }}
                  </span>
                  <span>{{ uiEmbedExpanded ? 'Exit Full Window' : 'Full Window' }}</span>
                </button>
              </div>
            </div>
            <div v-if="uiPathOptions.length" class="px-4 pb-2">
              <SelectComponent v-model="uiPathSelection" :items="uiPathOptions" class="min-w-[180px]" />
            </div>
            <div v-if="infinidyskV2EmbeddedUnavailable" class="mx-4 mb-4 rounded border border-amber-500/40 bg-amber-950/20 p-4 text-sm text-amber-100">
              InfiniDysk 2 requires its own root URL. Open the direct local address or configured public portal above; embedded subpath login and playback are unavailable until this backend advertises a validated adapter. Keep existing stream URL origins and signed paths reachable.
            </div>
            <div
              v-if="isAutheliaService"
              class="mx-4 mb-4 flex grow items-center justify-center rounded border border-amber-500/40 bg-amber-950/20 p-5"
            >
              <div class="max-w-2xl space-y-3 text-sm text-slate-200">
                <div class="flex items-start gap-3">
                  <span class="material-symbols-rounded mt-0.5 text-amber-300">shield_lock</span>
                  <div class="space-y-2">
                    <h3 class="text-base font-semibold text-amber-100">Authelia opens in its public portal</h3>
                    <p>
                      Authelia intentionally blocks iframe embedding to protect sign-in and 2FA pages from clickjacking.
                      DUMB keeps that protection intact, so authentication and account settings open at Authelia's
                      configured public HTTPS URL.
                    </p>
                    <p class="text-slate-400">
                      This is expected security behavior; the Authelia route itself does not need another SSO middleware.
                    </p>
                  </div>
                </div>
                <a
                  v-if="identityPublicUrl"
                  :href="identityPublicUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="button-small apply inline-flex"
                >
                  <span class="material-symbols-rounded !text-[18px]">open_in_new</span>
                  <span>Open Authelia Portal</span>
                </a>
                <p v-else-if="identityPublicUrlsLoading" class="text-slate-400">Loading the public Authelia URL…</p>
                <p v-else class="text-amber-200">
                  {{ identityPublicUrlsError || 'Complete Authelia bootstrap to configure its public HTTPS URL.' }}
                </p>
              </div>
            </div>
            <div
              v-else-if="isTpaService"
              class="mx-4 mb-3 rounded border border-sky-500/35 bg-sky-950/20 px-3 py-2 text-xs text-sky-100"
            >
              TPA remains available here for a local break-glass login. Authelia SSO must be started from
              <a
                v-if="identityPublicUrl"
                :href="identityPublicUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="font-semibold underline hover:text-white"
              >TPA's public HTTPS URL</a><template v-else>TPA's public HTTPS URL</template>
              because Authelia does not allow its sign-in page to run inside an iframe.
            </div>
            <div
              v-if="!isAutheliaService && !infinidyskV2EmbeddedUnavailable && !uiEmbedExpanded"
              class="grow px-4 pb-4 relative pointer-events-auto"
            >
              <iframe
                v-if="uiEmbedSrc"
                :src="uiEmbedSrc"
                class="relative z-0 block w-full h-full rounded border border-slate-700 bg-black pointer-events-auto"
                referrerpolicy="same-origin"
                allow="clipboard-read; clipboard-write; fullscreen"
              />
              <div v-else class="text-xs text-slate-400">
                Embedded UI is not available for this service.
              </div>
            </div>
            <Teleport to="body">
              <div
                v-if="uiEmbedExpanded && !infinidyskV2EmbeddedUnavailable"
                class="fixed inset-0 z-[9999] flex flex-col bg-slate-950 p-4 pointer-events-auto"
              >
                <div class="flex items-center justify-between mb-3 shrink-0">
                  <span class="text-xs text-slate-300">Embedded UI — Full Window</span>
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-1.5 !px-2 !gap-1"
                    @click="uiEmbedExpanded = false"
                  >
                    <span class="material-symbols-rounded !text-[18px]">close</span>
                    <span>Close</span>
                  </button>
                </div>
                <iframe
                  v-if="uiEmbedSrc"
                  :src="uiEmbedSrc"
                  class="block w-full grow min-h-0 rounded border border-slate-700 bg-black pointer-events-auto"
                  referrerpolicy="same-origin"
                  allow="clipboard-read; clipboard-write; fullscreen"
                />
              </div>
            </Teleport>
          </div>

          <!-- AI ASSIST TAB -->
          <div v-if="selectedTab === aiAssistantTabId" class="grow overflow-y-auto px-4 pb-4 space-y-4">
            <div class="rounded border border-slate-700/70 bg-slate-900/30 p-3 space-y-3">
              <div class="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <div class="text-sm font-semibold text-slate-200">AI diagnostics</div>
                    <a
                      :href="aiAssistantDocsUrl"
                      target="_blank"
                      rel="noopener"
                      class="inline-flex items-center gap-1 text-xs text-sky-300 hover:text-sky-200"
                      title="Open the AI Assistant docs."
                    >
                      <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
                      <span>Docs</span>
                    </a>
                  </div>
                  <div class="text-xs text-slate-400">Preview the redacted bundle before sending logs or config context to a provider.</div>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-2 !px-3 !gap-1"
                    :disabled="aiTesting || !aiSettings.model || aiUnavailableModelSelected"
                    @click="testAiProvider"
                    :title="aiUnavailableModelSelected ? 'Choose a supported text model before testing.' : 'Send a short provider connectivity prompt using the current provider, endpoint, model, and API key fields.'"
                  >
                    <span v-if="aiTesting" class="animate-spin material-symbols-rounded !text-[18px]">progress_activity</span>
                    <span v-else class="material-symbols-rounded !text-[18px]">network_check</span>
                    <span>Test provider</span>
                  </button>
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-2 !px-3 !gap-1"
                    :disabled="aiLoading"
                    @click="runAiDiagnosis(true)"
                    title="Build the redacted diagnostic bundle without sending it to an AI provider."
                  >
                    <span class="material-symbols-rounded !text-[18px]">visibility</span>
                    <span>Preview bundle</span>
                  </button>
                  <button
                    class="button-small border border-slate-50/20 hover:apply !py-2 !px-3 !gap-1"
                    :disabled="aiLoading || !aiSettings.enabled || aiUnavailableModelSelected"
                    @click="runAiDiagnosis(false)"
                    :title="aiUnavailableModelSelected ? 'Choose a supported text model before analyzing.' : 'Send the redacted diagnostic bundle to the configured provider. Requires provider calls to be enabled.'"
                  >
                    <span v-if="aiLoading" class="animate-spin material-symbols-rounded !text-[18px]">progress_activity</span>
                    <span v-else class="material-symbols-rounded !text-[18px]">psychology</span>
                    <span>Analyze</span>
                  </button>
                </div>
              </div>

              <div class="border-y border-slate-700/60 py-3">
                <div class="mb-2 text-xs font-semibold uppercase text-slate-400">Choose a focus</div>
                <div class="flex flex-wrap gap-1" role="group" aria-label="Diagnostic presets">
                  <button
                    v-for="preset in aiPresets"
                    :key="preset.id"
                    type="button"
                    class="border px-3 py-1.5 text-xs"
                    :class="aiSelectedPreset === preset.id ? 'border-sky-400 bg-sky-950/60 text-sky-100' : 'border-slate-700 bg-slate-950/50 text-slate-300 hover:border-slate-500'"
                    @click="applyAiPreset(preset)"
                  >{{ preset.label }}</button>
                </div>
                <div class="mt-3 grid gap-3 sm:grid-cols-2">
                  <label class="space-y-1">
                    <span class="text-xs text-slate-400">Current window</span>
                    <SelectComponent v-model="aiSettings.diagnostic_window_hours" :items="aiWindowOptions" class="w-full" />
                  </label>
                  <label class="space-y-1">
                    <span class="text-xs text-slate-400">Compare with</span>
                    <SelectComponent v-model="aiSettings.comparison_mode" :items="aiComparisonOptions" class="w-full" />
                  </label>
                </div>
              </div>

              <details class="border border-slate-700/70 bg-slate-950/20">
                <summary class="cursor-pointer px-3 py-2 text-sm font-semibold text-slate-200">Provider and evidence settings</summary>
                <div class="grid gap-4 border-t border-slate-700/60 p-3 2xl:grid-cols-[minmax(420px,0.9fr)_minmax(420px,1.1fr)]">
                <div class="space-y-3">
                  <div class="flex items-center gap-2 border-b border-slate-700/60 pb-2 text-xs font-semibold uppercase tracking-wide text-slate-300">
                    <span class="material-symbols-rounded !text-[17px] text-sky-300">hub</span>
                    <span>Provider</span>
                  </div>
                  <div v-if="aiProviderProfilesSupported" class="grid gap-3 border-b border-slate-700/60 pb-3 xl:grid-cols-[minmax(180px,0.8fr)_minmax(220px,1fr)]">
                    <label class="block space-y-1">
                      <span class="block text-xs text-slate-400">Saved provider</span>
                      <SelectComponent
                        v-model="aiSelectedProfileId"
                        :items="aiProfileOptions"
                        class="w-full"
                        :disabled="aiProfileBusy"
                        @update:model-value="switchAiProviderProfile"
                      />
                      <span v-if="!aiSelectedProfile && aiEditingProfile" class="block text-[11px] text-amber-300">
                        Unsaved changes to {{ aiEditingProfile.name }}
                      </span>
                    </label>
                    <label class="block space-y-1">
                      <span class="block text-xs text-slate-400">Profile name</span>
                      <Input v-model="aiProfileName" class="w-full" maxlength="80" placeholder="Home Gemini, Local Ollama…" />
                    </label>
                    <div class="flex flex-wrap gap-2 xl:col-span-2">
                      <button class="button-small border border-slate-50/20 !px-2 !py-1.5 text-xs" :disabled="aiProfileBusy" title="Start a new provider profile using the current form values." @click="startNewAiProfile">
                        <span class="material-symbols-rounded !text-[16px]">add</span><span>New</span>
                      </button>
                      <button class="button-small border border-slate-50/20 !px-2 !py-1.5 text-xs" :disabled="aiProfileBusy || !aiProfileName.trim()" title="Save the provider, endpoint settings, model, key, timeout, and temperature under this profile name." @click="saveAiProviderProfile">
                        <span class="material-symbols-rounded !text-[16px]">bookmark_add</span><span>{{ aiEditingProfile ? 'Update profile' : 'Save profile' }}</span>
                      </button>
                      <button class="button-small border border-red-500/40 !px-2 !py-1.5 text-xs text-red-200" :disabled="aiProfileBusy || !aiSelectedProfile" title="Delete the selected saved provider profile." @click="removeAiProviderProfile">
                        <span class="material-symbols-rounded !text-[16px]">delete</span><span>Delete</span>
                      </button>
                    </div>
                  </div>
                  <div class="grid gap-3 xl:grid-cols-[minmax(180px,0.7fr)_minmax(260px,1fr)]">
                    <label class="block space-y-1">
                      <span class="block text-xs text-slate-400">Provider</span>
                      <SelectComponent
                        v-model="aiSettings.provider"
                        :items="aiProviderOptions"
                        class="w-full"
                        title="Choose local Ollama, Google Gemini, hosted OpenAI, OpenAI-compatible APIs, or Anthropic/Claude."
                      />
                    </label>
                    <label v-if="!aiProviderEndpointManaged" class="block space-y-1">
                      <span class="block text-xs text-slate-400">Base URL</span>
                      <Input
                        v-model="aiSettings.base_url"
                        class="w-full"
                        placeholder="http://127.0.0.1:11434"
                        title="Provider endpoint reachable from the DUMB backend container. 127.0.0.1 means inside the DUMB container, not your browser."
                      />
                    </label>
                    <div v-else class="block space-y-1">
                      <span class="block text-xs text-slate-400">Endpoint</span>
                      <div class="flex min-h-9 items-center border border-slate-700/70 bg-slate-950/40 px-3 text-xs text-slate-300">
                        {{ aiManagedProviderEndpointLabel }} · managed automatically
                      </div>
                    </div>
                  </div>
                  <div class="grid gap-3 xl:grid-cols-[minmax(260px,1fr)_minmax(220px,0.8fr)]">
                    <div class="space-y-1">
                      <span class="block text-xs text-slate-400">Model</span>
                      <div class="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                        <Input
                          v-if="!aiModelOptions.length"
                          v-model="aiSettings.model"
                          class="w-full"
                          placeholder="llama3.1, gemini-3.5-flash-lite, gpt-4.1-mini..."
                          title="Model name sent to the provider, such as llama3.1 for Ollama, gemini-3.5-flash-lite for Gemini, or gpt-4.1-mini for OpenAI."
                        />
                        <SelectComponent
                          v-else
                          v-model="aiSettings.model"
                          :items="aiModelOptions"
                          class="w-full"
                          title="Choose one of the models returned by the current provider."
                        />
                        <button
                          class="button-small self-stretch border border-slate-50/20 hover:apply !px-2 !py-0 !gap-1 text-xs"
                          :disabled="aiModelsLoading || !aiModelDiscoverySupported"
                          @click="loadAiModels"
                          title="Fetch available models using the current provider endpoint."
                        >
                          <span v-if="aiModelsLoading" class="animate-spin material-symbols-rounded !text-[16px]">progress_activity</span>
                          <span v-else class="material-symbols-rounded !text-[16px]">refresh</span>
                          <span>Load models</span>
                        </button>
                      </div>
                      <div v-if="aiModelsStatus" class="text-[11px] text-slate-500">{{ aiModelsStatus }}</div>
                      <div
                        v-if="aiSelectedModelLifecycle"
                        class="mt-2 border p-2 text-xs leading-5"
                        :class="aiRetiredModelSelected ? 'border-red-500/50 bg-red-950/40 text-red-100' : 'border-amber-500/40 bg-amber-950/30 text-amber-100'"
                      >
                        <strong>{{ aiRetiredModelSelected ? 'Retired model.' : 'Model retirement scheduled.' }}</strong>
                        {{ aiSelectedModelLifecycle.provider === 'openai' ? 'OpenAI' : 'Google' }}
                        {{ aiRetiredModelSelected ? 'shut this model down' : 'lists this model for shutdown' }} on
                        {{ aiSelectedModelLifecycle.shutdown_date }}.
                        <span v-if="aiSelectedModelLifecycle.replacement">Use <code>{{ aiSelectedModelLifecycle.replacement }}</code> instead.</span>
                        Retired IDs can still appear in a provider's model response.
                        <a
                          :href="aiSelectedModelLifecycle.source_url"
                          target="_blank"
                          rel="noreferrer"
                          class="underline hover:text-white"
                        >Provider lifecycle details</a>.
                      </div>
                      <div
                        v-if="aiUnsupportedModelSelected"
                        class="mt-2 border border-red-500/50 bg-red-950/40 p-2 text-xs leading-5 text-red-100"
                      >
                        <strong>Not usable for AI diagnostics.</strong>
                        {{ aiSelectedModelCompatibility.reason }}
                      </div>
                    </div>
                    <label class="block space-y-1">
                      <span class="block text-xs text-slate-400">API key</span>
                      <div class="relative">
                        <Input
                          v-model="aiSettings.api_key"
                          :type="aiApiKeyVisible ? 'text' : 'password'"
                          class="w-full pr-10"
                          :placeholder="aiSettings.api_key_configured ? 'Stored key configured' : (aiProviderNeedsKey ? 'Required for this provider' : 'Optional')"
                          title="Stored in DUMB config. Leave blank when saving to keep an existing key unchanged."
                        />
                        <button
                          type="button"
                          class="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-100"
                          :title="aiApiKeyVisible ? 'Hide API key' : 'Show API key'"
                          @click="aiApiKeyVisible = !aiApiKeyVisible"
                        >
                          <span class="material-symbols-rounded !text-[18px]">{{ aiApiKeyVisible ? 'visibility_off' : 'visibility' }}</span>
                        </button>
                      </div>
                    </label>
                  </div>
                  <div v-if="aiGeminiProviderSelected" class="border border-sky-500/30 bg-sky-950/30 p-2 text-xs leading-5 text-sky-100">
                    DUMB manages the official Gemini API endpoint automatically. Gemini API offers limited free-tier access for eligible models and regions. Create a restricted key in
                    <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noreferrer" class="underline hover:text-white">Google AI Studio</a>,
                    load the models available to your project, and preview the redacted bundle first. Google may use free-tier prompts to improve its products.
                  </div>
                  <div v-if="aiSettings.provider === 'openai'" class="border border-sky-500/30 bg-sky-950/30 p-2 text-xs leading-5 text-sky-100">
                    DUMB manages the official OpenAI endpoint and sends native OpenAI text models through the Responses API. Models intended only for embeddings, moderation, media, realtime, or specialized tool workflows are marked unsupported for diagnostic prompts.
                  </div>
                </div>

                <div class="space-y-3">
                  <div class="flex items-center gap-2 border-b border-slate-700/60 pb-2 text-xs font-semibold uppercase tracking-wide text-slate-300">
                    <span class="material-symbols-rounded !text-[17px] text-sky-300">tune</span>
                    <span>Context</span>
                  </div>
                  <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <label class="space-y-1">
                      <span class="text-xs text-slate-400">Log characters</span>
                      <Input
                        v-model="aiSettings.max_log_chars"
                        type="number"
                        min="1000"
                        max="200000"
                        title="Maximum recent log characters included in the bundle. Larger values improve context but share more text."
                      />
                    </label>
                    <label class="space-y-1">
                      <span class="text-xs text-slate-400">Deep-scan MiB</span>
                      <Input
                        v-model="aiSettings.max_log_scan_mb"
                        type="number"
                        min="1"
                        max="1024"
                        title="Maximum retained-log data read across files for this analysis."
                      />
                    </label>
                    <label class="space-y-1">
                      <span class="text-xs text-slate-400">Docs characters</span>
                      <Input
                        v-model="aiSettings.max_docs_chars"
                        type="number"
                        min="1000"
                        max="60000"
                        title="Maximum DUMB_docs markdown characters included in docs_context. Docs snippets are selected by service, logs, and question."
                      />
                    </label>
                    <label class="space-y-1">
                      <span class="text-xs text-slate-400">Timeout seconds</span>
                      <Input
                        v-model="aiSettings.timeout_sec"
                        type="number"
                        min="5"
                        max="300"
                        title="How long the backend waits for the AI provider before returning an error."
                      />
                    </label>
                  </div>
                  <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    <label class="flex min-h-[34px] items-center gap-2 rounded border border-slate-700/50 bg-slate-950/30 px-2 text-xs text-slate-300" title="When off, Preview bundle still works but Analyze will not call any provider.">
                      <input type="checkbox" v-model="aiSettings.enabled" class="accent-slate-400" />
                      Enable provider calls
                    </label>
                    <label class="flex min-h-[34px] items-center gap-2 rounded border border-slate-700/50 bg-slate-950/30 px-2 text-xs text-slate-300" title="Adds recent redacted service log text to the diagnostic bundle. Usually the most useful context for startup failures.">
                      <input type="checkbox" v-model="aiSettings.include_logs" class="accent-slate-400" />
                      Logs
                    </label>
                    <label class="flex min-h-[34px] items-center gap-2 rounded border border-slate-700/50 bg-slate-950/30 px-2 text-xs text-slate-300" title="Adds this service's redacted DUMB config. Secret-like keys are masked before preview or provider calls.">
                      <input type="checkbox" v-model="aiSettings.include_service_config" class="accent-slate-400" />
                      Config
                    </label>
                    <label class="flex min-h-[34px] items-center gap-2 rounded border border-slate-700/50 bg-slate-950/30 px-2 text-xs text-slate-300" title="Adds backend-resolved dependency context so the assistant can see blocked or missing upstream services.">
                      <input type="checkbox" v-model="aiSettings.include_dependency_graph" class="accent-slate-400" />
                      Dependency graph
                    </label>
                    <label class="flex min-h-[34px] items-center gap-2 rounded border border-slate-700/50 bg-slate-950/30 px-2 text-xs text-slate-300" title="Adds selected public DUMB documentation snippets that match this service, logs, and question. These snippets appear in Preview bundle.">
                      <input type="checkbox" v-model="aiSettings.include_docs_context" class="accent-slate-400" />
                      Docs context
                    </label>
                    <label class="flex min-h-[34px] items-center gap-2 rounded border border-slate-700/50 bg-slate-950/30 px-2 text-xs text-slate-300" title="Adds a compact status list for other services. Useful for stack-wide startup issues, but shares more topology context.">
                      <input type="checkbox" v-model="aiSettings.include_process_list" class="accent-slate-400" />
                      Process list
                    </label>
                    <label class="flex min-h-[34px] items-center gap-2 rounded border border-slate-700/50 bg-slate-950/30 px-2 text-xs text-slate-300" title="Scans retained and rotated service logs within the configured byte budget, then sends summaries and selected excerpts.">
                      <input type="checkbox" v-model="aiSettings.deep_log_scan" class="accent-slate-400" />
                      Retained log scan
                    </label>
                    <label class="flex min-h-[34px] items-center gap-2 rounded border border-slate-700/50 bg-slate-950/30 px-2 text-xs text-slate-300" title="Adds current-versus-baseline process metrics from DUMB Metrics history when available.">
                      <input type="checkbox" v-model="aiSettings.include_metrics" class="accent-slate-400" />
                      Metrics history
                    </label>
                    <label class="flex min-h-[34px] items-center gap-2 rounded border border-slate-700/50 bg-slate-950/30 px-2 text-xs text-slate-300" title="Adds redacted settings changes saved through DUMB so before-and-after comparisons can use a known boundary.">
                      <input type="checkbox" v-model="aiSettings.include_change_history" class="accent-slate-400" />
                      Change history
                    </label>
                    <label class="flex min-h-[34px] items-center gap-2 rounded border border-slate-700/50 bg-slate-950/30 px-2 text-xs text-slate-300" title="Uses allowlisted read-only service telemetry where a native collector exists, with generic diagnostics for every other service.">
                      <input type="checkbox" v-model="aiSettings.include_native_diagnostics" class="accent-slate-400" />
                      Native telemetry
                    </label>
                  </div>
                </div>
                </div>
              </details>

              <div class="space-y-1">
                <span class="text-xs text-slate-400">Question or focus</span>
                <textarea
                  v-model="aiQuestion"
                  rows="3"
                  class="w-full rounded border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none focus:border-slate-400"
                  placeholder="What should the assistant focus on for this service?"
                  title="Optional prompt focus, such as startup failure, proxy routing, missing dependency, or config validation."
                ></textarea>
              </div>

              <div class="flex flex-wrap items-center justify-end gap-2 border-t border-slate-700/60 pt-3">
                <button
                  class="button-small border border-slate-50/20 hover:apply !py-2 !px-3 !gap-1"
                  :disabled="aiSaving"
                  @click="saveAiSettings"
                  title="Save AI provider and context defaults to dumb.ai."
                >
                  <span v-if="aiSaving" class="animate-spin material-symbols-rounded !text-[18px]">progress_activity</span>
                  <span v-else class="material-symbols-rounded !text-[18px]">save</span>
                  <span>Save AI settings</span>
                </button>
              </div>

              <div v-if="aiError" class="workflow-inline-issue" role="alert" aria-live="polite"><span class="material-symbols-rounded" aria-hidden="true">error</span><span>AI workflow for {{ currentServiceName }} failed: {{ aiError }}</span></div>
              <div v-if="aiTestResult" class="rounded border border-emerald-500/30 bg-emerald-950/20 p-2 text-xs text-emerald-100">
                <div class="font-semibold">Provider test passed</div>
                <div class="text-emerald-100/80">{{ aiTestResult.response || 'Provider responded.' }}</div>
                <div v-if="aiTestResult.usage?.total_tokens != null" class="text-emerald-100/60">
                  Tokens: {{ aiTestResult.usage.total_tokens }}
                </div>
              </div>
            </div>

            <AiEvidenceSummary :bundle="aiBundle" />

            <AiAnalysisResult
              :analysis="aiAnalysis"
              :provider="aiLastProvider"
              :usage="aiUsage || {}"
              :session-id="aiSessionId"
              :follow-up-loading="aiFollowUpLoading"
              @follow-up="askAiFollowUp"
            />

            <details v-if="aiBundlePreview" class="border border-slate-700/70 bg-slate-900/30">
              <summary class="cursor-pointer px-3 py-3 text-sm font-semibold text-slate-200">Redacted diagnostic bundle</summary>
              <div class="border-t border-slate-700/60 p-3">
                <div class="mb-2 text-xs text-slate-400">{{ aiDryRun ? 'Preview only' : 'Sent to provider' }}</div>
                <pre class="max-h-[520px] overflow-auto border border-slate-800 bg-slate-950/80 p-3 text-xs leading-5 text-slate-200">{{ aiBundlePreview }}</pre>
              </div>
            </details>
          </div>

          <LazyRcloneOptimizerPanel
            v-if="selectedTab === rcloneOptimizerTabId && showRcloneOptimizer"
            :process-name="currentServiceName"
          />

          <!-- LOGS TAB -->
          <div v-if="selectedTab === serviceLogsTabId" class="grow flex flex-col overflow-hidden">
            <div class="flex flex-col gap-2 py-2 px-4 w-full border-b border-[var(--app-border-soft)]">
              <div class="flex flex-wrap items-center gap-2">
                <Input v-model="filterText" :placeholder="'Enter text to filter logs'" class="dumb-control w-full px-3 py-2 sm:w-64" />
                <Input v-model="maxLength" min="1" :placeholder="'Max Logs'" type="number" class="dumb-control w-24 px-3 py-2" />
                <SelectComponent v-model="selectedFilter" :items="items" class="dumb-control min-w-[140px] px-3 py-2" />

                <div v-if="logSizeBytes !== null" class="text-xs text-[var(--app-text-muted)] whitespace-nowrap shrink-0">
                  Log size: {{ formatBytes(logSizeBytes) }}
                </div>

                <!-- Follow tail -->
                <label class="flex items-center gap-1 text-xs text-[var(--app-text-muted)] select-none whitespace-nowrap shrink-0">
                  <input type="checkbox" v-model="followTail" class="accent-slate-400" />
                  Follow tail
                </label>

                <!-- Auto-refresh interval -->
                <SelectComponent v-model="autoRefreshMs" :items="refreshOptions" class="dumb-control min-w-[140px] px-3 py-2" />

                <!-- Custom interval input (shown only when 'Custom' is chosen) -->
                <Input
                  v-if="autoRefreshMs === -1"
                  v-model="customRefreshMs"
                  type="number"
                  min="100"
                  :placeholder="'Custom ms'"
                  class="dumb-control w-28 px-3 py-2"
                />

                <!-- Manual refresh -->
                <button @click="refreshNow" class="dumb-button w-full !px-3 !py-2 !gap-1 sm:w-auto">
                  <span class="material-symbols-rounded !text-[18px]">refresh</span>
                  <span class="hidden md:inline">Refresh now</span>
                </button>

                <!-- Download -->
                <button @click="downloadLogs" class="dumb-button w-full sm:w-auto">
                  <span class="material-symbols-rounded !text-[18px]">download</span>
                  <span class="hidden md:inline">Download Logs</span>
                </button>
              </div>
            </div>

            <div class="dumb-panel--inset relative grow overflow-auto" ref="logContainer">
              <div v-if="logsLoading && !filteredLogs.length" class="absolute inset-0 flex items-center justify-center bg-slate-950/40">
                <span class="animate-spin material-symbols-rounded text-gray-300 mr-2">progress_activity</span>
                <span class="text-sm text-gray-300">Loading logs...</span>
              </div>
              <div v-else-if="serviceLogsKnown && !hasLogs" class="absolute inset-0 flex items-center justify-center bg-slate-950/40">
                <span class="text-sm text-gray-300">No logs available yet.</span>
              </div>
              <table class="relative w-full text-left text-sm text-[var(--app-text-muted)] rtl:text-right">
                <thead class="sticky top-0 bg-[var(--app-surface-muted)] text-xs font-semibold text-[var(--app-text)]">
                  <tr>
                    <th scope="col" class="px-2 py-2">Timestamp</th>
                    <th scope="col" class="px-2 py-2">Level</th>
                    <th scope="col" class="px-2 py-2">Process</th>
                    <th scope="col" class="px-2 py-2">Message</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(log, index) in filteredLogs" :key="index" :class="getLogLevelClass(log.level)"
                    class="whitespace-nowrap odd:bg-[var(--app-bg-soft)] even:bg-[var(--app-surface)]">
                    <td class="text-xs px-2 py-0.1">{{ formatLogTimestamp(log.timestamp) }}</td>
                    <td class="text-xs px-2 py-0.1">{{ log.level }}</td>
                    <td class="text-xs px-2 py-0.1">{{ serviceDisplayName(log.process) }}</td>
                    <td class="text-xs px-2 py-0.1">{{ log.message }}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <button
              class="dumb-button fixed bottom-4 right-4 !h-9 !min-h-9 !w-9 !rounded-full !p-0"
              @click="scrollToBottom">
              <span class="material-symbols-rounded !text-[26px]">keyboard_arrow_down</span>
            </button>
          </div>

          <!-- TRAEFIK ACCESS LOGS TAB -->
          <div v-if="selectedTab === traefikAccessLogsTabId" class="grow flex flex-col overflow-hidden">
        <div class="flex flex-col gap-2 py-2 px-4 w-full border-b border-[var(--app-border-soft)]">
          <div class="flex flex-wrap items-center gap-2">
            <Input v-model="filterText" :placeholder="'Enter text to filter logs'" class="dumb-control w-full px-3 py-2 sm:w-64" />
            <Input v-model="maxLength" min="1" :placeholder="'Max Logs'" type="number" class="dumb-control w-24 px-3 py-2" />
            <SelectComponent v-model="selectedFilter" :items="items" class="dumb-control min-w-[140px] px-3 py-2" />

            <div v-if="traefikAccessLogSizeBytes !== null" class="text-xs text-[var(--app-text-muted)] whitespace-nowrap shrink-0">
              Log size: {{ formatBytes(traefikAccessLogSizeBytes) }}
            </div>

            <label class="flex items-center gap-1 text-xs text-[var(--app-text-muted)] select-none whitespace-nowrap shrink-0">
              <input type="checkbox" v-model="followTail" class="accent-slate-400" />
              Follow tail
            </label>

            <SelectComponent v-model="autoRefreshMs" :items="refreshOptions" class="dumb-control min-w-[140px] px-3 py-2" />

            <Input
              v-if="autoRefreshMs === -1"
              v-model="customRefreshMs"
              type="number"
              min="100"
              :placeholder="'Custom ms'"
              class="dumb-control w-28 px-3 py-2"
            />

            <button @click="refreshNow" class="dumb-button w-full !px-3 !py-2 !gap-1 sm:w-auto">
              <span class="material-symbols-rounded !text-[18px]">refresh</span>
              <span class="hidden md:inline">Refresh now</span>
            </button>

            <button @click="downloadTraefikAccessLogs" class="dumb-button w-full sm:w-auto">
              <span class="material-symbols-rounded !text-[18px]">download</span>
              <span class="hidden md:inline">Download Logs</span>
            </button>
          </div>
        </div>

        <div class="dumb-panel--inset relative grow overflow-auto" ref="traefikAccessLogContainer">
          <table class="relative w-full text-left text-sm text-[var(--app-text-muted)] rtl:text-right">
            <thead class="sticky top-0 bg-[var(--app-surface-muted)] text-xs font-semibold text-[var(--app-text)]">
              <tr>
                <th scope="col" class="px-2 py-2">Timestamp</th>
                <th scope="col" class="px-2 py-2">Level</th>
                <th scope="col" class="px-2 py-2">Process</th>
                <th scope="col" class="px-2 py-2">Message</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(log, index) in filteredTraefikAccessLogs" :key="index" :class="getLogLevelClass(log.level)"
                class="whitespace-nowrap odd:bg-[var(--app-bg-soft)] even:bg-[var(--app-surface)]">
                <td class="text-xs px-2 py-0.1">{{ formatLogTimestamp(log.timestamp) }}</td>
                <td class="text-xs px-2 py-0.1">{{ log.level }}</td>
                <td class="text-xs px-2 py-0.1">{{ serviceDisplayName(log.process) }}</td>
                <td class="text-xs px-2 py-0.1">{{ log.message }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <button
          class="dumb-button fixed bottom-4 right-4 !h-9 !min-h-9 !w-9 !rounded-full !p-0"
          @click="scrollToBottom(traefikAccessLogContainer)">
          <span class="material-symbols-rounded !text-[26px]">keyboard_arrow_down</span>
        </button>
          </div>

          <!-- DBREPAIR LOGS TAB -->
          <div v-if="selectedTab === dbrepairLogsTabId" class="grow flex flex-col overflow-hidden">
        <div class="flex flex-col gap-2 py-2 px-4 w-full border-b border-[var(--app-border-soft)]">
          <div class="flex flex-wrap items-center gap-2">
            <Input v-model="filterText" :placeholder="'Enter text to filter logs'" class="dumb-control w-full px-3 py-2 sm:w-64" />
            <Input v-model="maxLength" min="1" :placeholder="'Max Logs'" type="number" class="dumb-control w-24 px-3 py-2" />
            <SelectComponent v-model="selectedFilter" :items="items" class="dumb-control min-w-[140px] px-3 py-2" />

            <div v-if="dbrepairLogSizeBytes !== null" class="text-xs text-[var(--app-text-muted)] whitespace-nowrap shrink-0">
              Log size: {{ formatBytes(dbrepairLogSizeBytes) }}
            </div>

            <label class="flex items-center gap-1 text-xs text-[var(--app-text-muted)] select-none whitespace-nowrap shrink-0">
              <input type="checkbox" v-model="followTail" class="accent-slate-400" />
              Follow tail
            </label>

            <SelectComponent v-model="autoRefreshMs" :items="refreshOptions" class="dumb-control min-w-[140px] px-3 py-2" />

            <Input
              v-if="autoRefreshMs === -1"
              v-model="customRefreshMs"
              type="number"
              min="100"
              :placeholder="'Custom ms'"
              class="dumb-control w-28 px-3 py-2"
            />

            <button @click="refreshNow" class="dumb-button w-full !px-3 !py-2 !gap-1 sm:w-auto">
              <span class="material-symbols-rounded !text-[18px]">refresh</span>
              <span class="hidden md:inline">Refresh now</span>
            </button>

            <button @click="downloadDbrepairLogs" class="dumb-button w-full sm:w-auto">
              <span class="material-symbols-rounded !text-[18px]">download</span>
              <span class="hidden md:inline">Download Logs</span>
            </button>
          </div>
        </div>

        <div class="dumb-panel--inset relative grow overflow-auto" ref="dbrepairLogContainer">
          <table class="relative w-full text-left text-sm text-[var(--app-text-muted)] rtl:text-right">
            <thead class="sticky top-0 bg-[var(--app-surface-muted)] text-xs font-semibold text-[var(--app-text)]">
              <tr>
                <th scope="col" class="px-2 py-2">Timestamp</th>
                <th scope="col" class="px-2 py-2">Level</th>
                <th scope="col" class="px-2 py-2">Process</th>
                <th scope="col" class="px-2 py-2">Message</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(log, index) in filteredDbrepairLogs" :key="index" :class="getLogLevelClass(log.level)"
                class="whitespace-nowrap odd:bg-[var(--app-bg-soft)] even:bg-[var(--app-surface)]">
                <td class="text-xs px-2 py-0.1">{{ formatLogTimestamp(log.timestamp) }}</td>
                <td class="text-xs px-2 py-0.1">{{ log.level }}</td>
                <td class="text-xs px-2 py-0.1">{{ serviceDisplayName(log.process) }}</td>
                <td class="text-xs px-2 py-0.1">{{ log.message }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <button
          class="dumb-button fixed bottom-4 right-4 !h-9 !min-h-9 !w-9 !rounded-full !p-0"
          @click="scrollToBottom(dbrepairLogContainer)">
          <span class="material-symbols-rounded !text-[26px]">keyboard_arrow_down</span>
        </button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="autoRestartSettingsOpen && autoRestartSupported !== false" class="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/80">
      <div class="bg-slate-900 border border-slate-700 rounded-lg shadow-lg w-full max-w-xl mx-4 max-h-[90vh] overflow-hidden">
        <div class="flex items-center justify-between px-4 py-3 border-b border-slate-700">
          <div class="flex items-center gap-2">
            <h3 class="text-lg font-semibold">Auto-restart Settings</h3>
            <a
              :href="autoRestartDocsUrl"
              target="_blank"
              rel="noopener"
              class="button-small border border-slate-50/20 hover:apply !py-1 !px-2 !gap-1"
              title="Open Auto-restart docs."
            >
              <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
              <span>Docs</span>
            </a>
          </div>
          <button class="material-symbols-rounded text-slate-300 hover:text-white" @click="autoRestartSettingsOpen = false">close</button>
        </div>
        <div class="p-4 space-y-4 text-sm text-slate-200 overflow-y-auto max-h-[70vh]">
          <div class="rounded border border-slate-700/60 bg-slate-900/20 p-2 space-y-1">
            <div class="font-semibold text-slate-200">Why this matters</div>
            <div class="text-slate-400">
              Restart guardrails prevent noisy crash loops and keep recovery predictable when upstream dependencies flap. Health checks remain paused during stack startup, and a restart is counted as successful only after the service passes health verification.
            </div>
            <a
              :href="servicePageDocsAutoRestartUrl"
              target="_blank"
              rel="noopener"
              class="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200"
            >
              <span class="material-symbols-rounded !text-[14px]">open_in_new</span>
              <span>Read docs section</span>
            </a>
          </div>
          <label class="flex items-center gap-2" title="Global toggle for the auto-restart supervisor.">
            <input type="checkbox" v-model="autoRestartDraft.enabled" class="accent-slate-400" />
            Enable auto-restart
          </label>
          <label class="flex items-center gap-2" title="Default behavior for unhealthy checks (can be overridden per service).">
            <input type="checkbox" v-model="autoRestartDraft.restart_on_unhealthy" class="accent-slate-400" />
            Restart on unhealthy checks
          </label>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label class="flex flex-col gap-1">
              <span class="text-xs text-slate-400" title="Default healthcheck interval (can be overridden per service).">Healthcheck interval (sec)</span>
              <Input v-model.number="autoRestartDraft.healthcheck_interval" type="number" min="1" placeholder="30" />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-xs text-slate-400" title="Default consecutive unhealthy checks required before restart.">Healthcheck threshold</span>
              <Input v-model.number="autoRestartDraft.unhealthy_threshold" type="number" min="1" placeholder="3" />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-xs text-slate-400" title="Default grace period after stack readiness or a later service launch before health restarts (can be overridden per service).">Grace period (sec)</span>
              <Input v-model.number="autoRestartDraft.grace_period_seconds" type="number" min="0" placeholder="30" />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-xs text-slate-400" title="Default max restarts per window (can be overridden per service).">Max restarts (window)</span>
              <Input v-model.number="autoRestartDraft.max_restarts" type="number" min="0" placeholder="3" />
            </label>
            <label class="flex flex-col gap-1">
              <span class="text-xs text-slate-400" title="Default rolling window (can be overridden per service).">Window seconds</span>
              <Input v-model.number="autoRestartDraft.window_seconds" type="number" min="0" placeholder="300" />
            </label>
          </div>
          <label class="flex flex-col gap-1">
            <span class="text-xs text-slate-400" title="Default backoff delays between restarts (comma separated).">Backoff seconds (comma separated)</span>
            <Input v-model="backoffSecondsInput" placeholder="5, 15, 45, 120" />
          </label>
          <div class="border-t border-slate-700/60 pt-4 space-y-3">
            <div class="text-xs uppercase tracking-wider text-slate-400">This Service</div>
            <label
              class="flex items-center gap-2"
              :title="serviceAutoRestartEnabled ? 'Remove this service from the allowlist.' : 'Add this service to the allowlist.'"
            >
              <input type="checkbox" v-model="serviceAutoRestartEnabled" class="accent-slate-400" />
              Enable auto-restart for {{ currentServiceName || 'this service' }}
            </label>
            <label
              class="flex items-center gap-2"
              title="Override global defaults for this service."
            >
              <input
                type="checkbox"
                v-model="serviceAutoRestartOverridesEnabled"
                :disabled="!serviceAutoRestartEnabled"
                class="accent-slate-400"
              />
              Override defaults
            </label>
            <div v-if="serviceAutoRestartEnabled && serviceAutoRestartOverridesEnabled" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label class="flex flex-col gap-1">
                <span class="text-xs text-slate-400" title="Override restart-on-unhealthy for this service.">Restart on unhealthy</span>
                <SelectComponent
                  v-model="serviceAutoRestartDraft.restart_on_unhealthy"
                  :items="[
                    { value: true, label: 'true' },
                    { value: false, label: 'false' }
                  ]"
                />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-xs text-slate-400" title="Override healthcheck interval for this service.">Healthcheck interval (sec)</span>
                <Input v-model.number="serviceAutoRestartDraft.healthcheck_interval" type="number" min="1" placeholder="30" />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-xs text-slate-400" title="Override consecutive unhealthy checks required before restart.">Healthcheck threshold</span>
                <Input v-model.number="serviceAutoRestartDraft.unhealthy_threshold" type="number" min="1" placeholder="3" />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-xs text-slate-400" title="Override the post-readiness startup grace period for this service. Slow services can use a longer value.">Grace period (sec)</span>
                <Input v-model.number="serviceAutoRestartDraft.grace_period_seconds" type="number" min="0" placeholder="30" />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-xs text-slate-400" title="Override max restarts for this service.">Max restarts (window)</span>
                <Input v-model.number="serviceAutoRestartDraft.max_restarts" type="number" min="0" placeholder="3" />
              </label>
              <label class="flex flex-col gap-1">
                <span class="text-xs text-slate-400" title="Override window seconds for this service.">Window seconds</span>
                <Input v-model.number="serviceAutoRestartDraft.window_seconds" type="number" min="0" placeholder="300" />
              </label>
              <label class="flex flex-col gap-1 sm:col-span-2">
                <span class="text-xs text-slate-400" title="Override backoff seconds for this service.">Backoff seconds (comma separated)</span>
                <Input v-model="serviceBackoffSecondsInput" placeholder="5, 15, 45, 120" />
              </label>
            </div>
          </div>
        </div>
        <div class="flex flex-col gap-2 px-4 py-3 border-t border-slate-700 text-xs text-slate-300 sm:flex-row sm:items-center sm:justify-between">
          <span v-if="autoRestartLoading">Saving...</span>
          <span v-else-if="autoRestartSaved" class="text-emerald-300">Saved</span>
          <span v-else-if="autoRestartError" class="workflow-inline-issue" role="alert" aria-live="polite"><span class="material-symbols-rounded" aria-hidden="true">error</span><span>Auto-restart settings workflow for {{ currentServiceName }}: {{ autoRestartError }}</span></span>
          <span v-else class="text-slate-400">Apply in memory (temporary), or apply + save to file (persisted).</span>
          <div class="flex flex-wrap items-center gap-2">
            <button
              @click="saveAutoRestartSettings(false)"
              :disabled="autoRestartLoading"
              class="button-small border border-slate-50/20 hover:apply !py-2 !px-3"
            >
              Apply in Memory
            </button>
            <button
              @click="saveAutoRestartSettings(true)"
              :disabled="autoRestartLoading"
              class="button-small border border-slate-50/20 hover:start !py-2 !px-3"
            >
              Save to File
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped></style>
