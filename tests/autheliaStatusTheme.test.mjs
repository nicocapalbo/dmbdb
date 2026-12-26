import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const component = readFileSync(new URL('../components/AutheliaIntegrationPanel.vue', import.meta.url), 'utf8')
const themeCss = readFileSync(new URL('../assets/css/main.css', import.meta.url), 'utf8')

const readThemeColor = (themeName, variable) => {
  const selector = themeName === 'dark'
    ? /:root,\s*\[data-appearance-theme='dark'\]\s*\{([^}]+)\}/
    : new RegExp(`\\[data-appearance-theme='${themeName}'\\]\\s*\\{([^}]+)\\}`)
  const declaration = themeCss.match(selector)?.[1]
  assert.ok(declaration, `theme block exists for ${themeName}`)
  const color = declaration.match(new RegExp(`--app-${variable}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1]
  assert.ok(color, `${variable} is defined for ${themeName}`)
  return color
}

const readStatusMix = (className, expectedTone) => {
  const rule = component.match(new RegExp(`\\.${className}\\s*\\{([^}]+)\\}`))?.[1]
  assert.ok(rule, `${className} style exists`)
  const match = rule.match(/color:\s*color-mix\(in srgb,\s*var\(--app-text\)\s+(\d+)%,\s*var\(--app-(warning|danger)\)\);/)
  assert.ok(match, `${className} blends its theme text color with a semantic color`)
  assert.equal(match[2], expectedTone)
  return Number(match[1]) / 100
}

const rgb = hex => hex.match(/[0-9a-f]{2}/gi).map(channel => Number.parseInt(channel, 16))
const mix = (foreground, accent, foregroundShare) => rgb(foreground).map((channel, index) =>
  channel * foregroundShare + rgb(accent)[index] * (1 - foregroundShare),
)
const luminance = channels => {
  const linear = channels.map(value => {
    const channel = value / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}
const contrastRatio = (foreground, background) => {
  const values = [luminance(foreground), luminance(rgb(background))].sort((a, b) => b - a)
  return (values[0] + 0.05) / (values[1] + 0.05)
}

test('Authelia unknown-status diagnostics keep readable contrast in light and dark themes', () => {
  const headingShare = readStatusMix('authelia-status-heading', 'warning')
  const errorShare = readStatusMix('authelia-status-error', 'danger')

  for (const themeName of ['light', 'dark']) {
    const text = readThemeColor(themeName, 'text')
    const background = readThemeColor(themeName, 'bg-soft')
    const heading = mix(text, readThemeColor(themeName, 'warning'), headingShare)
    const error = mix(text, readThemeColor(themeName, 'danger'), errorShare)

    assert.ok(contrastRatio(heading, background) >= 4.5, `${themeName} heading contrast is at least 4.5:1`)
    assert.ok(contrastRatio(error, background) >= 4.5, `${themeName} error contrast is at least 4.5:1`)
  }

  assert.match(component, /Retry status/)
})
