// Lists the focused workspace's orca.yaml scripts with a button that runs each one.
import {
  atom,
  Box,
  Button,
  Callout,
  EmptyState,
  Heading,
  IconButton,
  on,
  type PanelContext,
  plugin,
  RelativeTime,
  Row,
  read,
  Skeleton,
  Spinner,
  Stack,
  set,
  Text
} from 'orca'
import type { Script, ScriptsView } from './protocol'

/**
 * The worker's last answer for the focused workspace, kept per workspace: Orca ends the panel when
 * another sidebar tab opens, and restores this before the first render, so the list shows at once
 * while the worker (which may have to start) refreshes it. Null until a first answer.
 */
const scriptsView = atom<ScriptsView | null>('script-groups-view', null, {
  persist: 'workspace',
  version: 2
})
/** The script waiting on `scripts.run`, so its button can show it. */
const starting = atom<string | null>(null)
/** The last script started from this panel, for the confirmation line. */
const lastRun = atom<{ name: string; title: string; at: number; visible: boolean } | null>(null)
/** Why the last list or run request failed. */
const failure = atom<string | null>(null)
/** The script whose Run waits for a confirmation, if any. */
const confirming = atom<string | null>(null)
const confirmQuiet = atom(false)
const stopFailed = atom<string | null>(null)
const terminals = atom<Record<string, { terminalId: string; viaCli: boolean }>>(
  'script-terminals',
  {},
  {
    persist: 'workspace',
    version: 1
  }
)
const collapsed = atom<string[]>([])
const useScriptColors = atom('use-script-colors', true, { persist: 'plugin', version: 1 })
const taskKey = (folder: string, name: string) => JSON.stringify([folder, name])

