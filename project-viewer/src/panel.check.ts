import { defineCheck } from 'orca/testing'
export default defineCheck({ populated: { results: {
  'project.list': { projects: [{ id: 'repo', name: 'Example project', kind: 'git', hostId: 'local', path: '/example' }], truncated: false },
  'workspace.list': { workspaces: [{ id: 'work', kind: 'worktree', name: 'Main workspace', projectId: 'repo', hostId: 'local', path: '/example', branch: 'main', status: { state: 'working', unread: false, terminalCount: 1, lastActivityAt: null } }], truncated: false },
  'workspace.readContext': { workspaceId: 'work', branch: 'main', displayName: 'Main workspace', terminals: [] },
  'agents.list': { agents: [{ terminalId: 'term', title: 'Review changes', agent: 'codex', state: 'working', stateStartedAt: 0 }] }
} } })
