import assert from 'node:assert/strict'
import test from 'node:test'
import { canAddInstance, instanceError } from '../helper/instanceSetup.js'

test('instance tools follow the onboarding catalog, including the legacy automation choice', () => {
  const caps = { cleanuparr_managed_service: true, kometa_onboarding_instances: true }
  for (const key of ['radarr','sonarr','lidarr','whisparr','prowlarr','seerr','cleanuparr','profilarr','kometa']) assert.equal(canAddInstance(key, caps), true)
  for (const key of ['rclone','zurg','neutarr','plex']) assert.equal(canAddInstance(key, caps), false)
  assert.equal(canAddInstance('neutarr', {}), true)
  assert.equal(canAddInstance('cleanuparr', {}), false)
  assert.equal(canAddInstance('kometa', {kometa_instances:true}), false)
  assert.ok(instanceError([{instance_name:'Movies'}], {movies:{}}))
})
