import fs from "node:fs";
import path from "node:path";
import { isPathInside, toFileUri, toPosixRelative } from "./platform.mjs";
import {
  highlightCodeToLines,
  listZipEntries,
  parseDelimitedTable,
  parseDocxBuffer,
  parseIpynbText,
  parsePptxBuffer,
  parseXlsxBuffer,
  readZipEntry,
} from "./rich-parsers.mjs";

export const DEFAULT_IGNORED_NAMES = new Set([
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".cache",
  ".parcel-cache",
  ".venv",
  "venv",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  "target",
  ".gradle",
  ".idea",
  "coverage",
  ".DS_Store",
  "Thumbs.db",
]);

export const IMAGE_MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
  ".avif": "image/avif",
};

export const AUDIO_MIME_BY_EXT = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
};

export const VIDEO_MIME_BY_EXT = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogv": "video/ogg",
  ".mov": "video/quicktime",
};

export const RAW_STREAM_MIMES = {
  ...IMAGE_MIME_BY_EXT,
  ...AUDIO_MIME_BY_EXT,
  ...VIDEO_MIME_BY_EXT,
  ".pdf": "application/pdf",
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".avif",
  ".tif",
  ".tiff",
  ".psd",
  ".pdf",
  ".doc",
  ".docx",
  ".xls",
  ".xlsx",
  ".xlsm",
  ".ppt",
  ".pptx",
  ".pptm",
  ".zip",
  ".tar",
  ".gz",
  ".tgz",
  ".bz2",
  ".xz",
  ".7z",
  ".rar",
  ".mp3",
  ".wav",
  ".ogg",
  ".m4a",
  ".flac",
  ".aac",
  ".mp4",
  ".mov",
  ".avi",
  ".mkv",
  ".webm",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin",
  ".wasm",
  ".pyc",
  ".class",
  ".o",
  ".a",
  ".dmg",
  ".pkg",
  ".iso",
  ".sqlite",
  ".db",
]);

const LANG_BY_EXT = {
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascript",
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "typescript",
  ".py": "python",
  ".pyw": "python",
  ".r": "r",
  ".rmd": "markdown",
  ".json": "json",
  ".jsonc": "json",
  ".ipynb": "json",
  ".md": "markdown",
  ".mdx": "markdown",
  ".markdown": "markdown",
  ".html": "html",
  ".htm": "html",
  ".xml": "xml",
  ".svg": "xml",
  ".css": "css",
  ".scss": "css",
  ".less": "css",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".toml": "toml",
  ".ini": "ini",
  ".env": "dotenv",
  ".sh": "bash",
  ".bash": "bash",
  ".zsh": "bash",
  ".ps1": "powershell",
  ".bat": "batch",
  ".cmd": "batch",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".kt": "kotlin",
  ".swift": "swift",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".cc": "cpp",
  ".hpp": "cpp",
  ".cs": "csharp",
  ".php": "php",
  ".rb": "ruby",
  ".sql": "sql",
  ".vue": "html",
  ".svelte": "html",
  ".diff": "diff",
  ".patch": "diff",
  ".graphql": "graphql",
  ".proto": "protobuf",
  ".csv": "csv",
  ".tsv": "tsv",
  ".txt": "text",
  ".log": "text",
};

const CODE_EXTS = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".ts",
  ".mts",
  ".cts",
  ".tsx",
  ".py",
  ".r",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".swift",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".cs",
  ".php",
  ".rb",
  ".sql",
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".less",
  ".vue",
  ".svelte",
  ".sh",
  ".bash",
  ".zsh",
  ".ps1",
  ".bat",
  ".cmd",
  ".proto",
  ".graphql",
  ".ipynb",
]);

const CONFIG_EXTS = new Set([
  ".json",
  ".jsonc",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".cfg",
  ".conf",
  ".env",
  ".lock",
  ".xml",
]);

const DOC_EXTS = new Set([".pdf", ".doc", ".docx", ".xls", ".xlsx", ".xlsm", ".ppt", ".pptx", ".pptm", ".rtf"]);
const DATA_EXTS = new Set([".csv", ".tsv", ".parquet", ".sqlite", ".db"]);
const ARCHIVE_EXTS = new Set([".zip", ".tar", ".gz", ".tgz", ".bz2", ".xz", ".7z", ".rar"]);
const MEDIA_EXTS = new Set([
  ".mp3",
  ".wav",
  ".ogg",
  ".m4a",
  ".flac",
  ".aac",
  ".mp4",
  ".mov",
  ".avi",
  ".mkv",
  ".webm",
]);

