# File Explorer (`antigravity-file-explorer`)

When the user asks to browse project files visually, open File Explorer / the file tree panel, inspect folder structure or file sizes/modified times, or search files in a visual panel, call `open_file_explorer` (from the `antigravity-file-explorer_explorer` MCP server) with `rootPath` set to the current active workspace directory, and include the clickable sidecar pill `[Files](sidecar://antigravity-file-explorer/explorer/)` in your reply.

## Guidelines

- Always pass `rootPath` explicitly as the active workspace root path when syncing File Explorer from a conversation.
- Always surface `[Files](sidecar://antigravity-file-explorer/explorer/)` whenever you call `open_file_explorer` so the user can open/toggle the right side pane in one click.
- Use `initialTab` (`"browse"`, `"find"`, `"search"`, `"recent"`, or `"overview"`) and `searchQuery` / `initialFile` when jumping to a specific view.
- Do not call `open_file_explorer` proactively during normal coding turns unless the user asks to view or search files visually (or runs `/files`).
