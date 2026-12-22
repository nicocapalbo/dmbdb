import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium, firefox } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

const code = await buildVueComponentHarness(`
  import { createApp } from 'vue'
  import Modal from '~/components/ServiceResetModal.vue'
  createApp(Modal, { processName: 'NeutArr InfiniDysk' }).mount('#app')
`, { modules: {
  '~/services/useService.js': 'export default () => ({ processService: window.service })',
} })

for (const engine of [chromium, firefox]) {
  test(engine.name() + ': keep-files removal needs an advertised custom instance and its own confirmation', async () => {
    const browser = await engine.launch()
    try {
      for (const supported of [false, true]) {
        const page = await browser.newPage()
        await page.setContent('<div id="app"></div>')
        await page.evaluate(supported => {
          window.service = {
            previewServiceReset: async (process_name, action) => ({
              process_name, action, confirmation: process_name, preview_token: action + '-token',
              config_action: action === 'detach' ? 'remove_instance' : 'reset_to_defaults',
              ...(supported ? { can_detach: true } : {}),
            }),
            resetService: async (...args) => { window.sent = args },
          }
        }, supported)
        await page.addScriptTag({ type: 'module', content: code })
        const field = page.getByRole('textbox')
        await field.fill('NeutArr InfiniDysk')
        const detach = page.getByRole('radio', { name: /Remove instance, keep files/ })
        assert.equal(await detach.count(), supported ? 1 : 0)
        if (supported) {
          await detach.check()
          const submit = page.getByRole('button', { name: /Remove instance/ })
          await submit.waitFor()
          assert.equal(await field.inputValue(), '')
          assert.ok(await submit.isDisabled())
          await field.fill('NeutArr InfiniDysk')
          await submit.click()
          assert.deepEqual(await page.evaluate(() => window.sent), [
            'NeutArr InfiniDysk', 'detach', 'NeutArr InfiniDysk', 'detach-token',
          ])
        }
        await page.close()
      }
    } finally { await browser.close() }
  })
}