export function classifyFile(name) {
  const lower = name.toLowerCase();
  const ext = path.extname(lower);
  if (ext === ".md" || ext === ".mdx" || ext === ".markdown") return "markdown";
  if (IMAGE_MIME_BY_EXT[ext]) return "image";
  if (CODE_EXTS.has(ext)) return "code";
  if (CONFIG_EXTS.has(ext) || lower === "dockerfile" || lower === "makefile" || lower.endsWith("rc")) {
    return "config";
  }
  if (DOC_EXTS.has(ext)) return "document";
  if (DATA_EXTS.has(ext)) return "data";
  if (ARCHIVE_EXTS.has(ext)) return "archive";
  if (MEDIA_EXTS.has(ext)) return "media";
  if (BINARY_EXTENSIONS.has(ext)) return "binary";
  return "text";
}

export function detectLanguage(name) {
  const lower = name.toLowerCase();
  if (lower === "dockerfile") return "dockerfile";
  if (lower === "makefile") return "makefile";
  if (lower.startsWith(".env")) return "dotenv";
  const ext = path.extname(lower);
  return LANG_BY_EXT[ext] || "text";
}

function isHiddenName(name) {
  return name.startsWith(".");
}

function shouldSkipEntry(name, { showHidden = false, showIgnored = false } = {}) {
  if (!showIgnored && DEFAULT_IGNORED_NAMES.has(name)) return "ignored";
  if (!showHidden && isHiddenName(name)) return "hidden";
  return null;
}

export function resolveInsideRoot(rootPath, relPath = "") {
  const cleanRoot = path.resolve(rootPath);
  const normalizedRel = typeof relPath === "string" ? relPath.trim() : "";
  const candidate = normalizedRel ? path.resolve(cleanRoot, normalizedRel) : cleanRoot;
  if (!isPathInside(cleanRoot, candidate)) {
    throw new Error(`Path escapes workspace root: ${relPath}`);
  }
  return candidate;
}

// Removed eager quickCountChildren: avoids O(N) synchronous readdirSync on collapsed subfolders / OneDrive!

function buildBreadcrumbs(rootPath, targetDir) {
  const rootName = path.basename(rootPath) || rootPath;
  const crumbs = [{ name: rootName, relPath: "" }];
  const rel = toPosixRelative(rootPath, targetDir);
  if (!rel) return crumbs;
  const parts = rel.split("/");
  let acc = "";
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    crumbs.push({ name: part, relPath: acc });
  }
  return crumbs;
}

export function listDirectory(rootPath, relDir = "", options = {}) {
  const {
    showHidden = false,
    showIgnored = false,
    sortBy = "name",
    sortDir = "asc",
  } = options;

  const cleanRoot = path.resolve(rootPath);
  const targetDir = resolveInsideRoot(cleanRoot, relDir);
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new Error(`Directory not found: ${relDir || cleanRoot}`);
  }

  const dirents = fs.readdirSync(targetDir, { withFileTypes: true });
  const items = [];
  let hiddenSkipped = 0;
  let ignoredSkipped = 0;
  let folderCount = 0;
  let fileCount = 0;
  let directSize = 0;

  for (const dirent of dirents) {
    const skipReason = shouldSkipEntry(dirent.name, { showHidden, showIgnored });
    if (skipReason === "hidden") {
      hiddenSkipped++;
      continue;
    }
    if (skipReason === "ignored") {
      ignoredSkipped++;
      continue;
    }

    const absPath = path.join(targetDir, dirent.name);
    let stat = null;
    let isSymlink = false;
    let brokenSymlink = false;
    try {
      const lst = fs.lstatSync(absPath);
      isSymlink = lst.isSymbolicLink();
      try {
        stat = isSymlink ? fs.statSync(absPath) : lst;
      } catch {
        stat = lst;
        brokenSymlink = true;
      }
    } catch {
      continue;
    }

    const isDir = !brokenSymlink && stat.isDirectory();
    const ext = isDir ? "" : path.extname(dirent.name).toLowerCase();
    const size = isDir ? 0 : stat.size || 0;
    if (isDir) {
      folderCount++;
    } else {
      fileCount++;
      directSize += size;
    }

    items.push({
      name: dirent.name,
      relPath: toPosixRelative(cleanRoot, absPath),
      absPath,
      fileUri: toFileUri(absPath),
      isDir,
      isSymlink,
      brokenSymlink,
      size,
      mtimeMs: stat.mtimeMs || 0,
      birthtimeMs: stat.birthtimeMs || 0,
      ext,
      category: isDir ? "folder" : classifyFile(dirent.name),
      childCount: null,
    });
  }

  const dirMul = sortDir === "desc" ? -1 : 1;
  items.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    if (sortBy === "size") {
      if (a.size !== b.size) return (a.size - b.size) * dirMul;
    } else if (sortBy === "mtime") {
      if (a.mtimeMs !== b.mtimeMs) return (a.mtimeMs - b.mtimeMs) * dirMul;
    } else if (sortBy === "ext") {
      const cmpExt = a.ext.localeCompare(b.ext);
      if (cmpExt !== 0) return cmpExt * dirMul;
    }
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) * dirMul;
  });

  const currentRel = toPosixRelative(cleanRoot, targetDir);
  const parentRel = currentRel ? toPosixRelative(cleanRoot, path.dirname(targetDir)) : null;

  return {
    rootPath: cleanRoot,
    relDir: currentRel,
    parentRel,
    absDir: targetDir,
    breadcrumbs: buildBreadcrumbs(cleanRoot, targetDir),
    summary: {
      folderCount,
      fileCount,
      directSize,
      hiddenSkipped,
      ignoredSkipped,
    },
    items,
  };
}

