# Antigravity File Explorer (`antigravity-file-explorer`)

<p align="center">
  <img src="assets/logo.svg" alt="File Explorer Logo" width="76" height="76" />
</p>

<p align="center">
  <strong>Cross-Platform Read-Only Visual File Explorer for Google Antigravity (macOS / Windows / Linux)</strong><br/>
  Real-time project switching · Fuzzy &amp; regex search · Multi-select <code>@mentions</code> · Selection-quote Ask Agent · 12+ rich file previews
</p>

<p align="center">
  <a href="README.md"><strong>English</strong></a> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-2.1.0-2563eb?style=flat-square" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-0f766e?style=flat-square" />
  <img alt="Runtime" src="https://img.shields.io/badge/runtime-agy--node%20(Node%20%3E%3D20)-52606d?style=flat-square" />
  <img alt="Safety" src="https://img.shields.io/badge/mode-100%25%20Read--Only-16a34a?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-64748b?style=flat-square" />
</p>

---

**Antigravity File Explorer** brings a fast, lightweight, strictly read-only project file manager directly into **Google Antigravity** — without forcing you to switch to Finder / Windows Explorer or pass fragile `--remote-debugging-port` CDP flags.

Powered by a clean **Sidecar + MCP App hybrid architecture** running on Antigravity's built-in `agy-node`, it follows project switches in real time, stays at **0% idle CPU** via `fs.watch` SSE push, and uses pure-JavaScript lazy-loaded parsers with **zero native binary dependencies**.

---

## Why Antigravity File Explorer?

| Capability | Antigravity File Explorer (`v2.1.0`) | Typical Sidecar / CDP Workarounds |
| --- | --- | --- |
| **Real-time project following** | `window.sidecar.onWorkspaceChange` + conversation metadata + 1-click project pill strip | Often stuck on old root or requires manual re-entry |
| **Zero CDP / host hacks** | 100% official Antigravity Sidecar & MCP App APIs | Requires `--remote-debugging-port=9222` Electron flags |
| **Full-project content search** | Plain text & regex search with line jump + highlight | Often limited to DOM filtering on expanded nodes |
| **Rich offline previews** | Code (`highlight.js`), Markdown, CSV/TSV, Excel, Word, PPT, PDF, Jupyter, ZIP, HTML, Media, Images | Code/image only, or macOS-only bash scripts |
| **Cross-platform portability** | Pure ESM + `agy-node` + zero native addons (macOS arm64/x64, Windows, Linux) | Shell scripts or native binaries breaking across OSes |
| **Idle CPU & RAM efficiency** | Zero polling (`fs.watch` SSE), lazy-loaded parsers (`42 ms` cold start, `7.1 MB` JS heap) | Continuous timers & eager full-bundle loading |

---

## Features

### Real-Time Workspace Navigation
- **Instant Project Switching**: Subscribes directly to `window.sidecar.onWorkspaceChange`, `window.sidecar.getWorkspaceUris()`, and `/_sidecar/get-conversation-metadata` so clicking another project in Antigravity updates the right side pane automatically.
- **Quick Project Pill Bar & Native Folder Picker**: Shows a 1-click switcher strip when working across multiple projects, plus pinned workspaces, path jump (`~` supported), and native OS folder pickers (macOS `osascript` / Windows `FolderBrowserDialog`).
- **Dual Surfaces**: Dedicated **`Files`** right side pane (Sidecar, non-disruptive beside your chat) plus an optional **`Files`** left-sidebar full-screen view (MCP App) sharing the exact same UI codebase.

