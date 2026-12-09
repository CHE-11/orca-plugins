import type { HostMethods } from 'orca/host'
export type Project = HostMethods['project.list']['result']['projects'][number]
export type Workspace = HostMethods['workspace.list']['result']['workspaces'][number]
export type Agent = HostMethods['agents.list']['result']['agents'][number]
export type View = { projects: Project[]; workspaces: Workspace[]; agents: Record<string, Agent[]>; agentErrors: number; focused: string | null; truncated: boolean }
declare module 'orca' {
  interface PluginRequests {
    'projects.list': { output: View }
    'projects.open': { input: { id: string }; output: { opened: true } }
    'projects.focusAgent': { input: { terminalId: string }; output: { focused: boolean } }
    'projects.rename': { input: { id: string; name: string }; output: { name: string } }
    'projects.visibility': { input: { id: string; hostId?: string; hidden: boolean }; output: { hostId: string; hidden: boolean } }
    'projects.create': { input: { id: string; hostId?: string; name: string }; output: { workspaceId: string; terminalId?: string } }
  }
}
