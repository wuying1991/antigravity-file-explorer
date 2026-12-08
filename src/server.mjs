import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from "@modelcontextprotocol/ext-apps/server";
import { RootsListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import {
  findFiles,
  getWorkspaceStats,
  inspectFileRich,
  inspectZipEntry,
  listDirectory,
  resolveInsideRoot,
  searchContent,
} from "./fs-engine.mjs";
import {
  copyTextToClipboard,
  getPlatformInfo,
  normalizeUserPath,
  openInDefaultApp,
  pickFolderDialog,
  revealInFileManager,
} from "./platform.mjs";
import {
  clearRecentFiles,
  isMeaningfulWorkspaceDir,
  listKnownWorkspaces,
  readPendingCommand,
  readRecentFiles,
  recordRecentFile,
  recordWorkspaces,
  removeRecentWorkspace,
  resolveDataDir,
  setActiveWorkspace,
  togglePinWorkspace,
  updatePreferences,
  writePendingCommand,
} from "./workspace-store.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, "..");

export const EXPLORER_URI = "ui://antigravity-file-explorer/explorer.html";
export const SIDECAR_PILL_LINK = "[Files](sidecar://antigravity-file-explorer/explorer/)";
const PLATFORM_INFO = getPlatformInfo();

function parseDataDirArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--data-dir" && argv[i + 1]) return argv[i + 1];
    if (arg.startsWith("--data-dir=")) return arg.slice("--data-dir=".length);
  }
  return undefined;
}

const DATA_DIR = resolveDataDir(parseDataDirArg(process.argv.slice(2)));

function readExplorerHtml() {
  const target = process.env.FILE_EXPLORER_HTML || path.join(PLUGIN_ROOT, "dist", "explorer.html");
  return fs.readFileSync(target, "utf8");
}

