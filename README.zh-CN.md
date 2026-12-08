# Antigravity File Explorer（项目文件浏览器）

<p align="center">
  <img src="assets/logo.svg" alt="File Explorer Logo" width="76" height="76" />
</p>

<p align="center">
  <strong>专为 Google Antigravity 打造的跨平台只读可视化文件浏览器（macOS / Windows / Linux）</strong><br/>
  切项目实时跟随 · 文件名模糊与正文正则检索 · 多选复制 <code>@path</code> · 划词问 Agent · 12+ 格式富预览
</p>

<p align="center">
  <a href="README.md">English</a> · <a href="README.zh-CN.md"><strong>简体中文</strong></a>
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-2.1.0-2563eb?style=flat-square" />
  <img alt="Platform" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-0f766e?style=flat-square" />
  <img alt="Runtime" src="https://img.shields.io/badge/runtime-agy--node%20(Node%20%3E%3D20)-52606d?style=flat-square" />
  <img alt="Safety" src="https://img.shields.io/badge/mode-100%25%20只读安全-16a34a?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/license-MIT-64748b?style=flat-square" />
</p>

---

**Antigravity File Explorer** 在 **Google Antigravity** 内部直接提供轻量、低占用、严格只读的项目文件管理与预览面板——无需反复切回系统 Finder / Windows 资源管理器，也无需配置任何 `--remote-debugging-port` 等 CDP 启动参数。

插件采用 **Sidecar + MCP App 双模式混合架构**，依托 Antigravity 内置的 `agy-node` 运行时，纯 JavaScript 实现且**无任何平台原生二进制依赖**，同一份仓库可在 macOS（Apple Silicon / Intel）、Windows 与 Linux 上零配置通用。

---

## 核心特性

### 实时工作区跟随与双入口
- **切项目实时同步**：通过 Sidecar 原生 `window.sidecar.onWorkspaceChange`、`getWorkspaceUris()` 与对话元数据接口，在左侧栏切换项目时右侧文件树即时跟随切换。
- **一键项目胶囊栏 & 原生文件夹选择**：多项目开发时顶部自动出现最近项目的 1 键切换条；支持置顶工作区、粘贴路径直达（支持 `~`）以及调用系统原生文件夹选择器（macOS `osascript` / Windows `FolderBrowserDialog`）。
- **右侧栏不打断对话 + 左侧栏大屏兼容**：右侧边栏提供唯一清爽的 **`Files`** 面板（由 Sidecar 承载）；同时保留左侧导航栏 **`Files`** 全屏视图（由 MCP App 承载），双端共享同一套 UI 代码。

### 目录浏览、检索与项目概览
- **Tree（目录树）**：懒加载折叠树、面包屑导航、体积与修改时间显示、支持按 **名称 / 修改时间 / 大小 / 类型** 排序、隐藏文件（`.*`）与忽略目录（`node_modules`/`.git`）开关，以及防抖局部过滤。
- **树多选 & `Ctrl/⌘+C` 复制 `@path`**：支持 `Ctrl/⌘+Click` 多选与 `Shift+Click` 连续选择；按复制快捷键直接生成 `@src/a.ts @src/b.ts` 贴入对话，或点击 **Ask** 直接就所选文件向 Agent 提问。
- **Find（`Ctrl/⌘ + P`）**：全项目模糊查找文件名/路径（高亮匹配字符），支持常用后缀筛选及按最近修改/体积最大排序。
- **Search（`Ctrl/⌘ + Shift + F`）**：全项目关键词与正则表达式全文检索（支持大小写敏感、后缀及子目录限定），点击命中行直接跳转并高亮代码行。
- **Recent（最近查看）**：记录最近预览过的 15 个文件，跨目录反复对照一键直达。
- **Overview（项目概览）**：统计文件总数、目录数、总体积、文件类型分布柱状图（点击即筛选）、最近修改与最大文件 Top 8。

### 划词引用与 Ask Agent
- 在代码、文本或 Markdown 预览区用鼠标拖选片段，自动浮出快捷气泡：
  - **Copy Quote**：一键复制 `@相对路径` + 带语言标记的代码块。
  - **Ask Agent**：弹出微型提问框，直接将「文件引用 + 选中代码 + 你的问题」通过 `window.sidecar.agent.sendMessage` 发给当前对话。

