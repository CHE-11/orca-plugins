import type { OrcaWorkerApi } from 'orca/worker'
import './protocol'
export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('projects.list', async () => {
    const [projects, workspaces, context] = await Promise.all([
      orca.host.call('project.list'), orca.host.call('workspace.list', { includeStatus: true }), orca.host.call('workspace.readContext')
    ])
    const agents: Record<string, import('./protocol').Agent[]> = {}
    let agentErrors = 0
    let next = 0
    const load = async () => {
      while (next < workspaces.workspaces.length) {
        const workspace = workspaces.workspaces[next++]
        try { agents[workspace.id] = (await orca.host.call('agents.list', { workspaceId: workspace.id })).agents }
        catch { agentErrors++ }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, workspaces.workspaces.length) }, load))
    return { projects: projects.projects, workspaces: workspaces.workspaces, agents, agentErrors, focused: context?.workspaceId ?? null, truncated: projects.truncated || workspaces.truncated || !!workspaces.statusTruncated }
  })
  orca.panels.handle('projects.open', ({ id }) => orca.host.call('workspace.open', { workspaceId: id }))
  orca.panels.handle('projects.focusAgent', ({ terminalId }) => orca.host.call('terminal.focus', { terminalId }))
  orca.panels.handle('projects.rename', ({ id, name }) => orca.host.call('workspace.rename', { workspaceId: id, name }))
  orca.panels.handle('projects.visibility', ({ id, hostId, hidden }) => orca.host.call('project.setHidden', { projectId: id, ...(hostId ? { hostId } : {}), hidden }))
  orca.panels.handle('projects.create', ({ id, hostId, name }) => orca.host.call('workspace.create', { projectId: id, ...(hostId ? { hostId } : {}), name, open: true }))
}
