import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { parseScripts, readScripts } from './config'

test('reads command mappings with optional valid colors and preserves string scripts', () => {
  assert.deepEqual(
    parseScripts(
      'scripts:\n  Dev:\n    command: pnpm dev\n    color: "#22C55E"\n  Build:\n    command: pnpm build\n  Old: echo yes\n  Bad color:\n    command: echo ok\n    color: red\n'
    ),
    [
      { name: 'Dev', command: 'pnpm dev', color: '#22C55E' },
      { name: 'Build', command: 'pnpm build' },
      { name: 'Old', command: 'echo yes' },
      { name: 'Bad color', command: 'echo ok' }
    ]
  )
})

test('reads every non-empty string under scripts, in file order', () => {
  const source = [
    'scripts:',
    '  setup: |',
    '    pnpm install',
    '    pnpm build',
    '  archive: echo bye',
    '  lint: "pnpm lint"',
    '  empty: "   "',
    '  nested:',
    '    not: a string',
    'defaultTabs:',
    '  - title: Agent'
  ].join('\n')
  assert.deepEqual(parseScripts(source), [
    { name: 'setup', command: 'pnpm install\npnpm build' },
    { name: 'archive', command: 'echo bye' },
    { name: 'lint', command: 'pnpm lint' }
  ])
})

test('an empty file or one without scripts has none', () => {
  assert.deepEqual(parseScripts(''), [])
  assert.deepEqual(parseScripts('worktree:\n  sharedDirectories: [.cache]\n'), [])
})

test('refuses what Orca refuses: duplicate keys, a non-mapping root or scripts', () => {
  assert.throws(() => parseScripts('scripts:\n  setup: a\n  setup: b\n'))
  assert.throws(() => parseScripts('- a\n- b\n'), /top level/)
  assert.throws(() => parseScripts('scripts:\n  - pnpm install\n'), /must be a mapping/)
})

test('enforces the configuration size limit in bytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'orca-config-test-'))
  const path = join(dir, 'orca.yaml')
  try {
    const prefix = 'scripts:\n  Test: echo ok\n#'
    await writeFile(path, prefix + 'a'.repeat(256 * 1024 - Buffer.byteLength(prefix)))
    assert.deepEqual((await readScripts(dir))?.scripts, [{ name: 'Test', command: 'echo ok' }])
    await writeFile(path, `${prefix}${'a'.repeat(256 * 1024 - Buffer.byteLength(prefix) + 1)}`)
    await assert.rejects(() => readScripts(dir), /larger than the 256 KiB/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
