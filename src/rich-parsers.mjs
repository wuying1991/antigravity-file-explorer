import path from "node:path";

const ANSI_RE = /\u001b\[[0-9;]*[a-zA-Z]/g;

// Lazy-loaded singletons (zero startup RAM/CPU cost until actually needed!)
let hljsCorePromise = null;
const loadedHljsLangs = new Map();
let jsZipPromise = null;
let mammothPromise = null;

async function getJSZip() {
  if (!jsZipPromise) {
    jsZipPromise = import("jszip").then((m) => m.default || m);
  }
  return jsZipPromise;
}

async function getMammoth() {
  if (!mammothPromise) {
    mammothPromise = import("mammoth").then((m) => m.default || m);
  }
  return mammothPromise;
}

const HLJS_LANG_LOADER = {
  javascript: () => import("highlight.js/lib/languages/javascript"),
  typescript: () => import("highlight.js/lib/languages/typescript"),
  python: () => import("highlight.js/lib/languages/python"),
  json: () => import("highlight.js/lib/languages/json"),
  markdown: () => import("highlight.js/lib/languages/markdown"),
  html: () => import("highlight.js/lib/languages/xml"),
  xml: () => import("highlight.js/lib/languages/xml"),
  css: () => import("highlight.js/lib/languages/css"),
  yaml: () => import("highlight.js/lib/languages/yaml"),
  toml: () => import("highlight.js/lib/languages/ini"),
  ini: () => import("highlight.js/lib/languages/ini"),
  dotenv: () => import("highlight.js/lib/languages/ini"),
  bash: () => import("highlight.js/lib/languages/bash"),
  powershell: () => import("highlight.js/lib/languages/bash"),
  batch: () => import("highlight.js/lib/languages/dos"),
  go: () => import("highlight.js/lib/languages/go"),
  rust: () => import("highlight.js/lib/languages/rust"),
  java: () => import("highlight.js/lib/languages/java"),
  kotlin: () => import("highlight.js/lib/languages/kotlin"),
  swift: () => import("highlight.js/lib/languages/swift"),
  c: () => import("highlight.js/lib/languages/c"),
  cpp: () => import("highlight.js/lib/languages/cpp"),
  csharp: () => import("highlight.js/lib/languages/csharp"),
  php: () => import("highlight.js/lib/languages/php"),
  ruby: () => import("highlight.js/lib/languages/ruby"),
  sql: () => import("highlight.js/lib/languages/sql"),
  r: () => import("highlight.js/lib/languages/r"),
  diff: () => import("highlight.js/lib/languages/diff"),
  dockerfile: () => import("highlight.js/lib/languages/dockerfile"),
  makefile: () => import("highlight.js/lib/languages/makefile"),
  graphql: () => import("highlight.js/lib/languages/graphql"),
};

async function getHljsForLanguage(langKey) {
  const key = String(langKey || "").toLowerCase();
  const loader = HLJS_LANG_LOADER[key];
  if (!loader) return null;

  if (!hljsCorePromise) {
    hljsCorePromise = import("highlight.js/lib/core").then((m) => m.default || m);
  }
  const hljs = await hljsCorePromise;

  if (!loadedHljsLangs.has(key)) {
    const p = loader()
      .then((m) => {
        const def = m.default || m;
        hljs.registerLanguage(key, def);
        return true;
      })
      .catch(() => false);
    loadedHljsLangs.set(key, p);
  }
  const ok = await loadedHljsLangs.get(key);
  return ok ? hljs : null;
}

export function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeXmlEntities(str) {
  return String(str ?? "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");
}

export function sanitizeHtml(rawHtml) {
  return String(rawHtml ?? "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<(iframe|object|embed|form|meta|link|base)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(iframe|object|embed|meta|link|base)\b[^>]*\/?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript):[^"']*\2/gi, '$1="#"');
}

export function splitHighlightedLines(html) {
  const rawLines = String(html ?? "").split("\n");
  const out = [];
  const openTags = [];

  for (const rawLine of rawLines) {
    const prefix = openTags.join("");
    let i = 0;
    while (i < rawLine.length) {
      const lt = rawLine.indexOf("<", i);
      if (lt === -1) break;
      const gt = rawLine.indexOf(">", lt);
      if (gt === -1) break;
      const tag = rawLine.slice(lt, gt + 1);
      if (tag.startsWith("</")) {
        openTags.pop();
      } else if (!tag.endsWith("/>")) {
        openTags.push(tag);
      }
      i = gt + 1;
    }
    const suffix = openTags.map(() => "</span>").join("");
    out.push(prefix + rawLine + suffix);
  }
  return out;
}

export async function highlightCodeToLines(text, language = "text") {
  const normalized = String(text ?? "").replace(/\r\n/g, "\n");
  const rawLines = normalized.split("\n");
  if (!normalized) return [""];
  if (normalized.length > 300 * 1024) {
    return rawLines.map(escapeHtml);
  }

  const key = String(language || "").toLowerCase();
  const hljs = await getHljsForLanguage(key);
  if (!hljs) return rawLines.map(escapeHtml);

  try {
    const res = hljs.highlight(normalized, { language: key, ignoreIllegals: true });
    return splitHighlightedLines(res.value);
  } catch {
    return rawLines.map(escapeHtml);
  }
}

export async function highlightSnippetHtml(text, language = "text") {
  const lines = await highlightCodeToLines(text, language);
  return lines.join("\n");
}

// ---------- CSV / TSV Parser (RFC 4180) ----------

export function parseDelimitedTable(text, preferredDelimiter = ",", maxRows = 500) {
  const clean = String(text ?? "").replace(/^\uFEFF/, "");
  if (!clean.trim()) {
    return { headers: [], rows: [], totalRows: 0, colCount: 0, truncated: false, delimiter: preferredDelimiter };
  }

  let delimiter = preferredDelimiter;
  if (delimiter === ",") {
    const firstLine = clean.split(/\r?\n/, 1)[0] || "";
    const commas = (firstLine.match(/,/g) || []).length;
    const semis = (firstLine.match(/;/g) || []).length;
    if (commas === 0 && semis > 0) delimiter = ";";
  }

  const parsedRows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let totalRows = 0;
  let truncated = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") {
        totalRows++;
        if (parsedRows.length <= maxRows) {
          parsedRows.push(row);
        } else {
          truncated = true;
        }
      }
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    totalRows++;
    if (parsedRows.length <= maxRows) {
      parsedRows.push(row);
    } else {
      truncated = true;
    }
  }

  const headers = parsedRows[0] || [];
  const rows = parsedRows.slice(1);
  const colCount = Math.max(headers.length, ...rows.slice(0, 50).map((r) => r.length), 0);

  return {
    headers,
    rows,
    totalRows: Math.max(0, totalRows - 1),
    colCount,
    truncated,
    delimiter,
  };
}

