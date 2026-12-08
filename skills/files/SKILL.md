---
name: files
description: Open the workspace File Explorer in the right side pane (`/files`, `/files <query>`, `/files search <text>`, `/files recent`, `/files overview`).
metadata:
  icon: folder_open
---

# File Explorer Quick Command (`/files`)

When the user invokes `/files` (with or without arguments), immediately call `open_file_explorer` on the `antigravity-file-explorer_explorer` MCP server so the right-side **Files** panel syncs to the active workspace, and ALWAYS include the one-click sidecar pill link in your response.

## Argument Mapping

Always pass `rootPath` set to the active workspace root path (from `<user_information>` Active Workspaces).

Parse any argument following `/files`:

- **Empty** (`/files`): call `open_file_explorer({ rootPath, initialTab: "browse" })`.
- **Overview** (`overview`, `stats`, `概览`, `统计`): call `open_file_explorer({ rootPath, initialTab: "overview" })`.
- **Recent** (`recent`, `history`, `最近`): call `open_file_explorer({ rootPath, initialTab: "recent" })`.
- **Content search** (`search <text>`, `grep <text>`, `find-text <text>`, `搜 <text>`): call `open_file_explorer({ rootPath, initialTab: "search", searchQuery: "<text>" })`.
- **Specific relative file path** (if the argument looks like a file path inside the workspace): call `open_file_explorer({ rootPath, initialTab: "browse", initialFile: "<path>" })`.
- **Otherwise** (filename keyword): call `open_file_explorer({ rootPath, initialTab: "find", searchQuery: "<keyword>" })`.

## Required Response Pill

Always include this exact clickable pill link so the user can toggle the right side pane in one click:

```markdown
[Files](sidecar://antigravity-file-explorer/explorer/)
```
