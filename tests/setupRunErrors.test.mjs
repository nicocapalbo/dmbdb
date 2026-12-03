import assert from 'node:assert/strict'
import test from 'node:test'
import { setupRunErrorMessages } from '../helper/setupArrangements.js'

const admission = 'Setup is blocked because PostgreSQL migration metadata cannot be read safely. Review its ownership and permissions before retrying.'

test('retained admission errors remain visible on old interrupted and current waiting-input runs', () => {
  for (const status of ['interrupted', 'waiting_input', 'failed']) {
    assert.deepEqual(setupRunErrorMessages({ status, errors: [{ code: 'setup_blocked', message: admission, reason_code: 'migration_metadata_unreadable' }] }), [admission])
  }
})

test('arbitrary exception messages and malformed admission details never become visible error text', () => {
  for (const error of [
    { code: 'operation_interrupted', message: 'password=private-exception-value' },
    { code: 'unknown_code', message: 'token=private-exception-value' },
    { code: 'setup_blocked', message: 'Bearer private-exception-value' },
    { code: 'setup_blocked', message: 'https://user:private-exception-value@example.test/' },
    { code: 'setup_blocked', message: '<script>private-exception-value</script>' },
    { code: 'setup_blocked', message: 'private-exception-value'.repeat(40) },
  ]) {
    const messages = setupRunErrorMessages({ status: 'interrupted', errors: [error] })
    assert.equal(messages.length, 1)
    assert.equal(messages[0].includes('private-exception-value'), false)
    assert.match(messages[0], /saved setup/)
  }
})

test('ordinary input tasks retain their normal state while failed runs get a bounded fallback', () => {
  assert.deepEqual(setupRunErrorMessages({ status: 'waiting_input', errors: [] }), [])
  assert.deepEqual(setupRunErrorMessages({ status: 'complete', errors: [{ code: 'setup_blocked', message: admission }] }), [])
  assert.deepEqual(setupRunErrorMessages(null), [])
  assert.equal(setupRunErrorMessages({ status: 'interrupted', errors: null }).length, 1)
  assert.deepEqual(setupRunErrorMessages({ status: 'waiting_input', errors: [{ code: 'setup_blocked', message: admission }, { code: 'setup_blocked', message: admission }] }), [admission])
})
