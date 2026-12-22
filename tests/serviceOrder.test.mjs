import test from 'node:test'
import assert from 'node:assert/strict'
import { moveServiceInOrder, saveServiceOrderWithRollback } from '../helper/serviceOrder.js'

const services = [
  { process_name: 'Plex' },
  { process_name: 'Sonarr' },
  { process_name: 'Radarr' },
]

test('moves a service one position up or down without mutating the input', () => {
  const movedUp = moveServiceInOrder(services, 'Sonarr', 'up')
  assert.deepEqual(movedUp.map((service) => service.process_name), ['Sonarr', 'Plex', 'Radarr'])
  assert.equal(movedUp[0], services[1])

  const movedDown = moveServiceInOrder(services, 'Sonarr', 'down')
  assert.deepEqual(movedDown.map((service) => service.process_name), ['Plex', 'Radarr', 'Sonarr'])
  assert.deepEqual(services.map((service) => service.process_name), ['Plex', 'Sonarr', 'Radarr'])
})

test('does not move the first or last service beyond the list boundaries', () => {
  assert.equal(moveServiceInOrder(services, 'Plex', 'up'), null)
  assert.equal(moveServiceInOrder(services, 'Radarr', 'down'), null)
})

test('rejects unknown services and directions', () => {
  assert.equal(moveServiceInOrder(services, 'Lidarr', 'up'), null)
  assert.equal(moveServiceInOrder(services, 'Sonarr', 'left'), null)
})

test('keeps the attempted order after a successful preference save', async () => {
  const nextOrder = [services[1], services[0], services[2]]
  const previousOrder = services
  let saveCalls = 0
  const result = await saveServiceOrderWithRollback({
    nextOrder,
    previousOrder,
    save: async () => { saveCalls += 1 },
  })

  assert.equal(saveCalls, 1)
  assert.equal(result.saved, true)
  assert.equal(result.order, nextOrder)
})

test('returns the saved order for rollback when preference persistence fails', async () => {
  const nextOrder = [services[1], services[0], services[2]]
  const previousOrder = services
  const result = await saveServiceOrderWithRollback({
    nextOrder,
    previousOrder,
    save: async () => { throw new Error('offline') },
  })

  assert.equal(result.saved, false)
  assert.equal(result.order, previousOrder)
  assert.match(result.error.message, /offline/)
})
