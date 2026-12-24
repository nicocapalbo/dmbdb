import assert from 'node:assert/strict'
import test from 'node:test'

import {
  createAutheliaIntegrationRepository,
  getVerifiedManagedAutheliaIssuerUrl,
  managedAutheliaStatusMode,
} from '../services/autheliaIntegration.js'

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

test('keeps unknown Authelia status distinct from a confirmed unconfigured service', () => {
  assert.equal(managedAutheliaStatusMode(null), 'unknown')
  assert.equal(managedAutheliaStatusMode({}), 'unknown')
  assert.equal(managedAutheliaStatusMode({ managed: { configured: false } }), 'unconfigured')
  assert.equal(managedAutheliaStatusMode({ managed: { configured: true } }), 'configured')
})

test('requires a valid issuer from the freshly verified Authelia status', () => {
  const staleStatus = { managed: { public_url: 'https://old-auth.example.com/' } }
  const freshStatus = { managed: { public_url: ' https://auth.example.com/ ' } }
  assert.equal(
    getVerifiedManagedAutheliaIssuerUrl(freshStatus),
    'https://auth.example.com/',
  )
  assert.notEqual(
    getVerifiedManagedAutheliaIssuerUrl(freshStatus),
    getVerifiedManagedAutheliaIssuerUrl(staleStatus),
  )
  assert.throws(
    () => getVerifiedManagedAutheliaIssuerUrl({ managed: { public_url: '' } }),
    /could not be verified/,
  )
  assert.throws(
    () => getVerifiedManagedAutheliaIssuerUrl({ managed: { public_url: 'not a URL' } }),
    /could not be verified/,
  )
})

test('coalesces overlapping status calls and refreshes after settle', async () => {
  const first = deferred()
  let calls = 0
  const repository = createAutheliaIntegrationRepository({
    get: (url) => {
      assert.equal(url, '/api/integrations/authelia/status')
      calls += 1
      return calls === 1 ? first.promise : Promise.resolve({ data: { calls } })
    },
  })

  const firstCall = repository.getStatus()
  const secondCall = repository.getStatus()
  await Promise.resolve()
  assert.equal(calls, 1)

  first.resolve({ data: { calls } })
  assert.deepEqual(await Promise.all([firstCall, secondCall]), [
    { calls: 1 },
    { calls: 1 },
  ])
  assert.deepEqual(await repository.getStatus(), { calls: 2 })
  assert.equal(calls, 2)
})

test('clears a rejected status request so the next call retries', async () => {
  let calls = 0
  const repository = createAutheliaIntegrationRepository({
    get: () => {
      calls += 1
      return calls === 1
        ? Promise.reject(new Error('temporary failure'))
        : Promise.resolve({ data: { recovered: true } })
    },
  })

  await assert.rejects(repository.getStatus(), /temporary failure/)
  assert.deepEqual(await repository.getStatus(), { recovered: true })
  assert.equal(calls, 2)
})

test('fresh status reads bypass an older pending request and coalesce fresh callers', async () => {
  const oldRead = deferred()
  const freshRead = deferred()
  let calls = 0
  const repository = createAutheliaIntegrationRepository({
    get: (url) => {
      assert.equal(url, '/api/integrations/authelia/status')
      calls += 1
      return calls === 1 ? oldRead.promise : freshRead.promise
    },
  })

  const oldRequest = repository.getStatus()
  await Promise.resolve()
  assert.equal(calls, 1)

  const freshRequest = repository.getStatus({ fresh: true })
  const freshAgain = repository.getStatus({ fresh: true })
  await Promise.resolve()
  assert.equal(calls, 2)
  assert.strictEqual(freshRequest, freshAgain)

  freshRead.resolve({ data: { version: 'new' } })
  assert.deepEqual(await Promise.all([freshRequest, freshAgain]), [
    { version: 'new' },
    { version: 'new' },
  ])
  oldRead.resolve({ data: { version: 'old' } })
  assert.deepEqual(await oldRequest, { version: 'old' })
})

