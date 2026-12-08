import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const PLATFORM = process.platform; // "darwin" | "win32" | "linux"

export const BLOCKED_OPEN_EXTENSIONS = new Set([
  // macOS executables & installers
  ".app",
  ".command",
  ".pkg",
  ".mpkg",
  ".dmg",
  ".scpt",
  ".applescript",
  ".workflow",
  ".action",
  ".tool",
  ".kext",
  ".prefpane",
  // Shell scripts
  ".sh",
  ".zsh",
  ".bash",
  ".csh",
  ".ksh",
  // Windows executables, scripts & shortcuts
  ".exe",
  ".msi",
  ".msp",
  ".bat",
  ".cmd",
  ".com",
  ".scr",
  ".pif",
  ".ps1",
  ".psm1",
  ".vbs",
  ".vbe",
  ".js",
  ".jse",
  ".wsf",
  ".wsh",
  ".hta",
  ".reg",
  ".lnk",
  ".msc",
  ".cpl",
  ".jar",
]);

export function getPlatformInfo() {
  if (PLATFORM === "darwin") {
    return {
      platform: "darwin",
      osLabel: "macOS",
      fileManagerLabel: "Finder",
      revealLabel: "在 Finder 中显示",
      revealDone: "已在 Finder 中高亮显示",
      pathSep: "/",
      modKey: "⌘",
    };
  }
  if (PLATFORM === "win32") {
    return {
      platform: "win32",
      osLabel: "Windows",
      fileManagerLabel: "资源管理器",
      revealLabel: "在资源管理器中定位",
      revealDone: "已在文件资源管理器中定位",
      pathSep: "\\",
      modKey: "Ctrl",
    };
  }
  return {
    platform: PLATFORM,
    osLabel: "Linux",
    fileManagerLabel: "文件管理器",
    revealLabel: "在文件管理器中打开",
    revealDone: "已在文件管理器中打开目录",
    pathSep: "/",
    modKey: "Ctrl",
  };
}

export function normalizeUserPath(rawPath) {
  if (!rawPath || typeof rawPath !== "string") return "";
  let text = rawPath.trim();
  if (!text) return "";

  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  if (!text) return "";

  if (text.startsWith("file://")) {
    try {
      text = fileURLToPath(text);
    } catch {
      return "";
    }
  }

  if (text === "~") {
    text = os.homedir();
  } else if (text.startsWith("~/") || text.startsWith("~\\")) {
    text = path.join(os.homedir(), text.slice(2));
  }

  if (PLATFORM === "win32") {
    // Support "/C:/foo" or "/c/foo" pasted from POSIX shells on Windows
    const driveSlash = text.match(/^\/([a-zA-Z]):([\\/].*)?$/);
    if (driveSlash) {
      text = `${driveSlash[1]}:${driveSlash[2] || "\\"}`;
    } else {
      const msysDrive = text.match(/^\/([a-zA-Z])\/(.*)$/);
      if (msysDrive) {
        text = `${msysDrive[1]}:\\${msysDrive[2]}`;
      }
    }
  }

  return path.resolve(text);
}

export function toFileUri(absPath) {
  try {
    return pathToFileURL(path.resolve(absPath)).href;
  } catch {
    return "";
  }
}

export function toPosixRelative(rootPath, absPath) {
  const rel = path.relative(path.resolve(rootPath), path.resolve(absPath));
  if (!rel || rel === ".") return "";
  return rel.split(path.sep).join("/");
}

function safeRealpath(targetPath) {
  const resolved = path.resolve(targetPath);
  try {
    return fs.realpathSync.native ? fs.realpathSync.native(resolved) : fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

export function isPathInside(rootPath, targetPath) {
  if (!rootPath || !targetPath) return false;
  const rootReal = safeRealpath(rootPath);
  const targetReal = safeRealpath(targetPath);
  const normRoot = PLATFORM === "win32" ? rootReal.toLowerCase() : rootReal;
  const normTarget = PLATFORM === "win32" ? targetReal.toLowerCase() : targetReal;
  if (normTarget === normRoot) return true;
  const prefix = normRoot.endsWith(path.sep) ? normRoot : `${normRoot}${path.sep}`;
  return normTarget.startsWith(prefix);
}

function spawnDetached(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.once("error", reject);
    child.unref();
    setTimeout(resolve, 60);
  });
}

