<script setup>
import { useAuthStore } from "~/stores/auth.js";
import { useProjectUpdateNoticesStore } from "~/stores/projectUpdateNotices.js";
import { releaseDistanceLabel } from "~/helper/updateNotices.js";
import { storeToRefs } from 'pinia'
import { useNoticePreferencesStore } from '~/stores/noticePreferences.js'

const authStore = useAuthStore()
const updateNoticesStore = useProjectUpdateNoticesStore()
const preferences = useNoticePreferencesStore()
const { displayNotices: notices, loading, error, detailsOpen } = storeToRefs(updateNoticesStore)
const route = useRoute()

const pollTimer = ref(null)
const dismissedIds = ref(new Set())
const storageKey = 'dumb.updateNotices.dismissed'
const pollMs = 60000

const isAuthPage = computed(() => route.path === '/setup' || route.path === '/login')
const canLoadNotices = computed(() => !isAuthPage.value && (!authStore.isAuthEnabled || authStore.isAuthenticated))

const noticeId = (notice) => String(notice?.id || `${notice?.type || 'notice'}:${notice?.process_name || ''}:${notice?.available_version || notice?.current_version || notice?.applied_at || notice?.checked_at || ''}`)
const preferenceSubject = notice => typeof notice?.preference_key === 'string' && /^update:v1:[a-f0-9]{64}$/.test(notice.preference_key) ? notice.preference_key : ''
const scopeLabel = computed(() => preferences.mode === 'browser' ? 'this browser' : preferences.snapshot?.principal_scope === 'shared' ? 'the shared operator profile' : preferences.snapshot?.principal_scope === 'account' ? 'your DUMB account' : 'this DUMB installation (scope unconfirmed)')
const preferenceHelp = computed(() => !preferences.ready ? 'Preference scope is not yet confirmed; synced dismissal is unavailable until sync succeeds.' : preferences.mode === 'browser' ? 'Dismissals apply only to this browser; this backend does not support synced preferences.' : `Dismissals are saved for ${scopeLabel.value} across browsers.`)
const canDismiss = notice => preferences.ready && !preferences.saving && (preferences.mode === 'browser' || !!preferenceSubject(notice))
const isDismissed = notice => preferences.mode === 'browser' ? dismissedIds.value.has(noticeId(notice))
  : !!preferenceSubject(notice) && preferences.isHidden('project_update', preferenceSubject(notice))
const visibleNotices = computed(() => preferences.ready ? notices.value.filter(notice => !isDismissed(notice)) : [])
const primaryNotice = computed(() => visibleNotices.value[0] || null)
const availableCount = computed(() => visibleNotices.value.filter((notice) => notice.type === 'available').length)
const infoCount = computed(() => visibleNotices.value.filter((notice) => notice.type === 'info').length)
const appliedCount = computed(() => visibleNotices.value.filter((notice) => notice.type === 'applied').length)
const bannerTitle = computed(() => {
  if (!primaryNotice.value) return ''
  if (availableCount.value > 0) return `${availableCount.value} update${availableCount.value === 1 ? '' : 's'} available`
  if (infoCount.value > 0) return `${infoCount.value} update notice${infoCount.value === 1 ? '' : 's'}`
  if (appliedCount.value > 0) return `${appliedCount.value} update${appliedCount.value === 1 ? '' : 's'} applied`
  return 'Update notice'
})
const bannerMessage = computed(() => {
  const notice = primaryNotice.value
  if (!notice) return ''
  const name = notice.display_name || notice.process_name || 'DUMB'
  if (notice.type === 'available') {
    const version = notice.available_version ? ` ${notice.available_version}` : ''
    const distance = releaseDistanceLabel(notice)
    return `${name}${version} is ready to review${distance ? ` — ${distance}` : ''}.`
  }
  if (notice.type === 'applied') {
    const previous = notice.previous_version ? `${notice.previous_version} -> ` : ''
    const current = notice.current_version || notice.available_version || 'the latest version'
    return `${name} updated ${previous}${current}.`
  }
  return notice.message || `${name} has update information.`
})

