import { serviceDisplayName } from './cliDebridIdentity.js'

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
      label: serviceDisplayName(service) || processName,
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
      label: serviceDisplayName({ config_key: graphNode?.key, process_name: graphNode?.label || graphNode?.process_name || processName }) || String(graphNode?.label || graphNode?.process_name || processName),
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

export const layoutProcessMapNodes = (nodes = [], options = {}) => {
  const columns = Math.max(1, Number(options.columns) || PROCESS_MAP_COLUMNS)
  const columnGap = Number(options.columnGap) || 266
  const rowGap = Number(options.rowGap) || 116
  const originX = Number(options.originX) || 150
  const originY = Number(options.originY) || 337
  const rows = Math.ceil(nodes.length / columns)
  const laidOutNodes = nodes.map((node, index) => {
    const row = Math.floor(index / columns)
    const column = index % columns
    return {
      ...node,
      x: originX + column * columnGap,
      y: originY + row * rowGap,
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
    width: Number(options.width) || PROCESS_MAP_WIDTH,
    height: Number(options.height) || Math.max(520, 272 + rows * rowGap),
    nodes: laidOutNodes,
    busRows,
  }
}

// DUMB reports dependency/provider → consumer. Keep the arrowhead outside the
// consumer's 192 × 68 shell, even when both services occupy the same row.
const dependencyPath = (from, to) => {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const distance = Math.hypot(dx, dy) || 1
  const ux = dx / distance
  const uy = dy / distance
  const cardHalfWidth = 101
  const cardHalfHeight = 34
  const startDistance = Math.min(cardHalfWidth / Math.max(Math.abs(ux), .001), cardHalfHeight / Math.max(Math.abs(uy), .001))
  const endDistance = startDistance
  const startX = from.x + ux * startDistance
  const startY = from.y + uy * startDistance
  const endX = to.x - ux * endDistance
  const endY = to.y - uy * endDistance
  const bend = Math.min(115, distance * .16) * (String(from.id || '') < String(to.id || '') ? 1 : -1)
  const curveX = -uy * bend
  const curveY = ux * bend
  return `M ${startX} ${startY} C ${startX + dx * .28 + curveX} ${startY + dy * .28 + curveY}, ${endX - dx * .28 + curveX} ${endY - dy * .28 + curveY}, ${endX} ${endY}`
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
      classification: edge?.classification === 'linkage' ? 'linkage' : 'hard',
      signals: [...new Set((Array.isArray(edge?.signals) ? edge.signals : []).map(value => String(value || '').trim()).filter(Boolean))],
      path: dependencyPath(from, to),
      active: from.state === 'running' && to.state === 'running',
    })
  }

  return result
}

export const buildProcessMapClusters = (nodes = [], edges = []) => {
  const nodeById = new Map((Array.isArray(nodes) ? nodes : []).map(node => [node.id, node]))
  const parent = new Map([...nodeById.keys()].map(id => [id, id]))
  const find = id => {
    let root = id
    while (parent.get(root) !== root) root = parent.get(root)
    while (parent.get(id) !== id) {
      const next = parent.get(id)
      parent.set(id, root)
      id = next
    }
    return root
  }
  const groups = new Map()

  for (const edge of Array.isArray(edges) ? edges : []) {
    const source = String(edge?.source || '').trim()
    const target = String(edge?.target || '').trim()
    if (!parent.has(source) || !parent.has(target) || source === target) continue
    parent.set(find(target), find(source))
  }

  for (const edge of Array.isArray(edges) ? edges : []) {
    const source = String(edge?.source || '').trim()
    const target = String(edge?.target || '').trim()
    if (!parent.has(source) || !parent.has(target) || source === target) continue
    const root = find(source)
    if (!groups.has(root)) groups.set(root, { nodeIds: new Set(), edgeIds: new Set() })
    const group = groups.get(root)
    group.nodeIds.add(source)
    group.nodeIds.add(target)
    group.edgeIds.add(`${source}\u0000${target}`)
  }

  return [...groups.values()]
    .map(group => ({
      id: [...group.nodeIds].sort().join('\u0000'),
      nodes: [...group.nodeIds].map(id => nodeById.get(id)).filter(Boolean).sort((a, b) => a.label.localeCompare(b.label)),
      edgeCount: group.edgeIds.size,
    }))
    .filter(group => group.nodes.length > 1)
    .sort((a, b) => b.nodes.length - a.nodes.length || a.nodes[0].label.localeCompare(b.nodes[0].label))
}
