const ANSI = /\x1B\[[0-9;]*[mK]/g
const OUTER = /^\[([^\]]+)]\s+\[([^\]]+)]\s+\[([^\]]+)]\s?(.*)$/
const DUMB = /^(.+?)\s+-\s+(DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL)\s+-\s+(.*)$/
// Upstream SABnzbd.py uses Python logging's default local-time asctime:
// %(asctime)s::%(levelname)s::[%(module)s:%(lineno)d] %(message)s
const NATIVE = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:[,.]\d+)?)::([A-Z]+)::(.*)$/
const levelOf = value => ({ WARN: 'WARNING', CRITICAL: 'ERROR', FATAL: 'ERROR', TRACE: 'DEBUG' }[value] || value || 'INFO')
const dateOf = (value, fallback) => {
  const normalized = String(value || '').replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T').replace(/,(\d+)$/, '.$1')
  const parsed = new Date(normalized)
  return Number.isNaN(parsed.getTime()) ? fallback : parsed
}

export function parseSabnzbdLogs(logsRaw, processName = 'SABnzbd') {
  const process = String(processName || 'SABnzbd').trim().replace(/\s+subprocess$/i, '') || 'SABnzbd'
  const raw = Array.isArray(logsRaw) ? logsRaw.join('\n') : String(logsRaw || '')
  const entries = []
  for (const rawLine of raw.replace(ANSI, '').split(/\r?\n/)) {
    if (!rawLine.trim()) continue
    let line = rawLine, timestamp = new Date(), level = 'INFO'
    const outer = line.match(OUTER)
    if (outer) { timestamp = dateOf(outer[1], timestamp); level = levelOf(outer[2]); line = outer[4] }
    const dumb = !NATIVE.test(line) && line.match(DUMB)
    if (dumb) { timestamp = dateOf(dumb[1], timestamp); level = levelOf(dumb[2]); line = dumb[3] }
    line = line.replace(/^[^:\r\n]+ subprocess:\s?/i, '')
    const native = line.match(NATIVE)
    if (native) {
      entries.push({ timestamp: dateOf(native[1], timestamp), level: levelOf(native[2]), process, message: native[3].trim() })
      continue
    }
    const previous = entries.at(-1)
    const traceback = /^(?:\s+|Traceback \(most recent call last\):|During handling of the above exception|The above exception was the direct cause)/.test(line)
    const exception = /^(?:[\w.]*Error|[\w.]*Exception):/.test(line)
    if (previous && (traceback || (exception && previous.level === 'ERROR'))) previous.message += '\n' + line.trimEnd()
    else entries.push({ timestamp, level: exception ? 'ERROR' : level, process, message: line.trim() })
  }
  return entries.filter(entry => entry.message)
}
