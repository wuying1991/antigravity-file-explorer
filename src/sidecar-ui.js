const getSidecar = () => window.sidecar;
const IS_MCP_APP = typeof __MCP_EXT_APPS__ !== "undefined";
let mcpApp = null;
let mcpConnected = false;
let mcpCanMessage = false;

const MCP_TOOL_BY_ENDPOINT = {
  "/api/bootstrap": "app_bootstrap",
  "/api/sync": "app_sync",
  "/api/list": "app_list",
  "/api/stats": "app_stats",
  "/api/find": "app_find",
  "/api/search": "app_search",
  "/api/inspect": "app_inspect",
  "/api/zip-entry": "app_zip_entry",
  "/api/recent": "app_recent",
  "/api/reveal": "app_reveal",
  "/api/open-default": "app_open_default",
  "/api/clipboard": "app_clipboard",
  "/api/pick-folder": "app_pick_folder",
  "/api/manage-workspace": "app_manage_workspace",
};

const state = {
  isWide: window.innerWidth >= 780,
  platformInfo: {
    platform: "win32",
    osLabel: "OS",
    fileManagerLabel: "Explorer",
    revealLabel: "Reveal in File Manager",
    revealDone: "Revealed in File Manager",
    pathSep: "/",
    modKey: "Ctrl",
  },
  hostWorkspaceUri: "",
  rootPath: "",
  needsWorkspaceSetup: false,
  homePath: "",
  detectedProject: "",
  lastSeenHookUpdatedAt: 0,
  lastHandledCommandId: "",
  manualLocked: false,
  workspaces: [],
  recentFiles: [],
  preferences: {
    showHidden: false,
    showIgnored: false,
    sortBy: "name",
    sortDir: "asc",
  },
  activeTab: "browse", // browse | find | search | recent | overview
  wsPopoverOpen: false,
  wsInputPath: "",

  // Browse tab & multi-selection
  currentRelDir: "",
  listing: null,
  browseFilter: "",
  expandedDirs: new Set(),
  treeCache: new Map(),
  loadingDirs: new Set(),
  multiSelected: new Map(), // relPath -> { relPath, absPath, name, size }
  lastClickedRelPath: "",

  // Find tab
  findQuery: "",
  findExt: "",
  findSort: "relevance",
  findScopeCurrentDir: false,
  findLoading: false,
  findResult: null,

  // Content search tab
  searchQuery: "",
  searchRegex: false,
  searchCase: false,
  searchExt: "",
  searchScopeCurrentDir: false,
  searchLoading: false,
  searchResult: null,
  collapsedSearchFiles: new Set(),

  // Overview tab
  statsLoading: false,
  stats: null,

  // Preview pane
  selectedRelPath: "",
  previewLoading: false,
  previewError: "",
  previewFile: null,
  showSource: false,
  codeWrap: false,
  imgChecker: true,
  imgActualSize: false,
  imgRotateDeg: 0,
  imgDimensions: "",
  htmlViewport: "desktop", // desktop | mobile
  activeSheetIndex: 0,
  tableFilter: "",
  zipFilter: "",
  zipActiveEntry: null, // { entryPath, loading, detail, error }
  pendingScrollLine: null,

  // Selection quote bubble & Ask Agent popover
  selectionText: "",
  quoteBubblePos: null, // { left, top }
  askModal: null, // { title, snippet, targetFiles, quoteText, prompt }

  // Layout split
  splitLeftPct: 42,
  drawerHeightPct: 54,

  loading: true,
  error: "",
  toastMsg: "",
};

let toastTimer = null;
let findDebounce = null;
let searchDebounce = null;
let browseFilterDebounce = null;
let tableFilterDebounce = null;
let zipFilterDebounce = null;
let syncInFlight = false;
let lastSyncAt = 0;
let switchSeq = 0;
let inspectSeq = 0;
let sseSource = null;

// 30-second frontend directory cache for instant project back-and-forth switching (<5ms)
const workspaceListingCache = new Map(); // normalizedRoot -> { ts, data }
const WS_CACHE_TTL_MS = 30_000;

function wsCacheKey(p) {
  return String(p || "").replace(/[\\/]+$/, "").toLowerCase();
}

// ---------- SVG Icons ----------

const ICONS = {
  folder: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>`,
  folderOpen: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/></svg>`,
  file: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>`,
  code: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
  image: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>`,
  table: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/></svg>`,
  archive: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>`,
  chevronRight: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`,
  chevronDown: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
  refresh: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>`,
  search: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`,
  copy: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`,
  external: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`,
  pin: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></svg>`,
  chat: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
  close: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
  rotate: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>`,
};

// ---------- Utilities ----------

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function samePathClient(a, b) {
  if (!a || !b) return false;
  const na = String(a).replace(/[\\/]+$/, "");
  const nb = String(b).replace(/[\\/]+$/, "");
  return state.platformInfo?.platform === "win32"
    ? na.toLowerCase() === nb.toLowerCase()
    : na === nb;
}

function formatSize(bytes) {
  if (bytes == null || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatTime(ms) {
  if (!ms) return "";
  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 60 && diffSec >= 0) return "just now";
  if (diffSec < 3600 && diffSec >= 0) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400 && diffSec >= 0) return `${Math.floor(diffSec / 3600)}h ago`;
  const d = new Date(ms);
  const now = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() === now.getFullYear() ? `${mm}-${dd}` : `${d.getFullYear()}-${mm}-${dd}`;
}

function formatFullDateTime(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function categoryColor(cat) {
  switch (cat) {
    case "folder": return "#3b82f6";
    case "code": return "#8b5cf6";
    case "markdown": return "#0ea5e9";
    case "image": return "#10b981";
    case "config": return "#f59e0b";
    case "data": return "#14b8a6";
    case "document": return "#ef4444";
    case "archive": return "#a855f7";
    case "media": return "#ec4899";
    default: return "var(--text-tertiary)";
  }
}

function categoryIcon(item, isExpanded = false) {
  const color = categoryColor(item.category);
  let svg = ICONS.file;
  if (item.isDir) svg = isExpanded ? ICONS.folderOpen : ICONS.folder;
  else if (item.category === "code") svg = ICONS.code;
  else if (item.category === "image") svg = ICONS.image;
  else if (item.category === "data") svg = ICONS.table;
  else if (item.category === "archive") svg = ICONS.archive;
  return `<span class="file-icon" style="color:${color}">${svg}</span>`;
}

function formatMention(relPath) {
  const clean = String(relPath || "").replace(/\\/g, "/");
  return clean.includes(" ") ? `@"${clean}"` : `@${clean}`;
}

function highlightByIndices(text, indices) {
  if (!indices || indices.length === 0) return escapeHtml(text);
  const set = new Set(indices);
  let out = "";
  let inHl = false;
  for (let i = 0; i < text.length; i++) {
    const want = set.has(i);
    if (want && !inHl) { out += '<mark class="hl">'; inHl = true; }
    else if (!want && inHl) { out += "</mark>"; inHl = false; }
    out += escapeHtml(text[i]);
  }
  if (inHl) out += "</mark>";
  return out;
}

function highlightRange(text, start, len) {
  const s = Math.max(0, Math.min(text.length, start));
  const e = Math.max(s, Math.min(text.length, s + len));
  return `${escapeHtml(text.slice(0, s))}<mark class="hl">${escapeHtml(text.slice(s, e))}</mark>${escapeHtml(text.slice(e))}`;
}

function renderMarkdown(md) {
  const lines = String(md ?? "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inCode = false;
  let codeBuf = [];
  let inUl = false;
  let inOl = false;
  let inTable = false;

  const closeLists = () => {
    if (inUl) { out.push("</ul>"); inUl = false; }
    if (inOl) { out.push("</ol>"); inOl = false; }
    if (inTable) { out.push("</tbody></table>"); inTable = false; }
  };

  const inlineMd = (s) => {
    let h = escapeHtml(s);
    h = h.replace(/`([^`]+)`/g, "<code>$1</code>");
    h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    h = h.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
    return h;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimStart().startsWith("```")) {
      if (inCode) {
        out.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
        codeBuf = [];
        inCode = false;
      } else {
        closeLists();
        inCode = true;
      }
      continue;
    }
    if (inCode) { codeBuf.push(line); continue; }
    if (!line.trim()) { closeLists(); continue; }

    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      closeLists();
      const lvl = heading[1].length;
      out.push(`<h${lvl}>${inlineMd(heading[2])}</h${lvl}>`);
      continue;
    }
    if (/^(\s*[-*_]\s*){3,}$/.test(line)) { closeLists(); out.push("<hr />"); continue; }
    if (line.startsWith("> ")) { closeLists(); out.push(`<blockquote>${inlineMd(line.slice(2))}</blockquote>`); continue; }

    if (line.includes("|") && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]+$/.test(lines[i + 1])) {
      closeLists();
      const headers = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      out.push("<table><thead><tr>" + headers.map((c) => `<th>${inlineMd(c)}</th>`).join("") + "</tr></thead><tbody>");
      inTable = true;
      i++;
      continue;
    }
    if (inTable && line.includes("|")) {
      const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      out.push("<tr>" + cells.map((c) => `<td>${inlineMd(c)}</td>`).join("") + "</tr>");
      continue;
    } else if (inTable) {
      out.push("</tbody></table>");
      inTable = false;
    }

    const ulMatch = line.match(/^\s*[-*+]\s+(.+)$/);
    if (ulMatch) {
      if (inOl) { out.push("</ol>"); inOl = false; }
      if (!inUl) { out.push("<ul>"); inUl = true; }
      out.push(`<li>${inlineMd(ulMatch[1])}</li>`);
      continue;
    }
    const olMatch = line.match(/^\s*\d+\.\s+(.+)$/);
    if (olMatch) {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (!inOl) { out.push("<ol>"); inOl = true; }
      out.push(`<li>${inlineMd(olMatch[1])}</li>`);
      continue;
    }
    closeLists();
    out.push(`<p>${inlineMd(line)}</p>`);
  }
  if (inCode) out.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
  closeLists();
  return out.join("\n");
}

function showToast(msg) {
  state.toastMsg = msg;
  renderToastOnly();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    state.toastMsg = "";
    renderToastOnly();
  }, 2400);
}

function renderToastOnly() {
  let el = document.getElementById("app-toast");
  if (!state.toastMsg) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement("div");
    el.id = "app-toast";
    el.className = "toast";
    document.body.appendChild(el);
  }
  el.textContent = state.toastMsg;
}

// ---------- Dual Sidecar / MCP App API Bridge ----------

async function fetchApi(endpoint, body = {}, method = "POST") {
  if (IS_MCP_APP) {
    const toolName = MCP_TOOL_BY_ENDPOINT[endpoint];
    if (!toolName || !mcpApp || !mcpConnected) {
      throw new Error(`Unavailable in MCP App view: ${endpoint}`);
    }
    const cleanArgs = {};
    for (const [k, v] of Object.entries(body || {})) {
      if (v !== undefined && v !== null) cleanArgs[k] = v;
    }
    const res = await mcpApp.callServerTool({ name: toolName, arguments: cleanArgs });
    if (res?.isError) {
      const errText = res?.content?.find((c) => c.type === "text")?.text || "Operation failed";
      throw new Error(errText);
    }
    return res?.structuredContent || {};
  }

  const s = getSidecar();
  const payload = method === "POST" ? JSON.stringify(body) : undefined;
  let res;

  if (s && typeof s.fetch === "function") {
    res = await s.fetch(endpoint, { method, body: payload });
  } else {
    const token = new URLSearchParams(window.location.search).get("token");
    const headers = { "Content-Type": "application/json" };
    if (token) headers["X-Sidecar-Token"] = token;
    res = await fetch(endpoint, { method, headers, body: payload });
  }

  const data = await res.json();
  if (!res.ok || data?.error) {
    throw new Error(data?.error || `HTTP ${res.status}`);
  }
  return data;
}

// Real-time active workspace detection from Antigravity Sidecar runtime
async function resolveHostWorkspaceUri() {
  if (IS_MCP_APP) return "";
  const s = getSidecar();
  const convId = s?.conversationId || new URLSearchParams(window.location.search).get("conversationId");

  if (convId) {
    try {
      const metaRes = await fetchApi("/_sidecar/get-conversation-metadata", { conversationId: convId });
      const meta =
        metaRes?.response?.conversationMetadata?.metadata ||
        metaRes?.response?.conversation_metadata?.metadata;
      const uri = meta?.workspaces?.[0]?.workspaceFolderAbsoluteUri || meta?.workspaceUris?.[0];
      if (uri) return uri;
    } catch {
      // fall through
    }
  }

  if (s && typeof s.getWorkspaceUris === "function") {
    try {
      const uris = await Promise.race([
        s.getWorkspaceUris(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 450)),
      ]);
      if (Array.isArray(uris) && uris.length > 0 && uris[0]) return uris[0];
    } catch {
      // fall through
    }
  }

  return "";
}

async function copyTextReliable(text, label) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast(`Copied ${label}`);
      return;
    }
  } catch { /* fallback */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    if (ok) {
      showToast(`Copied ${label}`);
      return;
    }
  } catch { /* fallback */ }
  try {
    await fetchApi("/api/clipboard", { text });
    showToast(`Copied ${label}`);
  } catch (err) {
    showToast(`Copy failed: ${err.message}`);
  }
}

