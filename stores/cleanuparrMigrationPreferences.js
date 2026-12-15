import { defineStore } from 'pinia'
import { computed, reactive, toRefs, watch } from 'vue'
import { useAuthStore } from '~/stores/auth.js'
import useService from '~/services/useService.js'
import { cleanuparrMigrationPreferencesRepository } from '~/services/cleanuparrMigrationPreferences.js'
import { normalizeCleanuparrMigrationPreferences } from '~/helper/cleanuparrMigrationPreferences.js'
import { createNoticePreferencesController, initialNoticePreferences } from '~/helper/noticePreferences.js'

export const useCleanuparrMigrationPreferencesStore = defineStore('cleanuparrMigrationPreferences', () => {
  const auth = useAuthStore()
  const { processService } = useService()
  const state = reactive(initialNoticePreferences())
  const context = () => auth.isAuthEnabled
    ? auth.isAuthenticated ? 'account:' + (auth.authMode || 'local') + ':' + (auth.user?.username || '') : null : 'shared'
  const controller = createNoticePreferencesController({
    state, repository: cleanuparrMigrationPreferencesRepository(), getContext: context, legacyBrowser: false, normalizeSnapshot: normalizeCleanuparrMigrationPreferences,
    getCapabilities: async () => {
      const capabilities = await processService.getCapabilities()
      if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) throw new Error('Migration notice support is unconfirmed.')
      return { notice_preferences: capabilities.cleanuparr_transition_preferences,
        notice_preferences_protocol: capabilities.cleanuparr_transition_preferences_protocol }
    },
  })
  watch(context, () => controller.resetContext(), { flush: 'sync' })
  return { ...toRefs(state), ...controller, ready: computed(() => state.mode === 'server' && state.loaded), records: computed(() => state.snapshot?.records || []) }
})
