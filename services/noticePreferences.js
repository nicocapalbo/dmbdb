import axios from 'axios'

export const noticePreferencesRepository = () => ({
  async get() {
    const { data } = await axios.get('/api/preferences/notices', { timeout: 15000 })
    return data
  },
  async patch(payload) {
    const { data } = await axios.patch('/api/preferences/notices', payload, { timeout: 15000 })
    return data
  },
})
