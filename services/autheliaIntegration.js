import axios from 'axios'
import { createSingleFlightRequest } from '../helper/singleFlightRequest.js'

export const createAutheliaIntegrationRepository = (client = axios) => {
  const createRead = (path) => {
    const request = createSingleFlightRequest(async () => (
      await client.get(path)
    ).data)
    let freshPending = null

    return ({ fresh = false } = {}) => {
      if (!fresh) return request()
      if (freshPending) return freshPending

      request.clear()
      const pending = request()
      freshPending = pending
      pending.then(
        () => {
          if (freshPending === pending) freshPending = null
        },
        () => {
          if (freshPending === pending) freshPending = null
        },
      )
      return pending
    }
  }

  const getStatus = createRead('/api/integrations/authelia/status')
  const getTpaDomains = createRead('/api/integrations/authelia/tpa-domains')

  return { getStatus, getTpaDomains }
}

export const autheliaIntegrationRepository = createAutheliaIntegrationRepository()