// ---------- Excel (.xlsx / .xlsm) Lazy Pure-JS OOXML Parser ----------

function colLettersToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseSharedStringsXml(xml) {
  const strings = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xml)) !== null) {
    const inner = m[1];
    const parts = [];
    const tRe = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tRe.exec(inner)) !== null) parts.push(decodeXmlEntities(tm[1]));
    strings.push(parts.join(""));
  }
  return strings;
}

function parseWorksheetXml(xml, sharedStrings, maxRows = 400) {
  const allRows = [];
  let totalRows = 0;
  let truncated = false;
  let maxCols = 0;

  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(xml)) !== null) {
    totalRows++;
    if (allRows.length > maxRows) {
      truncated = true;
      continue;
    }
    const rowBody = rm[1];
    const rowCells = [];
    let autoCol = 0;
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/g;
    let cm;
    while ((cm = cellRe.exec(rowBody)) !== null) {
      const attrs = cm[1] ?? cm[3] ?? "";
      const body = cm[2] ?? "";
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/i);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1].toUpperCase()) : autoCol;
      autoCol = colIdx + 1;

      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : "";

      let val = "";
      if (cellType === "s") {
        const vm = body.match(/<v>([\s\S]*?)<\/v>/);
        const idx = vm ? Number(vm[1]) : -1;
        val = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : "";
      } else if (cellType === "inlineStr") {
        const parts = [];
        const tRe = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g;
        let tm;
        while ((tm = tRe.exec(body)) !== null) parts.push(decodeXmlEntities(tm[1]));
        val = parts.join("");
      } else if (cellType === "b") {
        const vm = body.match(/<v>([\s\S]*?)<\/v>/);
        val = vm && vm[1] === "1" ? "TRUE" : "FALSE";
      } else {
        const vm = body.match(/<v>([\s\S]*?)<\/v>/);
        val = vm ? decodeXmlEntities(vm[1]) : "";
      }

      if (colIdx < 200) {
        rowCells[colIdx] = val;
        if (colIdx + 1 > maxCols) maxCols = colIdx + 1;
      }
    }

    for (let i = 0; i < rowCells.length; i++) {
      if (rowCells[i] === undefined) rowCells[i] = "";
    }
    if (rowCells.some((c) => c !== "")) allRows.push(rowCells);
  }

  const headers = allRows[0] || [];
  const rows = allRows.slice(1).map((r) => {
    const padded = r.slice(0, maxCols);
    while (padded.length < Math.max(headers.length, maxCols)) padded.push("");
    return padded;
  });
  const paddedHeaders = headers.slice(0, maxCols);
  while (paddedHeaders.length < maxCols) paddedHeaders.push(`Col ${paddedHeaders.length + 1}`);

  return {
    headers: paddedHeaders,
    rows,
    totalRows: Math.max(0, totalRows - 1),
    colCount: maxCols,
    truncated,
  };
}

