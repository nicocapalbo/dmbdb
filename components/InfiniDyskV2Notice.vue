<script setup>
import { computed, onBeforeUnmount, watch } from 'vue'
import { useLocalStorage, useTimestamp } from '@vueuse/core'
import { useInfiniDyskV2Polling } from '~/composables/useInfiniDyskV2Polling.js'
import { useStatusStore } from '~/stores/status.js'
import { infinidyskV2JobPresentation } from '~/helper/infinidyskV2Presentation.js'
import { useAuthStore } from '~/stores/auth.js'
import { useProcessesStore } from '~/stores/processes.js'
import { useInfiniDyskV2State } from '~/composables/useInfiniDyskV2State.js'
import { infinidyskV2ConsumerRecovery, infinidyskV2NeedsAttention, infinidyskV2NoticeVisible, infinidyskV2Support, isInfiniDyskV2JobActive, safeInfiniDyskV2Text as text } from '~/helper/infinidyskV2.js'
import { INFINIDYSK_V2_INVITATION_STORAGE_KEY, deferInfiniDyskV2Invitation, infinidyskV2InvitationDue, infinidyskV2UpgradeInvitationAvailable, normalizeInfiniDyskV2InvitationPreference } from '~/helper/infinidyskV2Invitation.js'
import { INFINIDYSK_V2_COMPLETION_STORAGE_KEY, infinidyskV2CompletionDismissed, infinidyskV2CompletionDismissible, infinidyskV2ConsumerRecoverySettled, normalizeInfiniDyskV2CompletionPreference } from '~/helper/infinidyskV2Completion.js'
import { infinidyskV2PreviewBlocked, infinidyskV2PreviewTaskActive } from '~/helper/infinidyskV2Preview.js'
import InfiniDyskV2Panel from '~/components/InfiniDyskV2Panel.vue'
import InfiniDyskV2PostgresPanel from '~/components/InfiniDyskV2PostgresPanel.vue'
import { useNoticePreferencesStore } from '~/stores/noticePreferences.js'

const auth = useAuthStore()
const processes = useProcessesStore()
const serviceStatus = useStatusStore()
const route = useRoute()
const preferences = useNoticePreferencesStore()
const onboarding = computed(() => /^\/(?:onboarding|setup-connections)(?:\/|$)/.test(route.path))
const { state, refresh, update, reset } = useInfiniDyskV2State()
const allowed = computed(() => !['/login', '/setup'].includes(route.path) && (!auth.isAuthEnabled || auth.isAuthenticated))
const support = computed(() => infinidyskV2Support(state.value.capabilities))
const invitationPreference = useLocalStorage(INFINIDYSK_V2_INVITATION_STORAGE_KEY, normalizeInfiniDyskV2InvitationPreference(null), { mergeDefaults: true, writeDefaults: false })
const completionPreference = useLocalStorage(INFINIDYSK_V2_COMPLETION_STORAGE_KEY, normalizeInfiniDyskV2CompletionPreference(null), { mergeDefaults: true, writeDefaults: false })
const completionOptions = kind => ({
  job: state.value[kind + 'Job'], confirmed: state.value[kind + 'StatusConfirmed'],
  busy: state.value.busy, mutation: state.value[kind + 'Mutation'],
})
const majorDismissible = computed(() => infinidyskV2CompletionDismissible(completionOptions('major')))
const postgresDismissible = computed(() => infinidyskV2CompletionDismissible(completionOptions('postgres')))
const completionKind = kind => kind === 'major' ? 'infinidysk_major_completion' : 'infinidysk_postgres_completion'
const completionDismissed = kind => {
  if (!infinidyskV2CompletionDismissible(completionOptions(kind))) return false
  return preferences.mode === 'browser'
    ? infinidyskV2CompletionDismissed({ ...completionOptions(kind), kind, preference: completionPreference.value })
    : preferences.ready && preferences.isHidden(completionKind(kind), completionOptions(kind).job.job_id)
}
const dismissCompletion = async kind => {
  const options = completionOptions(kind)
  if (!preferences.ready || !infinidyskV2CompletionDismissible(options)) return
  if (preferences.mode === 'server') return preferences.change(completionKind(kind), options.job.job_id, 'dismiss')
  completionPreference.value = {
    ...normalizeInfiniDyskV2CompletionPreference(completionPreference.value), [kind]: options.job.job_id,
  }
}
const now = useTimestamp({ interval: 60_000 })
const majorAttention = computed(() => infinidyskV2NeedsAttention(state.value.majorJob)
  || (state.value.majorJob?.status === 'completed' && state.value.majorJob.consumer_recovery != null
    && !infinidyskV2ConsumerRecoverySettled(state.value.majorJob)))
