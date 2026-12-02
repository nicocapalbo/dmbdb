import { defineStore } from 'pinia'
import { SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY, readSetupChecklistVisibility, saveSetupChecklistDismissal, restoreSetupChecklistVisibility } from '~/helper/setupChecklistVisibility.js'

const storage = () => {
  try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null }
}

export const useSetupChecklistVisibilityStore = defineStore('setupChecklistVisibility', {
  state: () => ({ preference: null, error: '' }),
  actions: {
    load() {
      this.preference = readSetupChecklistVisibility(storage()).preference
    },
    listen() {
      if (typeof window === 'undefined') return () => {}
      const changed = event => {
        if (event.key === SETUP_CHECKLIST_VISIBILITY_STORAGE_KEY || event.key === null) {
          this.load()
          this.error = ''
        }
      }
      window.addEventListener('storage', changed)
      return () => window.removeEventListener('storage', changed)
    },
    dismiss(run) {
      const saved = saveSetupChecklistDismissal(storage(), run)
      if (!saved) {
        this.error = 'This browser could not save the choice. The checklist has not been hidden.'
        return false
      }
      this.preference = saved
      this.error = ''
      return true
    },
    restore() {
      if (!restoreSetupChecklistVisibility(storage(), this.preference?.runId)) {
        this.load()
        this.error = 'This browser could not restore the saved choice. Try again.'
        return false
      }
      this.preference = null
      this.error = ''
      return true
    },
  },
})
