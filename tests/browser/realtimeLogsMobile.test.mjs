import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium, firefox } from 'playwright'
import { buildVueComponentHarness } from '../support/vueComponentHarness.mjs'

const entry = `
import { createApp, computed, ref } from 'vue'
import Logs from '~/pages/rtl/index.vue'
import { useProcessesStore } from '~/stores/processes.js'
Object.assign(globalThis, { computed, ref, useProcessesStore })
const app = createApp(Logs)
app.mount('#app')
globalThis.dispose = () => app.unmount()
`
const modules = {
  '~/stores/processes.js': "export const useProcessesStore=()=>({projectName:'DUMB',enabledProcesses:[{process_name:'LongService'.repeat(12)}]})",
  '~/stores/ui.js': 'export const useUiStore=()=>({loadLogTimestampFormat(){}})',
  '~/composables/useWebSocket.js': 'export const useWebSocket=()=>({on(fn){globalThis.emitLog=fn;return ()=>delete globalThis.emitLog}})',
}

for (const engine of [chromium, firefox]) {
  test(engine.name() + ' narrow realtime logs wrap events and keep filters usable', async t => {
    const browser = await engine.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    const source = await readFile(new URL('../../pages/rtl/index.vue', import.meta.url), 'utf8')
    const css = source.split('<style scoped>')[1].split('</style>')[0].replaceAll(/:deep\((\w+)\)/g, '$1')
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ content: '*{box-sizing:border-box}body{margin:0}.rtl-page{display:flex;flex-direction:column}.rtl-log-panel{overflow:auto;flex-grow:1}table{width:100%}.sr-only{position:absolute;clip-path:inset(50%)}' + css })
    await page.addScriptTag({ type:'module', content: await buildVueComponentHarness(entry, { modules }) })
    await page.waitForFunction(() => !!globalThis.emitLog)
    await page.evaluate(() => {
      for (let i=0;i<20;i++) emitLog('2026-01-01 10:00:00 - WARNING - '+ 'LongService'.repeat(12) +' subprocess: '+ 'x'.repeat(180)+i)
    })
    await page.locator('.rtl-log-message').last().waitFor()
    for (const width of [320,344,375,430]) {
      await page.setViewportSize({width,height:720})
      await page.getByText('Filters',{exact:true}).click()
      await page.locator('select').last().selectOption({index:1})
      assert.ok(await page.evaluate(() => ['html','.rtl-page','.rtl-toolbar','.rtl-log-panel','.rtl-log-message','.rtl-log-process'].every(selector => {
        const el=document.querySelector(selector)
        return el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1
      })))
      await page.getByText('Filters',{exact:true}).click()
      await page.getByLabel('Pause logs').click()
      await page.getByLabel('Resume logs').click()
      assert.equal(await page.locator('.rtl-log-message').count(),20)
    }
    await page.setViewportSize({width:1280,height:800})
    assert.equal(await page.locator('select').last().isVisible(),true)
    assert.equal(await page.locator('.rtl-log-row').first().evaluate(el=>getComputedStyle(el).display),'table-row')
    assert.equal(await page.evaluate(()=>{dispose();return typeof globalThis.emitLog}), 'undefined')
  })
}
