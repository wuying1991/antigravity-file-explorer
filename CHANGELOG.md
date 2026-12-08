# Changelog

All notable changes to **Antigravity File Explorer** are documented in this file.

## [2.1.0] - 2026-12-08

### Performance
- Eliminated 2-second background polling loops in both Sidecar and MCP App modes; replaced with zero-polling `fs.watch` SSE push (`GET /api/events`) and event-driven `onWorkspaceChange` / debounced focus sync.
- Made `POST /api/sync` strictly read-only (no more periodic `workspaces.json` rewrites) and added short-circuit write skipping + 30-second path `statSync` TTL caching (huge win on OneDrive / network folders).
- Switched `highlight.js` to lazy `highlight.js/lib/core` with per-language dynamic imports, and lazy-loaded `jszip` and `mammoth` on first format preview (cold import dropped from `285.9 ms` to `42.3 ms`, JS heap `-44%`).
- Removed eager subfolder `readdirSync` child-counting from `listDirectory` and removed per-turn `PreInvocation` hook (keeping lightweight one-time `SessionStart`).
- Added monotonic `switchSeq` / `inspectSeq` race cancellation, 30-second frontend directory cache for instant back-and-forth project switching, and debounced partial DOM updates for tree filtering.

## [2.0.1] - 2026-12-08

### Fixed
- Restored MCP App `resources` capability (`ui://antigravity-file-explorer/explorer.html`), left-sidebar `global` entrypoint (`Files`), and full v2 rich `app_*` tools with dual Sidecar / MCP App frontend transport while keeping the right side pane (`Files`) exclusively owned by Sidecar with zero duplicate menu items.
- Added in-memory HTML synthesis fallback in `sidecar-server.mjs` if `dist/sidecar.html` has not been built yet.

## [2.0.0] - 2026-12-08

### Added
- **Sidecar + MCP Hybrid Architecture**: Real-time project switching via `window.sidecar.onWorkspaceChange`, `getWorkspaceUris()`, and `/_sidecar/get-conversation-metadata`, plus one-click `[Files](sidecar://antigravity-file-explorer/explorer/)` chat pill.
- **UX Power-Ups**: Preview selection-quote floating bubble (**Copy Quote** / **Ask Agent** popover), tree multi-select (`Ctrl/⌘+Click`, `Shift+Click`) with `Ctrl/⌘+C` `@path` copying, **Recent** viewed files tab, and server-side `highlight.js` syntax highlighting.
- **Rich Multi-Format Previews**: CSV/TSV interactive tables, Excel (`.xlsx`/`.xlsm`) multi-sheet viewer, Word (`.docx`) HTML layout, PowerPoint (`.pptx`) slide cards with speaker notes, Jupyter Notebook (`.ipynb`) renderer, ZIP archive browser & inner file preview, HTTP 206 Range streaming for PDF/Audio/Video, scoped HTML live preview (Desktop/Mobile), and 90° image rotation.

## [1.2.0] - 2026-12-08

### Changed
- Standardized English plugin display name (`File Explorer`), entrypoints (`Files`), and `/files` slash command syntax.
- Replaced blue square logo with a minimalist monochrome outline folder SVG adapting cleanly to light and dark sidebars.
- Added quick-switch recent project pill strip and fixed active-project auto-follow unlocking.

## [1.0.0] - 2026-12-08

### Added
- Initial cross-platform (macOS / Windows / Linux) read-only visual File Explorer MCP App plugin with directory tree, fuzzy filename search, content regex search, workspace overview stats, code/Markdown/image previews, and Finder / File Explorer reveal.
