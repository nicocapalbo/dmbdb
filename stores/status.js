import { openFeed } from '~/helper/sharedFeed.js'
import { createInfiniDyskV2ServiceObserver } from '~/helper/infinidyskV2Services.js'
import { processRepository } from '~/services/process.js'
import { defineStore } from 'pinia'
import { useProcessesStore } from '~/stores/processes.js'
import { extractRestartInfo } from '~/helper/restartInfo.js'
import { createStatusIndex, setStatusEntry } from '~/helper/statusIndex.js'
import { installationServiceStatus, installationServicesHeld, installationControlService, installationScopedServices, installationServiceAffected } from '~/helper/installationServiceStatus.js'
import { refreshTokenForWebSocket } from '@/services/auth'

import { queueInitialStatus } from '~/helper/initialStatus.js'

let monitor
let epoch = 0
const pendingReads = new Set()
const migrationObservers = new WeakMap()
let socket = null
let reconnectTimer = null
let reconnectAttempts = 0
let shouldReconnect = true
let isConnecting = false
let authFailurePause = false
let lastOptions = { interval: 2, health: true }

const buildUrl = ({ interval = 2, health = true } = {}) => {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
  const params = new URLSearchParams()
  params.set('interval', String(interval))
  if (health) params.set('health', 'true')

  // Include access token when auth is enabled.
  const token = localStorage.getItem('dumb_access_token') || sessionStorage.getItem('dumb_access_token')
  if (token) {
    params.set('token', token)
  }

  const url = `${protocol}://${window.location.host}/ws/status?${params.toString()}`
  return url
}

const scheduleReconnect = (connectFn) => {
  reconnectAttempts += 1
  const delay = Math.min(1000 * (2 ** Math.min(reconnectAttempts - 1, 5)), 30000)
  if (reconnectTimer) clearTimeout(reconnectTimer)
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    connectFn()
  }, delay)
}

const isAuthCloseEvent = (event) => {
  if (!event) return false
  if (event.code === 1008) return true
  const reason = `${event.reason || ''}`.toLowerCase()
  return reason.includes('auth') || reason.includes('token') || reason.includes('expired')
}

