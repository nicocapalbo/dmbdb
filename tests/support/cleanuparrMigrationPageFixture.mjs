import assert from 'node:assert/strict'
import http from 'node:http'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const listen = async server => { server.listen(0, '127.0.0.1'); await once(server, 'listening'); return 'http://127.0.0.1:' + server.address().port }
const close = server => new Promise(resolve => { if (!server?.listening) return resolve(); server.close(resolve); server.closeAllConnections() })
const sourceKeys = ['InfiniDysk', 'Debrid']
// Only this fixture server issues subjects; browser code consumes opaque metadata.
const nativeSignInSubject = instance => createHash('sha256').update(JSON.stringify(['cleanuparr-native-signin-v1', instance])).digest('hex')
const sourceSubject = key => (key === 'InfiniDysk' ? 'a' : 'b').repeat(64)
const sources = sourceKeys.map(instance => ({ instance, process_name: 'NeutArr ' + instance, enabled: true,
  core_services: [instance === 'InfiniDysk' ? 'infinidysk' : 'decypharr'], arr_instance_name: instance, notice_subject: sourceSubject(instance) }))
const sourceProcess = row => ({ process_name: row.process_name, config_key: 'neutarr', version: '1.12.0',
  config: { enabled: true, process_name: row.process_name, port: row.instance === 'InfiniDysk' ? 9705 : 9706,
    core_service: row.core_services[0], arr_instance_name: row.instance } })