async function sendPromptToAgent(promptText) {
  if (IS_MCP_APP) {
    if (mcpApp && mcpConnected && mcpCanMessage) {
      try {
        await mcpApp.sendMessage({ role: "user", content: [{ type: "text", text: promptText }] });
        showToast("Sent to active conversation");
        return true;
      } catch (err) {
        showToast(`Direct send failed, copied to clipboard (${err.message})`);
      }
    }
    await copyTextReliable(promptText, "prompt (paste into chat)");
    return false;
  }

  const s = getSidecar();
  try {
    if (s?.agent && typeof s.agent.sendMessage === "function") {
      await s.agent.sendMessage(promptText);
      showToast("Sent to active conversation");
      return true;
    }
    if (typeof s?.sendMessage === "function") {
      await s.sendMessage(promptText);
      showToast("Sent to active conversation");
      return true;
    }
  } catch (err) {
    showToast(`Direct send failed, copied to clipboard (${err.message})`);
  }
  await copyTextReliable(promptText, "prompt (paste into chat)");
  return false;
}

// ---------- State Operations ----------

function applyBootstrap(data, { manual = false } = {}) {
  if (!data) return;
  if (data.platformInfo) state.platformInfo = data.platformInfo;
  if (typeof data.homePath === "string") state.homePath = data.homePath;
  if (typeof data.detectedProject === "string") state.detectedProject = data.detectedProject;
  if (typeof data.hookUpdatedAt === "number" && data.hookUpdatedAt > state.lastSeenHookUpdatedAt) {
    state.lastSeenHookUpdatedAt = data.hookUpdatedAt;
  }
  state.needsWorkspaceSetup = Boolean(data.needsWorkspaceSetup);
  if (typeof data.rootPath === "string") {
    state.rootPath = data.rootPath;
    state.wsInputPath = data.rootPath;
  }
  if (manual && state.rootPath && state.detectedProject) {
    state.manualLocked = !samePathClient(state.rootPath, state.detectedProject);
  } else if (!manual) {
    state.manualLocked = false;
  }
  if (Array.isArray(data.workspaces)) state.workspaces = data.workspaces;
  if (Array.isArray(data.recentFiles)) state.recentFiles = data.recentFiles;
  if (data.preferences) state.preferences = { ...state.preferences, ...data.preferences };

  if (data.listing) {
    state.listing = data.listing;
    state.currentRelDir = data.listing.relDir || "";
    state.treeCache.clear();
    state.expandedDirs.clear();
    state.treeCache.set(state.currentRelDir, data.listing.items || []);
  } else {
    state.listing = null;
    state.currentRelDir = "";
    state.treeCache.clear();
    state.expandedDirs.clear();
  }
  state.multiSelected.clear();
  state.stats = null;
  state.findResult = null;
  state.searchResult = null;
  state.loading = false;
  state.error = "";
}

async function switchWorkspace(targetPath, { manual = true, workspaceUri = "", bypassCache = false } = {}) {
  const mySeq = ++switchSeq;
  state.error = "";
  state.wsPopoverOpen = false;

  // Instant hit from 30s frontend cache when bouncing between recent projects
  const cacheKey = targetPath ? wsCacheKey(targetPath) : "";
  const cached = !bypassCache && cacheKey ? workspaceListingCache.get(cacheKey) : null;
  if (cached && Date.now() - cached.ts < WS_CACHE_TTL_MS) {
    applyBootstrap(cached.data, { manual: Boolean(manual && targetPath) });
    state.previewFile = null;
    state.selectedRelPath = "";
    state.previewError = "";
    state.zipActiveEntry = null;
    render();
    return;
  }

  state.loading = true;
  render();
  try {
    const data = await fetchApi("/api/bootstrap", {
      rootPath: targetPath || undefined,
      workspaceUri: workspaceUri || undefined,
      source: manual ? "manual" : "sidecar",
    });
    if (mySeq !== switchSeq) return; // Discard stale project switch
    if (data?.rootPath) {
      workspaceListingCache.set(wsCacheKey(data.rootPath), { ts: Date.now(), data });
    }
    applyBootstrap(data, { manual: Boolean(manual && targetPath) });
    state.previewFile = null;
    state.selectedRelPath = "";
    state.previewError = "";
    state.zipActiveEntry = null;
    if (!state.needsWorkspaceSetup && state.rootPath) {
      if (state.activeTab === "overview") loadWorkspaceStats();
      else if (state.activeTab === "find") runFindFiles();
      else if (state.activeTab === "search" && state.searchQuery.trim()) runContentSearch();
    }
  } catch (err) {
    if (mySeq !== switchSeq) return;
    state.loading = false;
    state.error = err.message;
  }
  render();
}

async function applyPendingCommandIfNew(cmd) {
  if (!cmd || !cmd.id || cmd.id === state.lastHandledCommandId) return false;
  // Ignore stale commands older than 30s on initial boot
  if (!state.lastHandledCommandId && Date.now() - (cmd.ts || 0) > 30000) {
    state.lastHandledCommandId = cmd.id;
    return false;
  }
  state.lastHandledCommandId = cmd.id;

  if (cmd.rootPath && !samePathClient(cmd.rootPath, state.rootPath)) {
    await switchWorkspace(cmd.rootPath, { manual: false });
  }
  if (cmd.initialTab) state.activeTab = cmd.initialTab;
  if (cmd.searchQuery) {
    if (state.activeTab === "search") state.searchQuery = cmd.searchQuery;
    else state.findQuery = cmd.searchQuery;
  }
  if (cmd.relDir && state.rootPath) {
    await loadDirectory(cmd.relDir, { focusDir: true });
  }
  render();
  if (cmd.initialFile && state.rootPath) {
    await inspectSelectedFile(cmd.initialFile);
  }
  if (state.activeTab === "overview" && state.rootPath) loadWorkspaceStats();
  else if (state.activeTab === "find" && state.rootPath) runFindFiles();
  else if (state.activeTab === "search" && state.searchQuery && state.rootPath) runContentSearch();
  return true;
}

async function applyServerPushState(syncData) {
  if (!syncData) return false;
  if (Array.isArray(syncData.workspaces)) state.workspaces = syncData.workspaces;
  if (Array.isArray(syncData.recentFiles)) state.recentFiles = syncData.recentFiles;
  if (typeof syncData.homePath === "string") state.homePath = syncData.homePath;

  if (syncData.pendingCommand) {
    const handled = await applyPendingCommandIfNew(syncData.pendingCommand);
    if (handled) return true;
  }

  const latest = syncData.detectedProject || "";
  const nextHookTs = typeof syncData.hookUpdatedAt === "number" ? syncData.hookUpdatedAt : 0;
  const hookAdvanced = nextHookTs > state.lastSeenHookUpdatedAt;
  const prevDetected = state.detectedProject;
  state.detectedProject = latest;

  if (hookAdvanced) {
    state.lastSeenHookUpdatedAt = nextHookTs;
    state.manualLocked = false;
  }

  if (latest && (state.needsWorkspaceSetup || !state.rootPath)) {
    await switchWorkspace(latest, { manual: false });
    showToast(`Project detected: ${latest.split(/[\\/]/).filter(Boolean).pop()}`);
    return true;
  }

  if (latest && (hookAdvanced || !state.manualLocked) && !samePathClient(state.rootPath, latest)) {
    await switchWorkspace(latest, { manual: false });
    showToast(`Synced to project: ${latest.split(/[\\/]/).filter(Boolean).pop()}`);
    return true;
  }

  if (prevDetected !== latest) render();
  return false;
}

async function syncWithHostAndServer({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - lastSyncAt < 1500) return;
  if (syncInFlight) return;
  syncInFlight = true;
  lastSyncAt = now;
  try {
    const uri = await resolveHostWorkspaceUri();
    if (uri && (force || uri !== state.hostWorkspaceUri)) {
      state.hostWorkspaceUri = uri;
      state.manualLocked = false;
      const mySeq = ++switchSeq;
      const data = await fetchApi("/api/bootstrap", { workspaceUri: uri, source: "sidecar" });
      if (mySeq !== switchSeq) return;
      if (data?.rootPath) {
        workspaceListingCache.set(wsCacheKey(data.rootPath), { ts: Date.now(), data });
      }
      const prevRoot = state.rootPath;
      applyBootstrap(data, { manual: false });
      if (prevRoot && !samePathClient(prevRoot, state.rootPath)) {
        state.previewFile = null;
        state.selectedRelPath = "";
        showToast(`Switched project: ${state.rootPath.split(/[\\/]/).filter(Boolean).pop()}`);
      }
      if (data.pendingCommand) await applyPendingCommandIfNew(data.pendingCommand);
      render();
      return;
    }

    const syncData = await fetchApi("/api/sync", {
      currentRoot: state.rootPath || undefined,
    });
    await applyServerPushState(syncData);
  } catch {
    // ignore transient sync error
  } finally {
    syncInFlight = false;
  }
}

async function loadDirectory(relDir = "", { focusDir = false, savePrefs = false } = {}) {
  if (!state.rootPath) return;
  if (focusDir) {
    state.currentRelDir = relDir;
    state.expandedDirs.clear();
    state.treeCache.clear();
    state.loading = true;
  } else {
    state.loadingDirs.add(relDir);
  }
  render();

  try {
    const data = await fetchApi("/api/list", {
      rootPath: state.rootPath,
      relDir,
      showHidden: state.preferences.showHidden,
      showIgnored: state.preferences.showIgnored,
      sortBy: state.preferences.sortBy,
      sortDir: state.preferences.sortDir,
      savePrefs,
    });
    if (data.listing) {
      state.treeCache.set(data.listing.relDir || "", data.listing.items || []);
      if (focusDir || relDir === state.currentRelDir) {
        state.listing = data.listing;
        state.currentRelDir = data.listing.relDir || "";
      }
    }
    state.error = "";
  } catch (err) {
    state.error = err.message;
  } finally {
    state.loading = false;
    state.loadingDirs.delete(relDir);
    render();
  }
}

async function refreshCurrentView() {
  workspaceListingCache.clear();
  await syncWithHostAndServer({ force: true });
  if (!state.rootPath) return;
  if (state.activeTab === "browse") {
    const prevExpanded = [...state.expandedDirs];
    state.treeCache.clear();
    await loadDirectory(state.currentRelDir, { focusDir: false });
    for (const rel of prevExpanded) {
      if (state.expandedDirs.has(rel)) await loadDirectory(rel, { focusDir: false });
    }
    if (state.selectedRelPath) inspectSelectedFile(state.selectedRelPath, { keepMode: true });
    showToast("Refreshed");
  } else if (state.activeTab === "find") {
    await runFindFiles();
  } else if (state.activeTab === "search") {
    await runContentSearch();
  } else if (state.activeTab === "overview") {
    await loadWorkspaceStats();
  } else if (state.activeTab === "recent") {
    const data = await fetchApi("/api/recent", { rootPath: state.rootPath });
    state.recentFiles = data.recentFiles || [];
    render();
  }
}

async function toggleExpandDir(relDir) {
  if (state.expandedDirs.has(relDir)) {
    state.expandedDirs.delete(relDir);
    render();
    return;
  }
  state.expandedDirs.add(relDir);
  if (!state.treeCache.has(relDir)) {
    await loadDirectory(relDir, { focusDir: false });
  } else {
    render();
  }
}

async function loadWorkspaceStats() {
  if (!state.rootPath) return;
  state.statsLoading = true;
  render();
  try {
    const data = await fetchApi("/api/stats", {
      rootPath: state.rootPath,
      showHidden: state.preferences.showHidden,
      showIgnored: state.preferences.showIgnored,
    });
    state.stats = data.stats || null;
  } catch (err) {
    showToast(`Stats failed: ${err.message}`);
  } finally {
    state.statsLoading = false;
    render();
  }
}

async function runFindFiles() {
  if (!state.rootPath) return;
  state.findLoading = true;
  render();
  try {
    state.findResult = await fetchApi("/api/find", {
      rootPath: state.rootPath,
      query: state.findQuery,
      extFilter: state.findExt,
      pathPrefix: state.findScopeCurrentDir ? state.currentRelDir : "",
      sortBy: state.findSort,
      showHidden: state.preferences.showHidden,
      showIgnored: state.preferences.showIgnored,
      limit: 150,
    });
  } catch (err) {
    showToast(`Find failed: ${err.message}`);
  } finally {
    state.findLoading = false;
    render();
  }
}

async function runContentSearch() {
  if (!state.rootPath) return;
  if (!state.searchQuery.trim()) {
    state.searchResult = null;
    render();
    return;
  }
  state.searchLoading = true;
  state.error = "";
  render();
  try {
    state.searchResult = await fetchApi("/api/search", {
      rootPath: state.rootPath,
      query: state.searchQuery,
      isRegex: state.searchRegex,
      caseSensitive: state.searchCase,
      extFilter: state.searchExt,
      pathPrefix: state.searchScopeCurrentDir ? state.currentRelDir : "",
      showHidden: state.preferences.showHidden,
      showIgnored: state.preferences.showIgnored,
    });
    state.collapsedSearchFiles.clear();
  } catch (err) {
    state.error = err.message;
  } finally {
    state.searchLoading = false;
    render();
  }
}

