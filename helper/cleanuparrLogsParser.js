const levels = { VRB: 'DEBUG', DBG: 'DEBUG', INF: 'INFO', WRN: 'WARNING', ERR: 'ERROR', FTL: 'CRITICAL' }
const dateOf = (value, fallback = new Date()) => {
  const date = new Date(String(value || '').replace(/^(\d{4}-\d\d-\d\d) /, '$1T').replace(/ ([+-]\d\d:\d\d)$/, '$1'))
  return Number.isNaN(date.getTime()) ? fallback : date
}

export function parseCleanuparrLogs(raw, processName = 'Cleanuparr') {
  const process = String(processName || 'Cleanuparr').replace(/\s+subprocess$/i, '')
  const entries = []
  for (const original of (Array.isArray(raw) ? raw.join('\n') : String(raw || '')).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').split(/\r?\n/)) {
    if (!original.trim()) continue
    let line = original, timestamp = new Date(), level = 'INFO'
    const downloaded = line.match(/^\[([^\]]+)]\s+\[([^\]]+)]\s+\[([^\]]+)]\s?(.*)$/)
    if (downloaded && !Number.isNaN(new Date(downloaded[1]).getTime())) { timestamp = dateOf(downloaded[1], timestamp); level = downloaded[2]; line = downloaded[4] }
    const wrapper = line.match(/^(.+?)\s+-\s+(DEBUG|INFO|WARNING|ERROR|CRITICAL)\s+-\s+(.*)$/)
    if (wrapper) { timestamp = dateOf(wrapper[1], timestamp); level = wrapper[2]; line = wrapper[3] }
    line = line.replace(/^[^:\r\n]+ subprocess:\s?/i, '')
    const native = line.match(/^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)?) (VRB|DBG|INF|WRN|ERR|FTL)]\s?(.*)$/)
      || line.match(/^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)? [+-]\d\d:\d\d) \[(VRB|DBG|INF|WRN|ERR|FTL)]\s?(.*)$/)
    if (native) entries.push({ timestamp: dateOf(native[1], timestamp), level: levels[native[2]], process, message: native[3].trimEnd() })
    else if (entries.length && (/^\s/.test(line) || /^(?:[\w.]+Exception:|--->|--- End of inner exception)/.test(line))) entries.at(-1).message += '\n' + line
    else entries.push({ timestamp, level, process, message: line.trim() })
  }
  return entries
}
