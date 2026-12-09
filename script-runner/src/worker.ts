/// <reference types="node" />
// The plugin's worker: reads orca.yaml from disk and starts scripts in workspace terminals,
// neither of which a panel can do. Orca starts it on the panel's first plugin.request.

import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { readScripts } from './config'
import { type CliRunner, closeTerminal, findCli, openTerminalTab, runCli } from './orca-cli'
import type { ActiveRun, ScriptGroup, ScriptsView, Workspace } from './protocol'
import { prepareRun } from './runner'
import { matchFocused, primaryCheckout } from './workspace'

/** How the worker reaches Orca's CLI; tests swap it so they never open real terminals. */
export const cli: { find: () => string | null; run: CliRunner } = {
  find: () => findCli(),
  run: runCli
}

async function listWorkspaces(orca: OrcaWorkerApi): Promise<Workspace[]> {
  const { workspaces } = await orca.host.call('workspace.list')
  return workspaces.map(({ id, name, path, branch }) => ({ id, name, path, branch }))
}

/** Find configuration files without following symlinks or traversing dependency/build trees. */
async function loadScripts(workspace: Workspace): Promise<ScriptGroup[]> {
  if (!existsSync(workspace.path)) {
    throw new Error(`The workspace files are not on this machine (${workspace.path}).`)
  }
  const groups: ScriptGroup[] = []
  const excluded = new Set([
    '.git',
    'node_modules',
    '.orca',
    'vendor',
    'dist',
    'build',
    'target',
    '.next'
  ])
  async function visit(folder: string): Promise<void> {
    const dir = folder ? join(workspace.path, folder) : workspace.path
    const entries = await readdir(dir, { withFileTypes: true })
    if (entries.some((entry) => entry.name === 'orca.yaml' && entry.isFile())) {
      try {
        const config = await readScripts(dir)
        if (config)
          groups.push({
            folder,
            configPath: config.path,
            scripts: config.scripts,
            error: null,
            fromPrimaryCheckout: false
          })
      } catch (error) {
        groups.push({
          folder,
          configPath: join(dir, 'orca.yaml'),
          scripts: [],
          error: message(error),
          fromPrimaryCheckout: false
        })
      }
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isDirectory() && !excluded.has(entry.name))
        await visit(folder ? `${folder}/${entry.name}` : entry.name)
    }
  }
  await visit('')
  if (!groups.some((group) => group.folder === '')) {
    const root = await primaryCheckout(workspace.path)
    if (root !== workspace.path) {
      const primary = await readScripts(root)
      if (primary)
        groups.unshift({
          folder: '',
          configPath: primary.path,
          scripts: primary.scripts,
          error: null,
          fromPrimaryCheckout: true
        })
    }
  }
  return groups
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

async function view(orca: OrcaWorkerApi): Promise<ScriptsView> {
  const empty = { groups: [] }
  const context = await orca.host.call('workspace.readContext')
  if (!context) return { workspace: null, ...empty, error: null }
  const workspace = matchFocused(context, await listWorkspaces(orca))
  if (!workspace) {
    return {
      workspace: null,
      ...empty,
      error: `Could not match the focused workspace "${context.displayName}" to exactly one workspace in Orca.`
    }
  }
  try {
    return { workspace, groups: await loadScripts(workspace), error: null }
  } catch (error) {
    return { workspace, ...empty, error: message(error) }
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  const active = new Map<
    string,
    ActiveRun & { statusFile: string; timer: ReturnType<typeof setInterval> }
  >()
  const close = async (terminalId: string, viaCli: boolean) => {
    if (viaCli) {
      const path = cli.find()
      if (!path) throw new Error('The Orca CLI is required to stop this terminal.')
      await closeTerminal(path, terminalId, cli.run)
    } else {
      await orca.host.call('terminal.close', { terminalId })
    }
  }
  orca.panels.handle('scripts.list', () => view(orca))
  orca.panels.handle('scripts.active', ({ workspaceId }) => ({
    runs: [...active.values()]
      .filter((run) => run.workspaceId === workspaceId)
      .map(({ workspaceId, folder, name, terminalId, viaCli }) => ({
        workspaceId,
        folder,
        name,
        terminalId,
        viaCli
      }))
  }))

  orca.panels.handle('scripts.run', async ({ workspaceId, folder, name, quiet }) => {
    const workspace = (await listWorkspaces(orca)).find(({ id }) => id === workspaceId)
    if (!workspace) throw new Error('That workspace no longer exists.')
    // Read the file again so the command that runs is the one on disk now.
    const group = (await loadScripts(workspace)).find((entry) => entry.folder === folder)
    const script = group?.scripts.find((entry) => entry.name === name)
    if (!script) throw new Error(`orca.yaml no longer defines the script "${name}".`)
    const statusFile = join(tmpdir(), `orca-script-status-${randomUUID()}.txt`)
    const command = await prepareRun({
      script: script.command,
      worktreePath: workspace.path,
      workingDirectory: join(workspace.path, folder),
      rootPath: await primaryCheckout(workspace.path),
      statusFile
    })
    // A visible tab through Orca's CLI; the plugin API alone only starts a terminal with no tab.
    // A failed CLI call is reported, not retried another way: it may have started the script.
    const path = cli.find()
    let terminalId: string
    let visible: boolean
    const viaCli = !!path
    if (path) {
      const opened = await openTerminalTab(
        path,
        { path: workspace.path, title: name, command, quiet },
        cli.run
      )
      orca.log(`started "${name}" in ${workspace.path} (terminal ${opened.terminalId})`)
      terminalId = opened.terminalId
      visible = opened.visible
    } else {
      orca.log(`no orca CLI found, starting "${name}" in the background`)
      const opened = await orca.host.call('terminal.create', { workspaceId, title: name, command })
      terminalId = opened.terminalId
      visible = false
    }
    const timer = setInterval(async () => {
      let contents: string
      try {
        contents = await readFile(statusFile, 'utf8')
      } catch {
        return
      }
      if (!/^\s*-?\d+\s*$/.test(contents) || !active.has(terminalId)) return
      const run = active.get(terminalId)
      if (!run) return
      active.delete(terminalId)
      clearInterval(run.timer)
      await rm(statusFile, { force: true }).catch(() => {})
      let error: string | null = null
      try {
        await close(terminalId, viaCli)
      } catch (reason) {
        error = message(reason)
      }
      orca.panels.post('scripts.finished', {
        terminalId,
        workspaceId,
        exitCode: Number(contents),
        error
      })
    }, 500)
    timer.unref()
    active.set(terminalId, { workspaceId, folder, name, terminalId, viaCli, statusFile, timer })
    return { terminalId, title: name, visible, viaCli }
  })

  orca.panels.handle('scripts.stop', async ({ terminalId, viaCli }) => {
    await close(terminalId, viaCli)
    const run = active.get(terminalId)
    if (run) {
      clearInterval(run.timer)
      active.delete(terminalId)
      await rm(run.statusFile, { force: true }).catch(() => {})
    }
    return { stopped: true as const }
  })
}
