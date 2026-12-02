const ANSI = /\x1b\[[0-9;]*[mK]/g
const LEVELS = { DEBUG: 'DEBUG', TRACE: 'DEBUG', INFO: 'INFO', WARN: 'WARNING', WARNING: 'WARNING', ERROR: 'ERROR', FATAL: 'ERROR', PANIC: 'ERROR' }
const timestamp = (value, fallback) => {
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? fallback : parsed
}
const level = value => LEVELS[String(value || '').toUpperCase()] || 'INFO'
const decodeValue = value => {
  if (!value.startsWith('"')) return value
  try { return JSON.parse(value) } catch { return value.slice(1, -1) }
}

// Native Go slog supports text and JSON. Keep its severity and component rather
// than the controller's INFO subprocess wrapper, including downloaded logs.
export function parseSiloLogs(input, processName = 'Silo Server') {
  const fallback = String(processName || 'Silo Server').trim().replace(/\s+subprocess$/i, '')
  const rows = []
  for (const raw of (Array.isArray(input) ? input.join('\n') : String(input || '')).replace(ANSI, '').split(/\r?\n/)) {
    if (!raw.trim()) continue
    let line = raw
    let time = new Date()
    let severity = 'INFO'
    const outer = line.match(/^\[([^\]]+)]\s+\[([^\]]+)]\s+\[[^\]]+]\s?(.*)$/)
    if (outer) {
      time = timestamp(outer[1], time)
      severity = level(outer[2])
      line = outer[3]
    }
    const wrapper = line.match(/^([^\[\r\n]+?) - ([A-Z]+) - (.*)$/)
    if (wrapper && !Number.isNaN(new Date(wrapper[1]).getTime())) {
      time = timestamp(wrapper[1], time)
      severity = level(wrapper[2])
      line = wrapper[3]
    }
    line = line.replace(/^[^:\r\n]+ subprocess:\s?/i, '')
    let fields
    if (line.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(line)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof parsed.msg === 'string') fields = parsed
      } catch { /* Preserve malformed or non-log JSON below. */ }
    } else if (/^time=\S+\s+level=\S+\s+msg=/.test(line)) {
      fields = Object.fromEntries([...line.matchAll(/(?:^|\s)([\w.]+)=("(?:[^"\\]|\\.)*"|\S+)/g)]
        .map(match => [match[1], decodeValue(match[2])]))
    }
    if (fields) {
      const { time: nativeTime, level: nativeLevel, msg, component, ...details } = fields
      const attributes = Object.entries(details).map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
      rows.push({ timestamp: timestamp(nativeTime, time), level: level(nativeLevel), process: String(component || fallback),
        message: [msg, ...attributes].filter(Boolean).join(' ') })
      continue
    }
    if (rows.length && /^(?:\s+|goroutine \d+|created by )/.test(line)) {
      rows.at(-1).message += '\n' + line.trimEnd()
      continue
    }
    rows.push({ timestamp: time, level: /^(?:panic|fatal error):/.test(line) ? 'ERROR' : severity, process: fallback, message: line.trim() })
  }
  return rows.filter(row => row.message)
}