async function inspectSelectedFile(relPath, { startLine = 1, aroundLine = null, keepMode = false } = {}) {
  if (!state.rootPath || !relPath) return;
  const mySeq = ++inspectSeq;
  state.selectedRelPath = relPath;
  state.previewLoading = true;
  state.previewError = "";
  state.imgDimensions = "";
  state.quoteBubblePos = null;
  state.selectionText = "";
  if (!keepMode) {
    state.showSource = false;
    state.imgRotateDeg = 0;
    state.activeSheetIndex = 0;
    state.tableFilter = "";
    state.zipFilter = "";
    state.zipActiveEntry = null;
  }
  state.pendingScrollLine = aroundLine || null;
  render();

  try {
    const data = await fetchApi("/api/inspect", {
      rootPath: state.rootPath,
      relPath,
      startLine,
      maxLines: 400,
      aroundLine,
    });
    if (mySeq !== inspectSeq) return; // Discard stale preview response
    state.previewFile = data.file || null;
    if (Array.isArray(data.recentFiles)) state.recentFiles = data.recentFiles;
  } catch (err) {
    if (mySeq !== inspectSeq) return;
    state.previewFile = null;
    state.previewError = err.message;
  } finally {
    if (mySeq !== inspectSeq) return;
    state.previewLoading = false;
    render();
    if (state.pendingScrollLine) {
      requestAnimationFrame(() => {
        const el = document.querySelector(`.code-line[data-line="${state.pendingScrollLine}"]`);
        if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
        state.pendingScrollLine = null;
      });
    }
  }
}

async function openZipInnerEntry(entryPath) {
  if (!state.previewFile || !entryPath) return;
  state.zipActiveEntry = { entryPath, loading: true, detail: null, error: "" };
  render();
  try {
    const data = await fetchApi("/api/zip-entry", {
      rootPath: state.rootPath,
      relPath: state.previewFile.relPath,
      entryPath,
    });
    state.zipActiveEntry = { entryPath, loading: false, detail: data.entry, error: "" };
  } catch (err) {
    state.zipActiveEntry = { entryPath, loading: false, detail: null, error: err.message };
  }
  render();
}

async function pickFolderNative() {
  state.wsPopoverOpen = false;
  render();
  try {
    const data = await fetchApi("/api/pick-folder", { currentPath: state.rootPath });
    if (!data.cancelled) {
      applyBootstrap(data, { manual: true });
      state.previewFile = null;
      state.selectedRelPath = "";
      showToast(`Opened: ${state.rootPath}`);
      render();
    }
  } catch (err) {
    showToast(`Folder picker failed: ${err.message}`);
  }
}

async function revealOnOS(relPath = "") {
  try {
    const data = await fetchApi("/api/reveal", { rootPath: state.rootPath, relPath });
    showToast(data.message || state.platformInfo.revealDone);
  } catch (err) {
    showToast(`Reveal failed: ${err.message}`);
  }
}

async function openDefaultOnOS(relPath) {
  try {
    const data = await fetchApi("/api/open-default", { rootPath: state.rootPath, relPath });
    showToast(data.message || "Opened in default app");
  } catch (err) {
    showToast(err.message);
  }
}

async function manageSavedWorkspace(action, wsPath) {
  try {
    const data = await fetchApi("/api/manage-workspace", { action, wsPath });
    if (Array.isArray(data.workspaces)) state.workspaces = data.workspaces;
    showToast(action === "pin" ? (data.pinned ? "Pinned workspace" : "Unpinned workspace") : "Removed from history");
    render();
  } catch (err) {
    showToast(err.message);
  }
}

// ---------- Tree Filter Helpers (in-place matching across loaded subtrees) ----------

function subtreeHasMatch(items, queryLower) {
  for (const item of items || []) {
    if (item.name.toLowerCase().includes(queryLower) || item.relPath.toLowerCase().includes(queryLower)) {
      return true;
    }
    if (item.isDir && state.treeCache.has(item.relPath)) {
      if (subtreeHasMatch(state.treeCache.get(item.relPath), queryLower)) return true;
    }
  }
  return false;
}

function collectVisibleTreeItems(items, filterLower, out = []) {
  for (const item of items || []) {
    const selfMatch =
      !filterLower ||
      item.name.toLowerCase().includes(filterLower) ||
      item.relPath.toLowerCase().includes(filterLower);
    const childList = item.isDir ? state.treeCache.get(item.relPath) : null;
    const childMatch = filterLower && childList ? subtreeHasMatch(childList, filterLower) : false;
    if (!selfMatch && !childMatch) continue;
    out.push(item);
    const expanded = item.isDir && (state.expandedDirs.has(item.relPath) || childMatch);
    if (expanded && childList) {
      collectVisibleTreeItems(childList, filterLower, out);
    }
  }
  return out;
}

// ---------- Rendering ----------

function renderHeader() {
  const wsName = state.rootPath
    ? state.rootPath.split(/[\\/]/).filter(Boolean).pop() || state.rootPath
    : "No workspace";

  const wsPopoverHtml = state.wsPopoverOpen
    ? `
    <div class="ws-popover" id="ws-popover">
      <form class="ws-path-form" id="ws-path-form">
        <input class="text-input" id="ws-path-input" type="text" placeholder="Enter absolute folder path (~ supported)..." value="${escapeHtml(state.wsInputPath)}" />
        <button type="submit" class="icon-btn primary">Go</button>
        <button type="button" class="icon-btn subtle-border" data-act="pick-folder">Browse…</button>
      </form>
      <div class="ws-list">
        ${
          state.workspaces.length === 0
            ? `<div style="padding:10px;font-size:12px;color:var(--text-tertiary);text-align:center">No recent workspaces yet</div>`
            : state.workspaces
                .map((ws) => {
                  const isCurrent = samePathClient(ws.path, state.rootPath);
                  return `
                  <div class="ws-item ${isCurrent ? "current" : ""}" data-ws-switch="${escapeHtml(ws.path)}">
                    <span class="file-icon" style="color:${ws.pinned ? "#f59e0b" : "#3b82f6"}">${ICONS.folder}</span>
                    <div class="ws-item-main">
                      <div class="ws-item-name">${escapeHtml(ws.name)}${ws.pinned ? " ★" : ""}${ws.isDetectedProject ? ' <span class="badge accent" style="margin-left:4px">Active</span>' : ""}</div>
                      <div class="ws-item-path" title="${escapeHtml(ws.path)}">${escapeHtml(ws.path)}</div>
                    </div>
                    <div class="ws-item-actions">
                      <button type="button" class="mini-act" data-ws-pin="${escapeHtml(ws.path)}" title="${ws.pinned ? "Unpin" : "Pin"}">${ICONS.pin}</button>
                      <button type="button" class="mini-act" data-ws-remove="${escapeHtml(ws.path)}" title="Remove">${ICONS.close}</button>
                    </div>
                  </div>`;
                })
                .join("")
        }
      </div>
    </div>`
    : "";

  const projectStripHtml =
    state.workspaces.length >= 2
      ? `<div class="project-strip" title="Quick switch between recent projects">
          ${state.workspaces
            .slice(0, 6)
            .map((ws) => {
              const isCur = samePathClient(ws.path, state.rootPath);
              return `<button type="button" class="proj-pill ${isCur ? "active" : ""}" data-ws-switch="${escapeHtml(ws.path)}" title="${escapeHtml(ws.path)}">${ws.isDetectedProject ? '<span class="proj-live-dot" title="Active project"></span>' : ""}${escapeHtml(ws.name)}</button>`;
            })
            .join("")}
        </div>`
      : "";

  return `
  <header class="top-bar">
    <div class="ws-row">
      <button type="button" class="ws-picker-btn" data-act="toggle-ws-popover" title="${escapeHtml(state.rootPath)}">
        <span class="file-icon" style="color:#3b82f6">${ICONS.folderOpen}</span>
        <span class="ws-name">${escapeHtml(wsName)}</span>
        <span class="ws-path-hint">${escapeHtml(state.rootPath)}</span>
        <span style="margin-left:auto;color:var(--text-tertiary)">${ICONS.chevronDown}</span>
      </button>
      <button type="button" class="icon-btn" data-act="refresh" title="Refresh">${ICONS.refresh}</button>
      <button type="button" class="icon-btn" data-act="reveal-root" title="${escapeHtml(state.platformInfo.revealLabel)}">${ICONS.external}</button>
      ${wsPopoverHtml}
    </div>
    ${projectStripHtml}
    <div class="tab-row">
      <nav class="tabs">
        <button type="button" class="tab-btn ${state.activeTab === "browse" ? "active" : ""}" data-tab="browse">Tree</button>
        <button type="button" class="tab-btn ${state.activeTab === "find" ? "active" : ""}" data-tab="find">Find</button>
        <button type="button" class="tab-btn ${state.activeTab === "search" ? "active" : ""}" data-tab="search">Search</button>
        <button type="button" class="tab-btn ${state.activeTab === "recent" ? "active" : ""}" data-tab="recent">Recent${state.recentFiles.length ? ` (${state.recentFiles.length})` : ""}</button>
        <button type="button" class="tab-btn ${state.activeTab === "overview" ? "active" : ""}" data-tab="overview">Overview</button>
      </nav>
      <div class="tab-toggles">
        <button type="button" class="icon-btn ${state.preferences.showHidden ? "active" : ""}" data-act="toggle-hidden" title="Show dotfiles">.*</button>
        <button type="button" class="icon-btn ${state.preferences.showIgnored ? "active" : ""}" data-act="toggle-ignored" title="Show ignored dirs (node_modules, .git)">Ignored</button>
      </div>
    </div>
  </header>`;
}

function renderSyncBanner() {
  if (!state.detectedProject || !state.rootPath) return "";
  if (samePathClient(state.rootPath, state.detectedProject)) return "";
  const projName = state.detectedProject.split(/[\\/]/).filter(Boolean).pop() || state.detectedProject;
  return `
  <div class="sync-banner">
    <span class="sync-banner-text" title="${escapeHtml(state.detectedProject)}">Active project: <strong>${escapeHtml(projName)}</strong></span>
    <button type="button" class="icon-btn primary" style="height:22px;font-size:11.5px" data-act="jump-detected-project">Switch</button>
  </div>`;
}

function renderMultiSelectBar() {
  if (state.multiSelected.size === 0) return "";
  return `
  <div class="multi-bar">
    <span><strong>${state.multiSelected.size}</strong> selected (${escapeHtml(state.platformInfo.modKey)}+C copies @mentions)</span>
    <div style="display:flex;gap:4px">
      <button type="button" class="icon-btn subtle-border" style="height:22px;font-size:11.5px" data-act="copy-multi-mentions">${ICONS.copy} Copy @</button>
      <button type="button" class="icon-btn primary" style="height:22px;font-size:11.5px" data-act="ask-multi-files">${ICONS.chat} Ask</button>
      <button type="button" class="icon-btn" style="height:22px" data-act="clear-multi">${ICONS.close}</button>
    </div>
  </div>`;
}

function renderSetupView() {
  return `
  <div class="scroll-list">
    <div class="setup-card">
      <div class="setup-title">No Project Folder Bound Yet</div>
      <div class="setup-desc">
        File Explorer automatically tracks your active Antigravity workspace. Run <code>/files</code> in chat or pick a project folder below:
      </div>
      <form class="ws-path-form" id="setup-path-form">
        <input class="text-input" id="setup-path-input" type="text" placeholder="Paste project folder path..." value="${escapeHtml(state.wsInputPath)}" />
        <button type="submit" class="icon-btn primary">Open</button>
      </form>
      <div class="setup-actions">
        <button type="button" class="icon-btn primary" data-act="pick-folder">Browse Folder…</button>
        <button type="button" class="icon-btn subtle-border" data-act="check-active-now">Detect Project</button>
        ${state.homePath ? `<button type="button" class="icon-btn" style="margin-left:auto" data-act="browse-home">Browse Home (~)</button>` : ""}
      </div>
    </div>
  </div>`;
}