async function queryMcpRootPaths(mcpServer) {
  try {
    const caps = mcpServer.server?.getClientCapabilities?.();
    if (!caps?.roots) return [];
    const res = await mcpServer.server.listRoots();
    const roots = Array.isArray(res?.roots) ? res.roots : [];
    const out = [];
    for (const r of roots) {
      const normalized = normalizeUserPath(r?.uri || "");
      if (normalized && isMeaningfulWorkspaceDir(normalized)) {
        out.push(normalized);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function extractMetaWorkspacePath(extra) {
  const meta = extra?._meta;
  if (!meta || typeof meta !== "object") return "";
  const candidates = [
    meta.workspacePath,
    meta.workspaceUri,
    meta.projectPath,
    meta.cwd,
    Array.isArray(meta.workspacePaths) ? meta.workspacePaths[0] : "",
    Array.isArray(meta.workspaceUris) ? meta.workspaceUris[0] : "",
    meta["com.google.antigravity/workspace"]?.rootPath,
    meta["com.google.antigravity/workspace"]?.uri,
  ];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) {
      const norm = normalizeUserPath(c);
      if (norm && isMeaningfulWorkspaceDir(norm)) return norm;
    }
  }
  return "";
}

async function resolveTargetWorkspace(
  mcpServer,
  explicitRootPath,
  { source = "agent", dataDir = DATA_DIR } = {},
) {
  const mcpRoots = await queryMcpRootPaths(mcpServer);
  if (mcpRoots.length > 0) {
    recordWorkspaces(dataDir, mcpRoots, "mcp-root");
  }

  let selected = "";
  if (explicitRootPath && explicitRootPath.trim()) {
    const norm = normalizeUserPath(explicitRootPath);
    if (!norm || !fs.existsSync(norm) || !fs.statSync(norm).isDirectory()) {
      throw new Error(`Directory not found: ${explicitRootPath}`);
    }
    setActiveWorkspace(dataDir, norm, source);
    selected = norm;
  }

  const known = listKnownWorkspaces(dataDir, mcpRoots);
  if (!selected) {
    if (known.detectedProject && isMeaningfulWorkspaceDir(known.detectedProject)) {
      selected = known.detectedProject;
    } else if (known.activeWorkspace && isMeaningfulWorkspaceDir(known.activeWorkspace)) {
      selected = known.activeWorkspace;
    } else {
      const candidate = known.workspaces.find((w) => isMeaningfulWorkspaceDir(w.path));
      if (candidate) selected = candidate.path;
      else if (
        isMeaningfulWorkspaceDir(process.cwd()) &&
        path.resolve(process.cwd()).toLowerCase() !== PLUGIN_ROOT.toLowerCase()
      ) {
        selected = path.resolve(process.cwd());
      }
    }
  }

  return {
    rootPath: selected,
    needsWorkspaceSetup: !selected,
    homePath: os.homedir(),
    detectedProject: known.detectedProject || "",
    hookUpdatedAt: known.hookUpdatedAt || 0,
    workspaces: known.workspaces,
    preferences: known.preferences,
    recentFiles: readRecentFiles(dataDir, selected),
    pendingCommand: readPendingCommand(dataDir),
  };
}

function resolveValidatedTarget(rootPath, relPath = "") {
  const normRoot = normalizeUserPath(rootPath);
  if (!normRoot || !fs.existsSync(normRoot) || !fs.statSync(normRoot).isDirectory()) {
    throw new Error(`Invalid workspace root: ${rootPath}`);
  }
  const absPath = resolveInsideRoot(normRoot, relPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Path not found: ${relPath || normRoot}`);
  }
  return { rootPath: normRoot, absPath };
}

export function createExplorerServer({ dataDir = DATA_DIR } = {}) {
  const server = new McpServer(
    {
      name: "antigravity-file-explorer",
      version: "2.0.1",
    },
    {
      capabilities: {
        resources: {},
        tools: {},
      },
    },
  );

  try {
    server.server.setNotificationHandler(RootsListChangedNotificationSchema, async () => {
      const mcpRoots = await queryMcpRootPaths(server);
      if (mcpRoots.length > 0) {
        recordWorkspaces(dataDir, mcpRoots, "mcp-root");
      }
    });
  } catch {
    // ignore if unsupported
  }

  // Register MCP App HTML resource (powers left sidebar global view & backwards-compatible saved tabs)
  registerAppResource(
    server,
    "File Explorer UI",
    EXPLORER_URI,
    {
      mimeType: RESOURCE_MIME_TYPE,
      description: "Cross-platform interactive File Explorer UI.",
      _meta: {
        ui: {
          prefersBorder: false,
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: EXPLORER_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: readExplorerHtml(),
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    }),
  );

  // Primary tool: registers ONLY `global` left-sidebar entrypoint (Sidecar owns the single right-pane `Files` tab!)
  // Also writes command.json so the Sidecar panel syncs immediately when invoked from chat or /files.
  registerAppTool(
    server,
    "open_file_explorer",
    {
      title: "File Explorer",
      description:
        "Sync and open the interactive File Explorer for the active workspace (supports browse, find, search, recent, and overview tabs). Include [Files](sidecar://antigravity-file-explorer/explorer/) in your reply so the user can toggle the right side pane in one click.",
      inputSchema: {
        rootPath: z
          .string()
          .optional()
          .describe("Absolute path of the active workspace root directory."),
        relDir: z
          .string()
          .optional()
          .describe("Optional relative subdirectory inside rootPath to open."),
        initialFile: z
          .string()
          .optional()
          .describe("Optional relative file path inside rootPath to preview immediately."),
        initialTab: z
          .enum(["browse", "find", "search", "recent", "overview"])
          .optional()
          .describe("Initial view tab: browse, find, search, recent, or overview."),
        searchQuery: z
          .string()
          .optional()
          .describe("Optional initial query for filename or content search."),
      },
      _meta: {
        ui: {
          resourceUri: EXPLORER_URI,
        },
        "com.google.antigravity/ui": {
          entrypoints: [{ type: "global", title: "Files" }],
        },
      },
    },
    async ({ rootPath, relDir, initialFile, initialTab, searchQuery } = {}, extra) => {
      try {
        const metaRoot = !rootPath ? extractMetaWorkspacePath(extra) : "";
        const resolvedArg = rootPath || metaRoot;
        const ctx = await resolveTargetWorkspace(server, resolvedArg, {
          source: resolvedArg ? "agent" : "manual",
          dataDir,
        });

        // Push command to sidecar when invoked with explicit args
        if (resolvedArg || relDir || initialFile || initialTab || searchQuery) {
          writePendingCommand(dataDir, {
            rootPath: ctx.rootPath,
            relDir: relDir || "",
            initialTab: initialTab || "browse",
            initialFile: initialFile || "",
            searchQuery: searchQuery || "",
          });
        }

        if (ctx.needsWorkspaceSetup || !ctx.rootPath) {
          return {
            content: [
              {
                type: "text",
                text: `File Explorer ready (no project folder detected yet). Open ${SIDECAR_PILL_LINK} or select a folder.`,
              },
            ],
            structuredContent: {
              platformInfo: PLATFORM_INFO,
              rootPath: "",
              needsWorkspaceSetup: true,
              homePath: ctx.homePath,
              detectedProject: "",
              hookUpdatedAt: ctx.hookUpdatedAt,
              workspaces: ctx.workspaces,
              recentFiles: ctx.recentFiles,
              preferences: ctx.preferences,
              listing: null,
              initialTab: initialTab || "browse",
              initialFile: "",
              searchQuery: searchQuery || "",
            },
          };
        }

        let listing;
        try {
          listing = listDirectory(ctx.rootPath, relDir || "", ctx.preferences);
        } catch {
          listing = listDirectory(ctx.rootPath, "", ctx.preferences);
        }

        const dirLabel = listing.relDir ? `${path.basename(ctx.rootPath)}/${listing.relDir}` : ctx.rootPath;
        return {
          content: [
            {
              type: "text",
              text: `File Explorer synced to ${dirLabel} (${listing.summary.folderCount} folders, ${listing.summary.fileCount} files). Toggle right side pane: ${SIDECAR_PILL_LINK}`,
            },
          ],
          structuredContent: {
            platformInfo: PLATFORM_INFO,
            rootPath: ctx.rootPath,
            needsWorkspaceSetup: false,
            homePath: ctx.homePath,
            detectedProject: ctx.detectedProject,
            hookUpdatedAt: ctx.hookUpdatedAt,
            workspaces: ctx.workspaces,
            recentFiles: ctx.recentFiles,
            preferences: ctx.preferences,
            listing,
            initialTab: initialTab || "browse",
            initialFile: initialFile || "",
            searchQuery: searchQuery || "",
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: "text", text: `Failed to open File Explorer: ${msg}` }],
        };
      }
    },
  );

  // ---------- App-Only Tools (used when UI runs in MCP App global / legacy tab mode) ----------

  server.registerTool(
    "app_bootstrap",
    {
      title: "Bootstrap workspace",
      description: "Switch or load workspace with initial directory listing and recent files.",
      inputSchema: {
        rootPath: z.string().optional(),
        workspaceUri: z.string().optional(),
        source: z.string().optional(),
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ rootPath, workspaceUri, source } = {}, extra) => {
      try {
        const raw = rootPath || workspaceUri || extractMetaWorkspacePath(extra);
        const ctx = await resolveTargetWorkspace(server, raw, {
          source: source || (raw ? "manual" : "hook"),
          dataDir,
        });
        const listing = ctx.rootPath ? listDirectory(ctx.rootPath, "", ctx.preferences) : null;
        return {
          content: [{ type: "text", text: ctx.rootPath || "needs-setup" }],
          structuredContent: {
            platformInfo: PLATFORM_INFO,
            rootPath: ctx.rootPath,
            needsWorkspaceSetup: ctx.needsWorkspaceSetup,
            homePath: ctx.homePath,
            detectedProject: ctx.detectedProject,
            hookUpdatedAt: ctx.hookUpdatedAt,
            workspaces: ctx.workspaces,
            recentFiles: ctx.recentFiles,
            preferences: ctx.preferences,
            listing,
            pendingCommand: ctx.pendingCommand,
          },
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_sync",
    {
      title: "Sync workspace state",
      description: "Poll active project workspace, recent files, and pending command.",
      inputSchema: { currentRoot: z.string().optional() },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ currentRoot } = {}, extra) => {
      const metaRoot = extractMetaWorkspacePath(extra);
      if (metaRoot) recordWorkspaces(dataDir, [metaRoot], "mcp-root");
      const mcpRoots = await queryMcpRootPaths(server);
      if (mcpRoots.length > 0) recordWorkspaces(dataDir, mcpRoots, "mcp-root");
      const known = listKnownWorkspaces(dataDir, mcpRoots);
      return {
        content: [{ type: "text", text: known.detectedProject || "none" }],
        structuredContent: {
          detectedProject: known.detectedProject || "",
          hookUpdatedAt: known.hookUpdatedAt || 0,
          workspaces: known.workspaces,
          homePath: os.homedir(),
          recentFiles: readRecentFiles(dataDir, currentRoot || known.detectedProject || ""),
          pendingCommand: readPendingCommand(dataDir),
        },
      };
    },
  );

  server.registerTool(
    "app_list",
    {
      title: "List directory",
      description: "List workspace directory entries with metadata.",
      inputSchema: {
        rootPath: z.string(),
        relDir: z.string().optional(),
        showHidden: z.boolean().optional(),
        showIgnored: z.boolean().optional(),
        sortBy: z.enum(["name", "size", "mtime", "ext"]).optional(),
        sortDir: z.enum(["asc", "desc"]).optional(),
        savePrefs: z.boolean().optional(),
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ rootPath, relDir, showHidden, showIgnored, sortBy, sortDir, savePrefs }) => {
      try {
        const normRoot = normalizeUserPath(rootPath);
        const opts = {
          showHidden: Boolean(showHidden),
          showIgnored: Boolean(showIgnored),
          sortBy: sortBy || "name",
          sortDir: sortDir || "asc",
        };
        if (savePrefs) updatePreferences(dataDir, opts);
        const listing = listDirectory(normRoot, relDir || "", opts);
        return {
          content: [{ type: "text", text: `Listed ${listing.items.length} entries` }],
          structuredContent: { listing, preferences: opts },
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_stats",
    {
      title: "Workspace stats",
      description: "Compute workspace file/folder statistics.",
      inputSchema: {
        rootPath: z.string(),
        showHidden: z.boolean().optional(),
        showIgnored: z.boolean().optional(),
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ rootPath, showHidden, showIgnored }) => {
      try {
        const stats = getWorkspaceStats(normalizeUserPath(rootPath), {
          showHidden: Boolean(showHidden),
          showIgnored: Boolean(showIgnored),
        });
        return { content: [{ type: "text", text: `Scanned ${stats.totalFiles} files` }], structuredContent: { stats } };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_find",
    {
      title: "Find files",
      description: "Fuzzy search filenames and paths.",
      inputSchema: {
        rootPath: z.string(),
        query: z.string().optional(),
        extFilter: z.string().optional(),
        pathPrefix: z.string().optional(),
        sortBy: z.enum(["relevance", "mtime", "size", "name"]).optional(),
        showHidden: z.boolean().optional(),
        showIgnored: z.boolean().optional(),
        limit: z.number().int().min(1).max(300).optional(),
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ rootPath, query, extFilter, pathPrefix, sortBy, showHidden, showIgnored, limit }) => {
      try {
        const result = findFiles(normalizeUserPath(rootPath), query || "", {
          extFilter: extFilter || "",
          pathPrefix: pathPrefix || "",
          sortBy: sortBy || "relevance",
          showHidden: Boolean(showHidden),
          showIgnored: Boolean(showIgnored),
          limit: limit || 150,
        });
        return { content: [{ type: "text", text: `Found ${result.totalMatched}` }], structuredContent: result };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_search",
    {
      title: "Search content",
      description: "Search keywords or regex inside workspace text files.",
      inputSchema: {
        rootPath: z.string(),
        query: z.string(),
        isRegex: z.boolean().optional(),
        caseSensitive: z.boolean().optional(),
        extFilter: z.string().optional(),
        pathPrefix: z.string().optional(),
        showHidden: z.boolean().optional(),
        showIgnored: z.boolean().optional(),
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ rootPath, query, isRegex, caseSensitive, extFilter, pathPrefix, showHidden, showIgnored }) => {
      try {
        const result = searchContent(normalizeUserPath(rootPath), query, {
          isRegex: Boolean(isRegex),
          caseSensitive: Boolean(caseSensitive),
          extFilter: extFilter || "",
          pathPrefix: pathPrefix || "",
          showHidden: Boolean(showHidden),
          showIgnored: Boolean(showIgnored),
        });
        return { content: [{ type: "text", text: `Found ${result.totalMatches}` }], structuredContent: result };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_inspect",
    {
      title: "Inspect file",
      description: "Inspect file metadata and rich preview.",
      inputSchema: {
        rootPath: z.string(),
        relPath: z.string(),
        startLine: z.number().int().min(1).optional(),
        maxLines: z.number().int().min(20).max(1200).optional(),
        aroundLine: z.number().int().min(1).optional(),
      },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ rootPath, relPath, startLine, maxLines, aroundLine }) => {
      try {
        const normRoot = normalizeUserPath(rootPath);
        const detail = await inspectFileRich(normRoot, relPath, {
          startLine: startLine || 1,
          maxLines: maxLines || 400,
          aroundLine: aroundLine ?? null,
          sidecarMode: false,
        });
        let recentFiles = readRecentFiles(dataDir, normRoot);
        if (!detail.isDir && detail.absPath) {
          recentFiles = recordRecentFile(dataDir, {
            name: detail.name,
            relPath: detail.relPath,
            absPath: detail.absPath,
            rootPath: normRoot,
            ext: detail.ext,
            category: detail.category,
            size: detail.size,
          });
        }
        return {
          content: [{ type: "text", text: `Inspected ${detail.relPath}` }],
          structuredContent: { file: detail, recentFiles },
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_zip_entry",
    {
      title: "Inspect ZIP entry",
      description: "Preview a single entry inside a .zip archive.",
      inputSchema: { rootPath: z.string(), relPath: z.string(), entryPath: z.string() },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ rootPath, relPath, entryPath }) => {
      try {
        const entry = await inspectZipEntry(normalizeUserPath(rootPath), relPath, entryPath);
        return { content: [{ type: "text", text: entry.name }], structuredContent: { entry } };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_recent",
    {
      title: "Recent files",
      description: "List or clear recently previewed files.",
      inputSchema: { rootPath: z.string().optional(), action: z.enum(["list", "clear"]).optional() },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ rootPath, action } = {}) => {
      if (action === "clear") clearRecentFiles(dataDir);
      const recentFiles = readRecentFiles(dataDir, rootPath || "");
      return { content: [{ type: "text", text: `${recentFiles.length} recent` }], structuredContent: { recentFiles } };
    },
  );

  server.registerTool(
    "app_reveal",
    {
      title: "Reveal in Finder / Explorer",
      description: "Highlight file or folder in native OS file manager.",
      inputSchema: { rootPath: z.string(), relPath: z.string().optional() },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ rootPath, relPath }) => {
      try {
        const { absPath } = resolveValidatedTarget(rootPath, relPath || "");
        await revealInFileManager(absPath);
        const message = `${PLATFORM_INFO.revealDone}: ${path.basename(absPath)}`;
        return { content: [{ type: "text", text: message }], structuredContent: { ok: true, message } };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_open_default",
    {
      title: "Open in OS default app",
      description: "Open non-executable workspace file in OS default application.",
      inputSchema: { rootPath: z.string(), relPath: z.string() },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ rootPath, relPath }) => {
      try {
        const { absPath } = resolveValidatedTarget(rootPath, relPath);
        await openInDefaultApp(absPath);
        const message = `Opened with OS default app: ${path.basename(absPath)}`;
        return { content: [{ type: "text", text: message }], structuredContent: { ok: true, message } };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_clipboard",
    {
      title: "Copy to clipboard",
      description: "Copy text to OS clipboard.",
      inputSchema: { text: z.string() },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ text }) => {
      try {
        await copyTextToClipboard(text);
        return { content: [{ type: "text", text: "Copied" }], structuredContent: { ok: true } };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_pick_folder",
    {
      title: "Pick folder",
      description: "Open native OS folder picker dialog.",
      inputSchema: { currentPath: z.string().optional() },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ currentPath } = {}) => {
      try {
        const picked = await pickFolderDialog(currentPath || "");
        if (!picked) return { content: [{ type: "text", text: "Cancelled" }], structuredContent: { cancelled: true } };
        const ctx = await resolveTargetWorkspace(server, picked, { source: "manual", dataDir });
        const listing = listDirectory(ctx.rootPath, "", ctx.preferences);
        return {
          content: [{ type: "text", text: `Picked ${ctx.rootPath}` }],
          structuredContent: {
            cancelled: false,
            platformInfo: PLATFORM_INFO,
            rootPath: ctx.rootPath,
            needsWorkspaceSetup: false,
            homePath: ctx.homePath,
            detectedProject: ctx.detectedProject,
            hookUpdatedAt: ctx.hookUpdatedAt,
            workspaces: ctx.workspaces,
            recentFiles: ctx.recentFiles,
            preferences: ctx.preferences,
            listing,
          },
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  server.registerTool(
    "app_manage_workspace",
    {
      title: "Manage workspace",
      description: "Pin or remove saved workspace.",
      inputSchema: { action: z.enum(["pin", "remove"]), wsPath: z.string() },
      _meta: { ui: { visibility: ["app"] } },
    },
    async ({ action, wsPath }) => {
      try {
        const norm = normalizeUserPath(wsPath);
        if (!norm) throw new Error("Invalid workspace path");
        let pinned = false;
        if (action === "pin") pinned = togglePinWorkspace(dataDir, norm).pinned;
        else removeRecentWorkspace(dataDir, norm);
        const known = listKnownWorkspaces(dataDir, []);
        return {
          content: [{ type: "text", text: "Updated" }],
          structuredContent: { ok: true, pinned, detectedProject: known.detectedProject, workspaces: known.workspaces },
        };
      } catch (err) {
        return { isError: true, content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );

  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const server = createExplorerServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
