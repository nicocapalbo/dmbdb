import axios from 'axios'
export const startupHistoryPreferencesRepository = () => ({
  async get() { const { data } = await axios.get('/api/preferences/startup-history', { timeout: 15000 }); return data },
  async patch(payload) { const { data } = await axios.patch('/api/preferences/startup-history', payload, { timeout: 15000 }); return data },
})