function renderTreeRows(items, depth = 0) {
  const filterLower = state.browseFilter.trim().toLowerCase();
  let html = "";

  for (const item of items) {
    const selfMatch =
      !filterLower ||
      item.name.toLowerCase().includes(filterLower) ||
      item.relPath.toLowerCase().includes(filterLower);
    const childList = item.isDir ? state.treeCache.get(item.relPath) : null;
    const childMatch = filterLower && childList ? subtreeHasMatch(childList, filterLower) : false;
    if (!selfMatch && !childMatch) continue;

    const isExpanded = item.isDir && (state.expandedDirs.has(item.relPath) || childMatch);
    const isSelected = !item.isDir && state.selectedRelPath === item.relPath;
    const isMulti = state.multiSelected.has(item.relPath);
    const guides = depth > 0 ? '<span class="tree-guide"></span>'.repeat(depth) : "";

    const metaText = item.isDir
      ? `<span class="meta-size">${item.childCount != null ? `${item.childCount}` : ""}</span><span class="meta-time">${formatTime(item.mtimeMs)}</span>`
      : `<span class="meta-size">${formatSize(item.size)}</span><span class="meta-time">${formatTime(item.mtimeMs)}</span>`;

    html += `
    <div class="file-row ${isSelected ? "selected" : ""} ${isMulti ? "multi-selected" : ""}" data-row-path="${escapeHtml(item.relPath)}" data-row-dir="${item.isDir ? "1" : "0"}" data-row-abs="${escapeHtml(item.absPath || "")}" data-row-name="${escapeHtml(item.name)}" data-row-size="${item.size || 0}">
      <span class="tree-indent">${guides}</span>
      ${
        item.isDir
          ? `<button type="button" class="chevron-btn" data-expand="${escapeHtml(item.relPath)}" title="${isExpanded ? "Collapse" : "Expand"}">${isExpanded ? ICONS.chevronDown : ICONS.chevronRight}</button>`
          : `<span class="chevron-spacer"></span>`
      }
      ${categoryIcon(item, isExpanded)}
      <div class="file-main">
        <div class="file-name" title="${escapeHtml(item.relPath)}">${escapeHtml(item.name)}${item.isSymlink ? " ↗" : ""}</div>
      </div>
      <div class="file-meta hide-on-hover">${metaText}</div>
      <div class="row-actions">
        <button type="button" class="mini-act" data-act-copy-mention="${escapeHtml(item.relPath)}" title="Copy @mention">${ICONS.copy}</button>
        <button type="button" class="mini-act" data-act-reveal="${escapeHtml(item.relPath)}" title="${escapeHtml(state.platformInfo.revealLabel)}">${ICONS.external}</button>
      </div>
    </div>`;

    if (isExpanded) {
      if (state.loadingDirs.has(item.relPath)) {
        html += `<div class="file-row" style="padding-left:${(depth + 1) * 18 + 24}px;color:var(--text-tertiary);font-size:12px">Loading…</div>`;
      } else {
        const children = childList || [];
        if (children.length === 0) {
          html += `<div class="file-row" style="padding-left:${(depth + 1) * 18 + 24}px;color:var(--text-tertiary);font-size:11.5px">(empty)</div>`;
        } else {
          html += renderTreeRows(children, depth + 1);
        }
      }
    }
  }
  return html;
}

function renderBrowseTab() {
  const listing = state.listing;
  if (!listing) return `<div class="empty-state"><div class="empty-title">Loading workspace…</div></div>`;

  const crumbs = (listing.breadcrumbs || [])
    .map((c, idx, arr) => {
      const isLast = idx === arr.length - 1;
      return `${idx > 0 ? '<span class="crumb-sep">/</span>' : ""}<button type="button" class="crumb-btn ${isLast ? "current" : ""}" data-cd="${escapeHtml(c.relPath)}" title="${escapeHtml(c.relPath || state.rootPath)}">${escapeHtml(c.name)}</button>`;
    })
    .join("");

  const s = listing.summary || { folderCount: 0, fileCount: 0, directSize: 0, hiddenSkipped: 0, ignoredSkipped: 0 };
  const skippedParts = [];
  if (s.hiddenSkipped > 0) skippedParts.push(`${s.hiddenSkipped} hidden`);
  if (s.ignoredSkipped > 0) skippedParts.push(`${s.ignoredSkipped} ignored`);
  const rowsHtml = renderTreeRows(listing.items || [], 0);

  return `
  <div class="sub-toolbar">
    <div class="breadcrumbs">${crumbs}</div>
    <select class="sort-select" id="browse-sort-select" title="Sort by">
      <option value="name" ${state.preferences.sortBy === "name" ? "selected" : ""}>Name</option>
      <option value="mtime" ${state.preferences.sortBy === "mtime" ? "selected" : ""}>Modified</option>
      <option value="size" ${state.preferences.sortBy === "size" ? "selected" : ""}>Size</option>
      <option value="ext" ${state.preferences.sortBy === "ext" ? "selected" : ""}>Type</option>
    </select>
    <button type="button" class="icon-btn subtle-border" style="height:25px" data-act="toggle-sort-dir" title="Sort order">${state.preferences.sortDir === "asc" ? "↑" : "↓"}</button>
  </div>
  <div class="sub-toolbar" style="padding-top:4px;padding-bottom:4px">
    <input class="text-input" id="browse-filter-input" type="text" placeholder="Filter tree (Cmd/Ctrl+Click multi-select)..." value="${escapeHtml(state.browseFilter)}" />
    ${state.browseFilter ? `<button type="button" class="icon-btn" data-act="clear-browse-filter">${ICONS.close}</button>` : ""}
  </div>
  <div class="dir-summary">
    <span>${s.folderCount} dirs · ${s.fileCount} files · ${formatSize(s.directSize)}</span>
    <span>${skippedParts.length > 0 ? `Skipped ${skippedParts.join(", ")}` : `${state.platformInfo.modKey}+Click to multi-select`}</span>
  </div>
  <div class="scroll-list" id="browse-list">
    ${rowsHtml || `<div class="empty-state"><div class="empty-title">${state.browseFilter ? "No matching items in loaded tree" : "Empty folder"}</div></div>`}
  </div>`;
}

function renderFindTab() {
  const presets = [
    { label: "All", val: "" },
    { label: "TS/JS", val: "ts,tsx,js,jsx,mjs" },
    { label: "Python", val: "py,ipynb" },
    { label: "Docs", val: "md,pdf,docx,pptx" },
    { label: "Data", val: "csv,tsv,xlsx,json,yaml" },
    { label: "Images", val: "png,jpg,jpeg,gif,svg,webp" },
  ];
  const res = state.findResult;
  const items = res?.items || [];

  const listHtml = state.findLoading
    ? `<div class="empty-state"><div class="empty-title">Searching files…</div></div>`
    : !res
      ? `<div class="empty-state"><div class="empty-title">Fuzzy search filenames & paths</div><div>Type part of a name (e.g. <code>srv</code> → <code>src/server.mjs</code>), or leave empty to sort by Modified / Size</div></div>`
      : items.length === 0
        ? `<div class="empty-state"><div class="empty-title">No matching files</div></div>`
        : items
            .map((item) => {
              const isSelected = !item.isDir && state.selectedRelPath === item.relPath;
              const dirPart = item.relPath.includes("/") ? item.relPath.slice(0, item.relPath.lastIndexOf("/")) : "";
              return `
              <div class="file-row ${isSelected ? "selected" : ""}" data-row-path="${escapeHtml(item.relPath)}" data-row-dir="${item.isDir ? "1" : "0"}" data-row-abs="${escapeHtml(item.absPath || "")}" data-row-name="${escapeHtml(item.name)}" data-row-size="${item.size || 0}">
                ${categoryIcon(item)}
                <div class="file-main">
                  <div class="file-name">${highlightByIndices(item.relPath, item.matchIndices)}</div>
                  ${dirPart ? `<div class="file-subpath">${escapeHtml(dirPart)}</div>` : ""}
                </div>
                <div class="file-meta hide-on-hover">
                  <span class="meta-size">${item.isDir ? "dir" : formatSize(item.size)}</span>
                  <span class="meta-time">${formatTime(item.mtimeMs)}</span>
                </div>
                <div class="row-actions">
                  <button type="button" class="mini-act" data-act-copy-mention="${escapeHtml(item.relPath)}" title="Copy @mention">${ICONS.copy}</button>
                  <button type="button" class="mini-act" data-act-reveal="${escapeHtml(item.relPath)}" title="${escapeHtml(state.platformInfo.revealLabel)}">${ICONS.external}</button>
                </div>
              </div>`;
            })
            .join("");

  return `
  <div class="sub-toolbar">
    <input class="text-input" id="find-query-input" type="text" placeholder="Fuzzy find files (${state.platformInfo.modKey}+P)..." value="${escapeHtml(state.findQuery)}" />
    <select class="sort-select" id="find-sort-select">
      <option value="relevance" ${state.findSort === "relevance" ? "selected" : ""}>Relevance</option>
      <option value="mtime" ${state.findSort === "mtime" ? "selected" : ""}>Modified</option>
      <option value="size" ${state.findSort === "size" ? "selected" : ""}>Largest</option>
      <option value="name" ${state.findSort === "name" ? "selected" : ""}>Path</option>
    </select>
    <div class="chip-row">
      ${presets.map((p) => `<button type="button" class="filter-chip ${state.findExt === p.val ? "active" : ""}" data-find-ext="${escapeHtml(p.val)}">${p.label}</button>`).join("")}
      ${state.currentRelDir ? `<button type="button" class="filter-chip ${state.findScopeCurrentDir ? "active" : ""}" data-act="toggle-find-scope">Current dir only</button>` : ""}
    </div>
  </div>
  ${res ? `<div class="dir-summary"><span>${res.totalMatched} matched · ${res.scanned} scanned</span><span>${res.durationMs} ms${res.truncated ? " (capped)" : ""}</span></div>` : ""}
  <div class="scroll-list">${listHtml}</div>`;
}

function renderSearchTab() {
  const res = state.searchResult;
  const files = res?.files || [];

  const bodyHtml = state.searchLoading
    ? `<div class="empty-state"><div class="empty-title">Searching file contents…</div></div>`
    : !res
      ? `<div class="empty-state"><div class="empty-title">Search text or regex across project files</div><div>Click any matching line to jump directly to it in preview</div></div>`
      : files.length === 0
        ? `<div class="empty-state"><div class="empty-title">No content matches found</div></div>`
        : files
            .map((file) => {
              const collapsed = state.collapsedSearchFiles.has(file.relPath);
              return `
              <div class="search-file-card">
                <div class="search-file-head" data-toggle-search-file="${escapeHtml(file.relPath)}">
                  <span style="color:var(--text-tertiary)">${collapsed ? ICONS.chevronRight : ICONS.chevronDown}</span>
                  ${categoryIcon({ isDir: false, category: file.category })}
                  <div class="file-main">
                    <div class="file-name">${escapeHtml(file.name)}</div>
                    <div class="file-subpath">${escapeHtml(file.relPath)}</div>
                  </div>
                  <span class="badge accent">${file.matches.length}</span>
                </div>
                ${
                  collapsed
                    ? ""
                    : file.matches
                        .map(
                          (m) => `
                        <div class="match-row" data-jump-file="${escapeHtml(file.relPath)}" data-jump-line="${m.line}">
                          <span class="match-lineno">${m.line}</span>
                          <span class="match-code">${highlightRange(m.text, m.snippetCol, m.matchLen)}</span>
                        </div>`,
                        )
                        .join("")
                }
              </div>`;
            })
            .join("");

  return `
  <div class="sub-toolbar">
    <input class="text-input" id="search-query-input" type="text" placeholder="Search content (${state.platformInfo.modKey}+Shift+F)..." value="${escapeHtml(state.searchQuery)}" />
    <button type="button" class="icon-btn ${state.searchCase ? "active" : "subtle-border"}" style="height:27px" data-act="toggle-search-case" title="Case sensitive">Aa</button>
    <button type="button" class="icon-btn ${state.searchRegex ? "active" : "subtle-border"}" style="height:27px" data-act="toggle-search-regex" title="Regular expression">.*</button>
    <button type="button" class="icon-btn primary" style="height:27px" data-act="run-search">${ICONS.search}</button>
    <div style="display:flex;align-items:center;gap:6px;width:100%">
      <input class="text-input" id="search-ext-input" type="text" style="height:24px;font-size:11.5px" placeholder="Extensions filter, e.g. ts,py,md (optional)" value="${escapeHtml(state.searchExt)}" />
      ${state.currentRelDir ? `<button type="button" class="filter-chip ${state.searchScopeCurrentDir ? "active" : ""}" data-act="toggle-search-scope">In ${escapeHtml(state.currentRelDir.split("/").pop())}</button>` : ""}
    </div>
  </div>
  ${res ? `<div class="dir-summary"><span>${res.totalMatches} matches in ${res.filesMatched} files (${res.filesScanned} scanned)</span><span>${res.durationMs} ms</span></div>` : ""}
  <div class="scroll-list">${bodyHtml}</div>`;
}

function renderRecentTab() {
  const list = state.recentFiles || [];
  return `
  <div class="dir-summary">
    <span>Recently previewed files (${list.length})</span>
    ${list.length ? `<button type="button" class="icon-btn" style="height:20px;font-size:11px" data-act="clear-recent">Clear</button>` : ""}
  </div>
  <div class="scroll-list">
    ${
      list.length === 0
        ? `<div class="empty-state"><div class="empty-title">No recently viewed files</div><div>Files you preview will appear here for quick 1-click access</div></div>`
        : list
            .map((item) => {
              const inCurrent = item.rootPath && samePathClient(item.rootPath, state.rootPath);
              return `
              <div class="file-row ${inCurrent && state.selectedRelPath === item.relPath ? "selected" : ""}" data-recent-root="${escapeHtml(item.rootPath)}" data-recent-rel="${escapeHtml(item.relPath)}">
                ${categoryIcon({ isDir: false, category: item.category })}
                <div class="file-main">
                  <div class="file-name">${escapeHtml(item.name)}${!inCurrent && item.rootName ? ` <span class="badge" style="margin-left:4px">${escapeHtml(item.rootName)}</span>` : ""}</div>
                  <div class="file-subpath">${escapeHtml(item.relPath || item.absPath)}</div>
                </div>
                <div class="file-meta">
                  <span class="meta-size">${formatSize(item.size)}</span>
                  <span class="meta-time">${formatTime(item.openedAt)}</span>
                </div>
              </div>`;
            })
            .join("")
    }
  </div>`;
}