### Directory Tree, Search & Overview
- **Tree**: Lazy-loaded collapsible directory tree with breadcrumbs, file sizes, modified times, sorting (**Name / Modified / Size / Type**), dotfiles (`.*`) and ignored-directory (`node_modules`, `.git`, etc.) toggles, and debounced in-place subtree filtering.
- **Multi-Select & `@path` Copy**: `Ctrl/⌘ + Click` and `Shift + Click` multi-selection; press **`Ctrl/⌘ + C`** to copy `@rel/path1 @rel/path2` directly for pasting into chat, or click **Ask** to query the agent about all selected files.
- **Find (`Ctrl/⌘ + P`)**: Full-workspace fuzzy filename & path search with matched-character highlighting, extension chips, and Modified / Largest sorting.
- **Search (`Ctrl/⌘ + Shift + F`)**: Full-workspace keyword and regex content search (case-sensitive, extension filter, current-subdir scope) with click-to-jump line highlighting.
- **Recent**: Instant 1-click access to your last 15 previewed files across workspaces.
- **Overview**: Workspace file/folder counts, total size, interactive extension distribution bar chart, Recently Modified Top 8, and Largest Files Top 8.

### Selection-Quote Ask Agent
- Highlight any text or code snippet inside the preview pane to surface a floating action bubble:
  - **Copy Quote**: Copies `@rel/path` + fenced code block to your clipboard.
  - **Ask Agent**: Opens a compact prompt dialog and sends the file reference, quoted snippet, and your question directly to the active conversation via `window.sidecar.agent.sendMessage`.

### 12+ Rich Read-Only Previews
- **Code & Text**: Lazy per-language `highlight.js` syntax highlighting (35+ languages with balanced multi-line spans), line numbers, wrap toggle, and 400-line chunk pagination.
- **Markdown (`.md`, `.mdx`)**: Clean rendered view with Source toggle.
- **CSV / TSV & Excel (`.xlsx`, `.xlsm`)**: Multi-sheet tab switcher, sticky headers, live row filter, and raw source toggle.
- **Word (`.docx`) & PowerPoint (`.pptx`, `.pptm`)**: Sanitized paper-layout HTML rendering (`mammoth`) and structured slide cards with tables & speaker notes.
- **Jupyter Notebook (`.ipynb`)**: Markdown cells, syntax-highlighted code cells, `In [N]` labels, stdout/stderr, error tracebacks, HTML tables, and embedded PNG/JPEG/SVG charts.
- **ZIP Archives (`.zip`)**: Searchable internal directory browser with compression stats and 1-click inner file preview without extracting.
- **PDF (`.pdf`), Audio & Video**: Native HTTP **206 Partial Content Range streaming** (`/api/raw`) for smooth seeking and built-in PDF viewing.
- **HTML (`.html`, `.htm`)**: Scoped live preview (`/site/`) supporting relative CSS/JS/images with Desktop / Mobile (`390px`) viewport switcher + Source toggle.
- **Images**: Checkerboard transparency toggle, Fit / `100%` zoom, 90° rotation, live pixel resolution (`W × H px`), and SVG source toggle.

### Cross-Platform OS Integration
- **Reveal in Finder / File Explorer**: `open -R` on macOS, `explorer.exe /select` on Windows, `xdg-open` on Linux.
- **Open in Default App**: Safe OS launcher blocking executable/script extensions (`.exe`, `.bat`, `.ps1`, `.cmd`, `.app`, `.command`, `.sh`, `.dmg`, etc.).
- **UTF-8 Reliable Clipboard**: Browser clipboard API with native OS fallback (`pbcopy` on macOS, UTF-8 PowerShell `Set-Clipboard` on Windows) so CJK paths always copy cleanly.

---

## Architecture