const formatNoticeTime = (value) => {
  if (!value) return ''
  const numeric = Number(value)
  const date = Number.isFinite(numeric) ? new Date(numeric * 1000) : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString()
}

const loadDismissed = () => {
  if (!import.meta.client) return
  try {
    const raw = window.localStorage.getItem(storageKey)
    const parsed = raw ? JSON.parse(raw) : []
    dismissedIds.value = new Set(Array.isArray(parsed) ? parsed.map(String) : [])
  } catch {
    dismissedIds.value = new Set()
  }
}

const saveDismissed = () => {
  if (!import.meta.client) return
  try {
    window.localStorage.setItem(storageKey, JSON.stringify([...dismissedIds.value].slice(-200)))
  } catch {}
}

const loadNotices = async ({ forcePreferences = true } = {}) => {
  if (!canLoadNotices.value || (import.meta.client && document.visibilityState === 'hidden')) return
  const synced = await preferences.ensureLoaded({ force: forcePreferences })
  // Never combine a newly fetched controller feed with an unconfirmed older
  // preference binding when a same-origin backend replacement may have occurred.
  if (preferences.mode === 'server' && !synced) return
  if (canLoadNotices.value && preferences.ready) return updateNoticesStore.loadNotices()
}

const dismissNotice = async (notice) => {
  if (!canDismiss(notice)) return
  if (preferences.mode === 'server') return preferences.change('project_update', preferenceSubject(notice), 'dismiss')
  dismissedIds.value.add(noticeId(notice))
  dismissedIds.value = new Set(dismissedIds.value)
  saveDismissed()
}

const restoreNotice = async (notice) => {
  if (!canDismiss(notice)) return
  if (preferences.mode === 'server') return preferences.change('project_update', preferenceSubject(notice), 'restore')
  dismissedIds.value.delete(noticeId(notice))
  dismissedIds.value = new Set(dismissedIds.value)
  saveDismissed()
}

const dismissAll = async () => {
  if (!visibleNotices.value.length || visibleNotices.value.some(notice => !canDismiss(notice))) return
  if (preferences.mode === 'server') {
    const saved = await preferences.changeMany(visibleNotices.value.map(notice => ({ kind: 'project_update', subject: preferenceSubject(notice), action: 'dismiss' })))
    if (saved) detailsOpen.value = false
    return
  }
  for (const notice of visibleNotices.value) {
    dismissedIds.value.add(noticeId(notice))
  }
  dismissedIds.value = new Set(dismissedIds.value)
  saveDismissed()
  detailsOpen.value = false
}

const openReleaseNotes = (notice) => {
  const url = notice?.release_url || notice?.repo_url
  if (!url || !import.meta.client) return
  window.open(url, '_blank', 'noopener')
}
const refreshWhenVisible = () => { if (document.visibilityState !== 'hidden') void loadNotices() }

const startPolling = () => {
  if (pollTimer.value || !import.meta.client) return
  pollTimer.value = window.setInterval(() => {
    loadNotices()
  }, pollMs)
}

const stopPolling = () => {
  if (!pollTimer.value || !import.meta.client) return
  window.clearInterval(pollTimer.value)
  pollTimer.value = null
}

onMounted(() => {
  loadDismissed()
  window.addEventListener('storage', loadDismissed)
  document.addEventListener('visibilitychange', refreshWhenVisible)
  if (canLoadNotices.value) {
    loadNotices()
    startPolling()
  }
})

onBeforeUnmount(() => {
  stopPolling()
  window.removeEventListener('storage', loadDismissed)
  document.removeEventListener('visibilitychange', refreshWhenVisible)
})

watch(canLoadNotices, (ready) => {
  if (ready) {
    loadNotices()
    startPolling()
  } else {
    stopPolling()
    updateNoticesStore.clear()
  }
})
watch(() => preferences.contextVersion, () => {
  updateNoticesStore.clear()
  if (canLoadNotices.value) void loadNotices({ forcePreferences: false })
})
</script>