### 12+ 种格式离线只读预览
- **代码 / 文本**：服务端 `highlight.js` 按需单语言语法高亮（35+ 编程语言，支持多行注释/字符串跨行闭合）、行号、自动换行与 400 行分段加载。
- **Markdown（`.md` / `.mdx`）**：支持渲染视图与源码高亮切换。
- **CSV / TSV 与 Excel（`.xlsx` / `.xlsm`）**：多 Sheet 标签切换、冻结表头、实时行过滤与源码切换。
- **Word（`.docx`）与 PowerPoint（`.pptx` / `.pptm`）**：净化后的纸张式文档排版（`mammoth`）与幻灯片卡片视图（含表格和演讲者备注）。
- **Jupyter Notebook（`.ipynb`）**：完整呈现 Markdown 单元、高亮代码单元、`In [N]` 计数、标准输出/报错栈、HTML 表格与内嵌图表。
- **ZIP 压缩包（`.zip`）**：免解压浏览内部目录树与压缩率，点击内部文本/代码/CSV/Markdown/图片直接预览。
- **PDF、音频与视频**：Sidecar 原生 **HTTP 206 Partial Content Range 流式传输**，大文件不卡顿、支持拖动进度条与浏览器原生 PDF 阅读。
- **HTML（`.html` / `.htm`）**：同目录相对资源隔离预览（`/site/`），支持 Desktop / Mobile（390px）视口切换与源码视图。
- **图片（PNG / JPG / SVG / WebP / GIF 等）**：透明棋盘格开关、适应窗口/100% 缩放、**90° 旋转**、像素分辨率显示及 SVG 源码切换。

### 低占用性能设计（`v2.1.0`）
- **零空闲轮询（0% 空闲 CPU）**：无后台 `setInterval` 定时请求，依托 `onWorkspaceChange` 与基于 `fs.watch` 的 `GET /api/events` SSE 推送实现毫秒级同步。
- **100% 按需懒加载**：`highlight.js/lib/core` 单语言动态注册，`jszip`、`mammoth` 仅在首次打开对应格式时加载，冷启动仅 **~42 ms**、JS 堆内存仅 **~7.1 MB**。
- **零每轮 Hook 阻塞**：仅在新建对话时运行一次 `SessionStart` Hook，对话进行中不额外拉起子进程；内置 30s 路径状态缓存与前端目录缓存，在 OneDrive / 多项目间来回切换瞬时响应。

---

## 安装方式（macOS & Windows 通用）

将仓库克隆到 Antigravity 全局插件目录并安装运行时依赖即可（仓库内已包含预构建的 `dist/sidecar.html` 与 `dist/explorer.html`）：

### macOS / Linux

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

> 说明：插件配置统一使用 Antigravity 内置的 `agy-node`，即使 macOS / Windows 图形界面未将 `node` 写入系统 `PATH` 也能稳定运行。

---

## 使用与快捷键

- **斜杠命令 `/files`**：
  - `/files`：同步当前项目并弹出可一键展开/收起右侧栏的 `[Files]` 胶囊
  - `/files <query>`：直接进入 **Find** 按文件名模糊检索
  - `/files search <text>`：直接进入 **Search** 进行全项目正文搜索
  - `/files recent`：查看最近预览过的文件
  - `/files overview`：查看项目文件统计与最大/最近文件
  - `/files <相对路径>`：直接定位并预览指定文件
- **快捷键**：`Ctrl/⌘ + P`（找文件）、`Ctrl/⌘ + Shift + F`（搜内容）、`Ctrl/⌘ + Click` / `Shift + Click`（目录树多选）、`Ctrl/⌘ + C`（复制所选文件的 `@path`）、`Esc`（关闭弹窗或预览）。

---

## 安全与只读保障

- **100% 严格只读**：不提供任何新建、改写、重命名或删除项目文件的接口，杜绝误删风险。
- **工作区边界校验**：所有路径均经 `realpath` 与工作区根目录边界校验，拦截目录穿越。
- **默认打开安全拦截**：调用系统默认程序打开时自动拦截可执行文件与脚本（`.exe`、`.bat`、`.ps1`、`.cmd`、`.app`、`.command`、`.sh`、`.dmg` 等）。

---

## 本地开发与测试

```bash
npm run build   # 从 src/ 重新构建 dist/sidecar.html 与 dist/explorer.html
npm test        # 运行单元、多格式解析、Sidecar HTTP/SSE/Range 206 及 MCP Stdio 测试
```

## License

[MIT](LICENSE) © 2026 [wuying1991](https://github.com/wuying1991)
