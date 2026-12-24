import axios from 'axios'
import { createSingleFlightRequest } from '../helper/singleFlightRequest.js'

export const createAutheliaIntegrationRepository = (client = axios) => {
  const getStatus = createSingleFlightRequest(async () => (
    await client.get('/api/integrations/authelia/status')
  ).data)
  const getTpaDomains = createSingleFlightRequest(async () => (
    await client.get('/api/integrations/authelia/tpa-domains')
  ).data)

  return { getStatus, getTpaDomains }
}

export const autheliaIntegrationRepository = createAutheliaIntegrationRepository()