const normalizeName = (value) => String(value || '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '')

const matchesName = (candidate, target) => {
  const a = normalizeName(candidate)
  const b = normalizeName(target)
  if (!a || !b) return false
  return a === b || a.includes(b) || b.includes(a)
}

export const useStatusStore = defineStore('status', {
  state: () => ({
    statusByName: createStatusIndex(),
    status: 'disconnected',
    error: null,
    now: 0,
    lastSnapshot: 0,
    appearanceTheme: null,
    lastPoll: 0,
    installationJob: null,
    installationPaused: false,
  }),
  actions: {
    async refreshService(name, options = {}) {
      const previous = this.statusByName.get(name)
      const generation = epoch
      const held = () => this.installationPaused || (installationServicesHeld(this.installationJob)
        && installationServiceAffected(this.installationJob, { process_name: name }))
      if (held() || authFailurePause) return this.statusForService({ process_name: name })
      const data = await processRepository().fetchProcessStatusDetails(name, { includeHealth: true, timeout: 10000, ...options })
      if (generation === epoch && !held() && previous === this.statusByName.get(name)) {
        this.lastPoll = this.now = Date.now()
        setStatusEntry(this.statusByName, name, { ...data, observed: this.now })
      }
      return this.statusForService({ process_name: name })
    },
    checkFreshness() {
      this.now = Date.now()
      if (!shouldReconnect || authFailurePause || this.installationPaused || document.hidden) return
      for (const service of useProcessesStore().enabledProcesses || []) {
        const name = service.process_name
        const due = () => Date.now() - (this.statusByName.get(name)?.observed || 0) >= 10000
        if (!name || !due() || pendingReads.has(name)) continue
        pendingReads.add(name)
        const generation = epoch
        queueInitialStatus(async () => {
          try {
            if (generation === epoch && due() && !document.hidden) await this.refreshService(name)
          } catch {
            // Keep the last observation until it expires; never infer a stop.
          } finally {
            pendingReads.delete(name)
          }
        })
      }
    },
    observeMigrationServices(job, options = {}) {
      let observer = migrationObservers.get(this)
      if (!observer) {
        const service = processRepository()
        observer = createInfiniDyskV2ServiceObserver({
          getSnapshot: name => this.statusByName.get(name) || {},
          setSnapshot: (name, value) => setStatusEntry(this.statusByName, name, value),
          fetchStatus: name => service.fetchProcessStatusDetails(name, { timeout: 10000 }),
        })
        migrationObservers.set(this, observer)
      }
      return observer.observe(job, options)
    },
    resetMigrationServices() { migrationObservers.get(this)?.reset() },
    statusForService(service) {
      const name = service?.process_name || service?.name
      const entry = this.statusByName.get(name) || {}
      const stale = entry.observed && this.now - entry.observed > 20000
      return installationServiceStatus(this.installationJob, stale
        ? { status: 'unknown', stale: true, healthy: null, health_status: null, health_reason: null, health_details: null, restart: null }
        : entry, service)
    },
    setInstallationActivity(job, { resume = true } = {}) {
      const previous = this.installationJob
      const held = installationServicesHeld(job) && !installationScopedServices(job)
      const invalidateStatuses = scopeJob => {
        const processes = useProcessesStore().processesList || []
        const controls = new Set(processes.filter(installationControlService).map(service => service.process_name))
        for (const [name, snapshot] of this.statusByName.entries()) {
          if (controls.has(name) || installationControlService({ process_name: name }) || (scopeJob && !installationServiceAffected(scopeJob, { process_name: name }))) continue
          setStatusEntry(this.statusByName, name, { ...snapshot, status: 'unknown', healthy: null, health_status: null, health_reason: null, health_details: null, restart: null })
        }
      }
      this.installationJob = job
      if (installationScopedServices(previous) && installationServicesHeld(previous)
        && (!installationServicesHeld(job) || job?.job_id !== previous.job_id || !installationScopedServices(job))) invalidateStatuses(previous)
      if (held && !this.installationPaused) {
        this.installationPaused = true
        this.disconnect()
      } else if (!held && this.installationPaused) {
        // The pre-backup snapshot is never evidence that applications resumed.
        invalidateStatuses()
        if (resume) {
          this.installationPaused = false
          this.resume()
        }
      }
    },
    connect(options = {}) {
      if (!process.client || this.installationPaused) return
      if (!shouldReconnect) return
      if (authFailurePause) return
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        return
      }
      if (isConnecting) return

      if (!monitor) {
        monitor = setInterval(() => this.checkFreshness(), 5000)
        document.addEventListener('visibilitychange', this.syncVisibility)
      }
      lastOptions = { ...lastOptions, ...options }
      if (document.visibilityState === 'hidden') return
      isConnecting = true
      this.status = 'connecting'
      this.error = null
      authFailurePause = false

      const ws = openFeed(buildUrl(lastOptions))
      socket = ws

      ws.addEventListener('open', () => {
        if (socket !== ws) {
          ws.close()
          return
        }
        isConnecting = false
        reconnectAttempts = 0
        this.status = 'connected'
      })

      ws.addEventListener('message', (event) => {
        if (socket !== ws) return
        try {
          const payload = JSON.parse(event.data)
          this.applyPayload(payload)
        } catch (error) {
          this.error = 'Unable to parse status payload.'
        }
      })

      ws.addEventListener('error', () => {
        if (socket !== ws) return
        this.error = 'WebSocket error. Reconnecting...'
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close()
        }
      })

      ws.addEventListener('close', async (event) => {
        if (socket !== ws) return
        isConnecting = false
        socket = null
        this.status = 'disconnected'
        if (shouldReconnect) {
          if (isAuthCloseEvent(event)) {
            const refreshed = await refreshTokenForWebSocket()
            if (refreshed) {
              reconnectAttempts = 0
              this.connect(lastOptions)
              return
            }
            authFailurePause = true
            shouldReconnect = false
            this.error = 'Status websocket authentication failed. Sign in again.'
            return
          }
          scheduleReconnect(() => this.connect(lastOptions))
        }
      })
    },
    syncVisibility() {
      if (document.visibilityState !== 'hidden') {
        // Give the shared stream a chance before the next fallback sweep.
        this.now = Date.now()
        this.connect(lastOptions)
        return
      }
      epoch++
      clearTimeout(reconnectTimer)
      reconnectTimer = null
      const previous = socket
      socket = null
      previous?.close()
      isConnecting = false
      this.status = 'disconnected'
    },
    disconnect() {
      epoch++
      if (monitor) {
        clearInterval(monitor)
        monitor = null
        document.removeEventListener('visibilitychange', this.syncVisibility)
      }
      this.lastSnapshot = this.lastPoll = 0
      if (!this.installationPaused) this.statusByName.clear()
      shouldReconnect = false
      authFailurePause = false
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      if (socket) {
        socket.close()
        socket = null
      }
      isConnecting = false
      reconnectAttempts = 0
      this.status = 'disconnected'
    },
    resume(options = {}) {
      shouldReconnect = true
      authFailurePause = false
      reconnectAttempts = 0
      this.connect(options && Object.keys(options).length ? options : lastOptions)
    },
    applyPayload(payload) {
      if (!payload || payload.type !== 'status') return

      if (!Array.isArray(payload.processes) && !Array.isArray(payload.running)) return
      if (typeof payload.appearance_theme === 'string') this.appearanceTheme = payload.appearance_theme
      this.lastSnapshot = this.now = Date.now()
      if (Array.isArray(payload.processes)) {
        payload.processes.forEach((process) => {
          const name = process?.process_name
          if (!name) return
          const restart = extractRestartInfo(process)
          setStatusEntry(this.statusByName, name, {
            observed: this.now,
            status: process.status ?? 'unknown',
            healthy: typeof process.healthy === 'boolean' ? process.healthy : null,
            health_status: typeof process.health_status === 'string' ? process.health_status : null,
            health_reason: typeof process.health_reason === 'string' ? process.health_reason : null,
            health_details: process.health_details && typeof process.health_details === 'object'
              ? process.health_details
              : null,
            restart,
          })
        })
        return
      }

      if (Array.isArray(payload.running)) {
        const processesStore = useProcessesStore()
        const processes = processesStore.processesList || []
        const running = payload.running.filter(Boolean)

        if (processes.length) {
          processes.forEach((process) => {
            const processName = process?.process_name
            if (!processName) return
            const candidates = [
              process.process_name,
              process.name,
              process.display_name,
              process.config_key,
            ].filter(Boolean)
            const isRunning = running.some((name) =>
              candidates.some((candidate) => matchesName(candidate, name))
            )
            const currentStatus = this.statusByName.get(processName)
            setStatusEntry(this.statusByName, processName, {
              ...(currentStatus || {}),
              observed: this.now,
              status: isRunning ? 'running' : 'stopped',
              healthy: null,
              health_status: null,
              health_reason: null,
              health_details: null,
              restart: currentStatus?.restart ?? null,
            })
          })
          return
        }

        const runningSet = new Set(running)
        running.forEach((name) => {
          const currentStatus = this.statusByName.get(name)
          setStatusEntry(this.statusByName, name, {
            ...(currentStatus || {}),
            observed: this.now,
            status: 'running',
            healthy: null,
            health_status: null,
            health_reason: null,
            health_details: null,
            restart: currentStatus?.restart ?? null,
          })
        })
        Array.from(this.statusByName.entries()).forEach(([name, currentStatus]) => {
          setStatusEntry(this.statusByName, name, {
            ...currentStatus,
            observed: this.now,
            status: runningSet.has(name) ? 'running' : 'stopped',
            healthy: null,
            health_status: null,
            health_reason: null,
            health_details: null,
            restart: currentStatus?.restart ?? null,
          })
        })
      }
    },
  },
})
