import test from 'node:test'
import assert from 'node:assert/strict'
import { setupLibraryPathsRepository, setupLibraryPathError } from '../services/setupLibraryPaths.js'

const listing = () => ({ resource_id: 'silo', path: '/mnt/media', parent_path: '/mnt', roots: [{ label: 'Media', path: '/mnt/media' }], entries: [{ name: 'Movies', path: '/mnt/media/Movies' }], truncated: false })

test('folder browsing sends only a bounded authenticated API read in DUMB namespace', async () => {
  const calls = []
  const client = { async get(...args) { calls.push(args); return { data: listing() } } }
  const signal = new AbortController().signal
  const result = await setupLibraryPathsRepository(client).list('silo', '/mnt/media', { signal })
  assert.equal(result.entries[0].path, '/mnt/media/Movies')
  assert.deepEqual(calls, [['/api/process/setup/library-paths', { params: { resource_id: 'silo', path: '/mnt/media' }, timeout: 7000, signal }]])
})

test('folder browser rejects stale cross-resource and malformed directory responses', async () => {
  for (const invalid of [
    { ...listing(), resource_id: 'external:other' },
    { ...listing(), path: 'https://example.invalid/media' },
    { ...listing(), parent_path: 'relative/path' },
    { ...listing(), entries: [{ name: 'Bad', path: '/media\0/Movies' }] },
    { ...listing(), entries: null },
    { ...listing(), roots: [{ label: 'Bad', path: 'relative' }] },
  ]) {
    const repository = setupLibraryPathsRepository({ async get() { return { data: invalid } } })
    await assert.rejects(repository.list('silo'), /Unsupported library folder response/)
  }
})

test('folder failures stay actionable without exposing raw backend errors or secrets', () => {
  const sensitive = 'password=do-not-echo /private/operator/folder'
  for (const status of [400, 401, 403, 404, 409, 422, 429, 500, 503, 504]) {
    const message = setupLibraryPathError({ response: { status, data: { detail: sensitive } }, message: sensitive })
    assert.ok(message.length)
    assert.ok(!message.includes(sensitive))
  }
  assert.match(setupLibraryPathError({ response: { status: 403 } }), /permissions/)
  assert.match(setupLibraryPathError({ response: { status: 403, data: { detail: { code: 'path_forbidden' } } } }), /mounted media folder/)
  assert.match(setupLibraryPathError({ response: { status: 404, data: { detail: { code: 'path_missing' } } } }), /mount/)
  assert.match(setupLibraryPathError({ code: 'ECONNABORTED' }), /mount/)
  assert.match(setupLibraryPathError({ response: { status: 404 } }), /manually/)
})