const previewAttention = computed(() => state.value.major?.runtime_generation !== '2' && (state.value.majorPreviewUncertain || state.value.majorPreviewPending
  || infinidyskV2PreviewTaskActive(state.value.majorPreviewTask) || state.value.majorPreviewTask?.preview_available === true
  || ['failed', 'interrupted'].includes(state.value.majorPreviewTask?.status)))
const consumerRecovery = computed(() => infinidyskV2ConsumerRecovery(state.value.majorJob))
const postgresAttention = computed(() => infinidyskV2NoticeVisible(state.value.postgresJob))
const majorNoticeVisible = computed(() => majorAttention.value && (!majorDismissible.value || (preferences.ready && !completionDismissed('major'))))
const postgresNoticeVisible = computed(() => postgresAttention.value && (!postgresDismissible.value || (preferences.ready && !completionDismissed('postgres'))))
const upgradeInvitationVisible = computed(() => !onboarding.value && !processes.needsOnboarding
  && support.value.migration && state.value.majorStatusConfirmed === true
  && !majorAttention.value && !previewAttention.value && !postgresAttention.value
  && infinidyskV2UpgradeInvitationAvailable(state.value.major, processes.enabledProcesses)
  && preferences.ready && (preferences.mode === 'browser'
    ? infinidyskV2InvitationDue(invitationPreference.value, now.value / 1000)
    : !preferences.isHidden('infinidysk_invitation', 'infinidysk-v2')))
const deferInvitation = async duration => {
  if (!preferences.ready) return
  if (preferences.mode === 'server') return preferences.change('infinidysk_invitation', 'infinidysk-v2', duration === 'permanent' ? 'dismiss' : 'snooze', duration === 'permanent' ? {} : { duration_seconds: duration })
  invitationPreference.value = deferInfiniDyskV2Invitation(invitationPreference.value, duration, now.value / 1000)
}
const majorPresentation = computed(() => infinidyskV2JobPresentation(state.value.majorJob))
const majorNoticeTitle = computed(() => {
  if (consumerRecovery.value && state.value.majorJob?.status === 'completed') return !majorDismissible.value && (consumerRecovery.value.pending.length || consumerRecovery.value.failed.length)
    ? 'InfiniDysk 2 cutover retained · service recovery needs review' : 'InfiniDysk 2 cutover completed'
  return majorPresentation.value?.title || 'Migration status needs confirmation'
})

useInfiniDyskV2Polling(allowed)
watch(allowed, enabled => {
  if (!enabled) { serviceStatus.resetMigrationServices(); reset() }
  else void preferences.ensureLoaded()
}, { immediate: true })
watch([() => state.value.majorObservedAt, () => state.value.majorStatusConfirmed, () => state.value.majorJob?.job_id, () => state.value.majorJob?.status, () => state.value.majorJob?.stage], () => {
  if (allowed.value) serviceStatus.observeMigrationServices(state.value.majorJob, { confirmed: state.value.majorStatusConfirmed })
})
onBeforeUnmount(() => serviceStatus.resetMigrationServices())
</script>

