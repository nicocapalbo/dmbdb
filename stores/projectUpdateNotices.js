import { defineStore } from 'pinia'
import { useProcessesStore } from '~/stores/processes.js'
import { actionableProjectNotices } from '~/helper/updateNotices.js'
import useService from '~/services/useService.js'

const normalizeNotice = (notice, type) => ({
  ...notice,
  type: notice?.type || type,
})

export const useProjectUpdateNoticesStore = defineStore('projectUpdateNotices', {
  state: () => ({
    notices: [],
    loading: false,
    error: '',
    detailsOpen: false,
    contextGeneration: 0,
  }),

  getters: {
    displayNotices: (state) => actionableProjectNotices(state.notices, useProcessesStore().getProcessesList),
    availableNotices() { return this.displayNotices.filter((notice) => notice.type === 'available') },
  },

  actions: {
    async loadNotices() {
      if (this.loading) return
      this.loading = true
      const generation = this.contextGeneration
      this.error = ''
      try {
        const { processService } = useService()
        const payload = await processService.getUpdateNotices('project')
        if (generation !== this.contextGeneration) return
        const available = Array.isArray(payload?.available)
          ? payload.available.map((notice) => normalizeNotice(notice, 'available'))
          : []
        const info = Array.isArray(payload?.info)
          ? payload.info.map((notice) => normalizeNotice(notice, 'info'))
          : []
        const applied = Array.isArray(payload?.applied)
          ? payload.applied.map((notice) => normalizeNotice(notice, 'applied'))
          : []
        this.notices = [...available, ...info, ...applied]
      } catch (error) {
        if (generation !== this.contextGeneration) return
        this.error = 'Could not load update notices.'
        console.warn('Failed to load update notices:', error)
      } finally {
        if (generation === this.contextGeneration) this.loading = false
      }
    },

    openDetails() {
      this.detailsOpen = true
    },

    closeDetails() {
      this.detailsOpen = false
    },

    clear() {
      this.contextGeneration++
      this.loading = false
      this.notices = []
      this.error = ''
      this.detailsOpen = false
    },
  },
})
