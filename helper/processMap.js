export const PROCESS_MAP_WIDTH = 1100
export const PROCESS_MAP_COLUMNS = 4

const isEnabled = (service) => {
  const value = service?.enabled ?? service?.config?.enabled
  if (value === true) return true
  return String(value ?? '').toLowerCase() === 'true'
}

const getSnapshot = (statusByName, name) => {
  if (statusByName instanceof Map) return statusByName.get(name) || {}
  return statusByName?.[name] || {}
}

const resolveState = (enabled, snapshot, graphState = '') => {
  const health = String(snapshot?.health_status || '').toLowerCase()
  const status = String(snapshot?.status || graphState || '').toLowerCase()
  if (
    health === 'unhealthy'
    || status === 'unhealthy'
    || snapshot?.healthy === false
  ) return 'unhealthy'
  if (health === 'degraded' || status === 'degraded') return 'degraded'
  if (health === 'starting' || status === 'starting') return 'starting'
  if (status === 'running') return 'running'
  if (status === 'idle') return 'idle'
  if (status === 'stopped') return enabled ? 'stopped' : 'disabled'
  return enabled === false ? 'disabled' : 'unknown'
}

export const buildProcessMapNodes = (processes = [], statusByName = new Map(), graph = null) => {
  const nodes = new Map()

  for (const service of Array.isArray(processes) ? processes : []) {
    const processName = String(service?.process_name || service?.name || '').trim()
    if (!processName) continue
    const snapshot = getSnapshot(statusByName, processName)
    const enabled = isEnabled(service)
    nodes.set(processName, {
      id: processName,
      processName,
      label: processName,
      configKey: String(service?.config_key || service?.key || ''),
      enabled,
      configured: true,
      state: resolveState(enabled, snapshot),
      healthReason: String(snapshot?.health_reason || ''),
      healthStatus: String(snapshot?.health_status || ''),
    })
  }

  for (const graphNode of Array.isArray(graph?.nodes) ? graph.nodes : []) {
    const processName = String(graphNode?.process_name || graphNode?.id || '').trim()
    if (!processName) continue
    const existing = nodes.get(processName)
    if (existing) {
      if (existing.state === 'unknown') {
        existing.state = resolveState(existing.enabled, {}, graphNode?.state)
      }
      continue
    }
    const snapshot = getSnapshot(statusByName, processName)
    nodes.set(processName, {
      id: processName,
      processName,
      label: String(graphNode?.label || graphNode?.process_name || processName),
      configKey: String(graphNode?.key || ''),
      enabled: null,
      configured: false,
      state: resolveState(null, snapshot, graphNode?.state),
      healthReason: String(snapshot?.health_reason || ''),
      healthStatus: String(snapshot?.health_status || ''),
    })
  }

  return [...nodes.values()].sort((left, right) => left.label.localeCompare(right.label))
}

export const layoutProcessMapNodes = (nodes = []) => {
  const rows = Math.ceil(nodes.length / PROCESS_MAP_COLUMNS)
  const laidOutNodes = nodes.map((node, index) => {
    const row = Math.floor(index / PROCESS_MAP_COLUMNS)
    const column = index % PROCESS_MAP_COLUMNS
    return {
      ...node,
      x: 150 + column * 266,
      y: 337 + row * 116,
      row,
    }
  })
  const busRows = Array.from({ length: rows }, (_, row) => {
    const members = laidOutNodes.filter((node) => node.row === row)
    return {
      row,
      y: members[0].y - 58,
      minX: members[0].x,
      maxX: members[members.length - 1].x,
    }
  })

  return {
    width: PROCESS_MAP_WIDTH,
    height: Math.max(520, 272 + rows * 116),
    nodes: laidOutNodes,
    busRows,
  }
}

// The API reports consumer → dependency. Keep the arrowhead outside the
// target's 192 × 68 shell, even when both services occupy the same row.
const dependencyPath = (from, to) => {
  if (from.y === to.y) {
    const y = from.y - 36
    const bend = y - 16 - Math.abs(to.x - from.x) / 30
    return `M ${from.x} ${y} C ${from.x} ${bend}, ${to.x} ${bend}, ${to.x} ${y}`
  }
  // Follow the gutter next to the target instead of cutting through other rows.
  const dy = Math.sign(to.y - from.y)
  const side = from.x > to.x ? 1 : -1
  const gutter = to.x + side * 124
  const lane = from.y + dy * 54
  return `M ${from.x} ${from.y + dy * 34} V ${lane} H ${gutter} V ${to.y} H ${to.x + side * 98}`
}

export const buildProcessMapEdges = (edges = [], nodes = []) => {
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const seen = new Set()
  const result = []

  for (const edge of Array.isArray(edges) ? edges : []) {
    const source = String(edge?.source || '').trim()
    const target = String(edge?.target || '').trim()
    if (!source || !target || source === target) continue
    if (!nodeById.has(source) || !nodeById.has(target)) continue

    const strength = String(edge?.strength || 'hard_runtime')
    const id = `${source}\u0000${target}\u0000${strength}`
    if (seen.has(id)) continue
    seen.add(id)

    const from = nodeById.get(source)
    const to = nodeById.get(target)
    result.push({
      id,
      source,
      target,
      strength,
      path: dependencyPath(from, to),
      active: from.state === 'running' && to.state === 'running',
    })
  }

  return result
}
