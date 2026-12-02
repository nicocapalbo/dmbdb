import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { parseSiloLogs } from '../helper/siloLogsParser.js'

test('Silo native text slog promotes timestamp, level and component through controller/download wrappers', () => {
  const [row] = parseSiloLogs('[12/2/2026 12:00:00 PM] [INFO] [Silo Server] Dec 02, 2026 12:00:00 - INFO - Silo Server subprocess: time=2026-12-02T11:59:58.123Z level=WARN msg="Scan delayed" component=scanner library_id=12 reason="source unavailable"')
  assert.equal(row.timestamp.toISOString(), '2026-12-02T11:59:58.123Z')
  assert.equal(row.level, 'WARNING')
  assert.equal(row.process, 'scanner')
  assert.equal(row.message, 'Scan delayed library_id=12 reason=source unavailable')
})

test('Silo JSON slog retains structured diagnostics and authoritative severity', () => {
  const rows = parseSiloLogs([
    JSON.stringify({ time: '2026-12-02T11:59:58Z', level: 'ERROR', msg: 'Unable to open media', component: 'playback', error: { code: 'unavailable' } }),
    'time=2026-12-02T12:00:00Z level=INFO msg="No error occurred"',
    '{not valid json}',
    'Dec 02, 2026 12:00:02 - ERROR - Silo Server subprocess: panic: native failure',
    'goroutine 1 [running]:',
    '    main.run()',
  ])
  assert.equal(rows.length, 4)
  assert.equal(rows[0].level, 'ERROR')
  assert.equal(rows[0].message, 'Unable to open media error={"code":"unavailable"}')
  assert.equal(rows[1].level, 'INFO')
  assert.equal(rows[2].message, '{not valid json}')
  assert.equal(rows[3].message, 'panic: native failure\ngoroutine 1 [running]:\n    main.run()')
})

test('native message delimiters do not impersonate the controller timestamp wrapper', () => {
  for (const input of [
    'time=2026-12-02T12:00:00Z level=ERROR msg="command returned - INFO - failure" component=scanner',
    JSON.stringify({ time: '2026-12-02T12:00:00Z', level: 'ERROR', msg: 'command returned - INFO - failure', component: 'scanner' }),
  ]) {
    const [row] = parseSiloLogs(input)
    assert.equal(row.timestamp.toISOString(), '2026-12-02T12:00:00.000Z')
    assert.equal(row.level, 'ERROR')
    assert.equal(row.process, 'scanner')
    assert.equal(row.message, 'command returned - INFO - failure')
  }
})

test('service log dispatcher recognizes the Silo key and display name without matching unrelated names', async () => {
  const source = fs.readFileSync(new URL('../helper/ServiceTypeLP.js', import.meta.url), 'utf8')
    .replace('import { SERVICE_KEY } from "~/constants/enums.js";', 'const SERVICE_KEY = {}')
    .replace(/import \{ logsParser } from ["']~\/helper\/logsParser\.js["'];/, 'const logsParser = () => []')
    .replace(/from ["']~\/helper\/([^"']+\.js)["']/g, (_match, file) => 'from ' + JSON.stringify(new URL('../helper/' + file, import.meta.url).href))
  const { serviceTypeLP } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
  for (const values of [{ serviceKey: 'silo', processName: 'Custom display' }, { serviceKey: 'unrecognized', processName: 'Silo Server' }]) {
    const [row] = serviceTypeLP({ logsRaw: 'time=2026-12-02T12:00:00Z level=DEBUG msg="Ready" component=server', ...values })
    assert.equal(row.level, 'DEBUG')
    assert.equal(row.process, 'server')
  }
})
