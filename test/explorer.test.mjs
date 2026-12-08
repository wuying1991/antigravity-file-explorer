import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import JSZip from "jszip";
import {
  findFiles,
  getWorkspaceStats,
  inspectFile,
  inspectFileRich,
  inspectZipEntry,
  listDirectory,
  scoreFuzzyMatch,
  searchContent,
} from "../src/fs-engine.mjs";
import {
  BLOCKED_OPEN_EXTENSIONS,
  isPathInside,
  normalizeUserPath,
  toFileUri,
  toPosixRelative,
} from "../src/platform.mjs";
import {
  highlightCodeToLines,
  parseDelimitedTable,
  parseIpynbText,
  parsePptxBuffer,
  parseXlsxBuffer,
} from "../src/rich-parsers.mjs";
import { EXPLORER_URI, SIDECAR_PILL_LINK, createExplorerServer } from "../src/server.mjs";
import { createSidecarHttpServer } from "../src/sidecar-server.mjs";
import {
  listKnownWorkspaces,
  readPendingCommand,
  readRecentFiles,
  recordRecentFile,
  recordWorkspaces,
  removeRecentWorkspace,
  togglePinWorkspace,
} from "../src/workspace-store.mjs";

const PLUGIN_ROOT = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  "..",
);

async function createFixtureProject() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "agy-file-explorer-v2-"));
  const root = path.join(base, "demo-project");
  const sibling = path.join(base, "demo-project-other");
  fs.mkdirSync(path.join(root, "src", "utils"), { recursive: true });
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  fs.mkdirSync(path.join(root, "assets"), { recursive: true });
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  fs.mkdirSync(path.join(root, "node_modules", "pkg"), { recursive: true });
  fs.mkdirSync(sibling, { recursive: true });

  fs.writeFileSync(
    path.join(root, "src", "server.ts"),
    [
      'import { helper } from "./utils/helper";',
      "/* multi-line",
      "   comment */",
      "export function startServer(port: number) {",
      "  const greeting = 'Hello Antigravity';",
      "  return helper(port, greeting);",
      "}",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, "src", "utils", "helper.ts"),
    "export function helper(port: number, msg: string) {\n  return `${msg}:${port}`;\n}\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, "docs", "中文说明.md"),
    "# Project Guide\n\nCross-platform **macOS** & **Windows** test doc.\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, "docs", "demo.html"),
    "<!doctype html><html><body><h1>Live HTML</h1></body></html>",
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, "assets", "icon.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="16" height="16" fill="#5F6368"/></svg>',
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, "data", "metrics.csv"),
    'name,score,note\nAlice,98,"hello, world"\nBob,87,"line ""quoted"""\n',
    "utf8",
  );
  fs.writeFileSync(
    path.join(root, "data", "analysis.ipynb"),
    JSON.stringify({
      metadata: { kernelspec: { display_name: "Python 3", language: "python" } },
      cells: [
        { cell_type: "markdown", source: ["# Analysis\n", "Summary notebook"] },
        {
          cell_type: "code",
          execution_count: 1,
          source: ["x = 42\n", "print(x)\n"],
          outputs: [
            { output_type: "stream", name: "stdout", text: ["42\n"] },
            { output_type: "display_data", data: { "image/png": "iVBORw0KGgo=" } },
          ],
        },
      ],
    }),
    "utf8",
  );

  // Build synthetic .zip
  const archive = new JSZip();
  archive.file("readme.txt", "Hello from inside zip!\nLine 2");
  archive.file("nested/data.csv", "k,v\na,1\nb,2\n");
  fs.writeFileSync(path.join(root, "data", "bundle.zip"), await archive.generateAsync({ type: "nodebuffer" }));

  // Build synthetic .xlsx
  const xlsxZip = new JSZip();
  xlsxZip.file(
    "xl/workbook.xml",
    '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/></sheets></workbook>',
  );
  xlsxZip.file(
    "xl/_rels/workbook.xml.rels",
    '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  );
  xlsxZip.file(
    "xl/sharedStrings.xml",
    "<sst><si><t>Gene</t></si><si><t>Score</t></si><si><t>TP53</t></si></sst>",
  );
  xlsxZip.file(
    "xl/worksheets/sheet1.xml",
    '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>99.5</v></c></row></sheetData></worksheet>',
  );
  fs.writeFileSync(path.join(root, "data", "results.xlsx"), await xlsxZip.generateAsync({ type: "nodebuffer" }));

  // Build synthetic .pptx
  const pptxZip = new JSZip();
  pptxZip.file(
    "ppt/slides/slide1.xml",
    "<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Title Slide</a:t></a:r></a:p><a:p><a:r><a:t>Key finding A</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>",
  );
  pptxZip.file(
    "ppt/notesSlides/notesSlide1.xml",
    "<p:notes><a:p><a:r><a:t>Explain cohort size</a:t></a:r></a:p></p:notes>",
  );
  fs.writeFileSync(path.join(root, "docs", "deck.pptx"), await pptxZip.generateAsync({ type: "nodebuffer" }));

  fs.writeFileSync(path.join(root, ".env"), "SECRET_MODE=dev\n", "utf8");
  fs.writeFileSync(path.join(root, "node_modules", "pkg", "index.js"), "module.exports = 1;\n", "utf8");
  fs.writeFileSync(path.join(root, "binary.dat"), Buffer.from([0x00, 0x01, 0x02, 0x89, 0x50, 0x4e, 0x47, 0x00]));
  fs.writeFileSync(path.join(sibling, "outside.txt"), "outside secret\n", "utf8");

  return { base, root, sibling };
}

