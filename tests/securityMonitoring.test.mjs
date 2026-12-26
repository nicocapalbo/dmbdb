import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evidence, groupCounts, historyQuery, localTime, matchingRows, securitySupported } from '../helper/securityMonitoring.js'

test('requires an explicit v1 feature, not a version guess or truthy flag', () => {
  for (const input of [null, {}, { security_monitoring: true }, { security_monitoring: 1, security_monitoring_protocol: 1 }, { security_monitoring: true, security_monitoring_protocol: '1' }]) {
    assert.equal(securitySupported(input), false)
  }
  assert.equal(securitySupported({ security_monitoring: true, security_monitoring_protocol: 1 }), true)
})

test('history selects bounded pages, local dates and approved filters only', () => {
  const now = 1767225600
  assert.deepEqual(historyQuery({ period: '24', q: ' test ', service: '', page: 4, admin: true }, 50, now),
    { limit: 50, offset: 50, q: 'test', since: now - 86400, until: now })
  assert.deepEqual(historyQuery({ period: 'custom', since: localTime(now), until: localTime(now + 60) }),
    { limit: 50, offset: 0, since: now, until: now + 119 })
  assert.throws(() => historyQuery({ period: 'custom', since: 'broken' }), /valid date/)
  assert.throws(() => historyQuery({ period: 'custom', since: localTime(now), until: localTime(now - 300) }), /valid date/)
})

test('snapshot search, scope counts and evidence preserve unknowns without rendering arbitrary fields', () => {
  const samples = [{ pid: 40, service: 'Media', scope: 'private', unexpected: 'not evidence' }, { pid: 42 }]
  assert.deepEqual(matchingRows(samples, 'media 40'), [samples[0]])
  assert.deepEqual(groupCounts(samples, 'scope'), [['private', 1], ['unknown', 1]])
  assert.deepEqual(evidence(samples[0]), [['PID', '40'], ['Scope', 'private']])
})

test('lineage never joins across PID reuse or historical records, and handles unavailable parents', async () => {
  const { processLineage, timeline } = await import('../helper/securityMonitoring.js')
  const root = { pid: 1, parent: 4, start_ticks: 1 }
  const child = { pid: 4, parent: 1, start_ticks: 2 }
  assert.deepEqual(processLineage(child, [root, child]), [root, child])
  assert.deepEqual(processLineage(child, [child]), [child])
  assert.deepEqual(processLineage({ ...child, start_ticks: 7 }, [root, child]), [])
  assert.deepEqual(processLineage({ ...child, section: 'processes' }, [root, child]), [])
  assert.deepEqual(timeline([{ last_seen: 3800 }, { last_seen: 3900 }, { last_seen: 10900 }]), [[10800, 1], [3600, 2]])
})
