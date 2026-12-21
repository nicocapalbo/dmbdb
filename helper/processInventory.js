export const loadProcessInventory = async ({ state, fetchProcesses }) => {
  const previousRequestId = Number.isSafeInteger(state.processesLoadRequestId)
    ? state.processesLoadRequestId
    : 0
  const requestId = previousRequestId + 1
  state.processesLoadRequestId = requestId
  state.processesLoading = true
  state.processesLoadError = false

  try {
    const processes = await fetchProcesses()
    if (!Array.isArray(processes)) {
      throw new Error('The service inventory response was invalid.')
    }
    if (state.processesLoadRequestId !== requestId) return state.processesList

    state.processesList = processes
    state.processesLoaded = true
    return processes
  } catch (error) {
    if (state.processesLoadRequestId === requestId) {
      state.processesLoadError = true
    }
    throw error
  } finally {
    if (state.processesLoadRequestId === requestId) {
      state.processesLoading = false
    }
  }
}
