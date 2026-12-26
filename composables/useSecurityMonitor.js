import { onMounted, onUnmounted, ref, shallowRef } from 'vue'
import axios from 'axios'
import useService from '~/services/useService.js'
import { securitySupported } from '~/helper/securityMonitoring.js'

const endpoint = '/api/dumb-security/'
const timeout = 15000

// Page-owned, in-memory only. A hidden tab doesn't poll or start collectors;
// coming back requests a fresh snapshot, never a replay of queued responses.
export function useSecurityMonitor() {
  const { processService } = useService()
  const overview = shallowRef(null)
  const history = shallowRef(null)
  const scan = shallowRef(null)
  const error = ref('')
  const message = ref('')
  const busy = ref(false)
  const refreshing = ref(false)
  const reading = ref(false)
  const lastSync = ref(0)
  let timer, snapshotRequest, historyRequest, mutation, disposed = false

  function forget() {
    clearTimeout(timer)
    mutation?.abort()
    snapshotRequest?.abort()
    historyRequest?.abort()
    overview.value = history.value = scan.value = null
    lastSync.value = 0
    message.value = ''
  }

  function report(exception, fallback) {
    if (disposed || axios.isCancel(exception)) return
    if ([401, 403].includes(exception.response?.status)) {
      forget()
      error.value = 'Security requires a signed-in DUMB account. Check authentication and retry.'
    } else {
      error.value = fallback
    }
  }

  async function refresh({ initialized = false } = {}) {
    if (refreshing.value || busy.value || disposed || document.hidden) return
    clearTimeout(timer)
    snapshotRequest = new AbortController()
    const options = { timeout, signal: snapshotRequest.signal }
    const firstLoad = !overview.value
    refreshing.value = true
    try {
      if (!overview.value) {
        const caps = await processService.getCapabilities({ timeout })
        if (options.signal.aborted) return
        if (!securitySupported(caps)) {
          error.value = 'This backend does not advertise Security v1. Check the DUMB version and retry.'
          return
        }
        const { data } = await axios.get(endpoint + 'status', options)
        if (data?.version !== 1 || data.available !== true) {
          error.value = data?.reason === 'Security storage unavailable or recovery active.'
            ? 'Security storage is unavailable or recovery is active. Retry when the controller is ready.'
            : 'Security is unavailable. Enable DUMB authentication and sign in to manage monitoring.'
          return
        }
      }
      const { data } = await axios.get(endpoint + 'overview', options)
      if (options.signal.aborted) return
      if (!data?.settings || !data.health || !data.inventory || !data.presets || !data.coverage || !data.counts) {
        throw new Error('Invalid overview')
      }
      if (typeof data.installation_id !== 'string' || !data.revision || typeof data.revision !== 'string') {
        forget()
        error.value = 'Security requires a backend with installation and policy revision checks.'
        return
      }
      if (overview.value && overview.value.installation_id !== data.installation_id && !initialized) {
        forget()
        error.value = 'The DUMB installation changed. Reload monitoring data before acting.'
        return
      }
      overview.value = data
      lastSync.value = Date.now() / 1000
      if (data.settings.profile === 'disabled' || data.settings.network_sec) scan.value = null
      if (firstLoad || error.value.startsWith('Live data')) error.value = ''
    } catch (exception) {
      report(exception, overview.value ? 'Live data is stale. Retrying automatically.' : 'Could not load Security. Retry when the backend is available.')
    } finally {
      refreshing.value = false
      if (overview.value && !disposed && !document.hidden) timer = setTimeout(refresh, 8000)
    }
  }

  async function loadHistory(query) {
    if (!overview.value || disposed) return
    historyRequest?.abort()
    historyRequest = new AbortController()
    const { signal } = historyRequest
    history.value = null
    reading.value = true
    error.value = ''
    try {
      const { data } = await axios.post(endpoint + 'history', query, { timeout, signal })
      if (!Array.isArray(data?.items) || !Number.isInteger(data.total)) throw new Error('Invalid history')
      if (!signal.aborted) history.value = data
    } catch (exception) {
      report(exception, 'Could not read history. Check the filters and try again.')
    } finally {
      if (historyRequest.signal === signal) reading.value = false
    }
  }

  async function submit(payload, revision) {
    const save = revision !== undefined
    if (!overview.value || disposed || busy.value) return false
    const installation = overview.value.installation_id
    const request = save ? { settings: payload, expected_revision: revision } : payload
    let initialized = false
    busy.value = true
    message.value = error.value = ''
    clearTimeout(timer)
    snapshotRequest?.abort()
    mutation = new AbortController()
    try {
      const { data } = await axios({
        method: save ? 'put' : 'post', data: { ...request, expected_installation_id: installation }, timeout, signal: mutation.signal,
        url: endpoint + (save ? 'settings' : 'action'),
      })
      if (disposed || mutation.signal.aborted) return false
      if (!save && !data?.ok) throw new Error('Action not confirmed')
      if (save) {
        if (data?.profile !== payload.profile) throw new Error('Policy not confirmed')
        initialized = installation === ''
      }
      if (payload.action === 'scan_network') {
        scan.value = { rows: data.network || [], coverage: data.coverage?.network, time: Date.now() / 1000 }
      } else if (save || payload.action === 'purge') {
        historyRequest?.abort()
        scan.value = history.value = null
      }
      message.value = save ? 'Settings saved.' : 'Action completed.'
      return true
    } catch (exception) {
      if (exception.response?.status === 409) {
        forget()
        error.value = 'Installation or policy changed. Reload and review the latest data before retrying.'
        return false
      }
      report(exception, ({
        404: 'That record is no longer available. Refresh before retrying.',
        422: 'Check the selected values and limits before retrying.',
        429: 'Monitoring is busy or paused. Try again shortly.',
      })[exception.response?.status] || 'The change could not be confirmed. Check the current state before retrying.')
      return false
    } finally {
      busy.value = false
      if (overview.value) await refresh({ initialized })
    }
  }

  function sessionChanged(event) {
    if (event.key !== null && event.key !== 'dumb_access_token') return
    forget()
    error.value = 'The dashboard session changed. Retry to reload monitoring data.'
  }

  function visibility() {
    if (document.hidden) clearTimeout(timer)
    else void refresh()
  }
  onMounted(() => {
    void refresh()
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('storage', sessionChanged)
    window.addEventListener('pagehide', forget)
    window.addEventListener('pageshow', visibility)
  })
  onUnmounted(() => {
    disposed = true
    clearTimeout(timer)
    forget()
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('storage', sessionChanged)
    window.removeEventListener('pagehide', forget)
    window.removeEventListener('pageshow', visibility)
  })
  return { overview, history, scan, error, message, busy, refreshing, reading, lastSync, refresh, loadHistory, submit }
}
