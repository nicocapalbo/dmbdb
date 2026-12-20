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
    <div v-if="primaryNotice" class="fixed left-1/2 top-4 z-[80] w-[min(94vw,720px)] -translate-x-1/2 px-2">
      <div class="overflow-hidden rounded-lg border border-slate-600 bg-slate-950 shadow-2xl shadow-slate-950/45">
        <div class="flex flex-col gap-3 border-l-4 border-blue-400 p-4 sm:flex-row sm:items-start">
          <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-blue-400/30 bg-blue-500/15 text-blue-100">
            <span class="material-symbols-rounded !text-[22px]">system_update_alt</span>
          </div>
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <div class="text-sm font-semibold text-slate-50">{{ bannerTitle }}</div>
              <span
                class="rounded px-2 py-0.5 text-[11px] font-medium"
                :class="primaryNotice.type === 'available' ? 'bg-blue-500/15 text-blue-100' : primaryNotice.type === 'info' ? 'bg-violet-500/15 text-violet-100' : 'bg-emerald-500/15 text-emerald-100'"
              >
                {{ primaryNotice.type === 'available' ? 'Available' : primaryNotice.type === 'info' ? 'Info' : 'Applied' }}
              </span>
              <span v-if="visibleNotices.length > 1" class="text-[11px] text-slate-400">{{ visibleNotices.length }} total</span>
            </div>
            <div class="text-xs leading-5 text-slate-300">{{ bannerMessage }}</div>
            <p v-if="preferences.mode === 'browser'" class="text-xs text-slate-400">Dismissals apply only to this browser; this backend does not support synced notice preferences.</p>
            <p v-else-if="preferences.mode === 'server' && !preferenceSubject(primaryNotice)" class="text-xs text-amber-200">The backend has not supplied a stable identity for this notice, so its dismissal cannot be saved yet.</p>
            <div v-if="error" class="text-xs text-amber-200">{{ error }}</div>
          </div>
          <div class="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
            <button class="button-small border border-blue-400/40 hover:apply !px-3 !py-1.5 !text-xs" @click="detailsOpen = true">
              Review
            </button>
            <button
              v-if="primaryNotice.release_url || primaryNotice.repo_url"
              class="button-small border border-slate-500/40 hover:apply !px-3 !py-1.5 !text-xs"
              @click="openReleaseNotes(primaryNotice)"
            >
              {{ primaryNotice.notes_label || 'Release notes' }}
            </button>
            <button class="button-small border border-slate-500/25 hover:stop !px-3 !py-1.5 !text-xs" :disabled="!canDismiss(primaryNotice)" :title="`Hide this notice for ${scopeLabel}`" @click="dismissNotice(primaryNotice)">
              Dismiss
            </button>
            <button class="material-symbols-rounded ml-1 text-slate-400 hover:text-blue-400" :disabled="!canDismiss(primaryNotice)" :title="`Hide this notice for ${scopeLabel}`" @click="dismissNotice(primaryNotice)">close</button>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="detailsOpen"
      class="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/85 p-3"
      @click.self="detailsOpen = false"
    >
      <div class="w-full max-w-4xl overflow-hidden rounded-lg border border-slate-700 bg-slate-950 shadow-2xl shadow-slate-950/60">
        <div class="flex items-start justify-between gap-3 border-b border-slate-500/20 bg-slate-500/10 px-5 py-4">
          <div class="flex gap-3">
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-blue-400/30 bg-blue-500/15 text-blue-100">
              <span class="material-symbols-rounded !text-[22px]">release_alert</span>
            </div>
            <div>
              <div class="text-base font-semibold text-slate-100">DUMB Updates</div>
              <div class="text-xs leading-5 text-slate-400">Review backend-retained API and frontend update state. {{ preferenceHelp }}</div>
            </div>
          </div>
          <button class="material-symbols-rounded text-slate-400 hover:text-blue-400" title="Close" @click="detailsOpen = false">close</button>
        </div>
        <div class="max-h-[70vh] overflow-y-auto p-5 text-xs text-slate-300">
          <div v-if="!notices.length" class="rounded-md border border-slate-500/20 bg-slate-500/5 p-4 text-slate-400">
            No retained update notices are available.
          </div>
          <div v-else class="space-y-3">
            <div
              v-for="notice in notices"
              :key="noticeId(notice)"
              class="rounded-md border bg-slate-500/5 p-4"
              :class="notice.type === 'available' ? 'border-blue-400/40' : notice.type === 'info' ? 'border-violet-400/30' : 'border-emerald-400/30'"
            >
              <div class="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div class="min-w-0 space-y-2">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-sm font-semibold text-slate-100">{{ notice.display_name || notice.process_name }}</span>
                    <span
                      class="rounded px-2 py-0.5 text-[11px] font-medium"
                      :class="notice.type === 'available' ? 'bg-blue-500/15 text-blue-100' : notice.type === 'info' ? 'bg-violet-500/15 text-violet-100' : 'bg-emerald-500/15 text-emerald-100'"
                    >
                      {{ notice.type === 'available' ? 'Available' : notice.type === 'info' ? 'Info' : 'Applied' }}
                    </span>
                    <span v-if="notice.status === 'blocked'" class="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200">Blocked</span>
                    <span v-if="isDismissed(notice)" class="rounded bg-slate-500/15 px-2 py-0.5 text-[11px] font-medium text-slate-300">Hidden for {{ scopeLabel }}</span>
                    <span v-if="releaseDistanceLabel(notice)" class="rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-100">
                      {{ releaseDistanceLabel(notice) }}
                    </span>
                  </div>
                  <div v-if="notice.type === 'available'" class="text-slate-300">
                    Current <span class="font-medium text-slate-100">{{ notice.current_version || 'unknown' }}</span>
                    <span class="px-1 text-slate-500">-></span>
                    Available <span class="font-medium text-slate-100">{{ notice.available_version || 'unknown' }}</span>
                  </div>
                  <div v-else-if="notice.type === 'info'" class="text-slate-300">
                    Included in <span class="font-medium text-slate-100">{{ notice.current_version || 'this release' }}</span>
                  </div>
                  <div v-else class="text-slate-300">
                    Updated
                    <span v-if="notice.previous_version" class="font-medium text-slate-100">{{ notice.previous_version }}</span>
                    <span v-if="notice.previous_version" class="px-1 text-slate-500">-></span>
                    <span class="font-medium text-slate-100">{{ notice.current_version || notice.available_version || 'latest' }}</span>
                  </div>
                  <div v-if="notice.message" class="max-w-3xl leading-5 text-slate-400">{{ notice.message }}</div>
                  <div v-if="notice.reason" class="text-amber-200">{{ notice.reason }}</div>
                  <div v-if="notice.last_check_error" class="text-amber-200">
                    Latest recheck failed; showing the last known available update. {{ notice.last_check_error }}
                  </div>
                  <div class="text-slate-500">
                    {{ notice.type === 'applied' ? 'Applied' : notice.type === 'info' ? 'Recorded' : 'Checked' }}:
                    {{ formatNoticeTime(notice.applied_at || notice.checked_at) || 'unknown' }}
                  </div>
                </div>
                <div class="flex shrink-0 flex-wrap gap-2 md:justify-end">
                  <button
                    v-if="notice.release_url || notice.repo_url"
                    class="button-small border border-slate-50/20 hover:apply !px-3 !py-1.5 !text-xs"
                    @click="openReleaseNotes(notice)"
                  >
                    {{ notice.notes_label || 'Release notes' }}
                  </button>
                  <button
                    class="button-small border border-slate-500/25 !px-3 !py-1.5 !text-xs"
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
        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-500/20 bg-slate-500/5 px-5 py-4">
          <div class="text-[11px] leading-4 text-slate-500">Update state is retained by DUMB. Dismiss only hides notices in this browser.</div>
          <div class="flex flex-wrap justify-end gap-2">
            <button class="button-small border border-slate-50/20 hover:apply !px-3 !py-1.5" :disabled="loading" @click="loadNotices">
              <span class="material-symbols-rounded !text-[16px]">refresh</span>
              <span>{{ loading ? 'Refreshing...' : 'Refresh' }}</span>
            </button>
            <button class="button-small border border-slate-500/25 hover:stop !px-3 !py-1.5" :disabled="!visibleNotices.length || visibleNotices.some(notice => !canDismiss(notice))" :title="`Hide all current notices for ${scopeLabel}`" @click="dismissAll">Dismiss all</button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Pale status text is tuned for dark panels; light appearance themes need darker shades. */
[data-appearance-mode='light'] .text-blue-100 {
  @apply text-blue-800;
}

[data-appearance-mode='light'] .text-amber-100,
[data-appearance-mode='light'] .text-amber-200 {
  @apply text-amber-800;
}

[data-appearance-mode='light'] .text-violet-100 {
  @apply text-violet-800;
}

[data-appearance-mode='light'] .text-emerald-100 {
  @apply text-emerald-800;
}

[data-appearance-mode='light'] .text-slate-500 {
  @apply text-slate-600;
}
</style>
