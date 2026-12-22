import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildProcessMapEdges,
  buildProcessMapNodes,
  layoutProcessMapNodes,
} from '../helper/processMap.js'

test('builds a safe inventory using live health and graph-only processes', () => {
  const processes = [
    { process_name: 'Sonarr', config_key: 'sonarr', enabled: true, config: { api_key: 'hidden' } },
    { process_name: 'Radarr', config_key: 'radarr', config: { enabled: false } },
  ]
  const statuses = new Map([
    ['Sonarr', { status: 'running', health_status: 'degraded', health_reason: 'Indexer lagged' }],
    ['Radarr', { status: 'stopped', healthy: false, health_status: 'unhealthy' }],
  ])
  const graph = {
    nodes: [
      { id: 'Sonarr', process_name: 'Sonarr', state: 'running' },
      { id: 'Prowlarr', process_name: 'Prowlarr', key: 'prowlarr', state: 'running' },
    ],
  }

  const nodes = buildProcessMapNodes(processes, statuses, graph)

  assert.deepEqual(nodes.map((node) => node.processName), ['Prowlarr', 'Radarr', 'Sonarr'])
  assert.equal(nodes.find((node) => node.id === 'Sonarr').state, 'degraded')
  assert.equal(nodes.find((node) => node.id === 'Radarr').state, 'disabled')
  assert.equal(nodes.find((node) => node.id === 'Prowlarr').configured, false)
  assert.equal(JSON.stringify(nodes).includes('hidden'), false)
})

test('Clyde aliases display the modern name while retaining exact process identifiers', () => {
  const nodes = buildProcessMapNodes([
    { process_name: 'CLI Debrid Main', config_key: 'cli_debrid', enabled: true },
    { process_name: 'Clyde Archive', config_key: 'clyde', enabled: true },
  ])
  assert.deepEqual(nodes.map(node => [node.id, node.processName, node.label]), [
    ['Clyde Archive', 'Clyde Archive', 'Clyde Archive'],
    ['CLI Debrid Main', 'CLI Debrid Main', 'Clyde Main'],
  ])
})

test('lays out every service in a stable four-column network', () => {
  const nodes = buildProcessMapNodes([
    { process_name: 'Zeta', enabled: true },
    { process_name: 'Alpha', enabled: true },
    { process_name: 'Beta', enabled: true },
    { process_name: 'Gamma', enabled: true },
    { process_name: 'Delta', enabled: true },
  ])

  const layout = layoutProcessMapNodes(nodes)

  assert.equal(layout.nodes.length, 5)
  assert.deepEqual(layout.nodes.slice(0, 4).map((node) => node.x), [150, 416, 682, 948])
  assert.equal(layout.nodes[4].row, 1)
  assert.equal(layout.busRows.length, 2)
  assert.equal(layout.height, 520)
})

test('maps unique dependency edges only when both services are visible', () => {
  const layout = layoutProcessMapNodes(buildProcessMapNodes([
    { process_name: 'Prowlarr', enabled: true },
    { process_name: 'Sonarr', enabled: true },
  ], new Map([
    ['Prowlarr', { status: 'running' }],
    ['Sonarr', { status: 'running' }],
  ])))
  const edges = buildProcessMapEdges([
    { source: 'Prowlarr', target: 'Sonarr', strength: 'hard_runtime' },
    { source: 'Prowlarr', target: 'Sonarr', strength: 'hard_runtime' },
    { source: 'Missing', target: 'Sonarr', strength: 'soft_linkage' },
  ], layout.nodes)

  assert.equal(edges.length, 1)
  assert.equal(edges[0].active, true)
  assert.match(edges[0].path, /^M 251 337 C .*315 337$/)
})

test('the arrow runs from Seerr to Plex and stops outside the Plex shell', () => {
  const edge = { source: 'Seerr Main', target: 'Plex Media Server', strength: 'soft_linkage' }
  const nodes = [{ id: edge.source, x: 416, y: 453 }, { id: edge.target, x: 150, y: 337 }]
  const [link] = buildProcessMapEdges([edge], nodes)
  assert.match(link.path, /^M [\d.]+ 419 C .*, [\d.]+ 371$/)
})