export async function parseXlsxBuffer(buffer, maxRows = 400) {
  const JSZip = await getJSZip();
  const zip = await JSZip.loadAsync(buffer);
  const workbookFile = zip.file("xl/workbook.xml");
  if (!workbookFile) throw new Error("Invalid .xlsx workbook (missing xl/workbook.xml)");

  const wbXml = await workbookFile.async("string");
  const relsFile = zip.file("xl/_rels/workbook.xml.rels");
  const relsMap = new Map();
  if (relsFile) {
    const relsXml = await relsFile.async("string");
    const relRe = /<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/g;
    let rm;
    while ((rm = relRe.exec(relsXml)) !== null) relsMap.set(rm[1], rm[2]);
  }

  let sharedStrings = [];
  const ssFile = zip.file("xl/sharedStrings.xml");
  if (ssFile) sharedStrings = parseSharedStringsXml(await ssFile.async("string"));

  const sheets = [];
  const sheetRe = /<sheet\b([^>]*)\/?>/g;
  let sm;
  let sheetOrder = 0;
  while ((sm = sheetRe.exec(wbXml)) !== null) {
    sheetOrder++;
    const attrs = sm[1];
    const nameMatch = attrs.match(/\bname="([^"]+)"/);
    const ridMatch = attrs.match(/\br:id="([^"]+)"/);
    const sheetName = nameMatch ? decodeXmlEntities(nameMatch[1]) : `Sheet${sheetOrder}`;
    let target = ridMatch ? relsMap.get(ridMatch[1]) : `worksheets/sheet${sheetOrder}.xml`;
    if (!target) target = `worksheets/sheet${sheetOrder}.xml`;
    target = target.replace(/^\/+/, "");
    if (!target.startsWith("xl/")) target = `xl/${target}`;

    const sheetZipFile = zip.file(target);
    if (!sheetZipFile) continue;
    const sheetXml = await sheetZipFile.async("string");
    sheets.push({ name: sheetName, ...parseWorksheetXml(sheetXml, sharedStrings, maxRows) });
  }

  return { sheets };
}

// ---------- Word (.docx) Lazy Parser ----------

export async function parseDocxBuffer(buffer) {
  const mammoth = await getMammoth();
  const result = await mammoth.convertToHtml({ buffer });
  return {
    html: sanitizeHtml(result.value || ""),
    warnings: (result.messages || []).map((m) => m.message).slice(0, 10),
  };
}

// ---------- PowerPoint (.pptx) Lazy Pure-JS OOXML Parser ----------

function extractPptxTextBlocks(xml) {
  const blocks = [];
  const tblRe = /<a:tbl\b[^>]*>([\s\S]*?)<\/a:tbl>/g;
  const xmlWithoutTables = xml.replace(tblRe, (full, inner) => {
    const tableRows = [];
    const trRe = /<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g;
    let trm;
    while ((trm = trRe.exec(inner)) !== null) {
      const cells = [];
      const tcRe = /<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g;
      let tcm;
      while ((tcm = tcRe.exec(trm[1])) !== null) {
        const texts = [];
        const tRe = /<a:t>([\s\S]*?)<\/a:t>/g;
        let atm;
        while ((atm = tRe.exec(tcm[1])) !== null) texts.push(decodeXmlEntities(atm[1]));
        cells.push(texts.join("").trim());
      }
      if (cells.length > 0) tableRows.push(cells);
    }
    if (tableRows.length > 0) blocks.push({ type: "table", rows: tableRows });
    return "";
  });

  const pRe = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
  let pm;
  while ((pm = pRe.exec(xmlWithoutTables)) !== null) {
    const texts = [];
    const tRe = /<a:t>([\s\S]*?)<\/a:t>/g;
    let atm;
    while ((atm = tRe.exec(pm[1])) !== null) texts.push(decodeXmlEntities(atm[1]));
    const line = texts.join("").trim();
    if (line) blocks.push({ type: "text", text: line });
  }
  return blocks;
}