<template>
  <template v-if="allowed">
    <div v-if="majorNoticeVisible || postgresNoticeVisible || previewAttention || upgradeInvitationVisible" class="mx-auto max-w-4xl space-y-2" :class="onboarding ? 'mb-4 px-8' : 'fixed bottom-4 left-4 right-4 z-[1000]'" aria-live="polite">
      <div v-if="upgradeInvitationVisible" class="space-y-2 rounded border border-blue-400 bg-slate-900 p-3" data-testid="v2-upgrade-invitation">
        <p class="font-semibold">InfiniDysk 2 upgrade is available to review</p>
        <p class="text-sm">Review the migration plan when you are ready. Nothing starts automatically.</p>
        <div class="flex flex-wrap gap-2">
          <button class="button-small border border-blue-400" data-testid="v2-review-upgrade" @click="update({ majorOpen: true, postgresOpen: false })">Review upgrade</button>
          <button class="button-small border border-slate-500" :disabled="preferences.saving" data-testid="v2-remind-tomorrow" @click="deferInvitation(86400)">Remind me tomorrow</button>
          <button class="button-small border border-slate-500" :disabled="preferences.saving" data-testid="v2-remind-week" @click="deferInvitation(604800)">Remind me in a week</button>
          <button class="button-small border border-slate-500" :disabled="preferences.saving" data-testid="v2-dismiss-upgrade" @click="deferInvitation('permanent')">Don't show again</button>
        </div>
        <p class="text-xs">{{ preferences.mode === 'browser' ? 'These choices are saved only in this browser; this backend does not support synced preferences.' : preferences.snapshot?.principal_scope === 'shared' ? 'These choices sync through the shared operator profile on this DUMB installation.' : 'These choices sync through your DUMB account across browsers.' }} You can always open the wizard from InfiniDysk service tools.</p>
      </div>
      <div v-if="majorNoticeVisible" class="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500 bg-slate-900 p-3 text-amber-100">
        <p>{{ majorNoticeTitle }}</p>
        <button class="button-small border border-amber-500" data-testid="v2-open-major" @click="update({ majorOpen: true, postgresOpen: false })">{{ majorPresentation?.state === 'prepared' ? 'Review and activate' : majorDismissible ? 'View migration details' : 'Open progress / recovery' }}</button>
        <button v-if="majorDismissible" :disabled="preferences.saving || !preferences.ready" class="button-small border border-slate-500" data-testid="v2-dismiss-major-completed" aria-label="Dismiss completed InfiniDysk 2 migration notice" @click="dismissCompletion('major')">Dismiss</button>
      </div>
      <div v-if="previewAttention && !majorNoticeVisible && !postgresNoticeVisible" class="flex flex-wrap items-center justify-between gap-2 rounded border border-blue-400 bg-slate-900 p-3">
        <div><p>{{ state.majorPreviewUncertain ? 'Migration preview status needs confirmation' : infinidyskV2PreviewTaskActive(state.majorPreviewTask) || state.majorPreviewPending ? 'Preparing migration preview' : state.majorPreviewTask?.preview_available ? 'Migration preview ready for review' : 'Migration preview needs attention' }}</p>
          <p class="text-sm">Read-only inspection; your services keep running. No migration has started.</p></div>
        <button class="button-small border border-blue-400" data-testid="v2-open-preview" @click="update({ majorOpen: true, postgresOpen: false })">Open preview status</button>
      </div>
      <div v-if="postgresNoticeVisible" class="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500 bg-slate-900 p-3 text-amber-100">
        <p>InfiniDysk 2 database conversion · {{ text(state.postgresJob.status) }}</p>
        <p v-if="state.postgresJob.cleanup_required" class="text-sm">Native cleanup needs review; SQLite remains active.</p>
        <button class="button-small border border-amber-500" data-testid="v2-open-postgres" @click="update({ postgresOpen: true, majorOpen: false })">{{ state.postgresJob.cleanup_required ? 'Open cleanup review' : postgresDismissible ? 'View conversion details' : 'Open progress / recovery' }}</button>
        <button v-if="postgresDismissible" :disabled="preferences.saving || !preferences.ready" class="button-small border border-slate-500" data-testid="v2-dismiss-postgres-completed" aria-label="Dismiss completed InfiniDysk 2 database conversion notice" @click="dismissCompletion('postgres')">Dismiss</button>
      </div>
      <p v-if="preferences.ready && ((majorNoticeVisible && majorDismissible) || (postgresNoticeVisible && postgresDismissible))" class="rounded bg-slate-900 p-2 text-xs text-slate-300">{{ preferences.mode === 'browser' ? 'Completed-notice dismissals are saved only in this browser on this older backend.' : preferences.snapshot?.principal_scope === 'shared' ? 'Completed-notice dismissals sync through this installation’s shared operator profile.' : 'Completed-notice dismissals sync through your DUMB account.' }} Required recovery information cannot be hidden.</p>
      <p v-if="state.error" class="rounded bg-slate-900 p-2 text-sm text-rose-200">{{ state.error }}</p>
    </div>
    <InfiniDyskV2Panel :open="state.majorOpen" @close="update({ majorOpen: false })" />
    <InfiniDyskV2PostgresPanel :open="state.postgresOpen" @close="update({ postgresOpen: false })" />
  </template>
</template>

<style scoped>
[data-appearance-mode='light'] .text-amber-100 {
  @apply text-amber-800;
}

[data-appearance-mode='light'] .text-rose-200 {
  @apply text-rose-800;
}
</style>
