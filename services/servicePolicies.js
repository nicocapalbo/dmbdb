import axios from 'axios'

export const servicePoliciesRepository = () => ({
  async getPolicies(options = {}) {
    const { data } = await axios.get('/api/config/service-policies', options)
    return data
  },
  async updatePolicies(payload, options = {}) {
    const { data } = await axios.patch('/api/config/service-policies', payload, options)
    return data
  },
})