export async function parsePptxBuffer(buffer) {
  const JSZip = await getJSZip();
  const zip = await JSZip.loadAsync(buffer);
  const slideEntries = [];
  zip.forEach((relPath, file) => {
    const m = relPath.match(/^ppt\/slides\/slide(\d+)\.xml$/);
    if (m && !file.dir) slideEntries.push({ index: Number(m[1]), file });
  });
  slideEntries.sort((a, b) => a.index - b.index);

  const slides = [];
  for (const entry of slideEntries.slice(0, 120)) {
    const xml = await entry.file.async("string");
    const blocks = extractPptxTextBlocks(xml);
    const titleBlock = blocks.find((b) => b.type === "text");
    const title = titleBlock ? titleBlock.text : `Slide ${entry.index}`;
    const bodyBlocks = titleBlock ? blocks.filter((b) => b !== titleBlock) : blocks;

    let notes = "";
    const noteFile = zip.file(`ppt/notesSlides/notesSlide${entry.index}.xml`);
    if (noteFile) {
      const noteXml = await noteFile.async("string");
      notes = extractPptxTextBlocks(noteXml)
        .filter((b) => b.type === "text" && b.text !== String(entry.index))
        .map((b) => b.text)
        .join("\n");
    }

    slides.push({ index: entry.index, title, blocks: bodyBlocks, notes });
  }

  return { slideCount: slideEntries.length, slides };
}

// ---------- Jupyter Notebook (.ipynb) Parser ----------

function joinSource(src) {
  if (Array.isArray(src)) return src.join("");
  return typeof src === "string" ? src : "";
}

export async function parseIpynbText(text) {
  let nb;
  try {
    nb = JSON.parse(text);
  } catch (err) {
    throw new Error(`Invalid Jupyter Notebook JSON: ${err instanceof Error ? err.message : String(err)}`);
  }

  const language =
    nb?.metadata?.language_info?.name ||
    nb?.metadata?.kernelspec?.language ||
    "python";
  const kernelName =
    nb?.metadata?.kernelspec?.display_name ||
    nb?.metadata?.kernelspec?.name ||
    language;

  const rawCells = Array.isArray(nb?.cells) ? nb.cells : [];
  const cells = [];

  for (let idx = 0; idx < Math.min(rawCells.length, 200); idx++) {
    const cell = rawCells[idx];
    const cellType = cell?.cell_type || "code";
    const source = joinSource(cell?.source);
    if (cellType !== "code") {
      cells.push({ index: idx + 1, cellType, source });
      continue;
    }

    const outputs = [];
    for (const out of Array.isArray(cell?.outputs) ? cell.outputs.slice(0, 20) : []) {
      if (out?.output_type === "stream") {
        outputs.push({
          kind: "stream",
          name: out.name || "stdout",
          text: joinSource(out.text).replace(ANSI_RE, "").slice(0, 16000),
        });
      } else if (out?.output_type === "error") {
        const tb = Array.isArray(out.traceback)
          ? out.traceback.map((l) => String(l).replace(ANSI_RE, "")).join("\n")
          : "";
        outputs.push({
          kind: "error",
          ename: out.ename || "Error",
          evalue: String(out.evalue || "").replace(ANSI_RE, ""),
          traceback: tb.slice(0, 16000),
        });
      } else if (out?.data && typeof out.data === "object") {
        const data = out.data;
        if (data["image/png"]) {
          outputs.push({ kind: "image", dataUrl: `data:image/png;base64,${joinSource(data["image/png"]).replace(/\s+/g, "")}` });
        } else if (data["image/jpeg"]) {
          outputs.push({ kind: "image", dataUrl: `data:image/jpeg;base64,${joinSource(data["image/jpeg"]).replace(/\s+/g, "")}` });
        } else if (data["image/svg+xml"]) {
          const b64 = Buffer.from(joinSource(data["image/svg+xml"]), "utf8").toString("base64");
          outputs.push({ kind: "image", dataUrl: `data:image/svg+xml;base64,${b64}` });
        } else if (data["text/html"]) {
          outputs.push({ kind: "html", html: sanitizeHtml(joinSource(data["text/html"]).slice(0, 60000)) });
        } else if (data["text/plain"]) {
          outputs.push({ kind: "text", text: joinSource(data["text/plain"]).replace(ANSI_RE, "").slice(0, 16000) });
        }
      }
    }

    cells.push({
      index: idx + 1,
      cellType: "code",
      executionCount: cell?.execution_count ?? null,
      source,
      highlightedHtml: await highlightSnippetHtml(source, language),
      outputs,
    });
  }

  return {
    language,
    kernelName,
    cellCount: rawCells.length,
    truncated: rawCells.length > 200,
    cells,
  };
}