export function getWorkspaceStats(rootPath, options = {}) {
  const {
    showHidden = false,
    showIgnored = false,
    maxEntries = 15000,
    timeBudgetMs = 1800,
  } = options;

  const cleanRoot = path.resolve(rootPath);
  const startMs = Date.now();
  const queue = [cleanRoot];
  let visited = 0;
  let totalFiles = 0;
  let totalDirs = 0;
  let totalSize = 0;
  let truncated = false;
  const extMap = new Map();
  const largest = [];
  const recent = [];

  const pushTop = (arr, item, key, maxLen = 10) => {
    if (arr.length < maxLen || item[key] > arr[arr.length - 1][key]) {
      arr.push(item);
      arr.sort((a, b) => b[key] - a[key]);
      if (arr.length > maxLen) arr.length = maxLen;
    }
  };

  while (queue.length > 0) {
    if (visited >= maxEntries || Date.now() - startMs > timeBudgetMs) {
      truncated = true;
      break;
    }
    const dir = queue.shift();
    let dirents;
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const dirent of dirents) {
      if (shouldSkipEntry(dirent.name, { showHidden, showIgnored })) continue;
      visited++;
      if (visited > maxEntries) {
        truncated = true;
        break;
      }

      const absPath = path.join(dir, dirent.name);
      let lst;
      try {
        lst = fs.lstatSync(absPath);
      } catch {
        continue;
      }
      if (lst.isSymbolicLink()) continue;

      if (lst.isDirectory()) {
        totalDirs++;
        queue.push(absPath);
      } else if (lst.isFile()) {
        totalFiles++;
        const size = lst.size || 0;
        const mtimeMs = lst.mtimeMs || 0;
        totalSize += size;
        const ext = path.extname(dirent.name).toLowerCase() || "(no ext)";
        const prev = extMap.get(ext) || { ext, count: 0, size: 0 };
        prev.count++;
        prev.size += size;
        extMap.set(ext, prev);

        const summaryItem = {
          name: dirent.name,
          relPath: toPosixRelative(cleanRoot, absPath),
          absPath,
          fileUri: toFileUri(absPath),
          size,
          mtimeMs,
          ext: path.extname(dirent.name).toLowerCase(),
          category: classifyFile(dirent.name),
        };
        pushTop(largest, summaryItem, "size", 8);
        pushTop(recent, summaryItem, "mtimeMs", 8);
      }
    }
  }

  const topExtensions = [...extMap.values()]
    .sort((a, b) => b.count - a.count || b.size - a.size)
    .slice(0, 10);

  return {
    rootPath: cleanRoot,
    totalFiles,
    totalDirs,
    totalSize,
    truncated,
    durationMs: Date.now() - startMs,
    topExtensions,
    largestFiles: largest,
    recentFiles: recent,
  };
}

