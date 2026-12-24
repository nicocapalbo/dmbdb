import axios from 'axios'
import { createSingleFlightRequest } from '../helper/singleFlightRequest.js'

export const createCapabilitiesRepository = (client = axios) => ({
  getCapabilities: createSingleFlightRequest(async (timeout) => {
    const response = timeout === undefined
      ? await client.get('/api/process/capabilities')
      : await client.get('/api/process/capabilities', { timeout })
    return response.data
  }),
})

export const capabilitiesRepository = createCapabilitiesRepository()
