import { assert, mockHost, mount, test } from 'orca/testing'
import * as panelModule from './panel'
import type { View } from './protocol'

test('keeps expanded projects and workspaces across refresh and panel reopening', async () => {
  const view: View = {
    projects: [{ id: 'repo', name: 'Project', kind: 'git', hostId: 'local', path: '/project' }],
    workspaces: [{ id: 'work', name: 'Workspace', kind: 'worktree', projectId: 'repo', hostId: 'local', path: '/project', branch: 'main' }],
    agents: { work: [{ terminalId: 'term', title: 'Agent', agent: 'codex', state: 'working', stateStartedAt: 0 }] },
    agentErrors: 0, focused: 'work', truncated: false
  }
  const host = mockHost({ requests: { 'projects.list': view } })
  const panel = await mount(panelModule, { host })
  const tree = { type: 'Tree' as const, label: 'Project Project' }
  await panel.expand(tree, 'p:local:repo')
  await panel.expand(tree, 'w:work')
  await panel.press({ label: 'Collapse all' })
  assert.deepEqual(panel.find(tree)?.props.expanded, [])
  await panel.press({ label: 'Expand all' })
  assert.deepEqual(panel.find(tree)?.props.expanded, ['p:local:repo', 'w:work'])
  await panel.press({ label: 'Refresh projects' })
  assert.deepEqual(panel.expandedOf(tree), ['p:local:repo', 'w:work'])
  const saved = panel.persisted.plugin
  await panel.unmount()
  const reopened = await mount(panelModule, { host, persisted: { plugin: saved } })
  assert.deepEqual(reopened.expandedOf(tree), ['p:local:repo', 'w:work'])
  await reopened.collapse(tree, 'p:local:repo')
  assert.deepEqual(reopened.expandedOf(tree), ['w:work'])
  await reopened.unmount()
})

test('opens the workspace at the selected project path', async () => {
  const view: View = {
    projects: [{ id: 'repo', name: 'Project', kind: 'git', hostId: 'local', path: 'C:\\Repo' }],
    workspaces: [
      { id: 'branch', name: 'Branch', kind: 'worktree', projectId: 'repo', hostId: 'local', path: 'C:\\other', branch: 'feature' },
      { id: 'root', name: 'Root', kind: 'worktree', projectId: 'repo', hostId: 'local', path: 'c:/repo/', branch: 'main' }
    ], agents: {}, agentErrors: 0, focused: null, truncated: false
  }
  const opened: string[] = []
  const host = mockHost({ requests: { 'projects.list': view, 'projects.open': ({ id }) => { opened.push(id); return { opened: true } } } })
  const panel = await mount(panelModule, { host })
  await panel.press({ label: 'Open project Project' })
  assert.deepEqual(opened, ['root'])
  await panel.unmount()
})

test('clicking an agent focuses its terminal', async () => {
  const view: View = {
    projects: [{ id: 'repo', name: 'Project', kind: 'git', hostId: 'local', path: '/project' }],
    workspaces: [{ id: 'work', name: 'Workspace', kind: 'worktree', projectId: 'repo', hostId: 'local', path: '/project', branch: 'main' }],
    agents: { work: [{ terminalId: 'term', title: 'Agent', agent: 'codex', state: 'working', stateStartedAt: 0 }] },
    agentErrors: 0, focused: null, truncated: false
  }
  const focused: string[] = []
  const host = mockHost({ requests: { 'projects.list': view, 'projects.focusAgent': ({ terminalId }) => { focused.push(terminalId); return { focused: true } } } })
  const panel = await mount(panelModule, { host })
  const tree = { type: 'Tree' as const, label: 'Project Project' }
  await panel.expand(tree, 'p:local:repo')
  await panel.expand(tree, 'w:work')
  await panel.selectItem(tree, 'a:["work","term",0]')
  assert.deepEqual(focused, ['term'])
  await panel.unmount()
})
