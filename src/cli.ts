#!/usr/bin/env node
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs, promisify } from 'node:util'

const commitPattern =
  /^(?:(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([^)]+\))?!?: .+|(?:Merge|Revert|fixup!|squash!|amend!) )/
const commitError = 'Commit message must follow Conventional Commits: type(scope)?: subject\n'
const usage = 'Usage: devkit commit-msg <file> | devkit commit-msg --from <sha> --to <sha> | devkit knip [...args]\n'

const firstLine = (message: string) => message.split('\n', 1)[0] ?? ''

const readMessages = async (args: string[]) => {
  const { positionals, values } = parseArgs({ allowPositionals: true, args, options: { from: { type: 'string' }, to: { type: 'string' } } })
  if (values.from !== undefined && values.to !== undefined) {
    const { stdout: log } = await promisify(execFile)('git', ['log', '-z', '--format=%B', `${values.from}..${values.to}`], { encoding: 'utf8' })
    return log.split('\0').slice(0, -1)
  }
  const [file] = positionals
  if (file === undefined) {
    return undefined
  }
  return [await readFile(file, 'utf8')]
}

const checkCommitMessages = async (args: string[]) => {
  const messages = await readMessages(args)
  if (messages === undefined) {
    process.stderr.write(usage)
    return 1
  }
  const invalid = messages.map(firstLine).filter((subject) => !commitPattern.test(subject))
  if (invalid.length === 0) {
    return 0
  }
  process.stderr.write(commitError + invalid.map((subject) => `${subject}\n`).join(''))
  return 1
}

const runKnip = async (args: string[]) => {
  // Resolved from this file, so the knip pinned in devkit's dependencies runs even if the project installs another.
  const bin = fileURLToPath(new URL('../bin/knip.js', import.meta.resolve('knip')))
  const [code] = await once(spawn(process.execPath, [bin, ...args], { stdio: 'inherit' }), 'close')
  return typeof code === 'number' ? code : 1
}

const [command, ...args] = process.argv.slice(2)

if (command === 'commit-msg') {
  process.exitCode = await checkCommitMessages(args)
} else if (command === 'knip') {
  process.exitCode = await runKnip(args)
} else {
  process.stderr.write(usage)
  process.exitCode = 1
}
