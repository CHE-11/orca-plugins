// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.

/** A workspace as `workspace.list` reports it. */
export type Workspace = {
  id: string
  name: string
  path: string
  branch: string | null
}

/** One entry of `scripts:` in orca.yaml. */
export type Script = { name: string; command: string; color?: string }

export type ScriptGroup = {
  folder: string
  configPath: string
  scripts: Script[]
  error: string | null
  fromPrimaryCheckout: boolean
}

/** What the panel shows for the focused workspace. */
export type ScriptsView = {
  /** Null when no workspace is focused. */
  workspace: Workspace | null
  groups: ScriptGroup[]
  /** Why the scripts could not be read; the rest of the view still applies. */
  error: string | null
}

declare module 'orca' {
  interface PluginRequests {
    /** The focused workspace and the scripts its orca.yaml defines. */
    'scripts.list': { output: ScriptsView }
    /** Runs one script of a workspace in a new terminal of that workspace. */
    'scripts.run': {
      input: { workspaceId: string; folder: string; name: string; quiet?: boolean }
      /** `visible`: false when Orca could only start it in the background, with no tab. */
      output: { terminalId: string; title: string; visible: boolean; viaCli: boolean }
    }
    'scripts.stop': { input: { terminalId: string; viaCli: boolean }; output: { stopped: true } }
    'scripts.active': { input: { workspaceId: string }; output: { runs: ActiveRun[] } }
  }
  interface PluginPanelEvents {
    'scripts.finished': {
      terminalId: string
      workspaceId: string
      exitCode: number | null
      error: string | null
    }
  }
}

export type ActiveRun = {
  workspaceId: string
  folder: string
  name: string
  terminalId: string
  viaCli: boolean
}
