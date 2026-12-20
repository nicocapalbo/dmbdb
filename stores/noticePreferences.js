import { defineStore } from 'pinia'
import { computed, reactive, toRefs, watch } from 'vue'
import { useAuthStore } from '~/stores/auth.js'
import useService from '~/services/useService.js'
import { noticePreferencesRepository } from '~/services/noticePreferences.js'
import { createNoticePreferencesController, initialNoticePreferences, noticePreferencesReady } from '~/helper/noticePreferences.js'

export const useNoticePreferencesStore = defineStore('noticePreferences', () => {
  const auth = useAuthStore()
  const { processService } = useService()
  const state = reactive(initialNoticePreferences())
  const context = () => auth.isAuthEnabled
    ? auth.isAuthenticated ? `account:${auth.authMode || 'local'}:${auth.user?.username || ''}` : null
    : 'shared'
  const controller = createNoticePreferencesController({ state, repository: noticePreferencesRepository(),
    getCapabilities: () => processService.getCapabilities(), getContext: context })
  watch(context, () => controller.resetContext(), { flush: 'sync' })
  return { ...toRefs(state), ...controller, ready: computed(() => noticePreferencesReady(state)), records: computed(() => state.snapshot?.records || []) }
})
