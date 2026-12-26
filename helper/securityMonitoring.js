export const securitySupported = caps => caps?.security_monitoring === true
  && caps?.security_monitoring_protocol === 1

export const sections = {
  network: 'Network', processes: 'Processes', accounts: 'Accounts', integrity: 'Integrity',
  files: 'Open files', posture: 'Posture', audit: 'Audit', findings: 'Findings',
  baseline: 'Baseline', exceptions: 'Exceptions', sensor: 'Sensor', intelligence: 'Intelligence',
}

export const severities = ['critical', 'high', 'medium', 'low', 'info']
export const pageSize = 50
export const readable = name => String(name).replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase())
export function formatTime(timestamp) {
  return Number(timestamp) > 0 ? new Date(Number(timestamp) * 1000).toLocaleString() : 'Not recorded'
}

// The security API uses Unix seconds. Datetime controls represent local time;
// don't apply a second timezone offset or round through date-only strings.
export function localTime(timestamp) {
  const date = new Date(timestamp * 1000)
  return new Date(date.valueOf() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function historyQuery(filters, offset = 0, now = Math.floor(Date.now() / 1000)) {
  const params = { limit: pageSize, offset }
  for (const key of ['section', 'severity', 'q', 'service', 'rule', 'status']) {
    const value = filters[key]?.trim()
    if (value) params[key] = value
  }
  if (filters.period === 'custom') {
    if (filters.since) params.since = Math.floor(Date.parse(filters.since) / 1000)
    if (filters.until) params.until = Math.floor(Date.parse(filters.until) / 1000) + 59
    if (Number.isNaN(params.since) || Number.isNaN(params.until) || params.until < params.since) {
      throw new Error('Choose a valid date range. The end must not precede the start.')
    }
  } else if (Number(filters.period) > 0) {
    params.since = now - Number(filters.period) * 3600
    params.until = now
  }
  return params
}

export function matchingRows(rows, query) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return rows
  return rows.filter(row => {
    const haystack = Object.values(row).join(' ').toLowerCase()
    return words.every(word => haystack.includes(word))
  })
}

export function groupCounts(rows, key) {
  const counts = new Map()
  for (const row of rows) {
    const group = row[key] || 'unknown'
    counts.set(group, (counts.get(group) || 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])
}

// Detail fields are a positive list: never render an unexpected backend
// payload, request body or credentials in an evidence drawer.
const fields = [
  'rule', 'result', 'evidence_section', 'image_id', 'change', 'source', 'confidence', 'ownership', 'pid', 'parent', 'user', 'group', 'uid', 'gid',
  'executable', 'capabilities', 'version', 'start_ticks', 'protocol', 'direction', 'scope', 'state',
  'local_address', 'local_port', 'endpoint', 'port', 'path', 'mode', 'owner', 'fingerprint',
  'actor', 'provider', 'fields', 'target', 'outcome', 'action', 'correlation_id', 'reason', 'expires', 'expires_at',
  'context', 'configured_channel', 'baseline', 'members', 'timestamp', 'sensor', 'indicator', 'kind', 'started', 'operation', 'advisory', 'first_seen', 'last_seen', 'count',
]
export function evidence(row) {
  return fields.filter(key => ['number', 'string', 'boolean'].includes(typeof row[key]) && row[key] !== '')
    .map(key => [
      ['pid', 'uid', 'gid'].includes(key) ? key.toUpperCase() : readable(key),
      ['first_seen', 'last_seen', 'timestamp', 'started', 'expires', 'expires_at'].includes(key) ? formatTime(row[key]) : String(row[key]),
    ])
}

// Do not join retained observations to today's process IDs. For a live row,
// only include parents present in the same inventory; stop on partial/cyclic data.
export function processLineage(row, processes) {
  if (row.section || !row.pid) return []
  const byPid = new Map(processes.map(process => [process.pid, process]))
  const seen = new Set()
  const lineage = []
  let current = byPid.get(row.pid)
  if (!current || (row.start_ticks && current.start_ticks !== row.start_ticks)) return []
  while (current && !seen.has(current.pid)) {
    seen.add(current.pid)
    lineage.unshift(current)
    current = byPid.get(current.parent)
  }
  return lineage
}

export function timeline(items) {
  const buckets = new Map()
  for (const row of items) {
    if (!row.last_seen) continue
    const hour = Math.floor(row.last_seen / 3600) * 3600
    buckets.set(hour, (buckets.get(hour) || 0) + 1)
  }
  return [...buckets.entries()].sort((a, b) => b[0] - a[0])
}
