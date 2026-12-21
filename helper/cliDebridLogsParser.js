const levels = { WARN: 'WARNING', FATAL: 'CRITICAL', TRACE: 'DEBUG' }
const normalizeLevel = value => levels[value] || value || 'INFO'
const parseTimestamp = (value, fallback) => {
  const timestamp = new Date(value)
  return Number.isNaN(timestamp.getTime()) ? fallback : timestamp
}
const pythonTimestamp = value => value.replace(' ', 'T').replace(',', '.')
const detailedPattern = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:[,.]\d+)?) - [^:\r\n]+\.py:[^:\r\n]+:\d+ - (TRACE|DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL) - (.*)$/
const consolePattern = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:[,.]\d+)?) - (.*)$/
const enginePattern = /^time=(\S+) level=(DEBUG|INFO|WARN|ERROR) (.*)$/
const wrapperPattern = /^((?:[A-Z][a-z]{2} \d{1,2}, \d{4} \d{2}:\d{2}:\d{2}|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})))\s+-\s+([A-Z]+)\s+-\s+(.*)$/
const nativeHeader = line => detailedPattern.test(line) || consolePattern.test(line) || enginePattern.test(line)

export function parseCliDebridLogs(logsRaw, processName = 'CLI Debrid') {
  const fallbackProcess = String(processName || 'CLI Debrid').replace(/\s+subprocess$/i, '').trim() || 'CLI Debrid'
  const raw = Array.isArray(logsRaw) ? logsRaw.join('\n') : String(logsRaw || '')
  const parsed = []
  for (const rawLine of raw.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '').split(/\r?\n/)) {
    if (!rawLine.trim()) continue
    let line = rawLine.trimEnd()
    let timestamp = new Date()
    let level = 'INFO'
    let process = fallbackProcess
    let wrapped = false
    for (let depth = 0; depth < 4; depth++) {
      if (nativeHeader(line.trimStart())) break
      const download = line.match(/^\[([^\]]+)]\s+\[([^\]]+)]\s+\[([^\]]+)]\s?(.*)$/)
      if (download) {
        timestamp = parseTimestamp(download[1], timestamp)
        level = normalizeLevel(download[2])
        process = download[3].replace(/\s+subprocess$/i, '').trim() || process
        line = download[4]
        wrapped = true
        continue
      }
      const wrapper = line.match(wrapperPattern)
      if (wrapper && !Number.isNaN(new Date(wrapper[1]).getTime())) {
        timestamp = parseTimestamp(wrapper[1], timestamp)
        level = normalizeLevel(wrapper[2])
        line = wrapper[3]
        wrapped = true
        continue
      }
      const subprocess = line.match(/^([^\r\n]+?) subprocess:\s?(.*)$/i)
      if (subprocess) {
        process = subprocess[1].trim() || process
        line = subprocess[2]
        wrapped = true
        continue
      }
      break
    }
    const detailed = line.trimStart().match(detailedPattern)
    const console = line.trimStart().match(consolePattern)
    const engine = line.trimStart().match(enginePattern)
    if (detailed) {
      parsed.push({ timestamp: parseTimestamp(pythonTimestamp(detailed[1]), timestamp), level: normalizeLevel(detailed[2]), process, message: detailed[3] })
    } else if (console) {
      // CLI Debrid's console formatter deliberately omits severity. Keep the outer
      // transport level rather than guessing from words in the native message.
      parsed.push({ timestamp: parseTimestamp(pythonTimestamp(console[1]), timestamp), level, process, message: console[2] })
    } else if (engine) {
      parsed.push({ timestamp: parseTimestamp(engine[1], timestamp), level: normalizeLevel(engine[2]), process, message: engine[3] })
    } else if (!wrapped && parsed.length) {
      parsed[parsed.length - 1].message += `\n${line}`
    } else {
      parsed.push({ timestamp, level, process, message: line })
    }
  }
  return parsed.filter(entry => entry.message)
}
