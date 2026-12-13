import test from 'node:test'
import assert from 'node:assert/strict'

import {
  isActivePostgresMigrationJob,
  isSuccessfulPostgresCutover,
  postgresMigrationStatusTone,
  postgresOrphanQuarantineSummary,
  resolveInfiniDyskPostgresRecovery,
  seerrMediaAddedDateNormalizationCount,
} from '../helper/postgresMigration.js'

test('orphan quarantine summaries cover every service and table without double-counting constraints', () => {
  const normalizations = [
    { action: 'quarantine_orphan_rows', table: 'Relationships', count: 3, constraints: ['parent_fk', 'owner_fk'] },
    { action: 'quarantine_orphan_rows', table: 'DependentRows', count: 2, constraints: ['relation_fk'] },
    { action: 'quarantine_orphan_rows', table: 'Relationships', count: 1, constraints: ['another_fk'] },
    { action: 'invalid_date_to_null', table: 'media', count: 7 },
  ]
  for (const service_key of ['chaptarr', 'sonarr', 'seerr', 'future-service', undefined]) {
    assert.deepEqual(postgresOrphanQuarantineSummary({ service_key, result: { normalizations } }), {
      count: 6,
      tables: [{ table: 'Relationships', count: 4 }, { table: 'DependentRows', count: 2 }],
    })
  }
})

test('orphan quarantine summaries ignore malformed results and never show unsafe counts', () => {
  const entry = { action: 'quarantine_orphan_rows', table: 'Relationships', count: 2 }
  for (const job of [null, {}, { result: {} }, { result: { normalizations: {} } }]) {
    assert.deepEqual(postgresOrphanQuarantineSummary(job), { count: 0, tables: [] })
  }
  for (const item of [
    null, {}, { ...entry, action: 'unknown' }, { ...entry, table: null }, { ...entry, table: '' }, { ...entry, table: ' ' },
    ...[0, -1, 1.5, '2', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1].map(count => ({ ...entry, count })),
  ]) {
    assert.deepEqual(postgresOrphanQuarantineSummary({ result: { normalizations: [item] } }), { count: 0, tables: [] })
  }
  assert.deepEqual(postgresOrphanQuarantineSummary({ result: { normalizations: [
    { ...entry, count: Number.MAX_SAFE_INTEGER }, entry,
  ] } }), { count: Number.MAX_SAFE_INTEGER, tables: [{ table: 'Relationships', count: Number.MAX_SAFE_INTEGER }] })
})

test('Seerr reports only supported nullable-date normalizations from the backend result', () => {
  const entry = { table: 'media', column: 'mediaAddedAt', action: 'invalid_date_to_null', count: 2 }
  assert.equal(seerrMediaAddedDateNormalizationCount({
    service_key: 'seerr',
    result: { normalizations: [entry, { ...entry, count: 3 }] },
  }), 5)
  for (const item of [
    null, {}, { ...entry, table: 'other' }, { ...entry, column: 'createdAt' },
    { ...entry, action: 'unknown' }, ...[0, -1, 1.5, '2', NaN, Infinity].map(count => ({ ...entry, count })),
  ]) {
    assert.equal(seerrMediaAddedDateNormalizationCount({
      service_key: 'seerr', result: { normalizations: [item] },
    }), 0)
  }
})

test('older backend jobs and other services do not claim a Seerr date conversion', () => {
  for (const job of [
    null, {}, { service_key: 'seerr' }, { service_key: 'seerr', result: {} },
    { service_key: 'seerr', result: { normalizations: {} } },
    { service_key: 'sonarr', result: { normalizations: [{ table: 'media', column: 'mediaAddedAt', action: 'invalid_date_to_null', count: 2 }] } },
  ]) assert.equal(seerrMediaAddedDateNormalizationCount(job), 0)
})

test('PostgreSQL migration keeps every backend active status polling', () => {
  for (const status of ['queued', 'running', 'finalizing', 'rolling_back']) {
    assert.equal(isActivePostgresMigrationJob({ status }), true, status)
  }
  assert.equal(isActivePostgresMigrationJob({ status: 'completed' }), false)
  assert.equal(isActivePostgresMigrationJob({ status: 'interrupted' }), false)
})

test('only a validated completed cutover refreshes the process config', () => {
  assert.equal(isSuccessfulPostgresCutover({
    status: 'completed',
    mode: 'cutover',
    result: { validated: true },
  }), true)
  assert.equal(isSuccessfulPostgresCutover({
    status: 'completed',
    mode: 'rehearsal',
    result: { validated: true },
  }), false)
  assert.equal(isSuccessfulPostgresCutover({
    status: 'completed',
    mode: 'cutover',
    result: { validated: false },
  }), false)
})

test('unsafe PostgreSQL recovery statuses use the danger presentation', () => {
  for (const status of ['failed', 'interrupted', 'rollback_failed']) {
    assert.equal(postgresMigrationStatusTone(status), 'danger', status)
  }
  assert.equal(postgresMigrationStatusTone('failed_rolled_back'), 'warning')
  assert.equal(postgresMigrationStatusTone('completed'), 'success')
})

test('InfiniDysk rollback failure distinguishes retry-safe and manual-attention recovery', () => {
  const retrySafe = resolveInfiniDyskPostgresRecovery({
    service_key: 'infinidysk',
    status: 'rollback_failed',
    rollback: { retry_safe: true },
  })
  assert.equal(retrySafe.state, 'retry_safe')
  assert.match(retrySafe.message, /retry the guarded rollback/i)

  const manualAttention = resolveInfiniDyskPostgresRecovery({
    service_key: 'infinidysk',
    status: 'rollback_failed',
    rollback: { retry_safe: false },
  })
  assert.equal(manualAttention.state, 'manual_attention')
  assert.match(manualAttention.message, /frozen/i)
  assert.match(manualAttention.message, /do not retry/i)
})

test('InfiniDysk interrupted or failed cutover retains guarded rollback guidance', () => {
  for (const status of ['interrupted', 'failed']) {
    const recovery = resolveInfiniDyskPostgresRecovery({
      service_key: 'infinidysk',
      status,
      rollback_available: true,
    })
    assert.equal(recovery.state, 'guarded_rollback')
    assert.match(recovery.message, /preserved SQLite rollback/i)
  }

  assert.equal(resolveInfiniDyskPostgresRecovery({
    service_key: 'sonarr',
    status: 'interrupted',
    rollback_available: true,
  }), null)
  assert.equal(resolveInfiniDyskPostgresRecovery({
    service_key: 'infinidysk',
    status: 'failed_rolled_back',
  }), null)
})
