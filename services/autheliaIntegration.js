import axios from 'axios'
import { createSingleFlightRequest } from '../helper/singleFlightRequest.js'

export const createAutheliaIntegrationRepository = (client = axios) => {
  const createRead = (path) => {
    const request = createSingleFlightRequest(async () => (
      await client.get(path)
    ).data)
    let freshPending = null
    let freshPendingBypassesOlderReads = false
    let freshPendingBypassKey = null

    return ({ fresh = false, bypassPending = false, bypassKey = null } = {}) => {
      if (!fresh) return request()
      if (
        freshPending
        && (
          !bypassPending
          || (
            freshPendingBypassesOlderReads
            && freshPendingBypassKey === bypassKey
          )
        )
      ) {
        return freshPending
      }

      request.clear()
      const pending = request()
      freshPending = pending
      freshPendingBypassesOlderReads = bypassPending
      freshPendingBypassKey = bypassPending ? bypassKey : null
      pending.then(
        () => {
          if (freshPending === pending) {
            freshPending = null
            freshPendingBypassesOlderReads = false
            freshPendingBypassKey = null
          }
        },
        () => {
          if (freshPending === pending) {
            freshPending = null
            freshPendingBypassesOlderReads = false
            freshPendingBypassKey = null
          }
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
