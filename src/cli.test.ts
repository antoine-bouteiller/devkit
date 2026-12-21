import assert from 'node:assert/strict'
import type { ExecFileOptions } from 'node:child_process'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const cli = fileURLToPath(new URL('cli.ts', import.meta.url))
const errorText = 'Commit message must follow Conventional Commits: type(scope)?: subject'
const scratch = await mkdtemp(join(tmpdir(), 'devkit-cli-'))

// `exit` listeners must be synchronous; `beforeExit` fires once the test runner has drained.
process.once('beforeExit', async () => {
  await rm(scratch, { force: true, recursive: true })
})

// Resolves instead of rejecting on a nonzero exit, so tests can assert on the status.
const run = async (args: string[], options: ExecFileOptions) =>
  await new Promise<{ status: number | string | null | undefined; stderr: string; stdout: string }>((resolve) => {
    execFile(process.execPath, args, { ...options, encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ status: error === null ? 0 : error.code, stderr, stdout })
    })
  })

const runCli = async (args: string[], cwd = scratch) => await run([cli, ...args], { cwd })

const checkMessage = async (message: string) => {
  const file = join(await mkdtemp(join(scratch, 'msg-')), 'COMMIT_EDITMSG')
  await writeFile(file, message)
  return await runCli(['commit-msg', file])
}

await test('commit-msg accepts conventional subjects, merges, and autosquash commits', async () => {
  const messages = ['feat(api): add x', 'fix!: y', 'fixup! feat: x', "Merge branch 'main'", 'chore: a\n\nbody without a type\n']
  const results = await Promise.all(messages.map(checkMessage))
  for (const [index, { status }] of results.entries()) {
    assert.equal(status, 0, messages[index])
  }
})

await test('commit-msg rejects a first line that is not a conventional subject', async () => {
  const messages = ['update stuff', 'Feat: x', 'feat: ', 'wip\nfeat: x']
  const results = await Promise.all(messages.map(checkMessage))
  for (const [index, { status, stderr }] of results.entries()) {
    assert.equal(status, 1, messages[index])
    assert.ok(stderr.includes(errorText), messages[index])
  }
})

await test('commit-msg checks every subject in a git range', async (context) => {
  const repo = await mkdtemp(join(scratch, 'repo-'))
  const git = async (...args: string[]) => {
    const { stdout } = await promisify(execFile)('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: repo,
      encoding: 'utf8',
    })
    return stdout.trim()
  }
  await git('init', '-q')
  await git('commit', '-q', '--allow-empty', '-m', 'chore: root')
  const root = await git('rev-parse', 'HEAD')
  await git('commit', '-q', '--allow-empty', '-m', 'chore: a')
  const valid = await git('rev-parse', 'HEAD')
  await git('commit', '-q', '--allow-empty', '-m', 'wip')

  await context.test('accepts a range of conforming subjects', async () => {
    const { status } = await runCli(['commit-msg', '--from', root, '--to', valid], repo)
    assert.equal(status, 0)
  })

  await context.test('rejects a range with a nonconforming subject and names it', async () => {
    const result = await runCli(['commit-msg', '--from', root, '--to', 'HEAD'], repo)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /^wip$/m)
    assert.doesNotMatch(result.stderr, /chore: a/)
  })

  await context.test('rejects a range containing an empty commit message', async () => {
    const from = await git('rev-parse', 'HEAD')
    await git('commit', '-q', '--allow-empty', '--allow-empty-message', '-m', '')
    const result = await runCli(['commit-msg', '--from', from, '--to', 'HEAD'], repo)
    assert.equal(result.status, 1)
    assert.ok(result.stderr.includes(errorText))
  })
})

await test('knip runs the pinned version even when PATH contains another knip', async () => {
  const { dependencies } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const bin = await mkdtemp(join(scratch, 'bin-'))
  await writeFile(join(bin, 'knip'), '#!/bin/sh\nprintf "0.0.0-fake\\n"\n', { mode: 0o755 })
  const result = await run([cli, 'knip', '--version'], {
    cwd: scratch,
    env: { ...process.env, PATH: [bin, dirname(process.execPath)].join(delimiter) },
  })
  assert.equal(result.status, 0)
  assert.equal(result.stdout.trim(), dependencies.knip)
})

await test('knip exits with the knip exit code', async () => {
  // Knip exits 2 on a fatal error, here a directory without package.json.
  const { status } = await runCli(['knip'])
  assert.equal(status, 2)
})
