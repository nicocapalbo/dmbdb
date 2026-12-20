import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import { compileScript, parse } from 'vue/compiler-sfc'

const source = fs.readFileSync(new URL('../components/ServiceCard.vue', import.meta.url), 'utf8')
const { descriptor } = parse(source)
const script = compileScript(descriptor, { id: 'service-card-database-health-score' })
const names = new Set(['databaseHealthBadgeLabel', 'databaseHealthTitle'])
const declarations = script.scriptSetupAst.filter(statement => statement.type === 'VariableDeclaration'
  && statement.declarations.some(declaration => names.has(declaration.id.name)))
assert.equal(declarations.length, 2, 'Use the actual ServiceCard score producers')
const producers = declarations.map(statement => descriptor.scriptSetup.content.slice(statement.start, statement.end)).join('\n')

const presentation = databaseHealth => vm.runInNewContext(producers + '\n;({ label: databaseHealthBadgeLabel.value, title: databaseHealthTitle.value })', {
  props: { databaseHealth }, computed: getter => ({ value: getter() }),
})

test('unobserved external PostgreSQL health never becomes a measured zero', () => {
  for (const score of [null, undefined]) {
    const result = presentation({ pressure: 'unknown', score, provider: 'postgres', probe_notice: 'External provider is not queried.' })
    assert.equal(result.label, 'DB Unknown')
    assert.match(result.title, /Score: -\/100/)
    assert.doesNotMatch(result.title, /Score: 0\/100/)
  }
})

test('an explicitly measured zero and finite scores retain their actual values', () => {
  for (const score of [0, 23]) {
    const result = presentation({ pressure: 'healthy', score })
    assert.equal(result.label, 'DB Healthy ' + score)
    assert.match(result.title, new RegExp('Score: ' + score + '/100'))
  }
})

test('nonfinite database scores remain unknown rather than an invented measurement', () => {
  for (const score of [NaN, Infinity, -Infinity]) {
    const result = presentation({ pressure: 'unknown', score })
    assert.equal(result.label, 'DB Unknown')
    assert.match(result.title, /Score: -\/100/)
  }
})