test('post-mutation fresh reads bypass older work and coalesce their own callers', async () => {
  const oldRead = deferred()
  const mutationRead = deferred()
  const laterMutationRead = deferred()
  let calls = 0
  const repository = createAutheliaIntegrationRepository({
    get: (url) => {
      assert.equal(url, '/api/integrations/authelia/status')
      calls += 1
      return calls === 1
        ? oldRead.promise
        : calls === 2
          ? mutationRead.promise
          : laterMutationRead.promise
    },
  })

  const oldRequest = repository.getStatus()
  await Promise.resolve()
  const mutationRequest = repository.getStatus({
    fresh: true,
    bypassPending: true,
    bypassKey: 'mutation-1',
  })
  const mutationAgain = repository.getStatus({
    fresh: true,
    bypassPending: true,
    bypassKey: 'mutation-1',
  })
  const ordinaryFresh = repository.getStatus({ fresh: true })
  await Promise.resolve()
  assert.equal(calls, 2)
  assert.strictEqual(mutationRequest, mutationAgain)
  assert.strictEqual(mutationRequest, ordinaryFresh)

  const laterMutation = repository.getStatus({
    fresh: true,
    bypassPending: true,
    bypassKey: 'mutation-2',
  })
  const laterMutationAgain = repository.getStatus({
    fresh: true,
    bypassPending: true,
    bypassKey: 'mutation-2',
  })
  await Promise.resolve()
  assert.equal(calls, 3)
  assert.notStrictEqual(laterMutation, mutationRequest)
  assert.strictEqual(laterMutation, laterMutationAgain)
  const ordinaryLaterRead = repository.getStatus({ fresh: true })
  assert.strictEqual(ordinaryLaterRead, laterMutation)

  mutationRead.resolve({ data: { version: 'post-mutation' } })
  assert.deepEqual(await Promise.all([mutationRequest, mutationAgain, ordinaryFresh]), [
    { version: 'post-mutation' },
    { version: 'post-mutation' },
    { version: 'post-mutation' },
  ])
  const ordinaryAfterEarlierSettle = repository.getStatus({ fresh: true })
  assert.strictEqual(ordinaryAfterEarlierSettle, laterMutation)
  oldRead.resolve({ data: { version: 'pre-mutation' } })
  assert.deepEqual(await oldRequest, { version: 'pre-mutation' })

  laterMutationRead.resolve({ data: { version: 'later-mutation' } })
  assert.deepEqual(await Promise.all([
    laterMutation,
    laterMutationAgain,
    ordinaryLaterRead,
    ordinaryAfterEarlierSettle,
  ]), [
    { version: 'later-mutation' },
    { version: 'later-mutation' },
    { version: 'later-mutation' },
    { version: 'later-mutation' },
  ])
})

test('fresh TPA-domain reads can retry after a rejected refresh', async () => {
  let calls = 0
  const repository = createAutheliaIntegrationRepository({
    get: (url) => {
      assert.equal(url, '/api/integrations/authelia/tpa-domains')
      calls += 1
      return calls === 1
        ? Promise.reject(new Error('stale discovery'))
        : Promise.resolve({ data: { domains: [{ id: 'fresh' }] } })
    },
  })

  await assert.rejects(repository.getTpaDomains({ fresh: true }), /stale discovery/)
  assert.deepEqual(await repository.getTpaDomains({ fresh: true }), {
    domains: [{ id: 'fresh' }],
  })
  assert.equal(calls, 2)
})

test('coalesces TPA domain calls independently from status calls', async () => {
  const status = deferred()
  const domains = deferred()
  const calls = []
  const repository = createAutheliaIntegrationRepository({
    get: (url) => {
      calls.push(url)
      if (url.endsWith('/status')) return status.promise
      return domains.promise
    },
  })

  const statusCall = repository.getStatus()
  const statusAgain = repository.getStatus()
  const domainsCall = repository.getTpaDomains()
  const domainsAgain = repository.getTpaDomains()
  await Promise.resolve()

  assert.deepEqual(calls, [
    '/api/integrations/authelia/status',
    '/api/integrations/authelia/tpa-domains',
  ])
  status.resolve({ data: { enabled: true } })
  domains.resolve({ data: { domains: [] } })
  assert.deepEqual(await Promise.all([statusCall, statusAgain]), [
    { enabled: true },
    { enabled: true },
  ])
  assert.deepEqual(await Promise.all([domainsCall, domainsAgain]), [
    { domains: [] },
    { domains: [] },
  ])
})
