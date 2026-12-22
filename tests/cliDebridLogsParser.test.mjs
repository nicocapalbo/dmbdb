import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { parseCliDebridLogs } from '../helper/cliDebridLogsParser.js'

const wrapper = (message, level = 'INFO', process = 'CLI Debrid') => `Nov 30, 2026 12:34:56 - ${level} - ${process} subprocess: ${message}`

test('CLI Debrid console rows retain the native timestamp and item tag without inventing severity', () => {
  const [entry] = parseCliDebridLogs('2026-11-30 12:30:00 - [Example movie] ERROR is part of the title', 'CLI Debrid')
  assert.equal(entry.timestamp.getTime(), new Date('2026-11-30T12:30:00').getTime())
  assert.equal(entry.level, 'INFO')
  assert.equal(entry.process, 'CLI Debrid')
  assert.equal(entry.message, '[Example movie] ERROR is part of the title')
})

test('CLI Debrid and legacy detailed files retain native severity instead of the wrapper INFO level', () => {
  const [entry] = parseCliDebridLogs(wrapper('2026-11-30 12:30:01,123 - main.py:run:42 - WARNING - Retry provider'))
  assert.equal(entry.timestamp.getTime(), new Date('2026-11-30T12:30:01.123').getTime())
  assert.equal(entry.level, 'WARNING')
  assert.equal(entry.message, 'Retry provider')
})

test('plain CLI Debrid console output keeps a known transport severity and custom process name', () => {
  const [entry] = parseCliDebridLogs(wrapper('2026-11-30 12:30:02 - engine output unavailable', 'ERROR', 'My CLI Debrid'))
  assert.equal(entry.level, 'ERROR')
  assert.equal(entry.process, 'My CLI Debrid')
  assert.equal(entry.message, 'engine output unavailable')
})

test('downloaded and ANSI wrapped rows retain native headers without leaking transport prefixes', () => {
  const raw = '[11/30/2026 12:34:56 PM] [INFO] [My CLI Debrid] ' + wrapper('\u001b[33m2026-11-30 12:30:03,456 - main.py:run:42 - WARN - retry\u001b[0m', 'INFO', 'My CLI Debrid')
  const [entry] = parseCliDebridLogs(raw)
  assert.equal(entry.level, 'WARNING')
  assert.equal(entry.process, 'My CLI Debrid')
  assert.equal(entry.message, 'retry')
  assert.doesNotMatch(entry.message, /subprocess|\u001b/)
})

test('CLI Debrid mount-engine slog rows preserve structured fields and quoted literal newlines', () => {
  const message = 'msg="mount retry" component=mount path="example\\nfile"'
  const [entry] = parseCliDebridLogs(wrapper('time=2026-11-30T12:30:04.789Z level=WARN ' + message))
  assert.equal(entry.timestamp.toISOString(), '2026-11-30T12:30:04.789Z')
  assert.equal(entry.level, 'WARNING')
  assert.equal(entry.message, message)
})

test('physical traceback lines attach without swallowing the next native console record', () => {
  const entries = parseCliDebridLogs([
    '2026-11-30 12:30:05,123 - main.py:run:42 - ERROR - failed',
    'Traceback (most recent call last):',
    '  ValueError: example',
    '2026-11-30 12:30:06 - next item',
  ])
  assert.equal(entries.length, 2)
  assert.equal(entries[0].message, 'failed\nTraceback (most recent call last):\n  ValueError: example')
  assert.equal(entries[1].message, 'next item')
})

test('wrapper delimiter words inside a native message never change its process identity', () => {
  const message = '[Item] Nov 30, 2026 12:34:56 - ERROR - Other subprocess: keep literal'
  const [entry] = parseCliDebridLogs(wrapper('2026-11-30 12:30:07 - ' + message))
  assert.equal(entry.process, 'CLI Debrid')
  assert.equal(entry.level, 'INFO')
  assert.equal(entry.message, message)
})

test('unstructured startup output remains visible and empty input remains empty', () => {
  assert.equal(parseCliDebridLogs('CLI Debrid starting')[0].message, 'CLI Debrid starting')
  assert.deepEqual(parseCliDebridLogs(''), [])
})

test('stable CLI service keys and canonical process spellings dispatch before generic Rclone detection', async () => {
  const source = fs.readFileSync(new URL('../helper/ServiceTypeLP.js', import.meta.url), 'utf8')
    .replace(/from ["']~\/([^"']+\.js)["']/g, (_match, file) => 'from ' + JSON.stringify(new URL('../' + file, import.meta.url).href))
  const { serviceTypeLP } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
  for (const identity of [
    { serviceKey: 'cli_debrid', processName: 'My retained name' },
    { serviceKey: 'clyde', processName: 'Clyde' },
    { serviceKey: 'cli-debrid', processName: 'CLI-Debrid Main' },
    { serviceKey: 'clidebrid', processName: 'Clyde Main' },
    { serviceKey: 'unknown', processName: 'CLI Debrid Main' },
    { serviceKey: 'unknown', processName: 'Clyde Archive' },
    { serviceKey: 'unknown', processName: 'CLI-Debrid' },
    { serviceKey: 'unknown', processName: 'CLI Debrid' },
  ]) {
    const entries = serviceTypeLP({ ...identity, logsRaw: wrapper('2026-11-30 12:30:08 - Rclone remains external', 'INFO', identity.processName) })
    assert.equal(entries.length, 1)
    assert.equal(entries[0].process, identity.processName)
    assert.equal(entries[0].message, 'Rclone remains external')
  }
})