function parseExtFilter(extFilter) {
  if (!extFilter || typeof extFilter !== "string") return null;
  const parts = extFilter
    .split(/[,\s;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((s) => (s.startsWith(".") ? s : `.${s}`));
  return parts.length > 0 ? new Set(parts) : null;
}

export function scoreFuzzyMatch(query, targetPath, baseName) {
  const q = query.trim().toLowerCase();
  if (!q) return { score: 1, indices: [] };
  const target = targetPath.toLowerCase();
  const base = baseName.toLowerCase();
  const baseStart = target.length - base.length;

  if (base === q) {
    return {
      score: 10000 - target.length,
      indices: Array.from({ length: q.length }, (_, i) => baseStart + i),
    };
  }
  if (base.startsWith(q)) {
    return {
      score: 8000 - target.length,
      indices: Array.from({ length: q.length }, (_, i) => baseStart + i),
    };
  }
  const baseIdx = base.indexOf(q);
  if (baseIdx >= 0) {
    return {
      score: 6000 - baseIdx * 10 - target.length,
      indices: Array.from({ length: q.length }, (_, i) => baseStart + baseIdx + i),
    };
  }
  const pathIdx = target.indexOf(q);
  if (pathIdx >= 0) {
    return {
      score: 4000 - pathIdx * 2 - target.length,
      indices: Array.from({ length: q.length }, (_, i) => pathIdx + i),
    };
  }

  let qi = 0;
  let score = 1500;
  let lastMatch = -2;
  const indices = [];
  for (let ti = 0; ti < target.length && qi < q.length; ti++) {
    if (target[ti] === q[qi]) {
      indices.push(ti);
      if (ti === lastMatch + 1) score += 28;
      if (ti >= baseStart) score += 16;
      if (ti === 0 || "/\\-_.".includes(target[ti - 1])) score += 22;
      lastMatch = ti;
      qi++;
    }
  }
  if (qi < q.length) return null;
  return { score: score - target.length, indices };
}

export function findFiles(rootPath, query = "", options = {}) {
  const {
    showHidden = false,
    showIgnored = false,
    extFilter = "",
    pathPrefix = "",
    sortBy = "relevance",
    limit = 150,
    maxVisited = 20000,
    timeBudgetMs = 2500,
  } = options;

  const cleanRoot = path.resolve(rootPath);
  const startDir = resolveInsideRoot(cleanRoot, pathPrefix);
  const allowedExts = parseExtFilter(extFilter);
  const q = (query || "").trim();
  const startMs = Date.now();
  const queue = [startDir];
  const matches = [];
  let scanned = 0;
  let truncated = false;

  while (queue.length > 0) {
    if (scanned >= maxVisited || Date.now() - startMs > timeBudgetMs) {
      truncated = true;
      break;
    }
    const dir = queue.shift();
    let dirents;
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const dirent of dirents) {
      if (shouldSkipEntry(dirent.name, { showHidden, showIgnored })) continue;
      scanned++;
      if (scanned > maxVisited) {
        truncated = true;
        break;
      }

      const absPath = path.join(dir, dirent.name);
      let lst;
      try {
        lst = fs.lstatSync(absPath);
      } catch {
        continue;
      }
      if (lst.isSymbolicLink()) continue;

      if (lst.isDirectory()) {
        queue.push(absPath);
        if (!allowedExts && q) {
          const relPath = toPosixRelative(cleanRoot, absPath);
          const fuzzy = scoreFuzzyMatch(q, relPath, dirent.name);
          if (fuzzy) {
            matches.push({
              name: dirent.name,
              relPath,
              absPath,
              fileUri: toFileUri(absPath),
              isDir: true,
              size: 0,
              mtimeMs: lst.mtimeMs || 0,
              ext: "",
              category: "folder",
              score: fuzzy.score - 50,
              matchIndices: fuzzy.indices,
            });
          }
        }
        continue;
      }

      if (!lst.isFile()) continue;
      const ext = path.extname(dirent.name).toLowerCase();
      if (allowedExts && !allowedExts.has(ext)) continue;

      const relPath = toPosixRelative(cleanRoot, absPath);
      let score = 1;
      let matchIndices = [];
      if (q) {
        const fuzzy = scoreFuzzyMatch(q, relPath, dirent.name);
        if (!fuzzy) continue;
        score = fuzzy.score;
        matchIndices = fuzzy.indices;
      }

      matches.push({
        name: dirent.name,
        relPath,
        absPath,
        fileUri: toFileUri(absPath),
        isDir: false,
        size: lst.size || 0,
        mtimeMs: lst.mtimeMs || 0,
        ext,
        category: classifyFile(dirent.name),
        score,
        matchIndices,
      });
    }
  }

  matches.sort((a, b) => {
    if (sortBy === "size") return b.size - a.size;
    if (sortBy === "mtime") return b.mtimeMs - a.mtimeMs;
    if (sortBy === "name") {
      return a.relPath.localeCompare(b.relPath, undefined, { numeric: true, sensitivity: "base" });
    }
    if (q) {
      if (b.score !== a.score) return b.score - a.score;
      return a.relPath.length - b.relPath.length;
    }
    return b.mtimeMs - a.mtimeMs;
  });

  return {
    rootPath: cleanRoot,
    query: q,
    scanned,
    totalMatched: matches.length,
    truncated,
    durationMs: Date.now() - startMs,
    items: matches.slice(0, limit),
  };
}

function bufferLooksBinary(buf) {
  const len = Math.min(buf.length, 4096);
  let suspicious = 0;
  for (let i = 0; i < len; i++) {
    const b = buf[i];
    if (b === 0) return true;
    if (b < 7 || (b > 14 && b < 32)) suspicious++;
  }
  return len > 0 && suspicious / len > 0.25;
}

export function searchContent(rootPath, query, options = {}) {
  const {
    isRegex = false,
    caseSensitive = false,
    showHidden = false,
    showIgnored = false,
    extFilter = "",
    pathPrefix = "",
    maxFileSizeBytes = 2 * 1024 * 1024,
    maxFiles = 80,
    maxMatchesPerFile = 25,
    maxTotalMatches = 350,
    timeBudgetMs = 4500,
  } = options;

  const q = (query || "").trim();
  if (!q) {
    return {
      rootPath: path.resolve(rootPath),
      query: "",
      files: [],
      filesScanned: 0,
      filesMatched: 0,
      totalMatches: 0,
      truncated: false,
      durationMs: 0,
    };
  }

  let matcherRegex;
  try {
    const flags = caseSensitive ? "g" : "gi";
    const pattern = isRegex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    matcherRegex = new RegExp(pattern, flags);
  } catch (err) {
    throw new Error(`Invalid regex: ${err instanceof Error ? err.message : String(err)}`);
  }

  const cleanRoot = path.resolve(rootPath);
  const startDir = resolveInsideRoot(cleanRoot, pathPrefix);
  const allowedExts = parseExtFilter(extFilter);
  const startMs = Date.now();
  const queue = [startDir];
  const fileResults = [];
  let filesScanned = 0;
  let totalMatches = 0;
  let truncated = false;

  while (queue.length > 0) {
    if (
      fileResults.length >= maxFiles ||
      totalMatches >= maxTotalMatches ||
      Date.now() - startMs > timeBudgetMs
    ) {
      truncated = true;
      break;
    }

    const dir = queue.shift();
    let dirents;
    try {
      dirents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const dirent of dirents) {
      if (shouldSkipEntry(dirent.name, { showHidden, showIgnored })) continue;
      if (
        fileResults.length >= maxFiles ||
        totalMatches >= maxTotalMatches ||
        Date.now() - startMs > timeBudgetMs
      ) {
        truncated = true;
        break;
      }

      const absPath = path.join(dir, dirent.name);
      let lst;
      try {
        lst = fs.lstatSync(absPath);
      } catch {
        continue;
      }
      if (lst.isSymbolicLink()) continue;
      if (lst.isDirectory()) {
        queue.push(absPath);
        continue;
      }
      if (!lst.isFile()) continue;

      const ext = path.extname(dirent.name).toLowerCase();
      if (allowedExts && !allowedExts.has(ext)) continue;
      if (BINARY_EXTENSIONS.has(ext)) continue;
      if ((lst.size || 0) === 0 || lst.size > maxFileSizeBytes) continue;

      filesScanned++;
      let buf;
      try {
        buf = fs.readFileSync(absPath);
      } catch {
        continue;
      }
      if (bufferLooksBinary(buf)) continue;

      const text = buf.toString("utf8");
      const lines = text.split(/\r?\n/);
      const matches = [];

      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i];
        matcherRegex.lastIndex = 0;
        let m;
        while ((m = matcherRegex.exec(lineText)) !== null) {
          const matchLen = Math.max(m[0].length, 1);
          const col = m.index;
          let snippet = lineText;
          let snippetCol = col;
          if (lineText.length > 260) {
            const winStart = Math.max(0, col - 80);
            const winEnd = Math.min(lineText.length, col + matchLen + 140);
            snippet =
              (winStart > 0 ? "…" : "") +
              lineText.slice(winStart, winEnd) +
              (winEnd < lineText.length ? "…" : "");
            snippetCol = col - winStart + (winStart > 0 ? 1 : 0);
          }

          matches.push({
            line: i + 1,
            col: col + 1,
            snippetCol,
            matchLen: Math.min(matchLen, snippet.length - snippetCol),
            text: snippet,
          });
          totalMatches++;

          if (m[0].length === 0) {
            matcherRegex.lastIndex++;
          }
          if (matches.length >= maxMatchesPerFile || totalMatches >= maxTotalMatches) {
            break;
          }
        }
        if (matches.length >= maxMatchesPerFile || totalMatches >= maxTotalMatches) {
          break;
        }
      }

      if (matches.length > 0) {
        fileResults.push({
          name: dirent.name,
          relPath: toPosixRelative(cleanRoot, absPath),
          absPath,
          fileUri: toFileUri(absPath),
          ext,
          category: classifyFile(dirent.name),
          size: lst.size || 0,
          mtimeMs: lst.mtimeMs || 0,
          matches,
        });
      }
    }
  }

  return {
    rootPath: cleanRoot,
    query: q,
    isRegex,
    caseSensitive,
    files: fileResults,
    filesScanned,
    filesMatched: fileResults.length,
    totalMatches,
    truncated,
    durationMs: Date.now() - startMs,
  };
}

