import test from 'node:test'
import assert from 'node:assert/strict'
import { serviceSymbol, serviceBrandUrl } from '../helper/serviceBrands.js'

test('neutral service symbols use configuration identity without adding brand images', () => {
  for (const [key, symbol] of [['radarr', 'movie'], ['sonarr', 'tv'], ['navidrome', 'headphones'], ['cli_debrid', 'terminal'], ['clyde', 'terminal'], ['unknown', 'deployed_code']]) {
    assert.equal(serviceSymbol({ config_key: key, process_name: 'Custom instance' }), symbol)
  }
  assert.equal(serviceBrandUrl({ config_key: 'radarr' }), '/images/service-logos/radarr-upstream.svg')
})
