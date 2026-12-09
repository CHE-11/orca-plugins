import { atom, read, set, on, plugin, Stack, Row, Box, Heading, IconButton, Input, Tree, Button, Text, Callout, Spinner, type PanelContext, type TreeItem } from 'orca'
import type { View, Workspace } from './protocol'
const view = atom<View | null>(null)
const error = atom('')
const query = atom('')
const selected = atom('')
const expanded = atom<string[]>('expanded-projects-and-workspaces', [], { persist: 'plugin', version: 1 })
const searchCollapsed = atom<string[]>([])
const name = atom('')
const mode = atom<'rename' | 'create' | null>(null)
const busy = atom(false)
const loading = atom(false)
let refreshing = false
let refreshPending = false
async function refresh() {
  if (refreshing) { refreshPending = true; return }
  refreshing = true
  set(loading, true)
  try { set(view, await plugin.request('projects.list', undefined, { timeoutMs: 60000 })); set(error, '') }
  catch (e) { set(error, String(e)) }
  finally {
    refreshing = false
    if (refreshPending) { refreshPending = false; void refresh() }
    else set(loading, false)
  }
}
async function action(fn: () => Promise<unknown>) {
  if (read(busy)) return
  set(busy, true)
  try { await fn(); set(mode, null); set(name, ''); await refresh() }
  catch (e) { set(error, String(e)) }
  finally { set(busy, false) }
}
export function setup(ctx: PanelContext) {
  void refresh()
  const timer = setInterval(() => { if (read(ctx.visible)) void refresh() }, 3000)
  ctx.subscriptions.push({ dispose: () => clearInterval(timer) })
  for (const event of ['workspace.changed', 'workspace.created', 'workspace.removed', 'agent.status.changed'] as const)
    ctx.subscriptions.push(on(event, () => { void refresh() }))
}
export default function Panel() {
  const data = read(view), filter = read(query).trim().toLowerCase(), key = read(selected)
  const project = data?.projects.find(p => `p:${p.hostId ?? ''}:${p.id}` === key)
  const workspace = data?.workspaces.find(w => `w:${w.id}` === key)
  const pathKey = (path: string) => {
    const normalized = path.replace(/\\/g, '/').replace(/\/+$/, '')
    return /^[a-z]:\//i.test(normalized) || path.startsWith('\\\\') ? normalized.toLowerCase() : normalized
  }
  const agentRows = new Map<string, { terminalId: string | null; workspaceId: string }>()
  const openAgent = (key: string) => {
    const agent = agentRows.get(key)
    if (!agent) return
    if (agent.terminalId) void action(() => plugin.request('projects.focusAgent', { terminalId: agent.terminalId! }))
    else void action(() => plugin.request('projects.open', { id: agent.workspaceId }))
  }
  const workspaceItem = (w: Workspace): TreeItem => {
    const children = (data?.agents[w.id] ?? []).map((agent, index) => {
      const agentKey = `a:${JSON.stringify([w.id, agent.terminalId, index])}`
      agentRows.set(agentKey, { terminalId: agent.terminalId, workspaceId: w.id })
      return { key: agentKey, label: agent.title || agent.agent || 'Agent', icon: 'agent' as const,
        description: [agent.agent && agent.title ? agent.agent : null, agent.state, agent.task?.title].filter(Boolean).join(' Â· ') }
    })
    return { key: `w:${w.id}`, label: w.name, icon: 'branch', description: [w.branch, w.status?.state, w.status?.unread ? 'unread' : null].filter(Boolean).join(' Â· '), children }
  }
  const items: TreeItem[] = []
  for (const p of data?.projects ?? []) {
    if (p.hidden) continue
    const matching = (data?.workspaces ?? []).filter(w => w.projectId === p.id && (w.hostId ?? 'local') === (p.hostId ?? 'local'))
    const projectMatch = `${p.name} ${p.path}`.toLowerCase().includes(filter)
    const children = matching.filter(w => projectMatch || `${w.name} ${w.branch ?? ''} ${w.path} ${(data?.agents[w.id] ?? []).map(a => `${a.title ?? ''} ${a.agent ?? ''} ${a.state} ${a.task?.title ?? ''}`).join(' ')}`.toLowerCase().includes(filter)).map(workspaceItem)
    if (!projectMatch && !children.length) continue
    items.push({ key: `p:${p.hostId ?? ''}:${p.id}`, label: p.name, icon: 'folder', description: [p.hidden ? 'hidden' : null, p.hostId && p.hostId !== 'local' ? p.hostId : null].filter(Boolean).join(' Â· '), children })
  }
  const assigned = new Set((data?.projects ?? []).map(p => `${p.hostId ?? 'local'}:${p.id}`))
  const unassigned = (data?.workspaces ?? []).filter(w => (!w.projectId || !assigned.has(`${w.hostId ?? 'local'}:${w.projectId}`)) && `${w.name} ${w.path} ${w.branch ?? ''}`.toLowerCase().includes(filter))
  if (unassigned.length) items.push({ key: 'unassigned', label: 'Other workspaces', icon: 'folder', children: unassigned.map(workspaceItem) })
  const rootWorkspace = (item: TreeItem) => {
    const p = data?.projects.find(candidate => `p:${candidate.hostId ?? ''}:${candidate.id}` === item.key)
    return p && data?.workspaces.find(w => w.projectId === p.id && (w.hostId ?? 'local') === (p.hostId ?? 'local') && pathKey(w.path) === pathKey(p.path))
  }
  return <Stack gap="sm">
    <Row justify="between" align="center"><Heading>Project viewer</Heading>{read(loading) ? <Box width={32} height={32} align="center" justify="center"><Spinner label="Refreshing projects" labelHidden /></Box> : <IconButton icon="refresh" label="Refresh projects" onPress={refresh} />}</Row>
    <Row gap="xs" align="center"><Box grow><Input label="Search projects and workspaces" labelHidden type="search" placeholder="Search projects and workspaces" value={read(query)} onChange={v => { set(query, v); set(searchCollapsed, []) }} /></Box><IconButton icon="expand" label="Expand all" size="sm" onPress={() => { if (filter) set(searchCollapsed, []); else set(expanded, items.flatMap(item => [item.key, ...(item.children ?? []).filter(child => child.children?.length).map(child => child.key)])) }} /><IconButton icon="collapse" label="Collapse all" size="sm" onPress={() => { if (filter) set(searchCollapsed, items.flatMap(item => [item.key, ...(item.children ?? []).map(child => child.key)])); else set(expanded, []) }} /></Row>
    {read(error) ? <Callout tone="danger" title="Project viewer error"><Text>{read(error)}</Text></Callout> : null}
    {data?.truncated ? <Callout tone="warning" title="List incomplete"><Text>Orca returned a truncated list or status information.</Text></Callout> : null}
    {data?.agentErrors ? <Callout tone="warning" title="Some agents could not be loaded"><Text>{`Orca could not list agents in ${data.agentErrors} workspace(s). Refresh to retry.`}</Text></Callout> : null}
    {!data ? <Text>Loading projectsâ€¦</Text> : items.map(item => {
      const root = rootWorkspace(item)
      return <Row key={item.key} align="start" gap="xs"><Box grow><Tree label={`Project ${item.label}`} items={[item]} selected={key || undefined} expanded={filter ? [item.key, ...(item.children ?? []).map(w => w.key)].filter(k => !read(searchCollapsed).includes(k)) : read(expanded)} onSelect={({key}) => { set(selected, key); set(mode, null); openAgent(key) }} onToggle={({key, expanded: open}) => { if (filter) set(searchCollapsed, open ? read(searchCollapsed).filter(k => k !== key) : [...new Set([...read(searchCollapsed), key])]); else set(expanded, open ? [...new Set([...read(expanded), key])] : read(expanded).filter(k => k !== key)) }} onAction={({key}) => { if (key.startsWith('w:')) void action(() => plugin.request('projects.open', {id:key.slice(2)})); else openAgent(key) }} /></Box>{item.key !== 'unassigned' ? <IconButton icon="open-external" size="xs" variant="ghost" label={`Open project ${item.label}`} disabled={!root} tooltip={root ? 'Open project' : 'No workspace matches the project folder'} onPress={() => { if (root) void action(() => plugin.request('projects.open', { id: root.id })) }} /> : null}</Row>
    })}
    {project ? <Stack gap="xs"><Text size="xs" muted>{project.path}</Text>{project.kind === 'git' ? <Button size="sm" onPress={() => { set(mode, 'create'); set(name, '') }}>New workspace</Button> : null}</Stack> : null}
    {workspace ? <Stack gap="xs"><Text size="xs" muted>{workspace.path}</Text><Row gap="xs"><Button size="sm" onPress={() => action(() => plugin.request('projects.open', {id:workspace.id}))}>Open</Button><Button size="sm" onPress={() => { set(name, workspace.name); set(mode, 'rename') }}>Rename</Button></Row></Stack> : null}
    {read(mode) ? <Stack gap="xs"><Input label={read(mode) === 'create' ? 'New workspace name' : 'Workspace name'} value={read(name)} onChange={v => set(name, v)} /><Row gap="xs"><Button size="sm" disabled={!read(name).trim() || read(busy)} onPress={() => { const n = read(name).trim(); if (read(mode) === 'create' && project) void action(() => plugin.request('projects.create', {id:project.id, hostId:project.hostId ?? undefined, name:n}, {timeoutMs:60000})); else if (workspace) void action(() => plugin.request('projects.rename', {id:workspace.id, name:n})) }}>{read(mode) === 'create' ? 'Create' : 'Save'}</Button><Button size="sm" onPress={() => set(mode, null)}>Cancel</Button></Row></Stack> : null}
  </Stack>
}

