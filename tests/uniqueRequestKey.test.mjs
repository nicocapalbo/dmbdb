import assert from 'node:assert/strict'
import test from 'node:test'

import { createUniqueRequestKey } from '../helper/uniqueRequestKey.js'

test('unique request keys do not repeat across component generations', () => {
  const firstMount = createUniqueRequestKey('integration')
  const remount = createUniqueRequestKey('integration')

  assert.notEqual(firstMount, remount)
})

test('unique request keys preserve the caller namespace', () => {
  const integrationKey = createUniqueRequestKey('integration')
  const authProviderKey = createUniqueRequestKey('auth-provider-save')

  assert.match(integrationKey, /^integration-/)
  assert.match(authProviderKey, /^auth-provider-save-/)
  assert.notEqual(integrationKey, authProviderKey)
})