function buildFileMeta(cleanRoot, absPath, stat, isSymlink) {
  const name = path.basename(absPath);
  const ext = stat.isDirectory() ? "" : path.extname(name).toLowerCase();
  return {
    name,
    relPath: toPosixRelative(cleanRoot, absPath),
    absPath,
    fileUri: toFileUri(absPath),
    isDir: stat.isDirectory(),
    isSymlink,
    size: stat.isDirectory() ? 0 : stat.size || 0,
    mtimeMs: stat.mtimeMs || 0,
    birthtimeMs: stat.birthtimeMs || 0,
    ext,
    category: stat.isDirectory() ? "folder" : classifyFile(name),
    language: stat.isDirectory() ? "" : detectLanguage(name),
    mode: typeof stat.mode === "number" ? (stat.mode & 0o777).toString(8).padStart(3, "0") : "",
  };
}

export function inspectFile(rootPath, relPath, options = {}) {
  const {
    startLine = 1,
    maxLines = 400,
    aroundLine = null,
    maxImageBytes = 5 * 1024 * 1024,
    maxTextReadBytes = 2 * 1024 * 1024,
  } = options;

  const cleanRoot = path.resolve(rootPath);
  const absPath = resolveInsideRoot(cleanRoot, relPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`File not found: ${relPath}`);
  }

  const lst = fs.lstatSync(absPath);
  const isSymlink = lst.isSymbolicLink();
  const stat = isSymlink ? fs.statSync(absPath) : lst;
  const meta = buildFileMeta(cleanRoot, absPath, stat, isSymlink);

  if (stat.isDirectory()) {
    return { ...meta, previewKind: "directory" };
  }

  const ext = meta.ext;
  const imageMime = IMAGE_MIME_BY_EXT[ext];
  if (imageMime) {
    if (stat.size <= maxImageBytes) {
      const buf = fs.readFileSync(absPath);
      return {
        ...meta,
        previewKind: "image",
        mimeType: imageMime,
        dataUrl: `data:${imageMime};base64,${buf.toString("base64")}`,
        svgSource: ext === ".svg" && stat.size <= 256 * 1024 ? buf.toString("utf8") : undefined,
      };
    }
    return {
      ...meta,
      previewKind: "binary",
      reason: `Image exceeds inline preview limit (${(stat.size / 1024 / 1024).toFixed(1)} MB > 5 MB).`,
    };
  }

  if (BINARY_EXTENSIONS.has(ext)) {
    return {
      ...meta,
      previewKind: "binary",
      reason: `Binary format (${ext || "binary"}) cannot be previewed as plain text.`,
    };
  }

  const readBytes = Math.min(stat.size, maxTextReadBytes);
  const fd = fs.openSync(absPath, "r");
  const buf = Buffer.alloc(readBytes);
  try {
    if (readBytes > 0) fs.readSync(fd, buf, 0, readBytes, 0);
  } finally {
    fs.closeSync(fd);
  }

  if (bufferLooksBinary(buf)) {
    return { ...meta, previewKind: "binary", reason: "Binary content detected." };
  }

  const hasBom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
  const rawText = buf.toString("utf8").replace(/^\uFEFF/, "");
  const eol = rawText.includes("\r\n") ? "CRLF" : rawText.includes("\n") ? "LF" : "NONE";
  const allLines = rawText.split(/\r?\n/);
  const totalLines = allLines.length;
  const bytesTruncated = stat.size > maxTextReadBytes;

  let actualStart = Math.max(1, Number(startLine) || 1);
  if (aroundLine && Number.isFinite(Number(aroundLine))) {
    const center = Math.max(1, Math.min(totalLines, Number(aroundLine)));
    actualStart = Math.max(1, center - Math.floor(maxLines / 3));
  }
  const actualEnd = Math.min(totalLines, actualStart + Math.max(20, maxLines) - 1);
  const slicedText = allLines.slice(actualStart - 1, actualEnd).join("\n");
  const isMarkdown = ext === ".md" || ext === ".mdx" || ext === ".markdown";

  return {
    ...meta,
    previewKind: isMarkdown ? "markdown" : "text",
    encoding: hasBom ? "UTF-8 BOM" : "UTF-8",
    eol,
    totalLines,
    startLine: actualStart,
    endLine: actualEnd,
    hasMoreBefore: actualStart > 1,
    hasMoreAfter: actualEnd < totalLines || bytesTruncated,
    bytesTruncated,
    highlightLine: aroundLine ? Number(aroundLine) : null,
    content: slicedText,
  };
}

