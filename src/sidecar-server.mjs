import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  RAW_STREAM_MIMES,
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
  isPathInside,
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
} from "./workspace-store.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, "..");

const PLATFORM_INFO = getPlatformInfo();
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function parseArgValue(argv, flag) {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === flag && argv[i + 1]) return argv[i + 1];
    if (a.startsWith(`${flag}=`)) return a.slice(flag.length + 1);
  }
  return undefined;
}

function readSidecarHtml() {
  const target = process.env.FILE_EXPLORER_SIDECAR_HTML || path.join(PLUGIN_ROOT, "dist", "sidecar.html");
  if (fs.existsSync(target)) {
    return fs.readFileSync(target, "utf8");
  }
  // Live fallback: synthesize directly from src/ if dist/sidecar.html is missing
  const cssCode = fs.readFileSync(path.join(PLUGIN_ROOT, "src", "styles.css"), "utf8").replace(/<\/style/gi, "<\\/style");
  const appCode = fs.readFileSync(path.join(PLUGIN_ROOT, "src", "sidecar-ui.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>File Explorer</title>
  <script src="/preload.js"></script>
  <style>${cssCode}</style>
</head>
<body>
  <div id="root"></div>
  <script type="module">${appCode}</script>
</body>
</html>`;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error("Request payload too large"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON request body"));
      }
    });
    req.on("error", reject);
  });
}

function streamRawFile(req, res, absPath, ext) {
  const stat = fs.statSync(absPath);
  if (!stat.isFile()) {
    sendJson(res, 400, { error: "Target is not a file" });
    return;
  }

  const totalSize = stat.size;
  const contentType = RAW_STREAM_MIMES[ext] || "application/octet-stream";
  const isHead = req.method === "HEAD";
  const rangeHeader = req.headers.range;

  if (rangeHeader && totalSize > 0) {
    const m = String(rangeHeader).match(/^bytes=(\d*)-(\d*)$/);
    if (!m) {
      res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
      res.end();
      return;
    }
    const start = m[1] ? Number(m[1]) : Math.max(0, totalSize - Number(m[2] || 0));
    const end = m[2] ? Math.min(totalSize - 1, Number(m[2])) : totalSize - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
      res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
      res.end();
      return;
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      "Content-Type": contentType,
      "Content-Length": String(chunkSize),
      "Content-Range": `bytes ${start}-${end}/${totalSize}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    });
    if (isHead) {
      res.end();
      return;
    }
    fs.createReadStream(absPath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": String(totalSize),
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
  });
  if (isHead) {
    res.end();
    return;
  }
  fs.createReadStream(absPath).pipe(res);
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

function resolveWorkspaceBootstrap(dataDir, { workspaceUri, rootPath, source = "sidecar" } = {}) {
  const candidateRaw = rootPath || workspaceUri || "";
  let selected = "";

  if (candidateRaw && String(candidateRaw).trim()) {
    const norm = normalizeUserPath(String(candidateRaw));
    if (!norm || !fs.existsSync(norm) || !fs.statSync(norm).isDirectory()) {
      if (rootPath) {
        throw new Error(`Folder does not exist: ${rootPath}`);
      }
    } else {
      if (source === "manual") {
        setActiveWorkspace(dataDir, norm, "manual");
      } else {
        recordWorkspaces(dataDir, [norm], source);
      }
      selected = norm;
    }
  }

  const known = listKnownWorkspaces(dataDir, []);
  if (!selected) {
    if (known.detectedProject && isMeaningfulWorkspaceDir(known.detectedProject)) {
      selected = known.detectedProject;
    } else if (known.activeWorkspace && isMeaningfulWorkspaceDir(known.activeWorkspace)) {
      selected = known.activeWorkspace;
    } else {
      const firstProj = known.workspaces.find((w) => isMeaningfulWorkspaceDir(w.path));
      if (firstProj) selected = firstProj.path;
    }
  }

  const listing = selected ? listDirectory(selected, "", known.preferences) : null;
  const recentFiles = readRecentFiles(dataDir, selected);
  const pendingCommand = readPendingCommand(dataDir);

  return {
    platformInfo: PLATFORM_INFO,
    rootPath: selected,
    needsWorkspaceSetup: !selected,
    homePath: os.homedir(),
    detectedProject: known.detectedProject || "",
    hookUpdatedAt: known.hookUpdatedAt || 0,
    workspaces: known.workspaces,
    preferences: known.preferences,
    listing,
    recentFiles,
    pendingCommand,
  };
}