// ---------- ZIP Archive Browser & Inner Entry Reader ----------

const ZIP_IMAGE_MIMES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
};

export async function listZipEntries(buffer, maxEntries = 1500) {
  const JSZip = await getJSZip();
  const zip = await JSZip.loadAsync(buffer);
  const entries = [];
  let totalUncompressed = 0;
  let totalCompressed = 0;
  let totalCount = 0;

  zip.forEach((relPath, file) => {
    totalCount++;
    const size = Number(file?._data?.uncompressedSize || 0);
    const compressedSize = Number(file?._data?.compressedSize || 0);
    if (!file.dir) {
      totalUncompressed += size;
      totalCompressed += compressedSize;
    }
    if (entries.length < maxEntries) {
      const cleanPath = relPath.replace(/\/+$/, "");
      const name = path.posix.basename(cleanPath) || cleanPath;
      entries.push({
        path: relPath,
        cleanPath,
        name,
        isDir: Boolean(file.dir),
        size,
        compressedSize,
        mtimeMs: file.date ? file.date.getTime() : 0,
        ext: file.dir ? "" : path.posix.extname(name).toLowerCase(),
      });
    }
  });

  entries.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.cleanPath.localeCompare(b.cleanPath, undefined, { numeric: true, sensitivity: "base" });
  });

  return {
    totalCount,
    fileCount: entries.filter((e) => !e.isDir).length,
    dirCount: entries.filter((e) => e.isDir).length,
    totalUncompressed,
    totalCompressed,
    truncated: totalCount > maxEntries,
    entries,
  };
}

export async function readZipEntry(buffer, entryPath, classifyFn, detectLangFn) {
  const JSZip = await getJSZip();
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file(entryPath);
  if (!file || file.dir) throw new Error(`Entry not found in archive: ${entryPath}`);

  const buf = await file.async("nodebuffer");
  const name = path.posix.basename(entryPath);
  const ext = path.posix.extname(name).toLowerCase();

  if (ZIP_IMAGE_MIMES[ext]) {
    if (buf.length > 5 * 1024 * 1024) {
      return { name, entryPath, ext, size: buf.length, previewKind: "binary", reason: "Archived image exceeds 5 MB limit." };
    }
    return {
      name,
      entryPath,
      ext,
      size: buf.length,
      previewKind: "image",
      dataUrl: `data:${ZIP_IMAGE_MIMES[ext]};base64,${buf.toString("base64")}`,
    };
  }

  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) {
      return { name, entryPath, ext, size: buf.length, previewKind: "binary", reason: "Binary archive entry." };
    }
  }

  const truncated = buf.length > 512 * 1024;
  const text = buf.subarray(0, 512 * 1024).toString("utf8").replace(/^\uFEFF/, "");
  if (ext === ".csv" || ext === ".tsv") {
    return {
      name,
      entryPath,
      ext,
      size: buf.length,
      previewKind: "table",
      table: parseDelimitedTable(text, ext === ".tsv" ? "\t" : ",", 300),
      content: text,
      truncated,
    };
  }
  if (ext === ".md" || ext === ".mdx" || ext === ".markdown") {
    return { name, entryPath, ext, size: buf.length, previewKind: "markdown", content: text, truncated };
  }

  const language = detectLangFn ? detectLangFn(name) : "text";
  const lines = text.split(/\r?\n/);
  const sliced = lines.slice(0, 500).join("\n");
  return {
    name,
    entryPath,
    ext,
    size: buf.length,
    category: classifyFn ? classifyFn(name) : "text",
    language,
    previewKind: "text",
    content: sliced,
    highlightedLines: await highlightCodeToLines(sliced, language),
    totalLines: lines.length,
    truncated: truncated || lines.length > 500,
  };
}
