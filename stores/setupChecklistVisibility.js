import { defineStore } from 'pinia'
import { SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY, readSetupChecklistVisibility, saveSetupChecklistDismissal, restoreSetupChecklistVisibility } from '~/helper/setupChecklistVisibility.js'
import { SETUP_WALKTHROUGH_STORAGE_KEY, readSetupWalkthroughPreference, writeSetupWalkthroughPreference, setupWalkthroughPreference } from '~/helper/setupWalkthrough.js'
import { useNoticePreferencesStore } from '~/stores/noticePreferences.js'

const storage = () => {
  try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null }
}

export const useSetupChecklistVisibilityStore = defineStore('setupChecklistVisibility', {
  state: () => ({ browserPreference: null, currentRunId: null, error: '', positionError: '', observedContext: null }),
  getters: {
    mode: () => useNoticePreferencesStore().mode,
    ready: () => useNoticePreferencesStore().ready,
    saving: () => useNoticePreferencesStore().saving,
    syncError: () => useNoticePreferencesStore().error,
    contextVersion: () => useNoticePreferencesStore().contextVersion,
    scopeLabel: () => useNoticePreferencesStore().snapshot?.principal_scope === 'account'
      ? 'your DUMB account' : useNoticePreferencesStore().snapshot?.principal_scope === 'shared'
        ? 'the shared operator profile on this DUMB installation' : 'DUMB',
    preference() {
      if (this.mode === 'browser') return this.browserPreference
      if (this.currentRunId && this.hidden({ run_id: this.currentRunId })) {
        return { schema_version: 1, user_applied: true, runId: this.currentRunId, hidden: true }
      }
      return null
    },
  },
  actions: {
    async load(run, { force = false } = {}) {
      if (this.observedContext !== this.contextVersion) {
        this.observedContext = this.contextVersion
        this.error = ''; this.positionError = ''; this.browserPreference = null
      }
      if (run?.run_id) this.currentRunId = run.run_id
      await useNoticePreferencesStore().ensureLoaded({ force })
      if (this.mode === 'browser') this.browserPreference = readSetupChecklistVisibility(storage()).preference
      if (this.ready && !this.syncError) this.error = ''
      return this.preference
    },
    hidden(run) {
      const id = run?.run_id
      if (!id) return false
      if (this.mode === 'server') return this.ready && useNoticePreferencesStore().isHidden('setup_checklist', id)
      return this.mode === 'browser' && this.browserPreference?.runId === id
    },
    listen() {
      if (typeof window === 'undefined') return () => {}
      const changed = event => {
        if (this.mode === 'browser' && (event.key === SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY || event.key === null)) {
          this.browserPreference = readSetupChecklistVisibility(storage()).preference
          this.error = ''
        }
      }
      window.addEventListener('storage', changed)
      return () => window.removeEventListener('storage', changed)
    },
    async dismiss(run) {
      const context = this.contextVersion
      const id = run?.run_id || null
      this.currentRunId = id
      if (this.mode === 'unknown') await this.load({ run_id: id })
      if (context !== this.contextVersion) return false
      if (this.mode !== 'browser') {
        const saved = await useNoticePreferencesStore().change('setup_checklist', id, 'dismiss')
        if (context !== this.contextVersion) return false
        this.error = saved ? '' : useNoticePreferencesStore().error || 'The checklist choice could not be saved to DUMB. It has not been hidden.'
        return saved
      }
      const saved = saveSetupChecklistDismissal(storage(), { run_id: id })
      if (!saved) {
        this.error = 'This browser could not save the choice. The checklist has not been hidden.'
        return false
      }
      this.browserPreference = saved
      this.error = ''
      return true
    },
    async snooze(run, durationSeconds = 86400) {
      const context = this.contextVersion
      const id = run?.run_id || null
      this.currentRunId = id
      if (this.mode === 'unknown') await this.load({ run_id: id })
      if (context !== this.contextVersion) return false
      if (this.mode !== 'server') return false
      const saved = await useNoticePreferencesStore().change('setup_checklist', id, 'snooze', { duration_seconds: durationSeconds })
      if (context !== this.contextVersion) return false
      this.error = saved ? '' : useNoticePreferencesStore().error || 'The checklist could not be snoozed in DUMB. It remains available.'
      return saved
    },
    async restore(run) {
      const context = this.contextVersion
      const id = run?.run_id || this.currentRunId || this.browserPreference?.runId
      if (this.mode === 'unknown') await this.load(run)
      if (context !== this.contextVersion) return false
      if (this.mode !== 'browser') {
        const saved = await useNoticePreferencesStore().change('setup_checklist', id, 'restore')
        if (context !== this.contextVersion) return false
        this.error = saved ? '' : useNoticePreferencesStore().error || 'The checklist choice could not be restored in DUMB. Try again.'
        return saved
      }
      if (!restoreSetupChecklistVisibility(storage(), id)) {
        this.browserPreference = readSetupChecklistVisibility(storage()).preference
        this.error = 'This browser could not restore the saved choice. Try again.'
        return false
      }
      this.browserPreference = null
      this.error = ''
      return true
    },
    walkthroughPosition(run) {
      if (this.mode === 'browser') return readSetupWalkthroughPreference(storage(), run)
      const saved = this.mode === 'server' && this.ready ? useNoticePreferencesStore().record('setup_walkthrough', run?.run_id)?.value : null
      return setupWalkthroughPreference(saved, run)
    },
    async loadWalkthrough(run) {
      await this.load(run)
      return this.walkthroughPosition(run)
    },
    async saveWalkthrough(run, value) {
      const context = this.contextVersion
      const position = setupWalkthroughPreference(value, run)
      if (this.mode === 'unknown') await this.load(run)
      if (context !== this.contextVersion) return false
      if (this.mode !== 'browser' && !this.ready) {
        this.positionError = this.syncError || 'Walkthrough position has not been confirmed. Retry loading it before saving navigation.'
        return false
      }
      if (this.mode === 'browser') {
        const target = storage()
        writeSetupWalkthroughPreference(target, run, position)
        let saved = false
        try { saved = JSON.stringify(JSON.parse(target?.getItem(SETUP_WALKTHROUGH_STORAGE_KEY) || 'null')) === JSON.stringify(position) } catch { /* Navigation still works without browser persistence. */ }
        this.positionError = saved ? '' : 'This browser could not save walkthrough position. Your current navigation is available only on this page.'
        return saved
      }
      const saved = await useNoticePreferencesStore().change('setup_walkthrough', position.runId, 'position', { value: position })
      if (context !== this.contextVersion) return false
      this.positionError = saved ? '' : useNoticePreferencesStore().error || 'Walkthrough position could not be saved to DUMB. Your current navigation is available only on this page until it can be saved.'
      return saved
    },
  },
})
