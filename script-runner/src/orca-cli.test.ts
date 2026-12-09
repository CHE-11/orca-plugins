import { assert, test } from 'orca/testing'
import { cliCandidates, closeTerminal, findCli, openTerminalTab } from './orca-cli'

test('quiet launch omits focus and stop closes the terminal', async () => {
  const calls: string[][] = []
  const run = async (_cli: string, args: string[]) => {
    calls.push(args)
    return JSON.stringify({
      ok: true,
      result: { terminal: { handle: 'term-1', surface: 'visible' } }
    })
  }
  await openTerminalTab('orca', { path: '/w', title: 'dev', command: 'x', quiet: true }, run)
  assert.equal(calls[0]?.includes('--focus'), false)
  await closeTerminal('orca', 'term-1', run)
  assert.deepEqual(calls[1], ['terminal', 'close', '--terminal', 'term-1', '--json'])
  await assert.rejects(
    closeTerminal('orca', 'term-1', async () =>
      JSON.stringify({ ok: false, error: { message: 'cannot close' } })
    ),
    /cannot close/
  )
})

test('looks for the CLI beside the running Orca app, then on PATH, then the default install', () => {
  if (process.platform === 'win32') {
    assert.ok(
      cliCandidates(process.execPath, process.env.PATH).some((path) => path.endsWith('orca.exe'))
    )
    return
  }
  assert.deepEqual(cliCandidates('/Apps/Orca Beta.app/Contents/MacOS/Orca', '/usr/bin:/opt/bin'), [
    '/Apps/Orca Beta.app/Contents/Resources/bin/orca',
    '/usr/bin/orca',
    '/opt/bin/orca',
    '/Applications/Orca.app/Contents/Resources/bin/orca'
  ])
  assert.equal(
    findCli('/usr/local/bin/node', '/a:/b', (path) => path === '/b/orca'),
    '/b/orca'
  )
  assert.equal(
    findCli('/usr/local/bin/node', '', () => false),
    null
  )
})

test('opens a focused tab and reads the handle from the JSON answer', async () => {
  const seen: string[][] = []
  const tab = await openTerminalTab(
    'orca',
    { path: '/w', title: 'dev', command: "bash '/t.sh'" },
    async (_cli, args) => {
      seen.push(args)
      return JSON.stringify({
        ok: true,
        result: { terminal: { handle: 'term_1', surface: 'visible' } }
      })
    }
  )
  assert.deepEqual(tab, { terminalId: 'term_1', visible: true })
  assert.deepEqual(seen, [
    [
      'terminal',
      'create',
      '--worktree',
      'path:/w',
      '--title',
      'dev',
      '--command',
      "bash '/t.sh'",
      ...(process.platform === 'win32' ? ['--shell', 'powershell.exe'] : []),
      '--focus',
      '--json'
    ]
  ])

  const background = await openTerminalTab(
    'orca',
    { path: '/w', title: 'dev', command: 'x' },
    async () =>
      JSON.stringify({
        ok: true,
        result: { terminal: { handle: 'term_2', surface: 'background' } }
      })
  )
  assert.equal(background.visible, false)

  await assert.rejects(
    openTerminalTab('orca', { path: '/w', title: 'dev', command: 'x' }, async () =>
      JSON.stringify({ ok: false, error: { message: 'no such worktree' } })
    ),
    /no such worktree/
  )
})
