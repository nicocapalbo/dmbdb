import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('hook setup is repeatable, detects drift and preserves custom hooks', { skip: process.platform === 'win32' }, t => {
  const cwd = mkdtempSync(join(tmpdir(), 'dmbdb-hooks-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY']) delete env[key]
  const options = { cwd, env, stdio: 'pipe' }
  const script = fileURLToPath(new URL('../scripts/git-hooks.sh', import.meta.url))
  const run = (...args) => execFileSync('sh', [script, ...args], options)
  execFileSync('git', ['init', '--quiet'], options)
  assert.throws(() => run('--check'))
  run()
  run()
  run('--check')
  const path = join(cwd, '.git/hooks/pre-push')
  writeFileSync(path, 'custom')
  assert.throws(() => run(), /Preserving existing/)
  assert.equal(readFileSync(path, 'utf8'), 'custom')
  execFileSync('git', ['config', 'core.hooksPath', 'custom'], options)
  assert.throws(() => run(), /Custom core.hooksPath/)
})
