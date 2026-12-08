import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const extAppsBundlePath = path.join(
  __dirname,
  "node_modules",
  "@modelcontextprotocol",
  "ext-apps",
  "dist",
  "src",
  "app-with-deps.js",
);

function buildSdkInlineBlock() {
  if (!fs.existsSync(extAppsBundlePath)) {
    throw new Error(`Missing MCP Ext Apps bundle at ${extAppsBundlePath}. Run "npm install" first.`);
  }
  const raw = fs.readFileSync(extAppsBundlePath, "utf8");
  const exportIdx = raw.lastIndexOf("export{");
  if (exportIdx === -1) {
    throw new Error("Could not locate final export{...} block in app-with-deps.js");
  }
  const body = raw.slice(0, exportIdx);
  const exportTail = raw.slice(exportIdx).trim();
  const match = exportTail.match(/^export\{([\s\S]*?)\};?$/);
  if (!match) {
    throw new Error("Unexpected export syntax at tail of app-with-deps.js");
  }
  const entries = match[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((pair) => {
      const m = pair.match(/^([^\s]+)\s+as\s+([^\s]+)$/);
      return m ? `${m[2]}:${m[1]}` : `${pair}:${pair}`;
    });
  return `${body}\nconst __MCP_EXT_APPS__={${entries.join(",")}};\n`.replace(/<\/script/gi, "<\\/script");
}

function buildSidecarHtml({ title, cssCode, appCode }) {
  const safeAppCode = appCode.replace(/<\/script/gi, "<\\/script");
  const safeCss = cssCode.replace(/<\/style/gi, "<\\/style");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <script src="/preload.js"></script>
  <style>
${safeCss}
  </style>
</head>
<body>
  <div id="root"></div>
  <script type="module">
${safeAppCode}
  </script>
</body>
</html>
`;
}

function buildMcpAppHtml({ title, sdkCode, cssCode, appCode }) {
  const safeAppCode = appCode.replace(/<\/script/gi, "<\\/script");
  const safeCss = cssCode.replace(/<\/style/gi, "<\\/style");
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>
${safeCss}
  </style>
</head>
<body>
  <div id="root"></div>
  <script type="module">
${sdkCode}
${safeAppCode}
  </script>
</body>
</html>
`;
}

const cssCode = fs.readFileSync(path.join(__dirname, "src", "styles.css"), "utf8");
const uiCode = fs.readFileSync(path.join(__dirname, "src", "sidecar-ui.js"), "utf8");
const sdkCode = buildSdkInlineBlock();

fs.mkdirSync(path.join(__dirname, "dist"), { recursive: true });

const sidecarHtml = buildSidecarHtml({ title: "File Explorer", cssCode, appCode: uiCode });
const mcpAppHtml = buildMcpAppHtml({ title: "File Explorer", sdkCode, cssCode, appCode: uiCode });

fs.writeFileSync(path.join(__dirname, "dist", "sidecar.html"), sidecarHtml, "utf8");
fs.writeFileSync(path.join(__dirname, "dist", "explorer.html"), mcpAppHtml, "utf8");

console.log(
  `Built dist/sidecar.html (${(sidecarHtml.length / 1024).toFixed(1)} KB) and dist/explorer.html (${(mcpAppHtml.length / 1024).toFixed(1)} KB)`,
);
