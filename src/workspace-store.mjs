import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_RECENT_WORKSPACES = 20;
const MAX_RECENT_FILES = 15;
const EXISTS_CACHE_TTL_MS = 30_000;

// Lightweight TTL cache to avoid repeated statSync calls (especially on OneDrive / network mounts)
const statCache = new Map(); // resolvedPath -> { ts, exists, isDir }

function cachedPathStat(targetPath) {
  const key = process.platform === "win32" ? targetPath.toLowerCase() : targetPath;
  const now = Date.now();
  const hit = statCache.get(key);
  if (hit && now - hit.ts < EXISTS_CACHE_TTL_MS) return hit;

  let entry;
  try {
    const st = fs.statSync(targetPath);
    entry = { ts: now, exists: true, isDir: st.isDirectory() };
  } catch {
    entry = { ts: now, exists: false, isDir: false };
  }
  statCache.set(key, entry);
  if (statCache.size > 500) {
    // Evict oldest entry
    const firstKey = statCache.keys().next().value;
    if (firstKey !== undefined) statCache.delete(firstKey);
  }
  return entry;
}

export function invalidateStatCache(targetPath = "") {
  if (!targetPath) {
    statCache.clear();
    return;
  }
  const resolved = path.resolve(targetPath);
  statCache.delete(process.platform === "win32" ? resolved.toLowerCase() : resolved);
}

export function resolveDataDir(cliDataDir) {
  const dir =
    cliDataDir ||
    process.env.PLUGIN_DATA ||
    process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR ||
    path.join(os.homedir(), ".gemini", "antigravity", "plugin_data", "antigravity-file-explorer");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function stateFilePath(dataDir) {
  return path.join(dataDir, "workspaces.json");
}

function recentFilesPath(dataDir) {
  return path.join(dataDir, "recent-files.json");
}

function commandFilePath(dataDir) {
  return path.join(dataDir, "command.json");
}

function atomicWriteJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
  try {
    fs.renameSync(tmp, filePath);
  } catch {
    fs.copyFileSync(tmp, filePath);
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore cleanup error
    }
  }
}

function defaultState() {
  return {
    version: 2,
    activeWorkspace: "",
    hookWorkspace: "",
    hookUpdatedAt: 0,
    recent: [],
    pinned: [],
    preferences: {
      showHidden: false,
      showIgnored: false,
      sortBy: "name",
      sortDir: "asc",
    },
  };
}

export function samePath(a, b) {
  if (!a || !b) return false;
  const na = path.resolve(a);
  const nb = path.resolve(b);
  return process.platform === "win32" ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

export function isHomeDir(dirPath) {
  if (!dirPath) return false;
  return samePath(dirPath, os.homedir());
}

export function isMeaningfulWorkspaceDir(dirPath, { allowHome = false } = {}) {
  if (!dirPath) return false;
  const resolved = path.resolve(dirPath);
  const parsed = path.parse(resolved);
  if (resolved === parsed.root) return false;
  if (!allowHome && isHomeDir(resolved)) return false;
  const info = cachedPathStat(resolved);
  return info.exists && info.isDir;
}

export function readState(dataDir) {
  const file = stateFilePath(dataDir);
  try {
    if (!fs.existsSync(file)) return defaultState();
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return {
      ...defaultState(),
      ...raw,
      recent: Array.isArray(raw?.recent) ? raw.recent : [],
      pinned: Array.isArray(raw?.pinned) ? raw.pinned : [],
      preferences: {
        ...defaultState().preferences,
        ...(raw?.preferences && typeof raw.preferences === "object" ? raw.preferences : {}),
      },
    };
  } catch {
    return defaultState();
  }
}

export function writeState(dataDir, state) {
  atomicWriteJson(stateFilePath(dataDir), state);
}

export function recordWorkspaces(dataDir, paths, source = "hook", { allowHome = false } = {}) {
  const validPaths = [];
  for (const raw of paths || []) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const resolved = path.resolve(raw.trim());
    invalidateStatCache(resolved);
    if (isMeaningfulWorkspaceDir(resolved, { allowHome })) {
      if (!validPaths.some((p) => samePath(p, resolved))) {
        validPaths.push(resolved);
      }
    }
  }
  if (validPaths.length === 0) return readState(dataDir);

  const state = readState(dataDir);
  const isHookSource =
    source === "SessionStart" ||
    source === "PreInvocation" ||
    source === "hook" ||
    source === "mcp-root" ||
    source === "agent" ||
    source === "sidecar";

  // Short-circuit: avoid redundant disk writes if the active workspace has not actually changed!
  const top = validPaths[0];
  if (
    validPaths.length === 1 &&
    samePath(state.activeWorkspace, top) &&
    (!isHookSource || samePath(state.hookWorkspace, top)) &&
    state.recent.length > 0 &&
    samePath(state.recent[0].path, top)
  ) {
    return state;
  }

  const now = Date.now();
  for (let i = validPaths.length - 1; i >= 0; i--) {
    const wsPath = validPaths[i];
    const name = path.basename(wsPath) || wsPath;
    state.recent = state.recent.filter((item) => !samePath(item.path, wsPath));
    state.recent.unshift({
      path: wsPath,
      name,
      lastSeenAt: now,
      source,
    });
  }

  state.recent = state.recent.slice(0, MAX_RECENT_WORKSPACES);
  state.activeWorkspace = top;

  if (isHookSource && !isHomeDir(top)) {
    state.hookWorkspace = top;
    state.hookUpdatedAt = now;
  }

  writeState(dataDir, state);
  return state;
}

