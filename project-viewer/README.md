# Project viewer

An Orca sidebar panel for browsing projects, workspaces, and their agents across hosts. Expand a workspace to see its agents and their status; click an agent with a terminal to focus it. Search, open and rename workspaces, and create Git workspaces. Workspace status and unread indicators come from Orca. Select an item to see its available actions; activate a workspace to open it.

Requires Orca 1.4.299 or later. Load this folder with `orca plugin dev load ./project-viewer` and follow Orca's approval instructions. It requests access to read projects, workspaces and agent status, open and rename workspaces, change project visibility, and create workspaces (including running the project's configured setup).

Orca currently exposes plugin panels separately from its native left sidebar. Its plugin API does not expose all native sidebar data and actions: drag ordering, workspace hierarchy, sleep/archive/delete, project admission, comments, and other native menus are unavailable here. Use the built-in sidebar for those features. The list refreshes every three seconds while visible, on workspace and agent events, and with the refresh button.

Expanded projects and workspaces are remembered when the panel reloads or is reopened.
Use the open button beside a project to open its workspace at the project folder. The button is disabled if Orca does not list a workspace at that path.
