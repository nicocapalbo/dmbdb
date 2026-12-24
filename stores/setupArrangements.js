import { defineStore } from 'pinia'
import useService from '~/services/useService.js'
import { SETUP_RUN_STORAGE_KEY, setupErrorText, setupIsRunning, setupRunNotFound, setupInstallationHoldError } from '~/helper/setupArrangements.js'
const storage = () => {
  try { return typeof window === 'undefined' ? null : window.localStorage } catch { return null }
}
const remember = runId => {
  try { if (runId) storage()?.setItem(SETUP_RUN_STORAGE_KEY, runId); else storage()?.removeItem(SETUP_RUN_STORAGE_KEY) } catch { /* Backend state remains authoritative when browser storage is unavailable. */ }
}
const discoveries = new WeakMap()
const historicalRechecks = new WeakMap()
export const useSetupArrangementsStore = defineStore('setupArrangements', {
  state: () => ({
    supported: null, capabilities: null, plan: null, run: null, error: '', loading: false,
    lookupState: 'unknown', refreshFailures: 0, runRevision: 0, installationHold: '',
    actionBusy: '', planSignature: '', requestSequence: 0, idempotencyKey: '',
    autoRecheckResults: {},
  }),
  getters: { running: state => setupIsRunning(state.run) },
  actions: {
    async discover({ force = false } = {}) {
      if (!force && this.supported !== null) return this.supported
      if (discoveries.has(this)) return discoveries.get(this)
      const request = Promise.resolve().then(async () => {
        try {
          const capabilities = await useService().processService.getCapabilities()
          this.capabilities = capabilities
          this.supported = capabilities?.setup_arrangements === true
          return this.supported
        } catch (error) {
          this.lookupState = 'unavailable'
          this.refreshFailures += 1
          this.error = setupErrorText(error, 'Could not check setup support. Retry to check this backend.', '/api/process/capabilities')
          return null
        } finally { discoveries.delete(this) }
      })
      discoveries.set(this, request)
      return request
    },
    suspendForInstallation(reason = 'installation') {
      if (this.installationHold !== reason || this.lookupState !== 'suspended') this.runRevision += 1
      this.installationHold = reason
      this.lookupState = 'suspended'
      this.error = ''
      this.refreshFailures = 0
    },
    rememberRun(run) {
      this.installationHold = ''
      this.run = run
      this.runRevision += 1
      this.lookupState = run ? 'ready' : 'empty'
      this.refreshFailures = 0
      if (typeof run?.run_id === 'string') remember(run.run_id)
    },
    async preview(payload, { keepPrevious = false } = {}) {
      const sequence = ++this.requestSequence
      this.loading = true; this.error = ''; if (!keepPrevious) this.plan = null; this.planSignature = ''
      try {
        const plan = await useService().processService.planSetup(payload)
        if (sequence !== this.requestSequence) return null
        this.plan = plan
        this.planSignature = JSON.stringify(payload)
        this.idempotencyKey = globalThis.crypto?.randomUUID?.() || 'setup-' + Date.now() + '-' + Math.random().toString(36).slice(2)
        return plan
      } catch (error) {
        if (sequence === this.requestSequence) this.error = setupErrorText(error, 'Could not prepare the setup plan. Review your choices and retry.', '/api/process/setup/plan')
        return null
      } finally { if (sequence === this.requestSequence) this.loading = false }
    },
    async start(payload) {
      if (this.actionBusy) return this.run
      if (!this.plan || this.planSignature !== JSON.stringify(payload)) throw new Error('The setup choices changed. Review the refreshed plan before starting.')
      this.actionBusy = 'start'; this.error = ''
      try {
        const run = await useService().processService.startSetupRun({ plan_id: this.plan.plan_id, idempotency_key: this.idempotencyKey })
        this.rememberRun(run)
        return run
      } catch (error) {
        this.error = setupErrorText(error, 'Could not start setup. Review the request and retry.', '/api/process/setup/runs')
        throw error
      } finally { this.actionBusy = '' }
    },
    async refresh({ latest = false } = {}) {
      if (this.loading) return null
      this.loading = true; this.error = ''
      if (!this.run) this.lookupState = 'loading'
      let endpoint = '/api/process/capabilities'
      const revision = this.runRevision
      try {
        const support = await this.discover()
        if (support !== true) {
          if (support === false) this.lookupState = 'unsupported'
          return null
        }
        let saved = ''
        try { saved = storage()?.getItem(SETUP_RUN_STORAGE_KEY) || '' } catch { /* Fall back to the backend latest run. */ }
        const runId = this.run?.run_id || (/^[a-zA-Z0-9_-]{1,128}$/.test(saved || '') ? saved : '')
        const api = useService().processService
        let run
        endpoint = '/api/process/setup/runs/latest'
        if (latest || !runId) run = await api.getLatestSetupRun()
        else {
          endpoint = '/api/process/setup/runs/{run_id}'
          try { run = await api.getSetupRun(runId) }
          catch (error) {
            if (!setupRunNotFound(error)) throw error
            endpoint = '/api/process/setup/runs/latest'
            run = await api.getLatestSetupRun()
          }
        }
        if (!run || typeof run.run_id !== 'string') throw { response: { status: 502 } }
        if (revision !== this.runRevision) return this.run
        this.rememberRun(run)
        return run
      } catch (error) {
        if (revision !== this.runRevision) return this.run
        if (setupInstallationHoldError(error)) {
          this.suspendForInstallation()
        } else if (endpoint.endsWith('/latest') && setupRunNotFound(error, true)) {
          this.rememberRun(null); remember(''); this.error = ''
        } else {
          this.installationHold = ''
          this.lookupState = 'unavailable'
          this.refreshFailures += 1
          this.error = setupErrorText(error, 'Could not refresh setup results. Your saved setup has not been discarded.', endpoint)
        }
        return null
      } finally { this.loading = false }
    },
    async operate(operation, actionId = '', values = {}) {
      if (this.installationHold || this.actionBusy || !this.run?.run_id) return null
      const runId = this.run.run_id
      const runLevelRecheck = operation === 'recheck' && !actionId
      if (runLevelRecheck) this.autoRecheckResults = { ...this.autoRecheckResults, [runId]: 'checking' }
      this.actionBusy = actionId || operation; this.error = ''
      try {
        const api = useService().processService
        const run = actionId ? await api.applySetupAction(runId, actionId, { operation, values })
          : operation === 'retry' ? await api.retrySetupRun(runId) : await api.recheckSetupRun(runId)
        if (runLevelRecheck && run?.run_id !== runId) throw { response: { status: 502 } }
        this.rememberRun(run)
        if (runLevelRecheck) this.autoRecheckResults = { ...this.autoRecheckResults, [runId]: 'complete' }
        return run
      } catch (error) {
        if (runLevelRecheck) this.autoRecheckResults = { ...this.autoRecheckResults, [runId]: 'failed' }
        this.error = setupErrorText(error, 'Setup request failed. Try again.', '/api/process/setup/runs/{run_id}' + (actionId ? '/actions/{action_id}' : '/' + operation))
        return null
      } finally { this.actionBusy = '' }
    },
    async recheckHistoricalOnce(runId) {
      if (!runId || this.run?.run_id !== runId || this.running || this.installationHold || this.actionBusy) return null
      const pendingByRun = historicalRechecks.get(this)
      if (pendingByRun?.has(runId)) return pendingByRun.get(runId)
      const previous = this.autoRecheckResults[runId]
      if (previous) return previous === 'complete' ? this.run : null
      const requests = pendingByRun || new Map()
      this.autoRecheckResults = { ...this.autoRecheckResults, [runId]: 'checking' }
      const pending = this.operate('recheck').then(run => {
        this.autoRecheckResults = { ...this.autoRecheckResults, [runId]: run ? 'complete' : 'failed' }
        return run
      }).finally(() => requests.delete(runId))
      requests.set(runId, pending)
      historicalRechecks.set(this, requests)
      return pending
    },
    async retryHistoricalRecheck(runId) {
      if (this.run?.run_id !== runId || this.running || this.installationHold || this.actionBusy
        || this.autoRecheckResults[runId] !== 'failed') return null
      const previousRequest = historicalRechecks.get(this)?.get(runId)
      if (previousRequest) await previousRequest
      if (this.run?.run_id !== runId || this.running || this.installationHold || this.actionBusy
        || this.autoRecheckResults[runId] !== 'failed') return null
      return this.operate('recheck')
    },
  },
})