function renderOverviewTab() {
  if (state.statsLoading) return `<div class="empty-state"><div class="empty-title">Analyzing workspace…</div></div>`;
  const st = state.stats;
  if (!st) return `<div class="empty-state"><button type="button" class="icon-btn primary" data-act="load-stats">Analyze Workspace</button></div>`;
  const maxExtCount = Math.max(1, ...(st.topExtensions || []).map((e) => e.count));

  const renderQuickList = (title, items, showSizePrimary) => `
    <div class="section-card">
      <h3 class="section-title"><span>${title}</span></h3>
      ${items.length === 0
        ? `<div style="font-size:12px;color:var(--text-tertiary)">No files</div>`
        : items.map((item) => `
            <div class="file-row" data-row-path="${escapeHtml(item.relPath)}" data-row-dir="0" data-row-abs="${escapeHtml(item.absPath || "")}" data-row-name="${escapeHtml(item.name)}" data-row-size="${item.size || 0}">
              ${categoryIcon(item)}
              <div class="file-main">
                <div class="file-name">${escapeHtml(item.name)}</div>
                <div class="file-subpath">${escapeHtml(item.relPath)}</div>
              </div>
              <div class="file-meta">
                <span class="meta-size" style="${showSizePrimary ? "color:var(--text-primary);font-weight:600" : ""}">${formatSize(item.size)}</span>
                <span class="meta-time" style="${!showSizePrimary ? "color:var(--text-primary);font-weight:600" : ""}">${formatTime(item.mtimeMs)}</span>
              </div>
            </div>`).join("")}
    </div>`;

  return `
  <div class="scroll-list">
    <div class="overview-wrap">
      <div class="stat-grid">
        <div class="stat-card"><div class="stat-label">Files</div><div class="stat-value">${st.totalFiles.toLocaleString()}${st.truncated ? "+" : ""}</div></div>
        <div class="stat-card"><div class="stat-label">Folders</div><div class="stat-value">${st.totalDirs.toLocaleString()}</div></div>
        <div class="stat-card"><div class="stat-label">Total Size</div><div class="stat-value">${formatSize(st.totalSize)}</div></div>
      </div>
      <div class="section-card">
        <h3 class="section-title"><span>File Types (click to filter)</span><span style="font-weight:400;color:var(--text-tertiary)">${st.durationMs} ms</span></h3>
        ${(st.topExtensions || []).map((e) => {
          const pct = Math.max(4, Math.round((e.count / maxExtCount) * 100));
          return `
          <div class="ext-bar-row" data-jump-ext="${escapeHtml(e.ext === "(no ext)" ? "" : e.ext)}">
            <span class="ext-name">${escapeHtml(e.ext)}</span>
            <div class="ext-track"><div class="ext-fill" style="width:${pct}%"></div></div>
            <span class="ext-nums">${e.count} · ${formatSize(e.size)}</span>
          </div>`;
        }).join("")}
      </div>
      ${renderQuickList("Recently Modified", st.recentFiles || [], false)}
      ${renderQuickList("Largest Files", st.largestFiles || [], true)}
    </div>
  </div>`;
}

// ---------- Rich Preview Renderers ----------

function renderCodeTableHtml(highlightedLines, startLine, highlightLine, hasMoreBefore, hasMoreAfter, totalLines, endLine, bytesTruncated) {
  const rows = (highlightedLines || [])
    .map((lineHtml, i) => {
      const ln = (startLine || 1) + i;
      return `<tr class="code-line ${highlightLine === ln ? "is-target" : ""}" data-line="${ln}"><td class="code-ln">${ln}</td><td class="code-txt">${lineHtml || " "}</td></tr>`;
    })
    .join("");

  const navTop = hasMoreBefore
    ? `<div class="chunk-nav"><span>Lines ${startLine}–${endLine} of ${totalLines}</span><button type="button" class="icon-btn subtle-border" data-load-line="${Math.max(1, startLine - 400)}">Load Previous 400</button></div>`
    : "";
  const navBottom = hasMoreAfter
    ? `<div class="chunk-nav"><span>${bytesTruncated ? "Large file (showing first 2 MB)" : `${totalLines - endLine} more lines`}</span>${endLine < totalLines ? `<button type="button" class="icon-btn subtle-border" data-load-line="${endLine + 1}">Load Next 400</button>` : ""}</div>`
    : "";

  return `${navTop}<table class="code-table ${state.codeWrap ? "code-wrap" : ""}"><tbody>${rows}</tbody></table>${navBottom}`;
}

function renderInteractiveTable(tableObj, sheetTabsHtml = "") {
  const q = state.tableFilter.trim().toLowerCase();
  const headers = tableObj.headers || [];
  const allRows = tableObj.rows || [];
  const filteredRows = q
    ? allRows.filter((r) => r.some((cell) => String(cell ?? "").toLowerCase().includes(q)))
    : allRows;

  return `
  <div class="table-stage">
    <div class="table-toolbar">
      ${sheetTabsHtml}
      <input class="text-input" id="table-filter-input" type="text" style="max-width:220px;height:24px" placeholder="Filter rows..." value="${escapeHtml(state.tableFilter)}" />
      <span class="badge">${filteredRows.length}${tableObj.truncated ? ` / ${tableObj.totalRows}+` : ""} rows · ${tableObj.colCount} cols</span>
    </div>
    <div class="table-scroll">
      <table class="data-grid">
        <thead>
          <tr>
            <th class="row-num">#</th>
            ${headers.map((h) => `<th title="${escapeHtml(h)}">${escapeHtml(h)}</th>`).join("")}
          </tr>
        </thead>
        <tbody>
          ${
            filteredRows.length === 0
              ? `<tr><td colspan="${headers.length + 1}" style="text-align:center;padding:24px;color:var(--text-tertiary)">No matching rows</td></tr>`
              : filteredRows
                  .map(
                    (row, idx) =>
                      `<tr><td class="row-num">${idx + 1}</td>${headers
                        .map((_, ci) => {
                          const val = row[ci] ?? "";
                          return `<td title="${escapeHtml(val)}">${escapeHtml(val)}</td>`;
                        })
                        .join("")}</tr>`,
                  )
                  .join("")
          }
        </tbody>
      </table>
    </div>
  </div>`;
}

function renderIpynbHtml(nb) {
  return `
  <div class="nb-stage">
    <div style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text-secondary)">
      <span class="badge accent">${escapeHtml(nb.kernelName)}</span>
      <span class="badge">${nb.cellCount} cells${nb.truncated ? " (showing first 200)" : ""}</span>
    </div>
    ${(nb.cells || [])
      .map((cell) => {
        if (cell.cellType === "markdown") {
          return `<div class="nb-cell"><div class="nb-cell-head">Markdown [${cell.index}]</div><div class="md-view" style="padding:10px 14px">${renderMarkdown(cell.source)}</div></div>`;
        }
        if (cell.cellType === "raw") {
          return `<div class="nb-cell"><div class="nb-cell-head">Raw [${cell.index}]</div><pre class="nb-code">${escapeHtml(cell.source)}</pre></div>`;
        }
        const outHtml = (cell.outputs || [])
          .map((o) => {
            if (o.kind === "image") return `<img class="nb-out-img" src="${o.dataUrl}" alt="Cell output" />`;
            if (o.kind === "html") return `<div class="nb-out-html">${o.html}</div>`;
            if (o.kind === "error") return `<pre class="nb-out-error">${escapeHtml(o.traceback || `${o.ename}: ${o.evalue}`)}</pre>`;
            return `<pre class="nb-out-text">${escapeHtml(o.text)}</pre>`;
          })
          .join("");
        return `
        <div class="nb-cell">
          <div class="nb-cell-head">In [${cell.executionCount ?? " "}]</div>
          <pre class="nb-code">${cell.highlightedHtml || escapeHtml(cell.source)}</pre>
          ${outHtml ? `<div class="nb-outputs">${outHtml}</div>` : ""}
        </div>`;
      })
      .join("")}
  </div>`;
}

