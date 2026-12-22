import test from 'node:test'
import assert from 'node:assert/strict'
import {
  dashboardInventoryViewState,
  shouldFetchInitialServiceStatus,
  summarizeDashboardServices,
} from '../helper/dashboardStatus.js'
import { serviceHealthLabel } from '../helper/serviceHealth.js'

test('a connected status stream supplies service cards without individual HTTP refreshes', () => {
  const statusByName = new Map([['Plex', { status: 'running', healthy: true, health_status: 'healthy' }]])

  assert.equal(shouldFetchInitialServiceStatus('connected', 'Plex', statusByName), false)
  assert.equal(shouldFetchInitialServiceStatus('connecting', 'Plex', statusByName), true)
  assert.equal(shouldFetchInitialServiceStatus('connected', 'Jellyfin', statusByName), true)
  assert.equal(shouldFetchInitialServiceStatus('connected', '', statusByName), true)
})

test('a status snapshot without health data falls back to the service health endpoint', () => {
  const statusByName = new Map([
    ['Plex', { status: 'running', healthy: null, health_status: null }],
    ['Jellyfin', { status: 'running' }],
  ])

  assert.equal(shouldFetchInitialServiceStatus('connected', 'Plex', statusByName), true)
  assert.equal(shouldFetchInitialServiceStatus('connected', 'Jellyfin', statusByName), true)
  assert.equal(
    shouldFetchInitialServiceStatus(
      'connected',
      'Navidrome',
      new Map([['Navidrome', { status: 'running', health_status: 'starting' }]]),
    ),
    false,
  )
})

test('dashboard summary counts service state and degraded health explicitly', () => {
  const services = [
    { process_name: 'Plex' },
    { process_name: 'Jellyfin' },
    { process_name: 'Sonarr' },
    { process_name: 'Radarr' },
    { process_name: 'Lidarr' },
  ]
  const statusByName = new Map([
    ['Plex', { status: 'running', health_status: 'healthy' }],
    ['Jellyfin', { status: 'running', health_status: 'degraded' }],
    ['Sonarr', { status: 'stopped' }],
    ['Radarr', { status: 'running', health_status: 'starting' }],
  ])

  assert.deepEqual(summarizeDashboardServices(services, statusByName), {
    total: 5,
    running: 2,
    stopped: 1,
    starting: 1,
    attention: 1,
    unknown: 1,
  })
})

test('running services use boolean health as a fallback, matching the cards', () => {
  const statuses = new Map([
    ['Plex', { status: 'running', healthy: false }],
    ['Sonarr', { status: 'running', healthy: false, health_status: 'starting' }],
    ['Radarr', { status: 'running', healthy: false, health_status: 'healthy' }],
  ])
  const services = [...statuses.keys()].map(process_name => ({ process_name }))
  const summary = summarizeDashboardServices(services, statuses)
  assert.equal(summary.attention, 1)
  assert.equal(summary.running, 2)
  assert.equal(summary.starting, 1)
})

test('dashboard inventory distinguishes loading, failure, empty, and ready states', () => {
  assert.equal(dashboardInventoryViewState({ loading: true }), 'loading')
  assert.equal(dashboardInventoryViewState({ error: true }), 'error')
  assert.equal(dashboardInventoryViewState({ loaded: true, enabledCount: 0 }), 'empty')
  assert.equal(dashboardInventoryViewState({ loaded: true, enabledCount: 3 }), 'ready')

  // A failed refresh keeps a previously loaded inventory visible.
  assert.equal(
    dashboardInventoryViewState({ loaded: true, error: true, enabledCount: 3 }),
    'ready',
  )
})

test('service health has a readable label for every card state', () => {
  assert.deepEqual(
    ['healthy', 'degraded', 'starting', 'unhealthy', null].map(serviceHealthLabel),
    ['Healthy', 'Degraded', 'Starting', 'Unhealthy', 'Unknown'],
  )
})
