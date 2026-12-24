import axios from 'axios'
import { createSingleFlightRequest } from '../helper/singleFlightRequest.js'

export const createCapabilitiesRepository = (client = axios) => ({
  getCapabilities: createSingleFlightRequest(async (timeout) => (
    await client.get('/api/process/capabilities', { timeout })
  ).data),
})

export const capabilitiesRepository = createCapabilitiesRepository()
