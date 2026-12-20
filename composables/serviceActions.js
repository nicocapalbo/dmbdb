import useService from "~/services/useService.js"
import {SERVICE_ACTIONS} from "~/constants/enums.js";

export async function performServiceAction(processName, action, successCallback, options = {}) {
  const { processService } = useService()

  try {
    let processResponse
    if (action === SERVICE_ACTIONS.START) processResponse =  await processService.startProcess(processName)
    if (action === SERVICE_ACTIONS.STOP) processResponse = await processService.stopProcess(processName, options.protectionOverride)
    if (action === SERVICE_ACTIONS.RESTART) processResponse = await processService.restartProcess(processName, options.protectionOverride)
    successCallback?.(processResponse)
    return processResponse
  } catch (error) {
    const status = error?.response?.status
    const messages = {
      400: 'Request rejected. Check service settings and dependencies.',
      401: 'Your session expired. Sign in again.',
      403: 'You do not have permission to control this service.',
      404: 'Service not found. Refresh the service list.',
      409: 'Action blocked or stop incomplete. Check active operations and service logs before retrying.',
      422: 'Invalid service settings. Review the configuration.',
      503: 'The controller is unavailable. Check its status before retrying.',
    }
    if (error?.code === 'ACTION_BUSY') throw error
    throw new Error(messages[status] || (status ? 'Action failed. Check the service logs.' : 'No confirmation from the API. Check service status before retrying.'))
  }
}
