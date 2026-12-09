import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as workerModule from './worker'

test('lists projects and workspaces and forwards workspace actions', async () => {
  const host = mockHost({ capabilities: ['workspace:read', 'workspace:write', 'workspace:create'], results: {
    'project.list': { projects: [], truncated: false },
    'workspace.list': { workspaces: [], truncated: true },
    'workspace.readContext': { workspaceId: 'one', branch: 'main', displayName: 'Main', terminals: [] },
    'workspace.open': { opened: true },
    'workspace.rename': { name: 'New name' },
    'project.setHidden': { hostId: 'local', hidden: true },
    'workspace.create': { workspaceId: 'new' }
  } })
  const worker = await mountWorker(workerModule, { host })
  assert.deepEqual(await worker.request('projects.list'), { projects: [], workspaces: [], agents: {}, agentErrors: 0, focused: 'one', truncated: true })
  await worker.request('projects.open', { id: 'one' })
  await worker.request('projects.rename', { id: 'one', name: 'New name' })
  await worker.request('projects.visibility', { id: 'repo', hostId: 'local', hidden: true })
  await worker.request('projects.create', { id: 'repo', hostId: 'local', name: 'task' })
  assert.deepEqual(host.callsOf('workspace.create')[0], { projectId: 'repo', hostId: 'local', name: 'task', open: true })
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})
