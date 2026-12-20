import { defineStore } from 'pinia'
import { computed, reactive, toRefs, watch } from 'vue'
import { useAuthStore } from '~/stores/auth.js'
import useService from '~/services/useService.js'
import { cleanuparrNativeSignInPreferencesRepository } from '~/services/cleanuparrNativeSignInPreferences.js'
import { normalizeCleanuparrNativeSignInPreferences } from '~/helper/cleanuparrNativeSignInPreferences.js'
import { createNoticePreferencesController, initialNoticePreferences } from '~/helper/noticePreferences.js'

export const useCleanuparrNativeSignInPreferencesStore = defineStore('cleanuparrNativeSignInPreferences', () => {
  const auth = useAuthStore()
  const { processService } = useService()
  const state = reactive(initialNoticePreferences())
  const context = () => auth.isAuthEnabled
    ? auth.isAuthenticated ? 'account:' + (auth.authMode || 'local') + ':' + (auth.user?.username || '') : null : 'shared'
  const controller = createNoticePreferencesController({
    state,
    repository: cleanuparrNativeSignInPreferencesRepository(),
    getContext: context,
    legacyBrowser: false,
    normalizeSnapshot: normalizeCleanuparrNativeSignInPreferences,
    getCapabilities: async () => {
      const capabilities = await processService.getCapabilities()
      if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) throw new Error('Native sign-in card preference support is unconfirmed.')
      return {
        notice_preferences: capabilities.cleanuparr_native_signin_preferences,
        notice_preferences_protocol: capabilities.cleanuparr_native_signin_preferences_protocol,
      }
    },
  })
  watch(context, () => controller.resetContext(), { flush: 'sync' })
  return {
    ...toRefs(state),
    ...controller,
    ready: computed(() => state.mode === 'server' && state.loaded),
    records: computed(() => state.snapshot?.records || []),
  }
})