export function setActiveWorkspace(dataDir, wsPath, source = "manual") {
  const resolved = path.resolve(wsPath);
  invalidateStatCache(resolved);
  const allowHome = source === "manual";
  if (!isMeaningfulWorkspaceDir(resolved, { allowHome })) {
    throw new Error(`Directory does not exist: ${wsPath}`);
  }
  return recordWorkspaces(dataDir, [resolved], source, { allowHome });
}

export function togglePinWorkspace(dataDir, wsPath) {
  const resolved = path.resolve(wsPath);
  const state = readState(dataDir);
  const existsIdx = state.pinned.findIndex((item) => samePath(item.path, resolved));
  let pinnedNow = false;
  if (existsIdx >= 0) {
    state.pinned.splice(existsIdx, 1);
    pinnedNow = false;
  } else {
    state.pinned.unshift({
      path: resolved,
      name: path.basename(resolved) || resolved,
      pinnedAt: Date.now(),
    });
    pinnedNow = true;
  }
  writeState(dataDir, state);
  return { state, pinned: pinnedNow };
}

export function removeRecentWorkspace(dataDir, wsPath) {
  const resolved = path.resolve(wsPath);
  const state = readState(dataDir);
  state.recent = state.recent.filter((item) => !samePath(item.path, resolved));
  state.pinned = state.pinned.filter((item) => !samePath(item.path, resolved));
  if (samePath(state.activeWorkspace, resolved)) {
    state.activeWorkspace = state.recent[0]?.path || state.pinned[0]?.path || "";
  }
  if (samePath(state.hookWorkspace, resolved)) {
    state.hookWorkspace = "";
  }
  writeState(dataDir, state);
  return state;
}

export function updatePreferences(dataDir, patch) {
  const state = readState(dataDir);
  state.preferences = {
    ...state.preferences,
    ...patch,
  };
  writeState(dataDir, state);
  return state;
}