export async function revealInFileManager(absPath) {
  const resolved = path.resolve(absPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`路径不存在：${resolved}`);
  }
  const isDir = fs.statSync(resolved).isDirectory();

  if (PLATFORM === "darwin") {
    const args = isDir ? [resolved] : ["-R", resolved];
    await execFileAsync("/usr/bin/open", args, { timeout: 10000 });
    return;
  }

  if (PLATFORM === "win32") {
    const psCmd = isDir
      ? 'Start-Process -FilePath explorer.exe -ArgumentList (\'"\' + $env:AGY_TARGET_PATH + \'"\')'
      : 'Start-Process -FilePath explorer.exe -ArgumentList (\'/select,"\' + $env:AGY_TARGET_PATH + \'"\')';
    await execFileAsync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psCmd],
      {
        env: { ...process.env, AGY_TARGET_PATH: resolved },
        timeout: 10000,
      },
    );
    return;
  }

  const targetDir = isDir ? resolved : path.dirname(resolved);
  await spawnDetached("xdg-open", [targetDir]);
}

export async function openInDefaultApp(absPath) {
  const resolved = path.resolve(absPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`路径不存在：${resolved}`);
  }
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) {
    const ext = path.extname(resolved).toLowerCase();
    if (BLOCKED_OPEN_EXTENSIONS.has(ext)) {
      throw new Error(`出于安全限制，不允许直接执行 ${ext} 文件，请使用“定位到文件夹”查看。`);
    }
  }

  if (PLATFORM === "darwin") {
    await execFileAsync("/usr/bin/open", [resolved], { timeout: 10000 });
    return;
  }

  if (PLATFORM === "win32") {
    await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        "Start-Process -FilePath $env:AGY_TARGET_PATH",
      ],
      {
        env: { ...process.env, AGY_TARGET_PATH: resolved },
        timeout: 10000,
      },
    );
    return;
  }

  await spawnDetached("xdg-open", [resolved]);
}

function writeStdinToCommand(command, args, text, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["pipe", "ignore", "pipe"],
      windowsHide: true,
      env: { ...process.env, ...extraEnv },
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `${command} exited with code ${code}`));
    });
    child.stdin.end(text, "utf8");
  });
}

export async function copyTextToClipboard(text) {
  const content = String(text ?? "");
  if (PLATFORM === "darwin") {
    await writeStdinToCommand("/usr/bin/pbcopy", [], content, { LC_ALL: "en_US.UTF-8" });
    return;
  }
  if (PLATFORM === "win32") {
    await writeStdinToCommand(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        "[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); Set-Clipboard -Value ([Console]::In.ReadToEnd())",
      ],
      content,
    );
    return;
  }
  // Linux: try wl-copy, xclip, xsel
  for (const [cmd, args] of [
    ["wl-copy", []],
    ["xclip", ["-selection", "clipboard"]],
    ["xsel", ["--clipboard", "--input"]],
  ]) {
    try {
      await writeStdinToCommand(cmd, args, content);
      return;
    } catch {
      // try next
    }
  }
  throw new Error("未检测到可用的系统剪贴板工具（wl-copy / xclip / xsel）");
}

export async function pickFolderDialog(initialDir = "") {
  if (PLATFORM === "darwin") {
    const script =
      'try\n' +
      '  set chosenFolder to choose folder with prompt "选择要浏览的项目文件夹"\n' +
      '  return POSIX path of chosenFolder\n' +
      'on error number -128\n' +
      '  return ""\n' +
      'end try';
    const { stdout } = await execFileAsync("/usr/bin/osascript", ["-e", script], {
      timeout: 120000,
    });
    const picked = stdout.trim();
    return picked ? normalizeUserPath(picked) : "";
  }

  if (PLATFORM === "win32") {
    const psScript = `
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = "选择要浏览的项目文件夹"
$dialog.ShowNewFolderButton = $false
if ($env:AGY_INIT_DIR -and (Test-Path -LiteralPath $env:AGY_INIT_DIR)) {
  $dialog.SelectedPath = $env:AGY_INIT_DIR
}
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$result = $dialog.ShowDialog($owner)
$owner.Dispose()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dialog.SelectedPath
}
`;
    const { stdout } = await execFileAsync(
      "powershell.exe",
      ["-Sta", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psScript],
      {
        env: { ...process.env, AGY_INIT_DIR: initialDir || "" },
        timeout: 120000,
      },
    );
    const picked = stdout.trim();
    return picked ? normalizeUserPath(picked) : "";
  }

  // Linux best-effort via zenity
  try {
    const { stdout } = await execFileAsync(
      "zenity",
      ["--file-selection", "--directory", "--title=选择项目文件夹"],
      { timeout: 120000 },
    );
    const picked = stdout.trim();
    return picked ? normalizeUserPath(picked) : "";
  } catch {
    return "";
  }
}