export function createSidecarHttpServer({ dataDir = resolveDataDir() } = {}) {
  const sseClients = new Set();
  let watcher = null;
  let watchDebounce = null;

  function broadcastStateChange() {
    if (sseClients.size === 0) return;
    try {
      const known = listKnownWorkspaces(dataDir, []);
      const payload = JSON.stringify({
        detectedProject: known.detectedProject || "",
        hookUpdatedAt: known.hookUpdatedAt || 0,
        workspaces: known.workspaces,
        pendingCommand: readPendingCommand(dataDir),
      });
      const frame = `event: update\ndata: ${payload}\n\n`;
      for (const clientRes of sseClients) {
        try {
          clientRes.write(frame);
        } catch {
          sseClients.delete(clientRes);
        }
      }
    } catch {
      // ignore transient read race
    }
  }

  function ensureWatcher() {
    if (watcher) return;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      watcher = fs.watch(dataDir, { persistent: false }, (_ev, filename) => {
        if (filename && !/^(workspaces|command)\.json$/i.test(String(filename))) return;
        clearTimeout(watchDebounce);
        watchDebounce = setTimeout(broadcastStateChange, 120);
      });
      watcher.on("error", () => {
        try { watcher?.close(); } catch { /* ignore */ }
        watcher = null;
      });
    } catch {
      watcher = null;
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
      const pathname = parsedUrl.pathname;

      if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
        const html = readSidecarHtml();
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store, no-cache, must-revalidate",
        });
        res.end(html);
        return;
      }

      if (req.method === "GET" && pathname === "/healthz") {
        sendJson(res, 200, { ok: true, version: "2.1.0", platform: PLATFORM_INFO.platform });
        return;
      }

      // Zero-polling SSE stream: pushes /files commands & SessionStart workspace updates instantly (0% idle CPU)
      if (req.method === "GET" && pathname === "/api/events") {
        ensureWatcher();
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });
        res.write(": connected\n\n");
        sseClients.add(res);
        req.on("close", () => {
          sseClients.delete(res);
          if (sseClients.size === 0 && watcher) {
            try { watcher.close(); } catch { /* ignore */ }
            watcher = null;
          }
        });
        return;
      }

      // Raw file streaming (PDF, Video, Audio, Images) with HTTP 206 Range support
      if ((req.method === "GET" || req.method === "HEAD") && pathname === "/api/raw") {
        const rootParam = parsedUrl.searchParams.get("root") || "";
        const relParam = parsedUrl.searchParams.get("path") || "";
        const { absPath } = resolveValidatedTarget(rootParam, relParam);
        const ext = path.extname(absPath).toLowerCase();
        streamRawFile(req, res, absPath, ext);
        return;
      }

      // Scoped local HTML site preview (loads relative CSS/JS/images safely)
      if ((req.method === "GET" || req.method === "HEAD") && pathname.startsWith("/site/")) {
        const rest = pathname.slice("/site/".length);
        const slashIdx = rest.indexOf("/");
        if (slashIdx <= 0) {
          sendJson(res, 400, { error: "Invalid site path" });
          return;
        }
        const baseDir = path.resolve(Buffer.from(rest.slice(0, slashIdx), "base64url").toString("utf8"));
        const relPath = decodeURIComponent(rest.slice(slashIdx + 1));
        const target = path.resolve(baseDir, relPath);
        if (!isPathInside(baseDir, target)) {
          sendJson(res, 403, { error: "Path escapes base directory" });
          return;
        }
        if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
          sendJson(res, 404, { error: "Asset not found" });
          return;
        }
        const ext = path.extname(target).toLowerCase();
        streamRawFile(req, res, target, ext);
        return;
      }

      if (req.method !== "POST") {
        sendJson(res, 404, { error: "Not found" });
        return;
      }

      const body = await readJsonBody(req);

      if (pathname === "/api/bootstrap") {
        const data = resolveWorkspaceBootstrap(dataDir, {
          workspaceUri: body.workspaceUri,
          rootPath: body.rootPath,
          source: body.source || (body.rootPath ? "manual" : "sidecar"),
        });
        sendJson(res, 200, data);
        return;
      }

      // Strictly read-only sync endpoint (zero disk writes!)
      if (pathname === "/api/sync") {
        const known = listKnownWorkspaces(dataDir, []);
        const recentFiles = readRecentFiles(dataDir, body.currentRoot || known.detectedProject || "");
        const pendingCommand = readPendingCommand(dataDir);
        sendJson(res, 200, {
          detectedProject: known.detectedProject || "",
          hookUpdatedAt: known.hookUpdatedAt || 0,
          workspaces: known.workspaces,
          homePath: os.homedir(),
          recentFiles,
          pendingCommand,
        });
        return;
      }

      if (pathname === "/api/list") {
        const normRoot = normalizeUserPath(body.rootPath);
        const opts = {
          showHidden: Boolean(body.showHidden),
          showIgnored: Boolean(body.showIgnored),
          sortBy: body.sortBy || "name",
          sortDir: body.sortDir || "asc",
        };
        if (body.savePrefs) updatePreferences(dataDir, opts);
        const listing = listDirectory(normRoot, body.relDir || "", opts);
        sendJson(res, 200, { listing, preferences: opts });
        return;
      }

      if (pathname === "/api/stats") {
        const normRoot = normalizeUserPath(body.rootPath);
        const stats = getWorkspaceStats(normRoot, {
          showHidden: Boolean(body.showHidden),
          showIgnored: Boolean(body.showIgnored),
        });
        sendJson(res, 200, { stats });
        return;
      }

      if (pathname === "/api/find") {
        const normRoot = normalizeUserPath(body.rootPath);
        const result = findFiles(normRoot, body.query || "", {
          extFilter: body.extFilter || "",
          pathPrefix: body.pathPrefix || "",
          sortBy: body.sortBy || "relevance",
          showHidden: Boolean(body.showHidden),
          showIgnored: Boolean(body.showIgnored),
          limit: Number(body.limit) || 150,
        });
        sendJson(res, 200, result);
        return;
      }

      if (pathname === "/api/search") {
        const normRoot = normalizeUserPath(body.rootPath);
        const result = searchContent(normRoot, body.query || "", {
          isRegex: Boolean(body.isRegex),
          caseSensitive: Boolean(body.caseSensitive),
          extFilter: body.extFilter || "",
          pathPrefix: body.pathPrefix || "",
          showHidden: Boolean(body.showHidden),
          showIgnored: Boolean(body.showIgnored),
        });
        sendJson(res, 200, result);
        return;
      }

      if (pathname === "/api/inspect") {
        const normRoot = normalizeUserPath(body.rootPath);
        const detail = await inspectFileRich(normRoot, body.relPath || "", {
          startLine: Number(body.startLine) || 1,
          maxLines: Number(body.maxLines) || 400,
          aroundLine: body.aroundLine != null ? Number(body.aroundLine) : null,
          sidecarMode: true,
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
        sendJson(res, 200, { file: detail, recentFiles });
        return;
      }

      if (pathname === "/api/zip-entry") {
        const normRoot = normalizeUserPath(body.rootPath);
        const entry = await inspectZipEntry(normRoot, body.relPath || "", body.entryPath || "");
        sendJson(res, 200, { entry });
        return;
      }

      if (pathname === "/api/recent") {
        if (body.action === "clear") {
          clearRecentFiles(dataDir);
        }
        const recentFiles = readRecentFiles(dataDir, body.rootPath || "");
        sendJson(res, 200, { recentFiles });
        return;
      }

      if (pathname === "/api/reveal") {
        const { absPath } = resolveValidatedTarget(body.rootPath, body.relPath || "");
        await revealInFileManager(absPath);
        sendJson(res, 200, {
          ok: true,
          message: `${PLATFORM_INFO.revealDone}: ${path.basename(absPath)}`,
        });
        return;
      }

      if (pathname === "/api/open-default") {
        const { absPath } = resolveValidatedTarget(body.rootPath, body.relPath || "");
        await openInDefaultApp(absPath);
        sendJson(res, 200, {
          ok: true,
          message: `Opened with OS default app: ${path.basename(absPath)}`,
        });
        return;
      }

      if (pathname === "/api/clipboard") {
        await copyTextToClipboard(String(body.text ?? ""));
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === "/api/pick-folder") {
        const picked = await pickFolderDialog(body.currentPath || "");
        if (!picked) {
          sendJson(res, 200, { cancelled: true });
          return;
        }
        const data = resolveWorkspaceBootstrap(dataDir, { rootPath: picked, source: "manual" });
        sendJson(res, 200, { cancelled: false, ...data });
        return;
      }

      if (pathname === "/api/manage-workspace") {
        const norm = normalizeUserPath(body.wsPath);
        if (!norm) throw new Error("Invalid workspace path");
        let pinned = false;
        if (body.action === "pin") {
          pinned = togglePinWorkspace(dataDir, norm).pinned;
        } else {
          removeRecentWorkspace(dataDir, norm);
        }
        const known = listKnownWorkspaces(dataDir, []);
        sendJson(res, 200, {
          ok: true,
          pinned,
          detectedProject: known.detectedProject,
          workspaces: known.workspaces,
        });
        return;
      }

      sendJson(res, 404, { error: `Unknown endpoint: ${pathname}` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      sendJson(res, 400, { error: msg });
    }
  });

  server.on("close", () => {
    clearTimeout(watchDebounce);
    if (watcher) {
      try { watcher.close(); } catch { /* ignore */ }
      watcher = null;
    }
    for (const clientRes of sseClients) {
      try { clientRes.end(); } catch { /* ignore */ }
    }
    sseClients.clear();
  });

  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const cliDataDir = parseArgValue(process.argv.slice(2), "--data-dir");
  const dataDir = resolveDataDir(cliDataDir);
  const port = Number(
    parseArgValue(process.argv.slice(2), "--port") ||
      process.env.ANTIGRAVITY_SIDECAR_WEB_PORT ||
      process.env.PORT ||
      0,
  );
  const server = createSidecarHttpServer({ dataDir });
  server.listen(port, "127.0.0.1", () => {
    const addr = server.address();
    const actualPort = typeof addr === "object" && addr ? addr.port : port;
    console.log(`[antigravity-file-explorer] Sidecar listening on http://127.0.0.1:${actualPort}`);
  });

  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => {
      server.close(() => process.exit(0));
    });
  }
}