function renderPptxHtml(deck) {
  return `
  <div class="slides-stage">
    <div style="font-size:12px;color:var(--text-secondary)"><span class="badge accent">${deck.slideCount} slides</span></div>
    ${(deck.slides || [])
      .map(
        (sl) => `
      <div class="slide-card">
        <div class="slide-head"><span class="badge accent">#${sl.index}</span><span>${escapeHtml(sl.title)}</span></div>
        <div class="slide-body">
          ${(sl.blocks || [])
            .map((b) => {
              if (b.type === "table") {
                return `<table class="data-grid"><tbody>${b.rows
                  .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`)
                  .join("")}</tbody></table>`;
              }
              return `<div>• ${escapeHtml(b.text)}</div>`;
            })
            .join("")}
          ${sl.notes ? `<div class="slide-notes"><strong>Speaker Notes:</strong><br/>${escapeHtml(sl.notes).replace(/\n/g, "<br/>")}</div>` : ""}
        </div>
      </div>`,
      )
      .join("")}
  </div>`;
}

function renderZipHtml(archive) {
  if (state.zipActiveEntry) {
    const z = state.zipActiveEntry;
    let innerBody = "";
    if (z.loading) {
      innerBody = `<div class="empty-state"><div class="empty-title">Extracting ${escapeHtml(z.entryPath)}…</div></div>`;
    } else if (z.error) {
      innerBody = `<div class="error-banner">${escapeHtml(z.error)}</div>`;
    } else if (z.detail) {
      const d = z.detail;
      if (d.previewKind === "image") {
        innerBody = `<div class="img-stage"><div class="img-frame checker"><img src="${d.dataUrl}" alt="${escapeHtml(d.name)}" /></div></div>`;
      } else if (d.previewKind === "markdown") {
        innerBody = `<div class="md-view">${renderMarkdown(d.content)}</div>`;
      } else if (d.previewKind === "table") {
        innerBody = renderInteractiveTable(d.table);
      } else if (d.previewKind === "text") {
        innerBody = renderCodeTableHtml(d.highlightedLines, 1, null, false, false, d.totalLines, d.totalLines, d.truncated);
      } else {
        innerBody = `<div class="empty-state"><div class="empty-title">${escapeHtml(d.name)}</div><div>${escapeHtml(d.reason || "Binary archive entry")}</div></div>`;
      }
    }
    return `
    <div class="zip-stage">
      <div class="table-toolbar">
        <button type="button" class="icon-btn subtle-border" data-act="zip-back">← Back to Archive</button>
        <span class="preview-relpath" style="font-weight:500">${escapeHtml(z.entryPath)}</span>
        ${z.detail ? `<span class="badge">${formatSize(z.detail.size)}</span>` : ""}
      </div>
      <div class="table-scroll">${innerBody}</div>
    </div>`;
  }

  const q = state.zipFilter.trim().toLowerCase();
  const entries = (archive.entries || []).filter((e) => !q || e.cleanPath.toLowerCase().includes(q));
  const ratio =
    archive.totalUncompressed > 0
      ? Math.max(0, Math.round((1 - archive.totalCompressed / archive.totalUncompressed) * 100))
      : 0;

  return `
  <div class="zip-stage">
    <div class="table-toolbar">
      <input class="text-input" id="zip-filter-input" type="text" style="max-width:240px;height:24px" placeholder="Filter archive entries..." value="${escapeHtml(state.zipFilter)}" />
      <span class="badge">${archive.fileCount} files · ${formatSize(archive.totalUncompressed)} (${ratio}% saved)</span>
    </div>
    <div class="scroll-list">
      ${entries
        .map(
          (e) => `
        <div class="file-row" ${e.isDir ? "" : `data-zip-open="${escapeHtml(e.path)}"`}>
          ${categoryIcon({ isDir: e.isDir, category: e.isDir ? "folder" : "text" })}
          <div class="file-main">
            <div class="file-name">${escapeHtml(e.cleanPath)}</div>
          </div>
          <div class="file-meta">
            <span class="meta-size">${e.isDir ? "dir" : formatSize(e.size)}</span>
          </div>
        </div>`,
        )
        .join("")}
    </div>
  </div>`;
}

function renderPreviewPane() {
  if (!state.selectedRelPath && !state.previewFile) return "";

  if (state.previewLoading) {
    return `
    <div class="preview-header">
      <div class="preview-title-row">
        <span class="preview-filename">${escapeHtml(state.selectedRelPath.split("/").pop())}</span>
        <span class="preview-relpath">${escapeHtml(state.selectedRelPath)}</span>
        <button type="button" class="icon-btn" data-act="close-preview">${ICONS.close}</button>
      </div>
    </div>
    <div class="preview-body"><div class="empty-state"><div class="empty-title">Loading preview…</div></div></div>`;
  }

  if (state.previewError) {
    return `
    <div class="preview-header">
      <div class="preview-title-row">
        <span class="preview-filename">Preview Error</span>
        <button type="button" class="icon-btn" style="margin-left:auto" data-act="close-preview">${ICONS.close}</button>
      </div>
    </div>
    <div class="preview-body"><div class="error-banner">${escapeHtml(state.previewError)}</div></div>`;
  }

  const f = state.previewFile;
  if (!f) return "";

  const metaBadges = [
    `<span class="badge">${formatSize(f.size)}</span>`,
    f.totalLines != null ? `<span class="badge">${f.totalLines} lines</span>` : "",
    f.language ? `<span class="badge">${escapeHtml(f.language)}</span>` : "",
    f.eol && f.eol !== "NONE" ? `<span class="badge">${escapeHtml(f.encoding || "UTF-8")} · ${escapeHtml(f.eol)}</span>` : "",
    state.imgDimensions ? `<span class="badge accent">${escapeHtml(state.imgDimensions)}</span>` : "",
    `<span>Modified ${escapeHtml(formatFullDateTime(f.mtimeMs))}</span>`,
  ]
    .filter(Boolean)
    .join("");

  const hasSourceToggle =
    f.previewKind === "markdown" ||
    f.previewKind === "table" ||
    f.previewKind === "html" ||
    f.previewKind === "ipynb" ||
    (f.previewKind === "image" && Boolean(f.svgSource));

  let bodyHtml = "";
  if (state.showSource && hasSourceToggle) {
    const lines = f.previewKind === "image" ? f.highlightedSvgLines : f.highlightedLines;
    bodyHtml = renderCodeTableHtml(
      lines,
      f.startLine || 1,
      f.highlightLine,
      f.hasMoreBefore,
      f.hasMoreAfter,
      f.totalLines || (lines ? lines.length : 0),
      f.endLine || (lines ? lines.length : 0),
      f.bytesTruncated,
    );
  } else if (f.previewKind === "image") {
    const src = f.imageUrl || f.dataUrl;
    bodyHtml = `
    <div class="img-stage">
      <div style="display:flex;gap:5px;flex-wrap:wrap">
        <button type="button" class="icon-btn ${state.imgChecker ? "active" : "subtle-border"}" data-act="toggle-img-checker">Checkerboard</button>
        <button type="button" class="icon-btn ${state.imgActualSize ? "active" : "subtle-border"}" data-act="toggle-img-zoom">${state.imgActualSize ? "Fit" : "100%"}</button>
        <button type="button" class="icon-btn subtle-border" data-act="rotate-img">${ICONS.rotate} Rotate</button>
      </div>
      <div class="img-frame ${state.imgChecker ? "checker" : ""} ${state.imgActualSize ? "actual-size" : ""}">
        <img id="preview-img-el" src="${src}" alt="${escapeHtml(f.name)}" style="transform:rotate(${state.imgRotateDeg}deg)" />
      </div>
    </div>`;
  } else if (f.previewKind === "pdf") {
    bodyHtml = `<iframe class="embed-frame" src="${f.rawUrl}" title="${escapeHtml(f.name)}"></iframe>`;
  } else if (f.previewKind === "video") {
    bodyHtml = `<div class="media-stage"><video controls preload="metadata" src="${f.rawUrl}"></video><div style="font-size:12px;color:var(--text-tertiary)">${escapeHtml(f.name)} (${formatSize(f.size)})</div></div>`;
  } else if (f.previewKind === "audio") {
    bodyHtml = `<div class="media-stage"><div class="empty-title">${escapeHtml(f.name)}</div><audio controls preload="metadata" src="${f.rawUrl}"></audio></div>`;
  } else if (f.previewKind === "html") {
    bodyHtml = `
    <div class="html-stage">
      <div class="table-toolbar" style="width:100%">
        <button type="button" class="icon-btn ${state.htmlViewport === "desktop" ? "active" : "subtle-border"}" data-act="html-desktop">Desktop</button>
        <button type="button" class="icon-btn ${state.htmlViewport === "mobile" ? "active" : "subtle-border"}" data-act="html-mobile">Mobile (390px)</button>
      </div>
      <div class="html-frame-wrap ${state.htmlViewport}">
        <iframe class="embed-frame" sandbox="allow-scripts allow-forms" src="${f.siteUrl}" title="${escapeHtml(f.name)}"></iframe>
      </div>
    </div>`;
  } else if (f.previewKind === "markdown") {
    bodyHtml = `<div class="md-view">${renderMarkdown(f.content)}</div>`;
  } else if (f.previewKind === "table" && f.table) {
    bodyHtml = renderInteractiveTable(f.table);
  } else if (f.previewKind === "spreadsheet" && f.workbook) {
    const sheets = f.workbook.sheets || [];
    const idx = Math.min(state.activeSheetIndex, Math.max(0, sheets.length - 1));
    const tabsHtml =
      sheets.length > 1
        ? `<div class="sheet-tabs">${sheets
            .map((sh, i) => `<button type="button" class="filter-chip ${i === idx ? "active" : ""}" data-sheet-idx="${i}">${escapeHtml(sh.name)}</button>`)
            .join("")}</div>`
        : "";
    bodyHtml = sheets[idx]
      ? renderInteractiveTable(sheets[idx], tabsHtml)
      : `<div class="empty-state"><div class="empty-title">Empty workbook</div></div>`;
  } else if (f.previewKind === "docx") {
    bodyHtml = `<div class="docx-paper">${f.html || "<p>(Empty document)</p>"}</div>`;
  } else if (f.previewKind === "pptx" && f.deck) {
    bodyHtml = renderPptxHtml(f.deck);
  } else if (f.previewKind === "ipynb" && f.notebook) {
    bodyHtml = renderIpynbHtml(f.notebook);
  } else if (f.previewKind === "zip" && f.archive) {
    bodyHtml = renderZipHtml(f.archive);
  } else if (f.previewKind === "text") {
    bodyHtml = renderCodeTableHtml(
      f.highlightedLines,
      f.startLine,
      f.highlightLine,
      f.hasMoreBefore,
      f.hasMoreAfter,
      f.totalLines,
      f.endLine,
      f.bytesTruncated,
    );
  } else {
    bodyHtml = `
    <div class="empty-state">
      ${categoryIcon(f)}
      <div class="empty-title">${escapeHtml(f.name)}</div>
      <div style="max-width:340px">${escapeHtml(f.reason || "Inline preview unavailable for this file type.")}</div>
      <div style="display:flex;gap:8px;margin-top:6px">
        <button type="button" class="icon-btn primary" data-act="preview-open-default">Open in Default App</button>
        <button type="button" class="icon-btn subtle-border" data-act="preview-reveal">${escapeHtml(state.platformInfo.revealLabel)}</button>
      </div>
    </div>`;
  }

  const quoteBubbleHtml =
    state.selectionText && state.quoteBubblePos
      ? `<div class="quote-bubble" style="left:${state.quoteBubblePos.left}px;top:${state.quoteBubblePos.top}px">
          <button type="button" class="icon-btn subtle-border" style="height:24px" data-act="quote-copy">${ICONS.copy} Copy Quote</button>
          <button type="button" class="icon-btn primary" style="height:24px" data-act="quote-ask">${ICONS.chat} Ask Agent</button>
        </div>`
      : "";

  return `
  <div class="preview-header">
    <div class="preview-title-row">
      ${categoryIcon(f)}
      <span class="preview-filename" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
      <span class="preview-relpath" title="${escapeHtml(f.absPath)}">${escapeHtml(f.relPath)}</span>
      <button type="button" class="icon-btn" data-act="close-preview" title="Close (Esc)">${ICONS.close}</button>
    </div>
    <div class="preview-meta-row">${metaBadges}</div>
    <div class="preview-actions">
      <button type="button" class="icon-btn primary" data-act="preview-ask" title="Ask Agent about this file">${ICONS.chat} Ask Agent</button>
      <button type="button" class="icon-btn subtle-border" data-act="preview-copy-mention" title="Copy @relative/path for chat">${ICONS.copy} @Path</button>
      <button type="button" class="icon-btn subtle-border" data-act="preview-copy-abs" title="Copy full absolute path">Abs Path</button>
      <button type="button" class="icon-btn subtle-border" data-act="preview-reveal" title="${escapeHtml(state.platformInfo.revealLabel)}">${ICONS.external} ${escapeHtml(state.platformInfo.fileManagerLabel)}</button>
      <button type="button" class="icon-btn subtle-border" data-act="preview-open-default" title="Open with OS default app">Open</button>
      ${hasSourceToggle ? `<button type="button" class="icon-btn ${state.showSource ? "active" : "subtle-border"}" data-act="toggle-source">${state.showSource ? "Rendered" : "Source"}</button>` : ""}
      ${f.previewKind === "text" || state.showSource ? `<button type="button" class="icon-btn ${state.codeWrap ? "active" : "subtle-border"}" data-act="toggle-code-wrap">Wrap</button>` : ""}
    </div>
  </div>
  <div class="preview-body" id="preview-body">${bodyHtml}</div>
  ${quoteBubbleHtml}`;
}

function renderAskModal() {
  if (!state.askModal) return "";
  const m = state.askModal;
  return `
  <div class="ask-popover-backdrop" id="ask-backdrop">
    <div class="ask-popover">
      <div class="ask-popover-head">
        <span>${escapeHtml(m.title)}</span>
        <button type="button" class="icon-btn" data-act="ask-close">${ICONS.close}</button>
      </div>
      ${m.snippet ? `<div class="ask-popover-snippet">${escapeHtml(m.snippet)}</div>` : ""}
      <textarea class="ask-textarea" id="ask-prompt-input" placeholder="Ask Agent anything about this selection/file (Enter to send, Shift+Enter newline)...">${escapeHtml(m.prompt || "")}</textarea>
      <div class="ask-popover-foot">
        <span>Enter to send · Esc to cancel</span>
        <div style="display:flex;gap:6px">
          <button type="button" class="icon-btn subtle-border" data-act="ask-close">Cancel</button>
          <button type="button" class="icon-btn primary" data-act="ask-submit">Send to Chat</button>
        </div>
      </div>
    </div>
  </div>`;
}

function render() {
  const root = document.getElementById("root");
  if (!root) return;

  const activeEl = document.activeElement;
  const activeId = activeEl?.id || "";
  const selStart = typeof activeEl?.selectionStart === "number" ? activeEl.selectionStart : null;
  const selEnd = typeof activeEl?.selectionEnd === "number" ? activeEl.selectionEnd : null;

  const hasPreview = Boolean(state.selectedRelPath || state.previewFile);
  let leftContent = "";
  if (state.loading && !state.listing && !state.needsWorkspaceSetup) {
    leftContent = `<div class="empty-state"><div class="empty-title">Connecting workspace…</div></div>`;
  } else if (state.needsWorkspaceSetup || !state.rootPath) {
    leftContent = renderSetupView();
  } else if (state.activeTab === "browse") {
    leftContent = renderBrowseTab();
  } else if (state.activeTab === "find") {
    leftContent = renderFindTab();
  } else if (state.activeTab === "search") {
    leftContent = renderSearchTab();
  } else if (state.activeTab === "recent") {
    leftContent = renderRecentTab();
  } else {
    leftContent = renderOverviewTab();
  }

  root.innerHTML = `
  <div class="app-shell">
    ${renderHeader()}
    ${renderSyncBanner()}
    ${renderMultiSelectBar()}
    ${state.error ? `<div class="error-banner">${escapeHtml(state.error)}</div>` : ""}
    <div class="workspace-body ${state.isWide ? "is-wide" : ""} ${hasPreview ? "has-preview" : ""}" style="--split-left:${state.splitLeftPct}%;--drawer-height:${state.drawerHeightPct}%">
      <section class="left-pane">${leftContent}</section>
      <div class="split-resizer vertical" id="resizer-v"></div>
      <div class="split-resizer horizontal" id="resizer-h"></div>
      <section class="preview-pane" id="preview-pane">${renderPreviewPane()}</section>
    </div>
    ${renderAskModal()}
  </div>`;

  if (activeId) {
    const next = document.getElementById(activeId);
    if (next) {
      next.focus();
      if (selStart != null && typeof next.setSelectionRange === "function") {
        try { next.setSelectionRange(selStart, selEnd ?? selStart); } catch { /* ignore */ }
      }
    }
  }

  const imgEl = document.getElementById("preview-img-el");
  if (imgEl) {
    const reportDims = () => {
      if (imgEl.naturalWidth && imgEl.naturalHeight) {
        const dim = `${imgEl.naturalWidth} × ${imgEl.naturalHeight} px`;
        if (state.imgDimensions !== dim) {
          state.imgDimensions = dim;
          const metaRow = document.querySelector(".preview-meta-row");
          if (metaRow && !metaRow.textContent.includes(dim)) {
            const span = document.createElement("span");
            span.className = "badge accent";
            span.textContent = dim;
            metaRow.prepend(span);
          }
        }
      }
    };
    if (imgEl.complete) reportDims();
    else imgEl.addEventListener("load", reportDims, { once: true });
  }

  bindDynamicHandlers();
  renderToastOnly();
}

// ---------- Dynamic Input, Selection Quote & Resizer Handlers ----------

function updateQuoteBubbleFromSelection() {
  const previewBody = document.getElementById("preview-body");
  const previewPane = document.getElementById("preview-pane");
  if (!previewBody || !previewPane || !state.previewFile) return;

  const sel = window.getSelection();
  if (!sel || sel.isCollapsed) {
    if (state.selectionText) {
      state.selectionText = "";
      state.quoteBubblePos = null;
      const existing = previewPane.querySelector(".quote-bubble");
      if (existing) existing.remove();
    }
    return;
  }

  const text = sel.toString().trim();
  if (!text || !previewBody.contains(sel.anchorNode)) return;

  try {
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const paneRect = previewPane.getBoundingClientRect();
    const left = Math.max(10, Math.min(paneRect.width - 210, rect.left - paneRect.left + rect.width / 2 - 95));
    let top = rect.top - paneRect.top - 38;
    if (top < 48) top = rect.bottom - paneRect.top + 8;

    state.selectionText = text.slice(0, 4000);
    state.quoteBubblePos = { left, top };

    let bubble = previewPane.querySelector(".quote-bubble");
    if (!bubble) {
      bubble = document.createElement("div");
      bubble.className = "quote-bubble";
      bubble.innerHTML = `
        <button type="button" class="icon-btn subtle-border" style="height:24px" data-act="quote-copy">${ICONS.copy} Copy Quote</button>
        <button type="button" class="icon-btn primary" style="height:24px" data-act="quote-ask">${ICONS.chat} Ask Agent</button>`;
      previewPane.appendChild(bubble);
    }
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;
  } catch { /* ignore */ }
}

function submitAskModal() {
  const m = state.askModal;
  if (!m) return;
  const textarea = document.getElementById("ask-prompt-input");
  const question = (textarea?.value || m.prompt || "").trim();
  const parts = [];
  if (m.targetFiles?.length) {
    parts.push(m.targetFiles.map(formatMention).join(" "));
  }
  if (m.quoteText) {
    const lang = state.previewFile?.language || "";
    parts.push(`\`\`\`${lang}\n${m.quoteText}\n\`\`\``);
  }
  if (question) parts.push(question);
  else parts.push("Please explain this.");

  state.askModal = null;
  state.selectionText = "";
  state.quoteBubblePos = null;
  window.getSelection()?.removeAllRanges();
  render();
  sendPromptToAgent(parts.join("\n\n"));
}