<template>
  <Teleport to="body">
    <div v-if="primaryNotice" class="update-notice-banner fixed left-1/2 top-4 z-[80] w-[min(94vw,720px)] -translate-x-1/2 px-2">
      <div class="update-notice-banner__surface dumb-panel overflow-hidden">
        <div class="update-notice-banner__content flex flex-col gap-3 border-l-4 p-4 sm:flex-row sm:items-start">
          <div class="update-notice-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border">
            <span class="material-symbols-rounded !text-[22px]">system_update_alt</span>
          </div>
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <div class="text-sm font-semibold">{{ bannerTitle }}</div>
              <span
                class="dumb-badge"
                :class="primaryNotice.type === 'available' ? 'notice-badge--available' : primaryNotice.type === 'info' ? 'notice-badge--info' : 'notice-badge--applied'"
              >
                {{ primaryNotice.type === 'available' ? 'Available' : primaryNotice.type === 'info' ? 'Info' : 'Applied' }}
              </span>
              <span v-if="visibleNotices.length > 1" class="update-notice-muted text-[11px]">{{ visibleNotices.length }} total</span>
            </div>
            <div class="text-xs leading-5 update-notice-copy">{{ bannerMessage }}</div>
            <p v-if="preferences.mode === 'browser'" class="update-notice-muted text-xs">Dismissals apply only to this browser; this backend does not support synced notice preferences.</p>
            <p v-else-if="preferences.mode === 'server' && !preferenceSubject(primaryNotice)" class="update-notice-warning text-xs">The backend has not supplied a stable identity for this notice, so its dismissal cannot be saved yet.</p>
            <div v-if="error" class="update-notice-warning text-xs">{{ error }}</div>
          </div>
          <div class="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
            <button class="dumb-button dumb-button--primary !min-h-8 !px-3 !py-1.5 !text-xs" @click="detailsOpen = true">
              Review
            </button>
            <button
              v-if="primaryNotice.release_url || primaryNotice.repo_url"
              class="dumb-button !min-h-8 !px-3 !py-1.5 !text-xs"
              @click="openReleaseNotes(primaryNotice)"
            >
              {{ primaryNotice.notes_label || 'Release notes' }}
            </button>
            <button class="dumb-button dumb-button--danger !min-h-8 !px-3 !py-1.5 !text-xs" :disabled="!canDismiss(primaryNotice)" :title="`Hide this notice for ${scopeLabel}`" @click="dismissNotice(primaryNotice)">
              Dismiss
            </button>
            <button class="dumb-button update-notice-close ml-1" :disabled="!canDismiss(primaryNotice)" :title="`Hide this notice for ${scopeLabel}`" @click="dismissNotice(primaryNotice)">close</button>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="detailsOpen"
      class="update-notice-overlay fixed inset-0 z-[90] flex items-center justify-center p-3"
      @click.self="detailsOpen = false"
    >
      <div class="update-notice-dialog dumb-panel w-full max-w-4xl overflow-hidden">
        <div class="update-notice-dialog__header flex items-start justify-between gap-3 px-5 py-4">
          <div class="flex gap-3">
            <div class="update-notice-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border">
              <span class="material-symbols-rounded !text-[22px]">release_alert</span>
            </div>
            <div>
              <div class="text-base font-semibold">DUMB Updates</div>
              <div class="update-notice-muted text-xs leading-5">Review backend-retained API and frontend update state. {{ preferenceHelp }}</div>
            </div>
          </div>
          <button class="dumb-button update-notice-close" title="Close" @click="detailsOpen = false">close</button>
        </div>
        <div class="update-notice-list max-h-[70vh] overflow-y-auto p-5 text-xs">
          <div v-if="!notices.length" class="update-notice-empty rounded-xl border p-4">
            No retained update notices are available.
          </div>
          <div v-else class="space-y-3">
            <div
              v-for="notice in notices"
              :key="noticeId(notice)"
              class="update-notice-item rounded-xl border p-4"
              :class="notice.type === 'available' ? 'notice-item--available' : notice.type === 'info' ? 'notice-item--info' : 'notice-item--applied'"
            >
              <div class="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div class="min-w-0 space-y-2">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-sm font-semibold">{{ notice.display_name || notice.process_name }}</span>
                    <span
                      class="dumb-badge"
                      :class="notice.type === 'available' ? 'notice-badge--available' : notice.type === 'info' ? 'notice-badge--info' : 'notice-badge--applied'"
                    >
                      {{ notice.type === 'available' ? 'Available' : notice.type === 'info' ? 'Info' : 'Applied' }}
                    </span>
                    <span v-if="notice.status === 'blocked'" class="dumb-badge notice-badge--warning">Blocked</span>
                    <span v-if="isDismissed(notice)" class="dumb-badge update-notice-muted-badge">Hidden for {{ scopeLabel }}</span>
                    <span v-if="releaseDistanceLabel(notice)" class="dumb-badge notice-badge--warning">
                      {{ releaseDistanceLabel(notice) }}
                    </span>
                  </div>
                  <div v-if="notice.type === 'available'" class="update-notice-copy">
                    Current <span class="font-medium">{{ notice.current_version || 'unknown' }}</span>
                    <span class="px-1 update-notice-muted">-></span>
                    Available <span class="font-medium">{{ notice.available_version || 'unknown' }}</span>
                  </div>
                  <div v-else-if="notice.type === 'info'" class="update-notice-copy">
                    Included in <span class="font-medium">{{ notice.current_version || 'this release' }}</span>
                  </div>
                  <div v-else class="update-notice-copy">
                    Updated
                    <span v-if="notice.previous_version" class="font-medium">{{ notice.previous_version }}</span>
                    <span v-if="notice.previous_version" class="px-1 update-notice-muted">-></span>
                    <span class="font-medium">{{ notice.current_version || notice.available_version || 'latest' }}</span>
                  </div>
                  <div v-if="notice.message" class="max-w-3xl leading-5 update-notice-muted">{{ notice.message }}</div>
                  <div v-if="notice.reason" class="update-notice-warning">{{ notice.reason }}</div>
                  <div v-if="notice.last_check_error" class="update-notice-warning">
                    Latest recheck failed; showing the last known available update. {{ notice.last_check_error }}
                  </div>
                  <div class="update-notice-faint">
                    {{ notice.type === 'applied' ? 'Applied' : notice.type === 'info' ? 'Recorded' : 'Checked' }}:
                    {{ formatNoticeTime(notice.applied_at || notice.checked_at) || 'unknown' }}
                  </div>
                </div>
                <div class="flex shrink-0 flex-wrap gap-2 md:justify-end">
                  <button
                    v-if="notice.release_url || notice.repo_url"
                    class="dumb-button !min-h-8 !px-3 !py-1.5 !text-xs"
                    @click="openReleaseNotes(notice)"
                  >
                    {{ notice.notes_label || 'Release notes' }}
                  </button>
                  <button
                    class="dumb-button !min-h-8 !px-3 !py-1.5 !text-xs"
                    :class="isDismissed(notice) ? 'hover:apply' : 'hover:stop'"
                    :disabled="!canDismiss(notice)"
                    :title="isDismissed(notice) ? `Show this notice again for ${scopeLabel}` : `Hide this notice for ${scopeLabel}`"
                    @click="isDismissed(notice) ? restoreNotice(notice) : dismissNotice(notice)"
                  >
                    {{ isDismissed(notice) ? 'Show notice' : 'Dismiss' }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="update-notice-dialog__footer flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div class="update-notice-faint text-[11px] leading-4">Update state is retained by DUMB. Dismiss only hides notices in this browser.</div>
          <div class="flex flex-wrap justify-end gap-2">
            <button class="dumb-button !min-h-9 !px-3 !py-1.5" :disabled="loading" @click="loadNotices">
              <span class="material-symbols-rounded !text-[16px]">refresh</span>
              <span>{{ loading ? 'Refreshing...' : 'Refresh' }}</span>
            </button>
            <button class="dumb-button dumb-button--danger !min-h-9 !px-3 !py-1.5" :disabled="!visibleNotices.length || visibleNotices.some(notice => !canDismiss(notice))" :title="`Hide all current notices for ${scopeLabel}`" @click="dismissAll">Dismiss all</button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.update-notice-banner__surface, .update-notice-dialog { border-color: var(--app-border-soft); border-radius: 1rem; background: var(--app-surface); color: var(--app-text); box-shadow: 0 24px 70px rgb(0 0 0 / 34%), inset 0 1px color-mix(in srgb, var(--app-text) 5%, transparent); }
.update-notice-banner__content { border-left-color: var(--app-accent); background: radial-gradient(ellipse at 0% 0%, color-mix(in srgb, var(--app-accent) 9%, transparent), transparent 70%), var(--app-surface); }
.update-notice-icon { border-color: color-mix(in srgb, var(--app-accent) 34%, var(--app-border)); background: color-mix(in srgb, var(--app-accent) 10%, var(--app-bg-soft)); color: var(--app-accent); }
.update-notice-copy { color: var(--app-text); }
.update-notice-muted { color: var(--app-text-muted); }
.update-notice-faint { color: var(--app-text-faint); }
.update-notice-warning { color: var(--app-warning); }
.notice-badge--available { border-color: color-mix(in srgb, var(--app-accent) 42%, var(--app-border)); background: color-mix(in srgb, var(--app-accent) 9%, var(--app-surface)); color: var(--app-accent); }
.notice-badge--info { border-color: color-mix(in srgb, var(--app-accent) 30%, var(--app-border)); background: color-mix(in srgb, var(--app-accent) 6%, var(--app-surface)); color: var(--app-text-muted); }
.notice-badge--applied { border-color: color-mix(in srgb, var(--app-success) 42%, var(--app-border)); background: color-mix(in srgb, var(--app-success) 9%, var(--app-surface)); color: var(--app-success); }
.notice-badge--warning { border-color: color-mix(in srgb, var(--app-warning) 42%, var(--app-border)); background: color-mix(in srgb, var(--app-warning) 9%, var(--app-surface)); color: var(--app-warning); }
.update-notice-muted-badge { color: var(--app-text-muted); }
.update-notice-close { min-width: 2.4rem; min-height: 2.4rem; padding: .35rem; border-radius: .65rem; color: var(--app-text-muted); font-size: 1.15rem; }
.update-notice-close:hover:not(:disabled) { color: var(--app-accent); }
.update-notice-overlay { background: color-mix(in srgb, var(--app-panel-deep) 82%, transparent); backdrop-filter: blur(7px); }
.update-notice-dialog { max-height: min(88dvh, 58rem); }
.update-notice-dialog__header { border-bottom: 1px solid var(--app-border-soft); background: radial-gradient(ellipse at 0% 0%, color-mix(in srgb, var(--app-accent) 8%, transparent), transparent 70%), var(--app-surface); }
.update-notice-list { color: var(--app-text); scrollbar-color: var(--app-border) transparent; }
.update-notice-empty { border-color: var(--app-border-soft); background: var(--app-bg-soft); color: var(--app-text-muted); }
.update-notice-item { border-color: var(--app-border-soft); background: color-mix(in srgb, var(--app-bg-soft) 64%, var(--app-surface)); }
.update-notice-item.notice-item--available { border-color: color-mix(in srgb, var(--app-accent) 38%, var(--app-border-soft)); }
.update-notice-item.notice-item--info { border-color: color-mix(in srgb, var(--app-accent) 25%, var(--app-border-soft)); }
.update-notice-item.notice-item--applied { border-color: color-mix(in srgb, var(--app-success) 32%, var(--app-border-soft)); }
.update-notice-dialog__footer { border-top: 1px solid var(--app-border-soft); background: color-mix(in srgb, var(--app-bg) 34%, var(--app-surface)); }
.update-notice-banner :is(button, a):focus-visible, .update-notice-dialog :is(button, a):focus-visible { outline: 2px solid color-mix(in srgb, var(--app-accent) 68%, transparent); outline-offset: 2px; }
@media (max-width: 40rem) {
  .update-notice-banner { top: .65rem; }
  .update-notice-banner__content { padding: .8rem; }
  .update-notice-dialog { max-height: calc(100dvh - 1rem); border-radius: .85rem; }
  .update-notice-dialog__header, .update-notice-list, .update-notice-dialog__footer { padding-inline: 1rem; }
}
@media (prefers-reduced-motion: reduce) { .update-notice-banner :is(button, a), .update-notice-dialog :is(button, a) { transition: none; } }
</style>