export async function createCleanuparrMigrationPageFixture() {
  const state = { calls: [], unexpected: [], records: { a: [], b: [] }, revisions: { a: 0, b: 0 }, time: Math.floor(Date.now() / 1000),
    jobs: Object.create(null), targets: Object.create(null), preparePosts: 0, pollReads: 0, autoComplete: true, failPreferences: false,
    sourceInstances: [...sourceKeys], optionsStatus: 200, optionsGate: null, statusGate: null, statusStatus: 200, targetBlocked: false,
    removedTargetRecoveryCapability: true, removedTargetRecoveryEligible: false, recoveryPreviousPreparedIds: null, recoveryFingerprint: 'c'.repeat(64), prepareResponseStatus: 200, prepareResponseGate: null, installationId: 'migration_fixture_installation',
    principalIds: { a: 'migration_principal_a', b: 'migration_principal_b' },
    nativeSignInPreferences: true, signinRecords: { a: [], b: [] }, signinRevisions: { a: 0, b: 0 },
    signinGetStatus: 200, signinPatchStatus: 200, signinGetGate: null, signinPatchGate: null, nativeCredentialsGate: null }
  let announcePrepareAdmission
  const prepareAdmitted = new Promise(resolve => { announcePrepareAdmission = resolve })
  const ownJob = id => typeof id === 'string' && Object.hasOwn(state.jobs, id) ? state.jobs[id] : null
  const recoveryIds = (source, target) => state.recoveryPreviousPreparedIds ?? Object.values(state.jobs).filter(job => job.source_instance === source && job.target_instance === target && ['prepare_failed', 'interrupted'].includes(job.status)).map(job => job.prepared_id)
  const actorOf = (request, url) => (url.searchParams.get('token') || String(request.headers.authorization || '')).includes('fixture-b') ? 'b' : 'a'
  const snapshot = (actor, records = state.records[actor]) => ({ schema_version: 1, installation_id: state.installationId, principal_scope: 'account', principal_id: state.principalIds[actor],
    server_time: state.time, revision: state.revisions[actor], records: structuredClone(records) })
  const backend = http.createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json')
    const send = (value, status = 200) => { response.statusCode = status; response.end(JSON.stringify(value)) }
    try {
      const url = new URL(request.url, 'http://fixture.invalid')
      const path = url.pathname.startsWith('/api/') ? url.pathname.slice(4) : url.pathname
      const actor = actorOf(request, url)
      const selectedSources = sources.filter(row => state.sourceInstances.includes(row.instance))
      let raw = ''; for await (const chunk of request) raw += chunk
      const body = raw ? JSON.parse(raw) : {}
      const call = { path, method: request.method }
      state.calls.push(call)
      if (path === '/auth/status') return send({ enabled: true, has_users: true, mode: 'local' })
      if (path === '/auth/verify') return send({ valid: true, username: 'fixture_operator_' + actor })
      if (path === '/auth/users') return send({ users: [] })
      if (path === '/health') return send({ status: 'healthy' })
      if (path === '/config/onboarding-status') return send({ needs_onboarding: false, completed: true, onboarding_completed: true })
      if (path === '/process/capabilities') return send({ api_version: '2.28.0', neutarr_cleanuparr_migration: true,
        neutarr_cleanuparr_migration_protocol: 1, cleanuparr_managed_service: true, cleanuparr_native_credentials: true,
        cleanuparr_transition_options: true, cleanuparr_transition_options_protocol: 2, cleanuparr_transition_auto_target: true,
        cleanuparr_transition_preferences: true, cleanuparr_transition_preferences_protocol: 1,
        ...(state.removedTargetRecoveryCapability ? { cleanuparr_transition_removed_target_recovery: true } : {}),
        ...(state.nativeSignInPreferences ? { cleanuparr_native_signin_preferences: true, cleanuparr_native_signin_preferences_protocol: 1 } : {}), notice_preferences: true, notice_preferences_protocol: 1 })
      if (path === '/preferences/cleanuparr-native-signin') {
        response.setHeader('Cache-Control', 'no-store, private')
        if (!state.nativeSignInPreferences) return send({}, 404)
        const snapshot = () => ({ schema_version: 1, installation_id: state.installationId, principal_scope: 'account', principal_id: state.principalIds[actor], server_time: state.time, revision: state.signinRevisions[actor], records: structuredClone(state.signinRecords[actor]) })
        call.actor = actor
        if (request.method === 'GET') {
          const body = snapshot(), gate = state.signinGetGate
          if (gate) await gate
          return send(state.signinGetStatus === 200 ? body : { detail: 'Sign-in card visibility is unavailable.' }, state.signinGetStatus)
        }
        if (request.method !== 'PATCH') return send({}, 405)
        if (state.signinPatchStatus !== 200) return send({ detail: 'Sign-in card visibility could not be saved.' }, state.signinPatchStatus)
        if (Object.keys(body).sort().join(',') !== 'expected_installation_id,expected_principal_id,updates' || body.expected_installation_id !== state.installationId || body.expected_principal_id !== state.principalIds[actor]) return send({ detail: 'Sign-in visibility account changed.' }, 409)
        if (!Array.isArray(body.updates) || !body.updates.length || body.updates.length > 16 || body.updates.some(update => Object.keys(update).sort().join(',') !== 'action,kind,subject' || update.kind !== 'cleanuparr_native_signin' || !/^[a-f0-9]{64}$/.test(update.subject || '') || !['dismiss', 'restore', 'forget'].includes(update.action))) { state.unexpected.push(path); return send({}, 422) }
        call.updates = structuredClone(body.updates)
        for (const update of body.updates) {
          state.signinRecords[actor] = state.signinRecords[actor].filter(record => record.subject !== update.subject)
          if (update.action !== 'forget') state.signinRecords[actor].push({ kind: update.kind, subject: update.subject, dismissed: update.action === 'dismiss', snoozed_until: 0, seen_at: 0, updated_at: state.time })
        }
        state.signinRevisions[actor]++
        const saved = snapshot(), gate = state.signinPatchGate
        if (gate) await gate
        return send(saved)
      }
      if (path === '/preferences/notices') {
        if (request.method !== 'GET') { state.unexpected.push(path); return send({}, 409) }
        return send(snapshot(actor, []))
      }
      if (path === '/preferences/cleanuparr-migration') {
        if (state.failPreferences) return send({ detail: 'Fixture preference service is unavailable.' }, 503)
        if (request.method === 'GET') return send(snapshot(actor))
        if (request.method !== 'PATCH') return send({}, 405)
        if (body.expected_installation_id !== state.installationId || body.expected_principal_id !== state.principalIds[actor]) return send({ detail: 'Preference account changed.' }, 409)
        call.actor = actor; call.updates = structuredClone(body.updates)
        for (const update of body.updates || []) {
          if (update.kind !== 'cleanuparr_migration' || !selectedSources.some(row => row.notice_subject === update.subject)) return send({ detail: 'Unknown source preference.' }, 422)
          const previous = state.records[actor].find(row => row.subject === update.subject)
          state.records[actor] = state.records[actor].filter(row => row.subject !== update.subject)
          if (update.action === 'forget') continue
          state.records[actor].push({ kind: update.kind, subject: update.subject, dismissed: update.action === 'dismiss',
            snoozed_until: update.action === 'snooze' ? state.time + update.duration_seconds : 0, seen_at: previous?.seen_at || 0, updated_at: state.time })
        }
        state.revisions[actor]++
        return send(snapshot(actor))
      }
      if (path === '/config/' && request.method === 'GET') return send({ dumb: { onboarding_completed: true, ui: { sidebar: {}, log_timestamp: {} } },
        neutarr: { instances: Object.fromEntries(selectedSources.map(row => [row.instance, sourceProcess(row).config])) }, cleanuparr: { instances: state.targets } })
      if (path === '/config/' && request.method === 'POST') {
        const sidebar = body.updates?.dumb?.ui?.sidebar
        if (!sidebar || Object.keys(body.updates || {}).join() !== 'dumb') { state.unexpected.push(path); return send({}, 409) }
        return send({})
      }
      if (path === '/config/schema' || path === '/config/process-config/schema') return send({ type: 'object', properties: {} })
      if (path === '/config/service-config') {
        if (body.updates) state.unexpected.push(path)
        return send({ config: {}, config_format: 'json' })
      }
      if (path === '/config/service-ui') return send({ enabled: true, services: [] })
      if (path === '/config/service-ui-map') return send({ neutarr_infinidysk: 'neutarr', neutarr_debrid: 'neutarr', cleanuparr_infinidysk: 'cleanuparr' })
      const processes = () => [{ process_name: 'DUMB API', config_key: 'dumb', version: '2.28.0', config: { enabled: true, onboarding_completed: true } },
        ...selectedSources.map(sourceProcess), ...Object.entries(state.targets).map(([instance, config]) => ({ process_name: config.process_name, config_key: 'cleanuparr', instance_name: instance, ...(state.nativeSignInPreferences ? { native_signin_notice_subject: nativeSignInSubject(instance) } : {}), config }))]
      if (path === '/process/processes') return send({ processes: processes() })
      if (path === '/process/') return send(processes().find(row => row.process_name === url.searchParams.get('process_name')) || {})
      if (path === '/process/service-status') return send({ process_name: url.searchParams.get('process_name'), status: 'running', healthy: true, health_status: 'healthy' })
      if (path === '/process/startup-status') return send({ phase: 'ready', terminal: true, expected_services: [], services: {} })
      if (path === '/process/core-services') return send({ core_services: [] })
      if (path === '/process/optional-services') return send({ optional_services: [] })
      if (path === '/process/cleanuparr-native-credentials') {
        const instance = url.searchParams.get('instance')
        call.instance = instance
        response.setHeader('Cache-Control', 'no-store, private'); response.setHeader('Pragma', 'no-cache')
        if (request.method !== 'GET') return send({}, 405)
        if (!Object.hasOwn(state.targets, instance)) return send({}, 404)
        const gate = state.nativeCredentialsGate
        if (gate) await gate
        return send({ instance, username: 'dumb-fixture', password: 'native-fixture-password' })
      }
      if (path === '/process/cleanuparr-transition/options') {
        const requested = url.searchParams.get('source_instance')
        const requestedProcess = url.searchParams.get('source_process_name')
        call.source_instance = requested; call.source_process_name = requestedProcess
        if (state.optionsGate) await state.optionsGate
        if (state.optionsStatus !== 200) return send({ detail: 'Fixture replacement choices could not be verified.' }, state.optionsStatus)
        const matches = requestedProcess ? selectedSources.filter(row => row.process_name === requestedProcess) : []
        if (requestedProcess && (matches.length !== 1 || requested && requested !== matches[0].instance)) return send({ detail: 'Exact service identity changed.' }, 409)
        const source = requested ? selectedSources.find(row => row.instance === requested) : matches[0] || (selectedSources.length === 1 ? selectedSources[0] : null)
        if (requested && !source) return send({ detail: 'The selected NeutArr source instance does not exist.' }, 409)
        return send({ protocol_version: 2, auto_create_target: true, sources: selectedSources, source_instance: source?.instance || null,
          target_status: !source ? { status: 'unselected', instance: null } : state.targetBlocked
            ? { status: 'blocked', instance: source.instance, reason_code: 'target_review_required', message: 'The proposed replacement needs review. Retained preparation and source state were preserved.',
              recovery: state.removedTargetRecoveryEligible ? { eligible: true, kind: 'removed_failed_target', previous_prepared_ids: recoveryIds(source.instance, source.instance) } : { eligible: false } }
            : { status: 'ready', instance: source.instance },
          suggested_target: !source || state.targetBlocked ? null : { instance: source.instance, process_name: 'Cleanuparr ' + source.instance, exists: Object.hasOwn(state.targets, source.instance), would_create: !Object.hasOwn(state.targets, source.instance),
            owned_preparation: Object.values(state.jobs).some(job => job.target_instance === source.instance), collision: Object.hasOwn(state.targets, source.instance) && !Object.values(state.jobs).some(job => job.target_instance === source.instance), core_services: source.core_services, arr_instance_name: source.arr_instance_name, target_mode: 'create' },
          existing_targets: Object.entries(state.targets).map(([instance, config]) => ({ instance, process_name: config.process_name })) })
      }
      if (path === '/process/cleanuparr-transition/status') {
        const id = url.searchParams.get('prepared_id')
        const source = url.searchParams.get('source_instance')
        call.prepared_id = id; call.source_instance = source
        if (state.statusGate) await state.statusGate
        if (state.statusStatus !== 200) return send({ detail: 'Fixture saved migration status is unavailable.' }, state.statusStatus)
        const job = id ? ownJob(id) : Object.values(state.jobs).findLast(row => row.source_instance === source)
        if (id && !job) return send({ detail: 'Unknown saved job.' }, 404)
        if (!job) return send({ protocol_version: 1, status: 'not_started', source_instance: source })
        if (job.status === 'preparing') {
          state.pollReads++
          if (state.autoComplete && state.pollReads >= 3) { job.status = 'prepared'; job.phase = 'prepared'; job.progress = { message: 'Replacement native API and selected connections verified.' } }
          else { job.phase = state.pollReads >= 2 ? 'native_api' : 'installer'; job.progress = { message: state.pollReads >= 2 ? 'Checking native API and connections.' : 'Installing the replacement runtime.' } }
        }
        return send(job)
      }
      if (path.startsWith('/process/cleanuparr-transition/')) {
        const operation = path.split('/').at(-1)
        if (request.method !== 'POST') return send({}, 405)
        call.operation = operation; call.payload = structuredClone(body)
        const source = selectedSources.find(row => row.instance === body.source_instance)
        if (operation === 'preview') {
          if (!source) return send({ detail: 'Unknown exact source.' }, 422)
          const target = body.target_instance || source.instance
          const recovery = body.recover_removed_target === true
          if (recovery && (!state.removedTargetRecoveryEligible || body.target_mode !== 'create' || target !== source.instance)) return send({ detail: 'Fresh replacement recovery is not eligible.' }, 409)
          if (state.targetBlocked && target === source.instance && !recovery) return send({ detail: 'The proposed replacement needs review.' }, 409)
          return send({ protocol_version: 1, status: 'preview', source_instance: source.instance, target_instance: target, source_fingerprint: 'source-' + source.instance, target_fingerprint: 'target-' + target,
            target_process_name: 'Cleanuparr ' + target, source_preserved: true, warnings: [], checks: [],
            ...(recovery ? { recovery: { kind: 'removed_failed_target', fingerprint: state.recoveryFingerprint, confirmation_required: true, previous_prepared_ids: recoveryIds(source.instance, target) } } : {}), target_creation: { would_create: !Object.hasOwn(state.targets, target), target_mode: body.target_mode },
            mappings: [{ source_app: 'sonarr', source_name: source.instance, target_app: 'sonarr', enabled: true, source_policy: { missing_count: 2, upgrade_count: 1, sleep_seconds: 900 }, proposed_policy: { active_download_limit: 10, min_cycle_days: 2, use_cutoff: true, monitored_only: true }, unmapped_settings: ['Independent search intervals require review'] }] })
        }
        if (operation === 'prepare') {
          if (!source || body.source_fingerprint !== 'source-' + source.instance || body.target_fingerprint !== 'target-' + body.target_instance) return send({ detail: 'Preview fingerprint changed.' }, 409)
          if (body.recover_removed_target === true && (!state.removedTargetRecoveryEligible || body.target_mode !== 'create' || body.target_instance !== source.instance || body.recovery_fingerprint !== state.recoveryFingerprint || body.confirm_removed_target_recreation !== true)) return send({ detail: 'Explicit fresh replacement review and matching recovery proof are required.' }, 409)
          if (state.targetBlocked && body.target_instance === source.instance && body.recover_removed_target !== true) return send({ detail: 'The proposed replacement needs review.' }, 409)
          const baseId = 'prepared-' + source.instance
          const previous = ownJob(baseId)
          const id = previous && (previous.target_instance !== body.target_instance || body.recover_removed_target === true) ? baseId + '-' + (state.preparePosts + 1) : baseId
          if (ownJob(id)?.status === 'preparing') return send(ownJob(id))
          state.preparePosts++
          const target = body.target_instance || source.instance
          state.targets[target] = { process_name: 'Cleanuparr ' + target, instance_name: 'stale embedded legacy name', enabled: true, core_service: source.core_services[0], arr_instance_name: source.arr_instance_name, port: 11011 }
          state.jobs[id] = { protocol_version: 1, prepared_id: id, status: 'preparing', phase: 'queued', source_instance: source.instance, target_instance: target, target_process_name: 'Cleanuparr ' + target,
            source_fingerprint: body.source_fingerprint, target_fingerprint: body.target_fingerprint, source_preserved: true, target_creation: { would_create: true }, progress: { message: 'Replacement preparation queued.' }, warnings: [], checks: [] }
          announcePrepareAdmission(state.jobs[id])
          if (state.prepareResponseGate) await state.prepareResponseGate
          if (state.prepareResponseStatus !== 200) return send({ detail: 'Fixture gateway lost the accepted preparation response.' }, state.prepareResponseStatus)
          return send(state.jobs[id])
        }
        const job = ownJob(body.prepared_id)
        if (!job) return send({ detail: 'Unknown saved job.' }, 404)
        if (job.status === 'preparing') return send({ detail: 'Preparation is still active.' }, 409)
        if (operation === 'cutover') { if (!body.confirm_policy_review) return send({}, 422); job.status = 'cutover_complete' }
        else if (operation === 'rollback') job.status = 'rolled_back'
        else return send({}, 404)
        return send(job)
      }
      if (request.method !== 'GET') { state.unexpected.push(path); return send({ detail: 'Unrelated fixture mutation refused.' }, 409) }
      return send(path.includes('/logs') ? { logs: [] } : {})
    } catch { return send({ detail: 'Invalid fixture request.' }, 500) }
  })
  backend.on('upgrade', (_request, socket) => socket.destroy())
  let child
  try {
    const backendOrigin = await listen(backend)
    const reservation = http.createServer(); const origin = await listen(reservation); await close(reservation)
    let output = ''
    child = spawn(process.execPath, ['.output/server/index.mjs'], { cwd: root,
      env: { PATH: process.env.PATH, NODE_ENV: 'production', NITRO_HOST: '127.0.0.1', NITRO_PORT: new URL(origin).port, DUMB_API_URL: backendOrigin, DMB_API_URL: backendOrigin, DUMB_TRAEFIK_URL: backendOrigin }, stdio: ['ignore', 'pipe', 'pipe'] })
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-4000) })
    let ready = false
    for (let attempt = 0; attempt < 120; attempt++) {
      if (child.exitCode !== null) throw new Error('Built frontend exited: ' + output)
      try { if ((await fetch(origin + '/api/health', { signal: AbortSignal.timeout(500) })).ok) { ready = true; break } } catch {}
      await delay(100)
    }
    assert.equal(ready, true, 'Built frontend must start: ' + output)
    return { state, origin, prepareAdmitted, subject: sourceSubject, nativeSignInSubject, snapshot,
      close: async () => {
        if (child?.exitCode === null && child.signalCode === null) { const ended = once(child, 'exit'); child.kill('SIGTERM'); const timer = setTimeout(() => child.kill('SIGKILL'), 4000); try { await ended } finally { clearTimeout(timer) } }
        await close(backend)
      } }
  } catch (error) {
    if (child?.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await once(child, 'exit') }
    await close(backend); throw error
  }
}
