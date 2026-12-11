import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { parseSabnzbdLogs } from '../helper/sabnzbdLogsParser.js'

test('SABnzbd native timestamps, severity and source survive live and downloaded wrappers', () => {
  for (const prefix of ['', 'Dec 11, 2026 12:35:00 - INFO - SABnzbd subprocess: ', '[12/11/2026 12:35:00 PM] [INFO] [SABnzbd] Dec 11, 2026 12:35:00 - INFO - SABnzbd subprocess: ']) {
    const [entry] = parseSabnzbdLogs(prefix + '2026-12-11 12:34:56,123::WARNING::[postproc:42] Missing helper - INFO - check installation')
    assert.equal(entry.timestamp.getTime(), new Date('2026-12-11T12:34:56.123').getTime())
    assert.equal(entry.level, 'WARNING')
    assert.equal(entry.process, 'SABnzbd')
    assert.equal(entry.message, '[postproc:42] Missing helper - INFO - check installation')
  }
})

test('SABnzbd retains Python traceback lines and unknown startup output', () => {
  const wrapper = 'Dec 11, 2026 12:35:00 - INFO - SABnzbd subprocess: '
  const entries = parseSabnzbdLogs([
    'initial startup output',
    '2026-12-11 12:34:56,123::ERROR::[SABnzbd:42] Could not start',
    'Traceback (most recent call last):', '  File "/example/SABnzbd.py", line 42, in start', 'ValueError: invalid configuration',
    '2026-12-11 12:34:57,000::INFO::[SABnzbd:43] Recovered',
  ].map(line => wrapper + line))
  assert.equal(entries.length, 3)
  assert.equal(entries[0].message, 'initial startup output')
  assert.equal(entries[1].level, 'ERROR')
  assert.match(entries[1].message, /Traceback.*\n  File.*\nValueError:/s)
  assert.equal(entries[2].message, '[SABnzbd:43] Recovered')
  assert.equal(parseSabnzbdLogs('Exception: startup failed')[0].level, 'ERROR')
})

test('actual log dispatch uses SABnzbd identity before content-based Rclone detection', async () => {
  const source = fs.readFileSync(new URL('../helper/ServiceTypeLP.js', import.meta.url), 'utf8')
    .replace('import { SERVICE_KEY } from "~/constants/enums.js";', 'const SERVICE_KEY = {}')
    .replace(/import \{ logsParser } from ["']~\/helper\/logsParser\.js["'];/, 'const logsParser = () => []')
    .replace(/from ["']~\/helper\/([^"']+\.js)["']/g, (_match, file) => 'from ' + JSON.stringify(new URL('../helper/' + file, import.meta.url).href))
  const { serviceTypeLP } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
  for (const identity of [{ serviceKey: 'sabnzbd', processName: 'Custom downloader' }, { serviceKey: 'unknown', processName: 'SABnzbd' }]) {
    const [entry] = serviceTypeLP({ ...identity, logsRaw: 'Dec 11, 2026 12:35:00 - INFO - SABnzbd subprocess: 2026-12-11 12:34:56,123::CRITICAL::[postproc:42] Rclone is unrelated' })
    assert.equal(entry.level, 'ERROR')
    assert.equal(entry.message, '[postproc:42] Rclone is unrelated')
  }
})