```mermaid
flowchart LR
  subgraph Antigravity["Google Antigravity Host"]
    SP["Right Side Pane (Sidecar WebView)"]
    GS["Left Sidebar / Legacy Tab (MCP App)"]
    AG["Agent (/files skill & SessionStart hook)"]
  end

  subgraph Plugin["antigravity-file-explorer (agy-node)"]
    SC["sidecar-server.mjs\nHTTP + SSE /api/events + Range 206"]
    MCP["server.mjs\nMCP App + Command Sync"]
    ENG["fs-engine.mjs + rich-parsers.mjs\n(Lazy highlight.js / jszip / mammoth)"]
    DATA["PLUGIN_DATA\nworkspaces.json · recent-files.json · command.json"]
  end

  SP <-- "window.sidecar + SSE / REST" --> SC
  GS <-- "MCP JSON-RPC (stdio)" --> MCP
  AG -- "/files & SessionStart" --> MCP
  AG -- "SessionStart" --> DATA
  SC --> ENG
  MCP --> ENG
  SC <--> DATA
  MCP <--> DATA
```

---

## Installation

Antigravity automatically discovers plugins installed under `~/.gemini/config/plugins/` (macOS/Linux) or `%USERPROFILE%\.gemini\config\plugins\` (Windows). Pre-built UI bundles (`dist/sidecar.html` and `dist/explorer.html`) are committed in this repository.

### macOS / Linux

```bash
git clone https://github.com/wuying1991/antigravity-file-explorer.git ~/.gemini/config/plugins/antigravity-file-explorer
cd ~/.gemini/config/plugins/antigravity-file-explorer
npm install --omit=dev
```

### Windows (PowerShell)

```powershell
git clone https://github.com/wuying1991/antigravity-file-explorer.git "$env:USERPROFILE\.gemini\config\plugins\antigravity-file-explorer"
Set-Location "$env:USERPROFILE\.gemini\config\plugins\antigravity-file-explorer"
npm install --omit=dev
```

> **Note**: Both `sidecar.json` and `mcp_config.json` use Antigravity's built-in `agy-node` runtime, so the plugin runs reliably on macOS and Windows even when system `node` is not in the GUI `PATH`.

### Updating

```bash
cd ~/.gemini/config/plugins/antigravity-file-explorer   # or %USERPROFILE%\.gemini\config\plugins\antigravity-file-explorer
git pull
npm install --omit=dev
```

---

## Usage & Shortcuts

### Slash Commands (`/files`)

| Command | Action |
| --- | --- |
| `/files` | Sync active project and surface the one-click `[Files]` sidecar pill |
| `/files <query>` | Open directly on **Find** filtered by `<query>` |
| `/files search <text>` | Open directly on **Search** with full-text query `<text>` |
| `/files recent` | Open **Recent** previewed files |
| `/files overview` | Open **Overview** project stats & largest files |
| `/files <relative/path>` | Open and immediately preview the specified file |

### Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl + P` / `⌘ + P` | Jump to **Find** (fuzzy filename search) |
| `Ctrl + Shift + F` / `⌘ + Shift + F` | Jump to **Search** (full-text / regex content search) |
| `Ctrl + Click` / `⌘ + Click` | Multi-select files in **Tree** |
| `Shift + Click` | Range-select files in **Tree** |
| `Ctrl + C` / `⌘ + C` | Copy `@rel/path` mentions for multi-selected files |
| `Double-click folder` | Focus into that subfolder |
| `Esc` | Close modal, popover, multi-selection, or preview pane |

---

## Security & Privacy

- **Strictly Read-Only**: Contains zero file creation, edit, rename, or deletion endpoints — your workspace files can never be modified or deleted by the plugin.
- **Workspace Containment**: Every filesystem route validates canonical realpaths against the active workspace root (`isPathInside`) to prevent path traversal (`..` / sibling-prefix escapes).
- **Safe OS Launch**: Blocks direct execution of executable and script extensions when clicking **Open**.
- **Zero Telemetry & Offline Ready**: 100% local execution; zero external network requests, zero CDN dependencies, zero telemetry.

---

## Development & Testing

```bash
npm run build   # Rebuild dist/sidecar.html and dist/explorer.html from src/
npm test        # Run unit, rich-parser, Sidecar HTTP/SSE/Range-206, and MCP stdio tests
```

## License

[MIT](LICENSE) © 2026 [wuying1991](https://github.com/wuying1991)
