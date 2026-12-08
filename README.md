# Antigravity File Explorer (`antigravity-file-explorer`)

A cross-platform (**macOS / Windows / Linux**) read-only visual **File Explorer** plugin for **Google Antigravity** (`v2.0.0`). Built with a clean **Sidecar UI + MCP Sync** hybrid architecture powered by Antigravity's built-in `agy-node` — zero CDP flags, zero native addons, and instant real-time workspace switching right in the right side pane.

---

## Highlights

- **Real-Time Project Following (Sidecar Runtime)**
  - Subscribes directly to `window.sidecar.onWorkspaceChange`, `window.sidecar.getWorkspaceUris()`, and conversation metadata (`/_sidecar/get-conversation-metadata`) so switching projects in Antigravity updates the file tree immediately — without waiting for a chat turn.
  - Also includes a 1-click quick-switch pill strip for recent/pinned projects and native macOS (`osascript`) / Windows (`FolderBrowserDialog`) folder pickers.
  - Stays strictly in the **right side pane (`Files`)** so browsing never interrupts your active conversation.
- **Directory Tree, Multi-Select & Search**
  - **Tree**: Lazy-loaded collapsible tree with breadcrumbs, sizes, modified times, item counts, sorting (Name / Modified / Size / Type), dotfiles & ignored-dir toggles, in-place subtree filter, and **`Ctrl/⌘+Click` / `Shift+Click` multi-select** with **`Ctrl/⌘+C`** to copy `@rel/path` mentions directly into chat.
  - **Find (`Ctrl/⌘ + P`)**: Full-workspace fuzzy filename/path finder with character highlights and extension chips.
  - **Search (`Ctrl/⌘ + Shift + F`)**: Full-workspace text & regex content search with line numbers and click-to-jump line highlighting.
  - **Recent**: Instant access to your last 15 previewed files.
  - **Overview**: File/folder counts, total size, extension distribution bars, recently modified, and largest files.
- **Selection Quote & Ask Agent**
  - Highlight any text/code inside the preview pane to reveal a floating bubble: **Copy Quote** (filepath + fenced code block) or **Ask Agent** (inline prompt dialog sending directly to the active conversation via `window.sidecar.agent.sendMessage`).
- **Rich Multi-Format Read-Only Previews**
  - **Code / Text**: Server-side `highlight.js` syntax highlighting (35+ languages), line numbers, wrap toggle, chunk pagination.
  - **Markdown**: Rendered view / highlighted source toggle.
  - **CSV / TSV & Excel (`.xlsx`, `.xlsm`)**: Multi-sheet switcher, sticky headers, and live row filter.
  - **Word (`.docx`) & PowerPoint (`.pptx`)**: Clean paper layout / slide cards with tables and speaker notes.
  - **Jupyter Notebook (`.ipynb`)**: Markdown cells, syntax-highlighted code cells, stdout/stderr, tracebacks, HTML tables, and embedded PNG/SVG charts.
  - **ZIP Archives (`.zip`)**: Browse archive tree and click any inner file to preview without extracting.
  - **PDF, Audio & Video**: Native HTTP 206 Partial Content Range streaming.
  - **HTML**: Scoped live preview with Desktop / Mobile (390px) viewport switcher + source view.
  - **Images**: Checkerboard toggle, Fit / 100% zoom, 90° rotation, natural pixel resolution, and SVG source toggle.
- **OS Integration (macOS & Windows)**
  - Reveal in **Finder** (`open -R`) / **File Explorer** (`explorer /select`), open in OS default app (with executable extension safety guard), and UTF-8 reliable clipboard fallback (`pbcopy` / PowerShell `Set-Clipboard`).

---

## Installation (macOS & Windows)

Pure ESM Node.js with **zero platform-specific native binaries** — the exact same repository works on macOS (Apple Silicon & Intel), Windows, and Linux.

### macOS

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

> `dist/sidecar.html` is prebuilt. After editing files in `src/`, run `npm run build` and `npm test`.

---

## Usage

- **Slash Command `/files`**:
  - `/files` — Sync & surface `[Files](sidecar://antigravity-file-explorer/explorer/)` pill for the active workspace
  - `/files <query>` — Jump straight to filename fuzzy search
  - `/files search <text>` — Jump straight to content search
  - `/files recent` — Open recently previewed files
  - `/files overview` — Open workspace stats & largest files
- **Right Side Pane**: Open **Files** from the side pane `+` menu or click the `[Files]` pill in chat. Keep the tab open to watch it automatically follow project switches.

## License

MIT
