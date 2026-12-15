import axios from 'axios'

export const cleanuparrMigrationPreferencesRepository = () => ({
  async get() {
    const { data } = await axios.get('/api/preferences/cleanuparr-migration', { timeout: 15000 })
    return data
  },
  async patch(payload) {
    const { data } = await axios.patch('/api/preferences/cleanuparr-migration', payload, { timeout: 15000 })
    return data
  },
})