function bindDynamicHandlers() {
  document.getElementById("ws-path-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = document.getElementById("ws-path-input")?.value?.trim();
    if (val) switchWorkspace(val, { manual: true });
  });
  document.getElementById("ws-path-input")?.addEventListener("input", (e) => { state.wsInputPath = e.target.value; });

  document.getElementById("setup-path-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = document.getElementById("setup-path-input")?.value?.trim();
    if (val) switchWorkspace(val, { manual: true });
  });
  document.getElementById("setup-path-input")?.addEventListener("input", (e) => { state.wsInputPath = e.target.value; });

  document.getElementById("browse-sort-select")?.addEventListener("change", (e) => {
    state.preferences.sortBy = e.target.value;
    loadDirectory(state.currentRelDir, { focusDir: true, savePrefs: true });
  });

  document.getElementById("browse-filter-input")?.addEventListener("input", (e) => {
    state.browseFilter = e.target.value;
    clearTimeout(browseFilterDebounce);
    browseFilterDebounce = setTimeout(() => {
      const listEl = document.getElementById("browse-list");
      if (listEl && state.listing) {
        const rowsHtml = renderTreeRows(state.listing.items || [], 0);
        listEl.innerHTML =
          rowsHtml ||
          `<div class="empty-state"><div class="empty-title">${state.browseFilter ? "No matching items in loaded tree" : "Empty folder"}</div></div>`;
      } else {
        render();
      }
    }, 90);
  });

  document.getElementById("find-query-input")?.addEventListener("input", (e) => {
    state.findQuery = e.target.value;
    clearTimeout(findDebounce);
    findDebounce = setTimeout(() => runFindFiles(), 200);
  });

  document.getElementById("find-sort-select")?.addEventListener("change", (e) => {
    state.findSort = e.target.value;
    runFindFiles();
  });

  const searchInput = document.getElementById("search-query-input");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      clearTimeout(searchDebounce);
      if (state.searchQuery.trim().length >= 2) {
        searchDebounce = setTimeout(() => runContentSearch(), 350);
      }
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { clearTimeout(searchDebounce); runContentSearch(); }
    });
  }

  const searchExt = document.getElementById("search-ext-input");
  if (searchExt) {
    searchExt.addEventListener("input", (e) => { state.searchExt = e.target.value; });
    searchExt.addEventListener("keydown", (e) => { if (e.key === "Enter") runContentSearch(); });
  }

  document.getElementById("table-filter-input")?.addEventListener("input", (e) => {
    state.tableFilter = e.target.value;
    clearTimeout(tableFilterDebounce);
    tableFilterDebounce = setTimeout(() => render(), 110);
  });

  document.getElementById("zip-filter-input")?.addEventListener("input", (e) => {
    state.zipFilter = e.target.value;
    clearTimeout(zipFilterDebounce);
    zipFilterDebounce = setTimeout(() => render(), 110);
  });

  document.getElementById("preview-body")?.addEventListener("mouseup", () => {
    setTimeout(updateQuoteBubbleFromSelection, 15);
  });

  const askInput = document.getElementById("ask-prompt-input");
  if (askInput) {
    askInput.addEventListener("input", (e) => { if (state.askModal) state.askModal.prompt = e.target.value; });
    askInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        submitAskModal();
      }
    });
  }

  const resizerV = document.getElementById("resizer-v");
  if (resizerV) {
    resizerV.addEventListener("mousedown", (e) => {
      e.preventDefault();
      resizerV.classList.add("dragging");
      const body = document.querySelector(".workspace-body");
      const rect = body.getBoundingClientRect();
      const onMove = (ev) => {
        state.splitLeftPct = Math.max(24, Math.min(72, ((ev.clientX - rect.left) / rect.width) * 100));
        body.style.setProperty("--split-left", `${state.splitLeftPct}%`);
      };
      const onUp = () => {
        resizerV.classList.remove("dragging");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }

  const resizerH = document.getElementById("resizer-h");
  if (resizerH) {
    resizerH.addEventListener("mousedown", (e) => {
      e.preventDefault();
      resizerH.classList.add("dragging");
      const body = document.querySelector(".workspace-body");
      const rect = body.getBoundingClientRect();
      const onMove = (ev) => {
        state.drawerHeightPct = Math.max(22, Math.min(82, ((rect.bottom - ev.clientY) / rect.height) * 100));
        body.style.setProperty("--drawer-height", `${state.drawerHeightPct}%`);
      };
      const onUp = () => {
        resizerH.classList.remove("dragging");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  }
}

// ---------- Global Click & Keyboard Handlers ----------

document.addEventListener("click", (e) => {
  const target = e.target;

  if (target.id === "ask-backdrop") {
    state.askModal = null;
    render();
    return;
  }

  if (state.wsPopoverOpen && !target.closest("#ws-popover") && !target.closest('[data-act="toggle-ws-popover"]')) {
    state.wsPopoverOpen = false;
    render();
    return;
  }

  const wsPin = target.closest("[data-ws-pin]");
  if (wsPin) { e.stopPropagation(); manageSavedWorkspace("pin", wsPin.getAttribute("data-ws-pin")); return; }
  const wsRem = target.closest("[data-ws-remove]");
  if (wsRem) { e.stopPropagation(); manageSavedWorkspace("remove", wsRem.getAttribute("data-ws-remove")); return; }
  const wsSwitch = target.closest("[data-ws-switch]");
  if (wsSwitch) { switchWorkspace(wsSwitch.getAttribute("data-ws-switch"), { manual: true }); return; }

  const tabBtn = target.closest("[data-tab]");
  if (tabBtn) {
    const nextTab = tabBtn.getAttribute("data-tab");
    state.activeTab = nextTab;
    state.error = "";
    render();
    if (nextTab === "overview" && !state.stats) loadWorkspaceStats();
    if (nextTab === "find" && !state.findResult) runFindFiles();
    if (nextTab === "find") document.getElementById("find-query-input")?.focus();
    if (nextTab === "search") document.getElementById("search-query-input")?.focus();
    return;
  }

  const cdBtn = target.closest("[data-cd]");
  if (cdBtn) { state.browseFilter = ""; loadDirectory(cdBtn.getAttribute("data-cd") || "", { focusDir: true }); return; }

  const actCopyMention = target.closest("[data-act-copy-mention]");
  if (actCopyMention) {
    e.stopPropagation();
    copyTextReliable(formatMention(actCopyMention.getAttribute("data-act-copy-mention")), "@mention");
    return;
  }

  const actReveal = target.closest("[data-act-reveal]");
  if (actReveal) { e.stopPropagation(); revealOnOS(actReveal.getAttribute("data-act-reveal")); return; }

  const expBtn = target.closest("[data-expand]");
  if (expBtn) { e.stopPropagation(); toggleExpandDir(expBtn.getAttribute("data-expand")); return; }

  const findExtBtn = target.closest("[data-find-ext]");
  if (findExtBtn) { state.findExt = findExtBtn.getAttribute("data-find-ext") || ""; runFindFiles(); return; }

  const jumpExt = target.closest("[data-jump-ext]");
  if (jumpExt) {
    state.activeTab = "find";
    state.findQuery = "";
    state.findExt = jumpExt.getAttribute("data-jump-ext") || "";
    state.findSort = "size";
    render();
    runFindFiles();
    return;
  }

  const toggleSearchFile = target.closest("[data-toggle-search-file]");
  if (toggleSearchFile) {
    const rp = toggleSearchFile.getAttribute("data-toggle-search-file");
    if (state.collapsedSearchFiles.has(rp)) state.collapsedSearchFiles.delete(rp);
    else state.collapsedSearchFiles.add(rp);
    render();
    return;
  }

  const jumpRow = target.closest("[data-jump-file]");
  if (jumpRow) {
    inspectSelectedFile(jumpRow.getAttribute("data-jump-file"), { aroundLine: Number(jumpRow.getAttribute("data-jump-line") || 1) });
    return;
  }

  const recentRow = target.closest("[data-recent-rel]");
  if (recentRow) {
    const rRoot = recentRow.getAttribute("data-recent-root");
    const rRel = recentRow.getAttribute("data-recent-rel");
    if (rRoot && !samePathClient(rRoot, state.rootPath)) {
      switchWorkspace(rRoot, { manual: true }).then(() => inspectSelectedFile(rRel));
    } else {
      inspectSelectedFile(rRel);
    }
    return;
  }

  const sheetBtn = target.closest("[data-sheet-idx]");
  if (sheetBtn) {
    state.activeSheetIndex = Number(sheetBtn.getAttribute("data-sheet-idx") || 0);
    state.tableFilter = "";
    render();
    return;
  }

  const zipOpen = target.closest("[data-zip-open]");
  if (zipOpen) { openZipInnerEntry(zipOpen.getAttribute("data-zip-open")); return; }

  const loadLineBtn = target.closest("[data-load-line]");
  if (loadLineBtn && state.previewFile) {
    inspectSelectedFile(state.previewFile.relPath, { startLine: Number(loadLineBtn.getAttribute("data-load-line") || 1), keepMode: true });
    return;
  }

  // Row click (supports Ctrl/Cmd multi-select & Shift range select in Tree!)
  const fileRow = target.closest("[data-row-path]");
  if (fileRow) {
    const relPath = fileRow.getAttribute("data-row-path");
    const isDir = fileRow.getAttribute("data-row-dir") === "1";
    const rowItem = {
      relPath,
      absPath: fileRow.getAttribute("data-row-abs") || "",
      name: fileRow.getAttribute("data-row-name") || relPath,
      size: Number(fileRow.getAttribute("data-row-size") || 0),
    };

    if (state.activeTab === "browse" && (e.ctrlKey || e.metaKey)) {
      if (state.multiSelected.has(relPath)) state.multiSelected.delete(relPath);
      else state.multiSelected.set(relPath, rowItem);
      state.lastClickedRelPath = relPath;
      render();
      return;
    }

    if (state.activeTab === "browse" && e.shiftKey && state.lastClickedRelPath && state.listing) {
      const visible = collectVisibleTreeItems(state.listing.items || [], state.browseFilter.trim().toLowerCase());
      const a = visible.findIndex((x) => x.relPath === state.lastClickedRelPath);
      const b = visible.findIndex((x) => x.relPath === relPath);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        for (let i = lo; i <= hi; i++) {
          const it = visible[i];
          state.multiSelected.set(it.relPath, { relPath: it.relPath, absPath: it.absPath, name: it.name, size: it.size });
        }
        render();
        return;
      }
    }

    state.lastClickedRelPath = relPath;
    if (isDir) {
      if (state.activeTab === "browse") toggleExpandDir(relPath);
      else {
        state.activeTab = "browse";
        state.browseFilter = "";
        loadDirectory(relPath, { focusDir: true });
      }
    } else {
      inspectSelectedFile(relPath);
    }
    return;
  }

  const actBtn = target.closest("[data-act]");
  if (!actBtn) return;
  const act = actBtn.getAttribute("data-act");

  switch (act) {
    case "toggle-ws-popover":
      state.wsPopoverOpen = !state.wsPopoverOpen;
      state.wsInputPath = state.rootPath;
      render();
      if (state.wsPopoverOpen) {
        const inp = document.getElementById("ws-path-input");
        inp?.focus();
        inp?.select();
      }
      break;
    case "pick-folder": pickFolderNative(); break;
    case "jump-detected-project":
      if (state.detectedProject) switchWorkspace(state.detectedProject, { manual: false });
      break;
    case "check-active-now":
      syncWithHostAndServer({ force: true }).then(() => {
        if (!state.rootPath) showToast("No active project detected yet. Run /files or browse manually.");
      });
      break;
    case "browse-home":
      if (state.homePath) switchWorkspace(state.homePath, { manual: true });
      break;
    case "refresh": refreshCurrentView(); break;
    case "reveal-root": revealOnOS(state.currentRelDir || ""); break;
    case "toggle-hidden":
      workspaceListingCache.clear();
      state.preferences.showHidden = !state.preferences.showHidden;
      state.stats = null;
      if (state.activeTab === "browse") loadDirectory(state.currentRelDir, { focusDir: true, savePrefs: true });
      else if (state.activeTab === "find") runFindFiles();
      else if (state.activeTab === "search" && state.searchQuery.trim()) runContentSearch();
      else if (state.activeTab === "overview") loadWorkspaceStats();
      else render();
      break;
    case "toggle-ignored":
      workspaceListingCache.clear();
      state.preferences.showIgnored = !state.preferences.showIgnored;
      state.stats = null;
      if (state.activeTab === "browse") loadDirectory(state.currentRelDir, { focusDir: true, savePrefs: true });
      else if (state.activeTab === "find") runFindFiles();
      else if (state.activeTab === "search" && state.searchQuery.trim()) runContentSearch();
      else if (state.activeTab === "overview") loadWorkspaceStats();
      else render();
      break;
    case "toggle-sort-dir":
      workspaceListingCache.clear();
      state.preferences.sortDir = state.preferences.sortDir === "asc" ? "desc" : "asc";
      loadDirectory(state.currentRelDir, { focusDir: true, savePrefs: true });
      break;
    case "clear-browse-filter": state.browseFilter = ""; render(); break;
    case "toggle-find-scope": state.findScopeCurrentDir = !state.findScopeCurrentDir; runFindFiles(); break;
    case "toggle-search-case": state.searchCase = !state.searchCase; if (state.searchQuery.trim()) runContentSearch(); else render(); break;
    case "toggle-search-regex": state.searchRegex = !state.searchRegex; if (state.searchQuery.trim()) runContentSearch(); else render(); break;
    case "toggle-search-scope": state.searchScopeCurrentDir = !state.searchScopeCurrentDir; if (state.searchQuery.trim()) runContentSearch(); else render(); break;
    case "run-search": runContentSearch(); break;
    case "load-stats": loadWorkspaceStats(); break;
    case "clear-recent":
      fetchApi("/api/recent", { action: "clear", rootPath: state.rootPath }).then(() => {
        state.recentFiles = [];
        render();
      });
      break;
    case "copy-multi-mentions": {
      const mentions = [...state.multiSelected.keys()].map(formatMention).join(" ");
      if (mentions) copyTextReliable(mentions, `${state.multiSelected.size} @mentions`);
      break;
    }
    case "ask-multi-files": {
      const files = [...state.multiSelected.keys()];
      if (files.length) {
        state.askModal = {
          title: `Ask Agent (${files.length} files)`,
          snippet: files.map(formatMention).join(" "),
          targetFiles: files,
          quoteText: "",
          prompt: "",
        };
        render();
        document.getElementById("ask-prompt-input")?.focus();
      }
      break;
    }
    case "clear-multi": state.multiSelected.clear(); render(); break;
    case "close-preview":
      state.selectedRelPath = "";
      state.previewFile = null;
      state.previewError = "";
      state.quoteBubblePos = null;
      state.selectionText = "";
      render();
      break;
    case "preview-ask":
      if (state.previewFile) {
        state.askModal = {
          title: `Ask Agent about ${state.previewFile.name}`,
          snippet: formatMention(state.previewFile.relPath),
          targetFiles: [state.previewFile.relPath],
          quoteText: "",
          prompt: "",
        };
        render();
        document.getElementById("ask-prompt-input")?.focus();
      }
      break;
    case "quote-copy":
      if (state.previewFile && state.selectionText) {
        const lang = state.previewFile.language || "";
        const formatted = `${formatMention(state.previewFile.relPath)}\n\`\`\`${lang}\n${state.selectionText}\n\`\`\``;
        copyTextReliable(formatted, "quoted snippet");
        state.selectionText = "";
        state.quoteBubblePos = null;
        window.getSelection()?.removeAllRanges();
        document.querySelector(".quote-bubble")?.remove();
      }
      break;
    case "quote-ask":
      if (state.previewFile && state.selectionText) {
        state.askModal = {
          title: `Ask Agent (Selection in ${state.previewFile.name})`,
          snippet: state.selectionText.slice(0, 400),
          targetFiles: [state.previewFile.relPath],
          quoteText: state.selectionText,
          prompt: "",
        };
        render();
        document.getElementById("ask-prompt-input")?.focus();
      }
      break;
    case "ask-close": state.askModal = null; render(); break;
    case "ask-submit": submitAskModal(); break;
    case "preview-copy-mention":
      if (state.previewFile) copyTextReliable(formatMention(state.previewFile.relPath), "@path");
      break;
    case "preview-copy-abs":
      if (state.previewFile) copyTextReliable(state.previewFile.absPath, "absolute path");
      break;
    case "preview-reveal":
      if (state.previewFile) revealOnOS(state.previewFile.relPath);
      break;
    case "preview-open-default":
      if (state.previewFile) openDefaultOnOS(state.previewFile.relPath);
      break;
    case "toggle-source": state.showSource = !state.showSource; render(); break;
    case "toggle-code-wrap": state.codeWrap = !state.codeWrap; render(); break;
    case "toggle-img-checker": state.imgChecker = !state.imgChecker; render(); break;
    case "toggle-img-zoom": state.imgActualSize = !state.imgActualSize; render(); break;
    case "rotate-img": state.imgRotateDeg = (state.imgRotateDeg + 90) % 360; render(); break;
    case "html-desktop": state.htmlViewport = "desktop"; render(); break;
    case "html-mobile": state.htmlViewport = "mobile"; render(); break;
    case "zip-back": state.zipActiveEntry = null; render(); break;
  }
});

// Double-click folder enters that subfolder
document.addEventListener("dblclick", (e) => {
  const row = e.target.closest("[data-row-path]");
  if (!row) return;
  const relPath = row.getAttribute("data-row-path");
  const isDir = row.getAttribute("data-row-dir") === "1";
  if (isDir) {
    state.activeTab = "browse";
    state.browseFilter = "";
    loadDirectory(relPath, { focusDir: true });
  }
});

// Keyboard shortcuts: Esc, Ctrl/Cmd+P, Ctrl/Cmd+Shift+F, Ctrl/Cmd+C (@mentions for multi-selected)
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (state.askModal) { state.askModal = null; render(); }
    else if (state.wsPopoverOpen) { state.wsPopoverOpen = false; render(); }
    else if (state.multiSelected.size > 0) { state.multiSelected.clear(); render(); }
    else if (state.selectedRelPath || state.previewFile) {
      state.selectedRelPath = "";
      state.previewFile = null;
      state.previewError = "";
      render();
    }
  } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "p") {
    e.preventDefault();
    state.activeTab = "find";
    render();
    document.getElementById("find-query-input")?.focus();
  } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "f") {
    e.preventDefault();
    state.activeTab = "search";
    render();
    document.getElementById("search-query-input")?.focus();
  } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "c") {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    const sel = window.getSelection()?.toString();
    if (sel && sel.length > 0) return;
    if (state.multiSelected.size > 0) {
      e.preventDefault();
      const mentions = [...state.multiSelected.keys()].map(formatMention).join(" ");
      copyTextReliable(mentions, `${state.multiSelected.size} @mentions`);
    }
  }
});