test("platform path helpers enforce workspace boundaries and URI formatting", async () => {
  const { base, root, sibling } = await createFixtureProject();
  try {
    assert.equal(isPathInside(root, root), true);
    assert.equal(isPathInside(root, path.join(root, "src", "server.ts")), true);
    assert.equal(isPathInside(root, sibling), false);
    assert.equal(isPathInside(root, path.join(sibling, "outside.txt")), false);

    assert.equal(toPosixRelative(root, path.join(root, "src", "utils", "helper.ts")), "src/utils/helper.ts");
    const uri = toFileUri(path.join(root, "docs", "中文说明.md"));
    assert.ok(uri.startsWith("file:///"));
    assert.equal(normalizeUserPath(uri), path.resolve(root, "docs", "中文说明.md"));
    assert.equal(BLOCKED_OPEN_EXTENSIONS.has(".exe"), true);
    assert.equal(BLOCKED_OPEN_EXTENSIONS.has(".command"), true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("workspace-store, recent files, and track-workspace hook work cleanly", async () => {
  const { base, root } = await createFixtureProject();
  const dataDir = path.join(base, "plugin-data");
  try {
    recordWorkspaces(dataDir, [root], "test");
    assert.equal(togglePinWorkspace(dataDir, root).pinned, true);
    assert.equal(listKnownWorkspaces(dataDir, []).workspaces.length, 1);

    // Recent files persistence
    recordRecentFile(dataDir, {
      name: "server.ts",
      relPath: "src/server.ts",
      absPath: path.join(root, "src", "server.ts"),
      rootPath: root,
      size: 120,
    });
    assert.equal(readRecentFiles(dataDir, root).length, 1);

    removeRecentWorkspace(dataDir, root);
    assert.equal(listKnownWorkspaces(dataDir, []).workspaces.length, 0);

    // Run real hook script via stdin
    const hookScript = path.join(PLUGIN_ROOT, "hooks", "track-workspace.mjs");
    const hookProc = spawnSync(process.execPath, [hookScript], {
      input: JSON.stringify({ hookEventName: "SessionStart", workspacePaths: [root], cwd: root }),
      env: { ...process.env, PLUGIN_DATA: dataDir },
      encoding: "utf8",
    });
    assert.equal(hookProc.status, 0);
    assert.equal(hookProc.stdout.trim(), "{}");
    assert.equal(path.resolve(listKnownWorkspaces(dataDir, []).detectedProject), path.resolve(root));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("rich parsers & fs-engine handle highlight.js, CSV, XLSX, PPTX, IPYNB, and ZIP", async () => {
  const { base, root } = await createFixtureProject();
  try {
    // 1. Multi-line highlight.js span balancing (lazy core + per-language loader)
    const hlLines = await highlightCodeToLines("/* line 1\n   line 2 */\nconst x = 1;", "typescript");
    assert.equal(hlLines.length, 3);
    assert.ok(hlLines[0].includes("hljs-comment") && hlLines[1].includes("hljs-comment"));
    assert.ok(hlLines[2].includes("hljs-keyword"));

    // 2. Listing, stats, fuzzy find, content search
    const listing = listDirectory(root, "", { showHidden: false, showIgnored: false });
    assert.ok(!listing.items.some((i) => i.name === ".env" || i.name === "node_modules"));
    assert.throws(() => listDirectory(root, ".."), /escapes workspace/);

    const stats = getWorkspaceStats(root);
    assert.ok(stats.totalFiles >= 8);
    assert.equal(findFiles(root, "srv", { extFilter: "ts" }).items[0].relPath, "src/server.ts");
    assert.equal(searchContent(root, "Antigravity").files[0].matches[0].line, 5);
    assert.ok(scoreFuzzyMatch("met", "data/metrics.csv", "metrics.csv").score > 0);

    // 3. CSV
    const csvDetail = await inspectFileRich(root, "data/metrics.csv", { sidecarMode: true });
    assert.equal(csvDetail.previewKind, "table");
    assert.deepEqual(csvDetail.table.headers, ["name", "score", "note"]);
    assert.equal(csvDetail.table.rows[0][2], "hello, world");
    assert.equal(csvDetail.table.rows[1][2], 'line "quoted"');
    assert.equal(parseDelimitedTable("a;b\n1;2", ",").delimiter, ";");

    // 4. XLSX
    const xlsxDetail = await inspectFileRich(root, "data/results.xlsx", { sidecarMode: true });
    assert.equal(xlsxDetail.previewKind, "spreadsheet");
    assert.equal(xlsxDetail.workbook.sheets[0].name, "Summary");
    assert.deepEqual(xlsxDetail.workbook.sheets[0].headers, ["Gene", "Score"]);
    assert.deepEqual(xlsxDetail.workbook.sheets[0].rows[0], ["TP53", "99.5"]);

    // 5. PPTX
    const pptxDetail = await inspectFileRich(root, "docs/deck.pptx", { sidecarMode: true });
    assert.equal(pptxDetail.previewKind, "pptx");
    assert.equal(pptxDetail.deck.slides[0].title, "Title Slide");
    assert.ok(pptxDetail.deck.slides[0].notes.includes("cohort size"));

    // 6. Jupyter Notebook
    const nbDetail = await inspectFileRich(root, "data/analysis.ipynb", { sidecarMode: true });
    assert.equal(nbDetail.previewKind, "ipynb");
    assert.equal(nbDetail.notebook.cellCount, 2);
    assert.ok(nbDetail.notebook.cells[1].highlightedHtml.includes("hljs-"));
    assert.equal(nbDetail.notebook.cells[1].outputs[1].kind, "image");

    // 7. ZIP browse & inner entry preview
    const zipDetail = await inspectFileRich(root, "data/bundle.zip", { sidecarMode: true });
    assert.equal(zipDetail.previewKind, "zip");
    assert.equal(zipDetail.archive.fileCount, 2);
    const innerTxt = await inspectZipEntry(root, "data/bundle.zip", "readme.txt");
    assert.equal(innerTxt.previewKind, "text");
    assert.ok(innerTxt.content.includes("inside zip"));
    const innerCsv = await inspectZipEntry(root, "data/bundle.zip", "nested/data.csv");
    assert.equal(innerCsv.previewKind, "table");

    // 8. HTML live siteUrl & basic inspectFile
    const htmlDetail = await inspectFileRich(root, "docs/demo.html", { sidecarMode: true });
    assert.equal(htmlDetail.previewKind, "html");
    assert.ok(htmlDetail.siteUrl.startsWith("/site/"));
    assert.equal(inspectFile(root, "binary.dat").previewKind, "binary");
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("Sidecar HTTP server serves UI, APIs, HTTP 206 Range streaming, and blocks traversal", async () => {
  const { base, root } = await createFixtureProject();
  const dataDir = path.join(base, "sidecar-data");
  const server = createSidecarHttpServer({ dataDir });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. HTML & healthz
    const homeRes = await fetch(`${baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const html = await homeRes.text();
    assert.ok(html.includes('<script src="/preload.js"></script>'));
    assert.ok(html.includes("onWorkspaceChange"));

    const health = await (await fetch(`${baseUrl}/healthz`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.version, "2.1.0");

    // Verify SSE /api/events responds with text/event-stream (zero-polling push!)
    const sseAc = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events`, { signal: sseAc.signal });
    assert.equal(sseRes.status, 200);
    assert.ok(sseRes.headers.get("content-type")?.includes("text/event-stream"));
    sseAc.abort();

    // 2. Bootstrap via file:// workspaceUri (simulating window.sidecar.getWorkspaceUris)
    const bootRes = await (
      await fetch(`${baseUrl}/api/bootstrap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceUri: toFileUri(root) }),
      })
    ).json();
    assert.equal(path.resolve(bootRes.rootPath), path.resolve(root));
    assert.equal(bootRes.needsWorkspaceSetup, false);

    // 3. Inspect & verify recent file tracking
    const inspRes = await (
      await fetch(`${baseUrl}/api/inspect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rootPath: root, relPath: "data/metrics.csv" }),
      })
    ).json();
    assert.equal(inspRes.file.previewKind, "table");
    assert.equal(inspRes.recentFiles.length, 1);

    // 4. HTTP 206 Range streaming on /api/raw
    const rangeRes = await fetch(
      `${baseUrl}/api/raw?root=${encodeURIComponent(root)}&path=${encodeURIComponent("assets/icon.svg")}`,
      { headers: { Range: "bytes=0-3" } },
    );
    assert.equal(rangeRes.status, 206);
    assert.equal(await rangeRes.text(), "<svg");
    assert.ok(rangeRes.headers.get("content-range")?.startsWith("bytes 0-3/"));

    // 5. Scoped /site/ HTML serving + traversal 403
    const htmlInsp = await (
      await fetch(`${baseUrl}/api/inspect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rootPath: root, relPath: "docs/demo.html" }),
      })
    ).json();
    const siteRes = await fetch(`${baseUrl}${htmlInsp.file.siteUrl}`);
    assert.equal(siteRes.status, 200);
    assert.ok((await siteRes.text()).includes("Live HTML"));

    // 6. Path traversal rejection on /api/inspect
    const badRes = await fetch(`${baseUrl}/api/inspect`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rootPath: root, relPath: "../demo-project-other/outside.txt" }),
    });
    assert.equal(badRes.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("MCP server serves explorer.html resource, global entrypoint, and rich app tools without duplicating aux_pane", async () => {
  const { base, root } = await createFixtureProject();
  const dataDir = path.join(base, "mcp-data");
  const server = createExplorerServer({ dataDir });
  const client = new Client({ name: "test-client", version: "2.0.1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  await client.connect(clientTransport);

  try {
    const { tools } = await client.listTools();
    const openTool = tools.find((t) => t.name === "open_file_explorer");
    assert.ok(openTool);
    assert.equal(openTool._meta?.ui?.resourceUri, EXPLORER_URI);
    const entrypoints = openTool._meta?.["com.google.antigravity/ui"]?.entrypoints || [];
    // Left sidebar global entrypoint present; NO duplicate aux_pane (Sidecar owns right side pane!)
    assert.ok(entrypoints.some((e) => e.type === "global"));
    assert.ok(!entrypoints.some((e) => e.type === "aux_pane"));

    // Verify MCP App UI resource is served cleanly (prevents legacy tab resource errors!)
    const { resources } = await client.listResources();
    assert.ok(resources.some((r) => r.uri === EXPLORER_URI));
    const readRes = await client.readResource({ uri: EXPLORER_URI });
    assert.equal(readRes.contents?.[0]?.mimeType, "text/html;profile=mcp-app");
    assert.ok((readRes.contents?.[0]?.text || "").includes("__MCP_EXT_APPS__"));

    const res = await client.callTool({
      name: "open_file_explorer",
      arguments: { rootPath: root, initialTab: "search", searchQuery: "Antigravity" },
    });
    assert.notEqual(res.isError, true);
    assert.ok(res.content[0].text.includes(SIDECAR_PILL_LINK));

    const cmd = readPendingCommand(dataDir);
    assert.equal(path.resolve(cmd.rootPath), path.resolve(root));
    assert.equal(cmd.initialTab, "search");
    assert.equal(cmd.searchQuery, "Antigravity");

    // Verify rich app_inspect works over MCP App transport too
    const insp = await client.callTool({
      name: "app_inspect",
      arguments: { rootPath: root, relPath: "data/results.xlsx" },
    });
    assert.notEqual(insp.isError, true);
    assert.equal(insp.structuredContent.file.previewKind, "spreadsheet");

    // Verify /files skill and sidecar.json exist
    assert.ok(fs.existsSync(path.join(PLUGIN_ROOT, "skills", "files", "SKILL.md")));
    assert.ok(fs.existsSync(path.join(PLUGIN_ROOT, "sidecars", "explorer", "sidecar.json")));
  } finally {
    await client.close();
    await server.close();
  }

  // Stdio smoke check
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(PLUGIN_ROOT, "src", "server.mjs"), "--data-dir", dataDir],
  });
  const stdioClient = new Client({ name: "stdio-smoke", version: "2.0.1" });
  try {
    await stdioClient.connect(transport);
    const { tools } = await stdioClient.listTools();
    assert.ok(tools.some((t) => t.name === "open_file_explorer"));
    assert.ok(tools.some((t) => t.name === "app_inspect"));
  } finally {
    await stdioClient.close();
    fs.rmSync(base, { recursive: true, force: true });
  }
});