export function listKnownWorkspaces(dataDir, mcpRootPaths = []) {
  const state = readState(dataDir);
  const seen = new Set();
  const keyOf = (p) => (process.platform === "win32" ? path.resolve(p).toLowerCase() : path.resolve(p));
  const pinnedKeys = new Set(state.pinned.map((x) => keyOf(x.path)));

  let detectedProject = "";
  if (Array.isArray(mcpRootPaths) && mcpRootPaths.length > 0 && isMeaningfulWorkspaceDir(mcpRootPaths[0])) {
    detectedProject = path.resolve(mcpRootPaths[0]);
  } else if (state.hookWorkspace && isMeaningfulWorkspaceDir(state.hookWorkspace)) {
    detectedProject = path.resolve(state.hookWorkspace);
  } else if (state.activeWorkspace && isMeaningfulWorkspaceDir(state.activeWorkspace)) {
    detectedProject = path.resolve(state.activeWorkspace);
  }

  const items = [];
  const pushItem = (wsPath, meta = {}) => {
    if (!wsPath) return;
    const resolved = path.resolve(wsPath);
    const key = keyOf(resolved);
    if (seen.has(key)) return;
    const info = cachedPathStat(resolved);
    if (!info.exists || !info.isDir) return;
    seen.add(key);
    items.push({
      path: resolved,
      name: path.basename(resolved) || resolved,
      pinned: pinnedKeys.has(key),
      isDetectedProject: Boolean(detectedProject && samePath(detectedProject, resolved)),
      source: meta.source || "recent",
      lastSeenAt: meta.lastSeenAt || 0,
    });
  };

  for (const p of mcpRootPaths || []) {
    pushItem(p, { source: "mcp-root", lastSeenAt: Date.now() });
  }
  if (detectedProject) {
    pushItem(detectedProject, { source: "active-project", lastSeenAt: state.hookUpdatedAt || Date.now() });
  }
  if (state.activeWorkspace) {
    pushItem(state.activeWorkspace, { source: "active", lastSeenAt: Date.now() });
  }
  for (const p of state.pinned) {
    pushItem(p.path, { source: "pinned", lastSeenAt: p.pinnedAt || 0 });
  }
  for (const r of state.recent) {
    pushItem(r.path, { source: r.source || "recent", lastSeenAt: r.lastSeenAt || 0 });
  }

  return {
    activeWorkspace: state.activeWorkspace,
    detectedProject,
    hookUpdatedAt: state.hookUpdatedAt || 0,
    workspaces: items,
    preferences: state.preferences,
  };
}

// ---------- Recent Viewed Files History ----------

export function readRecentFiles(dataDir, filterRootPath = "") {
  try {
    const file = recentFilesPath(dataDir);
    if (!fs.existsSync(file)) return [];
    const list = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(list)) return [];
    const alive = list.filter((item) => item?.absPath && cachedPathStat(item.absPath).exists);
    if (filterRootPath) {
      const inRoot = alive.filter((item) => item.rootPath && samePath(item.rootPath, filterRootPath));
      const others = alive.filter((item) => !item.rootPath || !samePath(item.rootPath, filterRootPath));
      return [...inRoot, ...others].slice(0, MAX_RECENT_FILES);
    }
    return alive.slice(0, MAX_RECENT_FILES);
  } catch {
    return [];
  }
}

export function recordRecentFile(dataDir, entry) {
  if (!entry?.absPath) return [];
  const absResolved = path.resolve(entry.absPath);
  invalidateStatCache(absResolved);
  const list = readRecentFiles(dataDir);
  const filtered = list.filter((item) => !samePath(item.absPath, absResolved));
  const next = [
    {
      name: entry.name || path.basename(absResolved),
      relPath: entry.relPath || "",
      absPath: absResolved,
      rootPath: entry.rootPath ? path.resolve(entry.rootPath) : "",
      rootName: entry.rootPath ? path.basename(entry.rootPath) : "",
      ext: entry.ext || path.extname(absResolved).toLowerCase(),
      category: entry.category || "text",
      size: entry.size || 0,
      openedAt: Date.now(),
    },
    ...filtered,
  ].slice(0, MAX_RECENT_FILES);
  atomicWriteJson(recentFilesPath(dataDir), next);
  return next;
}

export function clearRecentFiles(dataDir) {
  atomicWriteJson(recentFilesPath(dataDir), []);
  return [];
}

// ---------- Agent -> Sidecar Live Command Bus ----------

export function writePendingCommand(dataDir, cmd) {
  const payload = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ts: Date.now(),
    rootPath: cmd.rootPath ? path.resolve(cmd.rootPath) : "",
    relDir: cmd.relDir || "",
    initialTab: cmd.initialTab || "browse",
    initialFile: cmd.initialFile || "",
    searchQuery: cmd.searchQuery || "",
  };
  atomicWriteJson(commandFilePath(dataDir), payload);
  return payload;
}

export function readPendingCommand(dataDir) {
  try {
    const file = commandFilePath(dataDir);
    if (!fs.existsSync(file)) return null;
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return raw && raw.id ? raw : null;
  } catch {
    return null;
  }
}