window.addEventListener("resize", () => {
  const nextWide = window.innerWidth >= 780;
  if (nextWide !== state.isWide) {
    state.isWide = nextWide;
    render();
  }
});

// ---------- Dual Sidecar & MCP App Lifecycle ----------

function applyMcpHostContext(ctx) {
  if (!ctx || !IS_MCP_APP) return;
  const { applyDocumentTheme, applyHostStyleVariables } = __MCP_EXT_APPS__;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

async function initMcpAppMode() {
  const { App } = __MCP_EXT_APPS__;
  mcpApp = new App({ name: "File Explorer", version: "2.0.1" }, {});

  // Register handlers BEFORE connect() so initial tool input/result are never missed
  mcpApp.ontoolinput = () => {
    state.loading = true;
    render();
  };

  mcpApp.ontoolresult = async (result) => {
    const sc = result?.structuredContent;
    if (result?.isError) {
      state.loading = false;
      state.error = result?.content?.find((c) => c.type === "text")?.text || "Failed to load workspace";
      render();
      return;
    }
    applyBootstrap(sc, { manual: false });
    if (sc?.initialTab) state.activeTab = sc.initialTab;
    if (sc?.searchQuery) {
      if (state.activeTab === "search") state.searchQuery = sc.searchQuery;
      else state.findQuery = sc.searchQuery;
    }
    render();
    if (sc?.initialFile && state.rootPath) inspectSelectedFile(sc.initialFile);
    if (state.rootPath) {
      if (state.activeTab === "overview") loadWorkspaceStats();
      else if (state.activeTab === "find" && state.findQuery) runFindFiles();
      else if (state.activeTab === "search" && state.searchQuery) runContentSearch();
    }
  };

  mcpApp.onhostcontextchanged = (ctx) => {
    applyMcpHostContext(ctx);
  };

  try {
    await mcpApp.connect();
    mcpConnected = true;
    const caps = mcpApp.getHostCapabilities() || {};
    mcpCanMessage = Boolean(caps.message);
    applyMcpHostContext(mcpApp.getHostContext());

    setTimeout(() => {
      if (state.loading && !state.listing && !state.needsWorkspaceSetup) {
        switchWorkspace("", { manual: false });
      }
    }, 500);

    window.addEventListener("focus", () => syncWithHostAndServer({ force: false }));
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") syncWithHostAndServer({ force: false });
    });
  } catch (err) {
    state.loading = false;
    state.error = `Failed to connect to Antigravity host: ${err?.message || err}`;
    render();
  }
}

function connectSseEvents() {
  if (IS_MCP_APP || typeof EventSource === "undefined") return;
  try {
    const token = new URLSearchParams(window.location.search).get("token");
    const url = token ? `/api/events?token=${encodeURIComponent(token)}` : "/api/events";
    sseSource = new EventSource(url);
    sseSource.addEventListener("update", (ev) => {
      try {
        const data = JSON.parse(ev.data);
        applyServerPushState(data);
      } catch {
        // ignore malformed event
      }
    });
    sseSource.onerror = () => {
      // If proxied host does not pass EventSource cleanly, close silently (focus/onWorkspaceChange still handle sync!)
      if (sseSource && sseSource.readyState === EventSource.CLOSED) {
        sseSource = null;
      }
    };
  } catch {
    sseSource = null;
  }
}

async function init() {
  render();

  if (IS_MCP_APP) {
    await initMcpAppMode();
    return;
  }

  const s = getSidecar();
  if (s?.theme) {
    document.documentElement.dataset.theme = s.theme;
  }
  if (typeof s?.onThemeChange === "function") {
    s.onThemeChange((theme) => {
      if (theme) document.documentElement.dataset.theme = theme;
    });
  }

  // Real-time event-driven project switch subscription (ZERO polling!)
  if (typeof s?.onWorkspaceChange === "function") {
    s.onWorkspaceChange(async (newUris) => {
      const nextUri = Array.isArray(newUris) ? newUris[0] : "";
      if (nextUri && nextUri !== state.hostWorkspaceUri) {
        state.hostWorkspaceUri = nextUri;
        state.manualLocked = false;
        lastSyncAt = Date.now();
        await switchWorkspace("", { manual: false, workspaceUri: nextUri });
        const name = state.rootPath.split(/[\\/]/).filter(Boolean).pop() || state.rootPath;
        showToast(`Switched project: ${name}`);
      }
    });
  }

  await syncWithHostAndServer({ force: true });
  if (state.loading) {
    await switchWorkspace("", { manual: false });
  }

  // Zero-polling SSE stream for instant /files command & SessionStart updates
  connectSseEvents();

  // Event-driven focus/visibility sync with 1.5s cooldown (no background setInterval!)
  window.addEventListener("focus", () => syncWithHostAndServer({ force: false }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncWithHostAndServer({ force: false });
  });
}

init();