/** Components support theme tones rather than arbitrary CSS colors. */
export function colorTone(
  color: string | undefined
): 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | undefined {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return undefined
  const r = Number.parseInt(color.slice(1, 3), 16) / 255
  const g = Number.parseInt(color.slice(3, 5), 16) / 255
  const b = Number.parseInt(color.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  if (delta < 0.12 || delta / (max || 1) < 0.3) return 'neutral'
  const hue =
    ((max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4) * 60 +
      360) %
    360
  if (hue < 15 || hue >= 335) return 'danger'
  if (hue < 75) return 'warning'
  if (hue < 165) return 'success'
  return 'accent'
}

/**
 * Orca's own lifecycle scripts, which can reinstall or remove things: Run asks first, with why.
 * Every other script runs on the first press.
 */
export const CONFIRMED_SCRIPTS: Readonly<Record<string, string>> = {
  setup:
    'Orca runs this when it creates a worktree. Running it again can reinstall dependencies or overwrite files.',
  archive:
    'Orca runs this before it removes a worktree. It can delete files, data or services this worktree uses.'
}
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

async function refresh(): Promise<void> {
  try {
    const view = await plugin.request('scripts.list')
    set(scriptsView, view)
    if (view.workspace) {
      const { runs } = await plugin.request('scripts.active', { workspaceId: view.workspace.id })
      set(
        terminals,
        Object.fromEntries(
          runs.map((run) => [
            taskKey(run.folder, run.name),
            { terminalId: run.terminalId, viaCli: run.viaCli }
          ])
        )
      )
    }
    set(failure, null)
  } catch (error) {
    set(failure, message(error))
  }
}

async function runScript(
  workspaceId: string,
  folder: string,
  name: string,
  quiet = false
): Promise<void> {
  set(confirming, null)
  set(starting, taskKey(folder, name))
  set(failure, null)
  try {
    // The tab opens through Orca's CLI, which can take a few seconds.
    const { title, visible, terminalId, viaCli } = await plugin.request(
      'scripts.run',
      { workspaceId, folder, name, quiet },
      { timeoutMs: 60_000 }
    )
    set(terminals, { ...read(terminals), [taskKey(folder, name)]: { terminalId, viaCli } })
    set(lastRun, { name, title, at: Date.now(), visible })
  } catch (error) {
    set(failure, message(error))
  } finally {
    set(starting, null)
  }
}

async function stopScript(folder: string, name: string): Promise<void> {
  const key = taskKey(folder, name)
  const terminal = read(terminals)[key]
  if (!terminal) return
  set(starting, key)
  set(failure, null)
  set(stopFailed, null)
  try {
    await plugin.request('scripts.stop', terminal, { timeoutMs: 60_000 })
    const updated = { ...read(terminals) }
    delete updated[key]
    set(terminals, updated)
  } catch (error) {
    set(failure, message(error))
    set(stopFailed, key)
  } finally {
    set(starting, null)
  }
}

export function setup(ctx: PanelContext): void {
  // Fires once with the current workspace as it subscribes, then on every focus change: each
  // answer re-reads orca.yaml, so edits show up when you come back to the workspace.
  ctx.subscriptions.push(
    on('workspace.changed', () => {
      set(lastRun, null)
      set(confirming, null)
      void refresh()
    })
  )
  ctx.subscriptions.push(
    plugin.on('scripts.finished', ({ terminalId, workspaceId, exitCode, error }) => {
      const workspace = read(scriptsView)?.workspace
      if (workspace?.id !== workspaceId) return
      const current = read(terminals)
      const key = Object.keys(current).find((entry) => current[entry]?.terminalId === terminalId)
      if (!key) return
      const updated = { ...current }
      delete updated[key]
      set(terminals, updated)
      if (error) set(failure, `Task finished, but its terminal could not be closed: ${error}`)
      else if (exitCode !== 0) set(failure, `Task exited with code ${exitCode}.`)
    })
  )
}

/** Run asks to confirm a lifecycle script once, and runs anything else right away. */
function pressRun(workspaceId: string, folder: string, name: string, quiet = false): void {
  if (Object.hasOwn(CONFIRMED_SCRIPTS, name)) {
    set(confirmQuiet, quiet)
    set(confirming, taskKey(folder, name))
    return
  }
  void runScript(workspaceId, folder, name, quiet)
}

/**
 * One script: its name and Run. `busy` names the script that is starting, and `confirming` the
 * one waiting for a confirmation, if any.
 */
export function ScriptCard({
  script,
  workspaceId,
  folder,
  busy,
  confirming: pending
}: {
  script: Script
  workspaceId: string
  folder: string
  busy: string | null
  confirming: string | null
}) {
  const asking = pending === taskKey(folder, script.name)
  const terminal = read(terminals)[taskKey(folder, script.name)]
  return (
    <Box direction="column" gap="xs">
      <Row justify="between" align="center" gap="xs">
        <Text
          weight="semibold"
          tone={read(useScriptColors) ? colorTone(script.color) : undefined}
          truncate
        >
          {script.name}
        </Text>
        {/* Orca's buttons have no loading state and nothing can sit on top of them, so the
            spinner goes beside the (unchanged, disabled) button while the terminal opens. */}
        <Row align="center" gap="xs">
          {busy === taskKey(folder, script.name) || terminal ? (
            <Spinner label={`Running "${script.name}"`} labelHidden />
          ) : null}
          <Button
            size="xs"
            variant="ghost"
            icon="play"
            tooltip={`Run "${script.name}" in a new terminal`}
            disabled={busy !== null || asking || !!terminal}
            onPress={() => pressRun(workspaceId, folder, script.name)}
          >
            Run
          </Button>
          <Button
            size="xs"
            variant="ghost"
            icon="terminal"
            tooltip="Run quietly in a new tab"
            disabled={busy !== null || asking || !!terminal}
            onPress={() => pressRun(workspaceId, folder, script.name, true)}
          >
            Quiet
          </Button>
          <IconButton
            size="xs"
            variant="ghost"
            icon="stop"
            label={`Stop ${script.name}`}
            tooltip="Stop and close the task terminal"
            disabled={busy !== null || !terminal}
            onPress={() => void stopScript(folder, script.name)}
          />
          {terminal && read(stopFailed) === taskKey(folder, script.name) ? (
            <Button
              size="sm"
              variant="ghost"
              tooltip="Remove tracking if the terminal is already closed"
              onPress={() => {
                const updated = { ...read(terminals) }
                delete updated[taskKey(folder, script.name)]
                set(terminals, updated)
                set(stopFailed, null)
                set(failure, null)
              }}
            >
              Forget
            </Button>
          ) : null}
        </Row>
      </Row>
      {/* Orca's panels have no dialogs, so the confirmation opens inside the card. */}
      {asking ? (
        <Callout tone="warning" icon="warning" title={`Run "${script.name}"?`}>
          <Stack gap="sm">
            <Text>{CONFIRMED_SCRIPTS[script.name]}</Text>
            <Row gap="xs">
              <Button
                size="sm"
                tone="danger"
                icon="play"
                disabled={busy !== null}
                onPress={() => runScript(workspaceId, folder, script.name, read(confirmQuiet))}
              >
                {`Run ${script.name}`}
              </Button>
              <Button size="sm" variant="ghost" onPress={() => set(confirming, null)}>
                Cancel
              </Button>
            </Row>
          </Stack>
        </Callout>
      ) : null}
    </Box>
  )
}

function Body({ view }: { view: ScriptsView }) {
  const { workspace } = view
  if (!workspace) {
    return view.error ? (
      <Callout tone="warning" title="Workspace not found">
        <Text>{view.error}</Text>
      </Callout>
    ) : (
      <EmptyState
        icon="folder"
        title="No workspace focused"
        description="Open a worktree to see its scripts."
      />
    )
  }
  const ran = read(lastRun)
  const groups = view.groups ?? []
  const allCollapsed =
    groups.length > 0 && groups.every((group) => read(collapsed).includes(group.folder))
  return (
    <Stack gap="sm">
      <Row justify="between" align="center" gap="xs">
        <Text muted size="xs" truncate>
          {workspace.branch ? `${workspace.name} · ${workspace.branch}` : workspace.name}
        </Text>
        {groups.length > 0 ? (
          <IconButton
            size="xs"
            variant="ghost"
            icon={allCollapsed ? 'expand' : 'collapse'}
            label={allCollapsed ? 'Expand all folders' : 'Collapse all folders'}
            onPress={() => set(collapsed, allCollapsed ? [] : groups.map((group) => group.folder))}
          />
        ) : null}
      </Row>
      {view.error ? (
        <Callout tone="danger" title="Could not read orca.yaml">
          <Text>{view.error}</Text>
        </Callout>
      ) : !view.groups || view.groups.length === 0 ? (
        <EmptyState
          icon="file-text"
          title="No orca.yaml"
          description="Add an orca.yaml with scripts in this workspace."
        />
      ) : (
        view.groups.map((group) => {
          const closed = read(collapsed).includes(group.folder)
          const label = group.folder || workspace.name
          return (
            <Stack key={group.folder} gap="xs">
              <Button
                size="sm"
                variant="ghost"
                icon={closed ? 'next' : 'expand'}
                onPress={() => {
                  const current = read(collapsed)
                  set(
                    collapsed,
                    closed
                      ? current.filter((folder) => folder !== group.folder)
                      : [...current, group.folder]
                  )
                }}
              >
                {label}
              </Button>
              {!closed && group.error ? (
                <Callout tone="danger" title="Could not read orca.yaml">
                  <Text>{group.error}</Text>
                </Callout>
              ) : null}
              {!closed && group.fromPrimaryCheckout ? (
                <Text muted size="xs">
                  From the primary checkout.
                </Text>
              ) : null}
              {!closed && !group.error && group.scripts.length === 0 ? (
                <Text muted size="xs">
                  No scripts in orca.yaml.
                </Text>
              ) : null}
              {!closed
                ? group.scripts.map((script) => (
                    <ScriptCard
                      key={script.name}
                      script={script}
                      folder={group.folder}
                      workspaceId={workspace.id}
                      busy={read(starting)}
                      confirming={read(confirming)}
                    />
                  ))
                : null}
            </Stack>
          )
        })
      )}
      {ran?.visible ? (
        <Box paddingY="md">
          <Row justify="center">
            <Text tone="success" size="xs">
              {`Opened “${ran.title}” in a new terminal tab `}
              <RelativeTime at={ran.at} />
            </Text>
          </Row>
        </Box>
      ) : ran ? (
        <Callout tone="warning" title={`“${ran.title}” is running without a tab`}>
          <Text>
            Orca's command line tool was not found, so the script started in the background and its
            output cannot be shown.
          </Text>
        </Callout>
      ) : null}
    </Stack>
  )
}

export default function Panel() {
  const view = read(scriptsView)
  const error = read(failure)
  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading>Scripts</Heading>
        <Row align="center" gap="xs">
          <IconButton
            icon={read(useScriptColors) ? 'check' : 'remove'}
            label={read(useScriptColors) ? 'Turn script colors off' : 'Turn script colors on'}
            size="xs"
            variant="ghost"
            onPress={() => set(useScriptColors, !read(useScriptColors))}
          />
          <IconButton
            icon="refresh"
            label="Reload orca.yaml"
            size="sm"
            variant="ghost"
            onPress={refresh}
          />
        </Row>
      </Row>
      {error ? (
        <Callout tone="danger" title="Something went wrong">
          <Text>{error}</Text>
        </Callout>
      ) : null}
      {view ? <Body view={view} /> : <Skeleton lines={3} label="Loading scripts" />}
    </Stack>
  )
}
