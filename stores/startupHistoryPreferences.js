import { defineStore } from 'pinia'
import { computed, reactive, toRefs, watch } from 'vue'
import { useAuthStore } from '~/stores/auth.js'
import useService from '~/services/useService.js'
import { startupHistoryPreferencesRepository } from '~/services/startupHistoryPreferences.js'
import { createNoticePreferencesController, initialNoticePreferences } from '~/helper/noticePreferences.js'
import { normalizeStartupHistoryPreferences } from '~/helper/startupHistoryPreferences.js'
export const useStartupHistoryPreferencesStore = defineStore('startupHistoryPreferences', () => {
  const auth = useAuthStore()
  const { processService } = useService()
  const state = reactive(initialNoticePreferences())
  const context = () => auth.isAuthEnabled
    ? auth.isAuthenticated ? 'account:' + (auth.authMode || 'local') + ':' + (auth.user?.username || '') : null : 'shared'
  const controller = createNoticePreferencesController({ state, repository: startupHistoryPreferencesRepository(),
    normalizeSnapshot: normalizeStartupHistoryPreferences, legacyBrowser: false, getContext: context,
    getCapabilities: async () => {
      const caps = await processService.getCapabilities()
      if (!caps || typeof caps !== 'object' || Array.isArray(caps)) throw new Error('Startup history support is unconfirmed.')
      return { notice_preferences: caps.startup_history_preferences,
        notice_preferences_protocol: caps?.startup_history_preferences_protocol }
    },
  })
  watch(context, () => controller.resetContext(), { flush: 'sync' })
  return { ...toRefs(state), ...controller, ready: computed(() => state.mode === 'server' && state.loaded), records: computed(() => state.snapshot?.records || []) }
})
