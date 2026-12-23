import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium, firefox } from 'playwright'
import { createOnboardingBrowserFixture } from '../support/onboardingBrowserFixture.mjs'

for (const type of [chromium, firefox]) {
  test(type.name() + ': sports replay setup follows the backend catalog and keeps companion flags scoped', { timeout: 90000 }, async () => {
    const fixture = await createOnboardingBrowserFixture()
    let browser
    try {
      browser = await type.launch({ headless: true })
      for (const advertised of [false, true]) {
        const page = await browser.newPage()
        const keys = ['sonarr', 'radarr', 'prowlarr', 'plex', 'decypharr', 'seerr', 'profilarr']
        if (advertised) keys.push('sportarr')
        const coreCatalog = keys.map(key => ({ key, name: key, supports_instances: key.endsWith('arr'), dependencies: [], service_options: {} }))
        await page.addInitScript(input => { window.__onboardingFixtureInput = input }, { step: 'core', coreCatalog, capabilities: {}, config: {} })
        await page.goto(fixture.origin)
        const apply = page.getByRole('button', { name: 'Apply recommendations', exact: true })
        await apply.waitFor()
        const sports = page.getByRole('checkbox', { name: /sports replay automation/i })
        assert.equal(await sports.count(), Number(advertised))
        if (advertised) await sports.check()
        await apply.click()
        const state = await page.evaluate(() => window.onboardingFixture.snapshot())
        assert.equal(state.coreServices.some(row => row.name === 'sportarr' && row.instance_name === 'Sports'), advertised)
        if (advertised) assert.deepEqual(state.userServiceOptions['sportarr::Sports'], { core_service: 'decypharr' })
        await page.close()
      }
    } finally {
      await browser?.close()
      await fixture.close()
    }
  })
}
