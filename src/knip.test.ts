import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

import type { KnipConfig } from 'knip'

import { defineKnipConfig } from './index.ts'

const originalCwd = process.cwd()
let scratch = ''

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'devkit-knip-'))
  process.chdir(scratch)
  await writeFile('package.json', '{}')
})

afterEach(async () => {
  process.chdir(originalCwd)
  await rm(scratch, { force: true, recursive: true })
})

const resolveConfig = async (config: KnipConfig, production = false) => {
  const wrapped = defineKnipConfig(config)
  return await (typeof wrapped === 'function' ? wrapped({ production }) : wrapped)
}

await test('Vite+ projects get hook files without an ignored oxlint binary', async () => {
  const expected = {
    husky: { config: ['.vite-hooks/pre-commit', '.vite-hooks/commit-msg'] },
    includeEntryExports: true,
    tags: ['-lintignore'],
  }
  await writeFile('package.json', JSON.stringify({ dependencies: { 'vite-plus': 'latest' } }))
  assert.deepEqual(await resolveConfig({}), expected)
  await writeFile('package.json', JSON.stringify({ devDependencies: { 'vite-plus': 'latest' } }))
  assert.deepEqual(await resolveConfig({}), expected)
})

await test('Vite+ defaults use the project in the requested directory', async () => {
  await mkdir('app')
  await writeFile('app/package.json', JSON.stringify({ dependencies: { 'vite-plus': 'latest' } }))
  const wrapped = defineKnipConfig({})
  const config = await (typeof wrapped === 'function' ? wrapped({ directory: 'app' }) : wrapped)
  assert.deepEqual(config, {
    husky: { config: ['.vite-hooks/pre-commit', '.vite-hooks/commit-msg'] },
    includeEntryExports: true,
    tags: ['-lintignore'],
  })
})

await test('projects without Vite+ ignore the oxlint binary', async () => {
  const config = await resolveConfig({})
  assert.deepEqual(config, {
    ignoreBinaries: ['oxlint'],
    includeEntryExports: true,
    tags: ['-lintignore'],
  })
})

await test('project arrays extend defaults in order', async () => {
  const config = await resolveConfig({ ignoreBinaries: ['fmt'], tags: ['-generated'] })
  assert.deepEqual(config.ignoreBinaries, ['oxlint', 'fmt'])
  assert.deepEqual(config.tags, ['-lintignore', '-generated'])
})

await test('project scalars and objects replace defaults without a deep merge', async () => {
  await writeFile('package.json', JSON.stringify({ devDependencies: { 'vite-plus': 'latest' } }))
  const config = await resolveConfig({ husky: { entry: ['hooks.ts'] }, includeEntryExports: false })
  assert.equal(config.includeEntryExports, false)
  assert.deepEqual(config.husky, { entry: ['hooks.ts'] })
})

await test('function configs receive knip options and their async result is merged', async () => {
  const config = await resolveConfig(async (options) => {
    await Promise.resolve()
    assert.deepEqual(options, { production: true })
    return { entry: options.production ? ['src/main.ts'] : ['src/**/*.ts'], tags: ['-generated'] }
  }, true)
  assert.deepEqual(config, {
    entry: ['src/main.ts'],
    ignoreBinaries: ['oxlint'],
    includeEntryExports: true,
    tags: ['-lintignore', '-generated'],
  })
})
