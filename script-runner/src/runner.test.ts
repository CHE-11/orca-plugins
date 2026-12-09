/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { powershellQuote, prepareRun, runnerScript, shellQuote } from './runner'

test('writes the exit code even when a script exits explicitly', async () => {
  const worktree = realpathSync(mkdtempSync(join(tmpdir(), 'orca-exit-')))
  const statusFile = join(worktree, 'status.txt')
  const command = await prepareRun({
    script: 'exit 7',
    worktreePath: worktree,
    rootPath: worktree,
    statusFile
  })
  try {
    if (process.platform === 'win32') {
      const encoded = command.split(' ').pop() ?? ''
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { stdio: 'pipe' }
      )
    } else {
      execFileSync('bash', ['-c', command], { stdio: 'pipe' })
    }
  } catch {
    /* The nonzero status is expected. */
  }
  assert.equal(readFileSync(statusFile, 'utf8').trim(), '7')
})

test('quotes values for a POSIX shell', () => {
  assert.equal(shellQuote("it's"), `'it'\\''s'`)
  if (process.platform !== 'win32')
    assert.equal(
      execFileSync('bash', ['-c', `printf %s ${shellQuote("a 'b' $c")}`], { encoding: 'utf8' }),
      "a 'b' $c"
    )
})

test('runs the script from the worktree with Orca variables, stops on errors, removes itself', async () => {
  if (process.platform === 'win32') return
  const worktree = realpathSync(mkdtempSync(join(tmpdir(), "wt it's ")))
  const command = await prepareRun({
    script:
      'echo "$PWD|$ORCA_ROOT_PATH|$ORCA_WORKTREE_PATH|$ORCA_WORKSPACE_NAME"\nfalse\necho unreachable',
    worktreePath: worktree,
    rootPath: '/primary'
  })
  const file = command.slice('bash '.length)
  let output = ''
  try {
    execFileSync('bash', ['-c', command], { encoding: 'utf8', stdio: 'pipe' })
  } catch (error) {
    output = String((error as { stdout?: string }).stdout)
  }
  const name = worktree.split('/').pop()
  assert.equal(output, `${worktree}|/primary|${worktree}|${name}\n`)
  assert.equal(existsSync(file.slice(1, -1)), false)
})

test('runs PowerShell scripts with Windows paths and environment', async () => {
  if (process.platform !== 'win32') return
  const worktree = realpathSync(mkdtempSync(join(tmpdir(), "wt it's ")))
  const command = await prepareRun({
    script:
      'Write-Output "$PWD|$env:ORCA_ROOT_PATH|$env:ORCA_WORKTREE_PATH|$env:ORCA_WORKSPACE_NAME"',
    worktreePath: worktree,
    rootPath: "C:\\primary's folder"
  })
  const encoded = command.split(' ').pop() ?? ''
  const invocation = Buffer.from(encoded, 'base64').toString('utf16le')
  const file = invocation.slice(3, -1).replaceAll("''", "'")
  const output = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { encoding: 'utf8' }
  )
  assert.equal(
    output.trim(),
    `${worktree}|C:\\primary's folder|${worktree}|${worktree.split('\\').pop()}`
  )
  assert.equal(existsSync(file), false)
  assert.equal(powershellQuote("it's"), "'it''s'")
})

test('keeps the script text as written', () => {
  const text = runnerScript({ script: 'echo one\necho two', worktreePath: '/w', rootPath: '/r' })
  assert.match(text, /\ncd -- '\/w'\necho one\necho two\n$/)
})