// Rich async file inspection supporting CSV/TSV, XLSX, DOCX, PPTX, IPYNB, ZIP, PDF, HTML, Audio/Video, Image, Code
export async function inspectFileRich(rootPath, relPath, options = {}) {
  const {
    startLine = 1,
    maxLines = 400,
    aroundLine = null,
    sidecarMode = false,
  } = options;

  const cleanRoot = path.resolve(rootPath);
  const absPath = resolveInsideRoot(cleanRoot, relPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`File not found: ${relPath}`);
  }

  const lst = fs.lstatSync(absPath);
  const isSymlink = lst.isSymbolicLink();
  const stat = isSymlink ? fs.statSync(absPath) : lst;
  const meta = buildFileMeta(cleanRoot, absPath, stat, isSymlink);

  if (stat.isDirectory()) {
    return { ...meta, previewKind: "directory" };
  }

  const ext = meta.ext;
  const rawUrl = sidecarMode
    ? `/api/raw?root=${encodeURIComponent(cleanRoot)}&path=${encodeURIComponent(meta.relPath)}`
    : "";

  // 1. PDF (streaming via native browser PDF viewer in sidecar)
  if (ext === ".pdf") {
    if (sidecarMode) {
      return { ...meta, previewKind: "pdf", rawUrl };
    }
    return { ...meta, previewKind: "binary", reason: "Open in Sidecar or OS default app to view PDF." };
  }

  // 2. Audio / Video (HTTP 206 Range streaming in sidecar)
  if (AUDIO_MIME_BY_EXT[ext]) {
    if (sidecarMode) {
      return { ...meta, previewKind: "audio", mimeType: AUDIO_MIME_BY_EXT[ext], rawUrl };
    }
    return { ...meta, previewKind: "binary", reason: "Open in Sidecar or OS default app to play audio." };
  }
  if (VIDEO_MIME_BY_EXT[ext]) {
    if (sidecarMode) {
      return { ...meta, previewKind: "video", mimeType: VIDEO_MIME_BY_EXT[ext], rawUrl };
    }
    return { ...meta, previewKind: "binary", reason: "Open in Sidecar or OS default app to play video." };
  }

  // 3. Images (stream in sidecar for large images, inline SVG source for SVG)
  if (IMAGE_MIME_BY_EXT[ext]) {
    const svgSource =
      ext === ".svg" && stat.size <= 256 * 1024 ? fs.readFileSync(absPath, "utf8") : undefined;
    if (sidecarMode) {
      return {
        ...meta,
        previewKind: "image",
        mimeType: IMAGE_MIME_BY_EXT[ext],
        imageUrl: rawUrl,
        svgSource,
        highlightedSvgLines: svgSource ? await highlightCodeToLines(svgSource, "xml") : undefined,
      };
    }
    return inspectFile(rootPath, relPath, options);
  }

  // 4. Excel (.xlsx / .xlsm)
  if (ext === ".xlsx" || ext === ".xlsm") {
    if (stat.size > 25 * 1024 * 1024) {
      return { ...meta, previewKind: "binary", reason: "Spreadsheet exceeds 25 MB preview limit." };
    }
    const buf = fs.readFileSync(absPath);
    const workbook = await parseXlsxBuffer(buf, 400);
    return { ...meta, previewKind: "spreadsheet", workbook };
  }

  // 5. Word (.docx)
  if (ext === ".docx") {
    if (stat.size > 25 * 1024 * 1024) {
      return { ...meta, previewKind: "binary", reason: "Word document exceeds 25 MB preview limit." };
    }
    const buf = fs.readFileSync(absPath);
    const doc = await parseDocxBuffer(buf);
    return { ...meta, previewKind: "docx", html: doc.html, warnings: doc.warnings };
  }

  // 6. PowerPoint (.pptx / .pptm)
  if (ext === ".pptx" || ext === ".pptm") {
    if (stat.size > 30 * 1024 * 1024) {
      return { ...meta, previewKind: "binary", reason: "Presentation exceeds 30 MB preview limit." };
    }
    const buf = fs.readFileSync(absPath);
    const deck = await parsePptxBuffer(buf);
    return { ...meta, previewKind: "pptx", deck };
  }

  // 7. ZIP archive browser
  if (ext === ".zip") {
    if (stat.size > 50 * 1024 * 1024) {
      return { ...meta, previewKind: "binary", reason: "ZIP archive exceeds 50 MB preview limit." };
    }
    const buf = fs.readFileSync(absPath);
    const archive = await listZipEntries(buf, 1500);
    return { ...meta, previewKind: "zip", archive };
  }

  // 8. Jupyter Notebook (.ipynb)
  if (ext === ".ipynb") {
    if (stat.size > 15 * 1024 * 1024) {
      return { ...meta, previewKind: "binary", reason: "Notebook exceeds 15 MB preview limit." };
    }
    const text = fs.readFileSync(absPath, "utf8");
    const notebook = await parseIpynbText(text);
    const rawDetail = inspectFile(rootPath, relPath, { startLine, maxLines, aroundLine });
    return {
      ...rawDetail,
      highlightedLines: await highlightCodeToLines(rawDetail.content || "", "json"),
      previewKind: "ipynb",
      notebook,
    };
  }

  // 9. CSV / TSV interactive table + source
  if (ext === ".csv" || ext === ".tsv") {
    const rawDetail = inspectFile(rootPath, relPath, { startLine, maxLines, aroundLine });
    if (rawDetail.previewKind === "binary") return rawDetail;
    const textForTable =
      stat.size <= 3 * 1024 * 1024 ? fs.readFileSync(absPath, "utf8") : rawDetail.content || "";
    const table = parseDelimitedTable(textForTable, ext === ".tsv" ? "\t" : ",", 500);
    return {
      ...rawDetail,
      highlightedLines: await highlightCodeToLines(rawDetail.content || "", "text"),
      previewKind: "table",
      table,
    };
  }

  // 10. HTML live preview + source (in sidecar mode)
  if ((ext === ".html" || ext === ".htm") && sidecarMode) {
    const rawDetail = inspectFile(rootPath, relPath, { startLine, maxLines, aroundLine });
    if (rawDetail.previewKind === "binary") return rawDetail;
    const dirB64 = Buffer.from(path.dirname(absPath), "utf8").toString("base64url");
    const siteUrl = `/site/${dirB64}/${encodeURIComponent(path.basename(absPath))}`;
    return {
      ...rawDetail,
      highlightedLines: await highlightCodeToLines(rawDetail.content || "", "html"),
      previewKind: "html",
      siteUrl,
    };
  }

  // 11. Default text / code / Markdown / binary (with lazy per-language highlight.js!)
  const baseDetail = inspectFile(rootPath, relPath, { startLine, maxLines, aroundLine });
  if (baseDetail.previewKind === "text" || baseDetail.previewKind === "markdown") {
    baseDetail.highlightedLines = await highlightCodeToLines(baseDetail.content || "", baseDetail.language);
  }
  return baseDetail;
}

export async function inspectZipEntry(rootPath, relPath, entryPath) {
  const cleanRoot = path.resolve(rootPath);
  const absPath = resolveInsideRoot(cleanRoot, relPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Archive not found: ${relPath}`);
  }
  const buf = fs.readFileSync(absPath);
  return readZipEntry(buf, entryPath, classifyFile, detectLanguage);
}
