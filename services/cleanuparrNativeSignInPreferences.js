import axios from 'axios'

export const cleanuparrNativeSignInPreferencesRepository = (client = axios) => ({
  async get() {
    const { data } = await client.get('/api/preferences/cleanuparr-native-signin', { timeout: 15000 })
    return data
  },
  async patch(payload) {
    const { data } = await client.patch('/api/preferences/cleanuparr-native-signin', payload, { timeout: 15000 })
    return data
  },
})
