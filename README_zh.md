<div align="center">

# LaTeX Preview MCP

**面向 MCP 编程客户端的本地 LaTeX 编译、离线 PDF.js 实时预览与按需页面图像核验服务，保持 Git 工作区整洁。**

<p>
  <a href="https://www.npmjs.com/package/@tianeo/latex-preview-mcp"><img src="https://img.shields.io/npm/v/%40tianeo%2Flatex-preview-mcp?logo=npm&color=CB3837" alt="npm version" /></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933?logo=nodedotjs&logoColor=white" alt="Node.js >= 22.13" />
  <img src="https://img.shields.io/badge/MCP-stdio-4A90E2" alt="MCP stdio" />
  <img src="https://img.shields.io/badge/Viewer-PDF.js%20%2B%20SSE-E34F26" alt="Viewer PDF.js + SSE" />
  <a href="https://github.com/ttianeo/latex_preview_mcp/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.1-blue" alt="License MITNC-1.1" /></a>
</p>

<p>
  <a href="https://github.com/ttianeo/latex_preview_mcp/blob/main/README.md">English</a> | <strong>简体中文</strong>
</p>

<p>
  <a href="#主要特性">主要特性</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#客户端配置">客户端配置</a> ·
  <a href="#使用示例">使用示例</a> ·
  <a href="#mcp-接口参考">工具列表</a> ·
  <a href="#配置项">配置项</a> ·
  <a href="#常见问题">常见问题</a> ·
  <a href="#安全">安全</a>
</p>

<p>
  <img src="https://raw.githubusercontent.com/ttianeo/latex_preview_mcp/main/docs/images/showcase.png" alt="LaTeX Preview MCP 效果展示：左侧为 AI 编程客户端调用 MCP 工具，右侧为本地回环 PDF.js 实时预览" width="100%" />
</p>

</div>

---

## 简介

`latex_preview_mcp` 是基于标准 `stdio` 的 Model Context Protocol（MCP）服务，适用于本地 LaTeX 项目。服务在隔离缓存目录内通过 `latexmk` 执行编译，使用 `chokidar` 监听源码修改，在 `127.0.0.1` 提供带 Server-Sent Events（SSE）实时刷新的离线 PDF.js 预览器，并支持在需要核验版面时通过 `pdftoppm` 将指定页渲染为无损 PNG 返回给多模态模型。

```mermaid
flowchart LR
    AI["AI 编程客户端<br/>（编辑 .tex / .bib）"] -->|"MCP stdio<br/>latex_preview / latex_render_page_image"| Server["latex_preview_mcp"]
    Server -->|"latexmk + chokidar"| Cache["隔离缓存目录<br/>work/ · artifacts/ · renders/"]
    Cache -->|"SSE + Range PDF"| Viewer["127.0.0.1 离线 PDF.js<br/>（浏览器 / IDE Simple Browser）"]
    Cache -->|"pdftoppm PNG"| AI
```

## 主要特性

- **多文件主文档识别**：传入 `sections/method.tex` 等子文件时，按 `% !TEX root`、`\documentclass[...]{subfiles}` 或向上最多 2 层父目录查找（遇 `.git` 停止）自动定位主文档。
- **编译引擎选择**：按显式参数、`% !TEX [TS-]program` 注释与源码特征（`ctex`、`xeCJK`、`fontspec`、CJK 字符、`luacode`、`\directlua`）选用 `xelatex`、`lualatex` 或 `pdflatex`。
- **保持 Git 工作区整洁**：编译中间文件 `work/`、不可变产物 `artifacts/build-<buildId>.pdf`（保留最近 3 份）与页面渲染缓存 `renders/` 均存放于 `${dataDir}/builds/<projectId>/`。`epstopdf-base` 输出同步重定向至 `work/`，源码目录不产生 `.pdf`、`.aux`、`.log` 或 `*-eps-converted-to.pdf`。
- **离线 PDF.js 实时预览**：本地打包 `pdfjs-dist`、Web Worker、离线中文 `cmaps/`、`standard_fonts/`、`wasm/` 与 `iccs/`。重编完成后通过 SSE 原地刷新并保持 `(page, offsetRatio, scale)` 状态，编译失败时保留上一版可用 PDF 并在可折叠抽屉中显示结构化诊断。
- **监听防抖与 4 路编译合并**：基于 `chokidar` v6（默认防抖 `400ms`、最大等待 `2000ms`）与 `snapshotHash` 校验，合并防抖定时器、缓存命中、在途一致编译与过期补编。
- **按需 PNG 页面图像核验**：提供 `latex_render_page_image`，调用 `pdftoppm` 返回无损 PNG `ImageContent`，供多模态模型检查公式、表格、插图与排版溢出。
- **一键环境与宏包体检**：提供 `latex_check_environment` 工具与 `--check-env` CLI 参数，一键检查 `latexmk`、`xelatex`/`pdflatex`/`lualatex`、`pdftoppm`、`pdfinfo`、`kpsewhich` 及常见或项目引用的 LaTeX 宏包，并输出针对 Windows / macOS / Linux 的修复命令。

## 环境要求

- **Node.js** >= 22.13（自带 `npx`）
- **TeX Live**（或同类 TeX 发行版），`PATH` 中需包含 `latexmk` 及所需引擎（`pdflatex`、`xelatex` 或 `lualatex`）
- **Poppler 工具集**（需位于 `PATH` 中）：
  - `pdftoppm`（`latex_render_page_image` 必需）
  - `pdfinfo`（可选，用于读取 `pageCount`，缺失时降级返回 `null`）

## 快速开始

使用 `npx` 直接运行服务：

```bash
npx -y @tianeo/latex-preview-mcp
```

在 MCP 客户端中加入通用 `mcpServers` 配置：

```json
{
  "mcpServers": {
    "latex-preview": {
      "command": "npx",
      "args": ["-y", "@tianeo/latex-preview-mcp"]
    }
  }
}
```

## 客户端配置

本服务遵循标准 `stdio` MCP 协议，支持各类兼容 MCP 的客户端。

<details>
<summary><strong>Cursor</strong></summary>

添加到 `.cursor/mcp.json` 或 `~/.cursor/mcp.json`：

```json
{
  "mcpServers": {
    "latex-preview": {
      "command": "npx",
      "args": ["-y", "@tianeo/latex-preview-mcp"]
    }
  }
}
```

</details>

<details>
<summary><strong>VS Code / GitHub Copilot</strong></summary>

添加到 `.vscode/mcp.json`：

```json
{
  "servers": {
    "latex-preview": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@tianeo/latex-preview-mcp"]
    }
  }
}
```

</details>

<details>
<summary><strong>Windsurf</strong></summary>

添加到 Windsurf MCP 配置文件（`mcp_config.json`）：

```json
{
  "mcpServers": {
    "latex-preview": {
      "command": "npx",
      "args": ["-y", "@tianeo/latex-preview-mcp"]
    }
  }
}
```

</details>

<details>
<summary><strong>Codex CLI</strong></summary>

添加到 `~/.codex/config.toml`：

```toml
[mcp_servers.latex-preview]
command = "npx"
args = ["-y", "@tianeo/latex-preview-mcp"]
```

</details>

<details>
<summary><strong>OpenCode</strong></summary>

添加到 `opencode.json`：

```json
{
  "mcp": {
    "latex-preview": {
      "type": "local",
      "command": ["npx", "-y", "@tianeo/latex-preview-mcp"]
    }
  }
}
```

</details>

### 客户端规则模板

仓库的 `templates/` 目录提供各客户端的配置与模型规则模板，便于模型在修改 `.tex` 文件后自动调用 `latex_preview` 而非命令行 TeX 工具。

| 文件 | 用途 |
| :--- | :--- |
| [templates/AGENTS.md](https://github.com/ttianeo/latex_preview_mcp/blob/main/templates/AGENTS.md) | 通用 LaTeX 编辑与预览规则 |
| [templates/latex-preview.mdc](https://github.com/ttianeo/latex_preview_mcp/blob/main/templates/latex-preview.mdc) | Cursor `.cursor/rules/` 规则模板（匹配 `*.tex`、`*.bib`、`*.cls`、`*.sty`） |
| [templates/copilot-instructions.md](https://github.com/ttianeo/latex_preview_mcp/blob/main/templates/copilot-instructions.md) | VS Code Copilot 规则模板（`.github/copilot-instructions.md`） |
| [templates/mcp-configs.json](https://github.com/ttianeo/latex_preview_mcp/blob/main/templates/mcp-configs.json) | 各客户端 JSON/TOML 接入配置参考 |

## 使用示例

接入完成后，可以直接向 AI 客户端发出指令。

- **编辑并预览本地论文**：*"更新 `sections/experiments.tex` 中的实验设置表格，用 `latex_preview` 编译并返回预览地址。"*
- **根据诊断修复编译报错**：*"新增参考文献后编译报错了，请查看诊断信息、修复 LaTeX 错误并重新编译确认通过。"*
- **视觉检查复杂公式与表格排版**：*"调用 `latex_render_page_image` 渲染第 3 页和第 4 页，检查 Table 2 与多行公式是否超出栏宽。"*
- **在 IDE 内嵌预览**：将返回的 `http://127.0.0.1:<port>/p/<projectId>` 粘贴到 VS Code Simple Browser 或浏览器中打开。后续保存修改会自动重编并原地刷新，保持当前阅读位置。

## MCP 接口参考

### 工具列表

| 工具名 | 功能说明 |
| :--- | :--- |
| `latex_preview` | 编译 LaTeX 项目（或复用缓存与在途编译），开启监听，返回 `previewUrl`、`structuredContent` 与 UTF-8 诊断。 |
| `latex_render_page_image` | 通过 `pdftoppm` 渲染 1 至 4 页为无损 PNG `ImageContent`，供视觉核验版面。 |
| `latex_get_diagnostics` | 不触发编译，读取最新结构化错误、警告、提示及可选日志尾部。 |
| `latex_watch_control` | 列出活跃项目，或执行监听的启动、暂停、停止与防抖节流参数调整。 |
| `latex_clean` | 清理隔离目录 `work/` 中的辅助文件，递增 `cleanGeneration`，并可选择立即重编。 |
| `latex_check_environment` | 一键检查 `latexmk`、`xelatex`/`pdflatex`/`lualatex`、`pdftoppm`、`pdfinfo`、`kpsewhich` 及常见/项目宏包，输出 Windows / macOS / Linux 修复指引。 |

<details>
<summary><strong>工具参数与默认值详情</strong></summary>

#### `latex_preview`

| 参数 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `filePath` | `string` | 当前活跃项目 / 自动发现 | 主文档或子 `.tex` 路径（自动解析 `% !TEX root`、`subfiles` 或上级 `main.tex`）。 |
| `projectId` | `string` | - | 此前 `latex_preview` 返回的已注册 `projectId`。 |
| `engine` | `'auto' \| 'xelatex' \| 'pdflatex' \| 'lualatex'` | `'auto'` | 编译引擎覆盖；`'auto'` 根据魔法注释与源码包自动识别。 |
| `watch` | `boolean` | `true` | 开启防抖节流文件监听，在修改源码后自动重编。 |
| `forceRecompile` | `boolean` | `false` | 跳过 `snapshotHash` 缓存命中检查，强制重新编译。 |
| `openBrowser` | `'never' \| 'auto' \| 'always'` | 服务端 `--open-browser`（`'never'`） | 覆盖本次调用的浏览器打开策略。 |
| `jumpToPage` | `integer >= 1` | - | 通过 SSE 让已连接预览页跳转到指定 1-indexed 页码。 |

#### `latex_render_page_image`

| 参数 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `projectId` | `string` | 当前活跃项目 | 目标已注册 `projectId`。 |
| `filePath` | `string` | - | 未传 `projectId` 时指定的 `.tex` 文件路径。 |
| `pages` | `integer[]`（1..4 项，>= 1） | `[1]` | 待渲染的 1-indexed 页码数组（自动去重排序）。 |
| `dpi` | `integer`（72..300） | `150` | 渲染分辨率 DPI。 |
| `scaleTo` | `integer`（400..2400） | - | 可选长边最大像素尺寸。 |
| `compileIfMissing` | `boolean` | `false` | 缺少 PDF 产物时是否自动编译。 |

单页体积超过 `2 MiB` 时自动以 `min(dpi, 120)` 与 `-scale-to 1600` 降采样重渲一次。仍大于 `3 MiB` 或单次总负载超过 `6 MiB` 时跳过超限页并给出提示。

#### `latex_get_diagnostics`

| 参数 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `projectId` | `string` | 当前活跃项目 | 目标已注册 `projectId`。 |
| `filePath` | `string` | - | 未传 `projectId` 时指定的 `.tex` 文件路径。 |
| `includeWarnings` | `boolean` | `true` | 是否在错误之外包含 LaTeX 与宏包警告。 |
| `includeRawLogLines` | `integer`（0..200） | `0` | 附加原始 UTF-8 编译日志末尾最多 N 行。 |

#### `latex_watch_control`

| 参数 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `action` | `'status' \| 'start' \| 'pause' \| 'stop' \| 'list'` | 必填 | 监听控制操作。 |
| `projectId` | `string` | 当前活跃项目 | 目标已注册 `projectId`。 |
| `filePath` | `string` | - | 未传 `projectId` 时指定的 `.tex` 文件路径。 |
| `debounceMs` | `integer`（50..10000） | 服务端默认值（`400`） | 静默防抖窗口（毫秒）。 |
| `maxWaitMs` | `integer`（100..30000） | 服务端默认值（`2000`） | 连续编辑时的最大等待节流上限（毫秒）。 |

#### `latex_clean`

| 参数 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `projectId` | `string` | 当前活跃项目 | 目标已注册 `projectId`。 |
| `filePath` | `string` | - | 未传 `projectId` 时指定的 `.tex` 文件路径。 |
| `recompile` | `boolean` | `false` | 清理完成后是否立即执行一次全新编译。 |

#### `latex_check_environment`

| 参数 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `filePath` | `string` | - | 可选 `.tex` 文件路径，额外扫描并检查该项目引用的外部宏包与文档类。 |
| `projectId` | `string` | - | 可选已注册 `projectId`，额外检查该项目主文档依赖的宏包。 |
| `packages` | `string[]`（最多 50 项） | - | 额外通过 `kpsewhich` 检查的宏包或文档类名（如 `["siunitx", "IEEEtran.cls"]`）。 |
| `includeCommonPackages` | `boolean` | `true` | 是否包含内置常见 LaTeX 宏包检查清单。 |
| `platform` | `'auto' \| 'windows' \| 'macos' \| 'linux' \| 'all'` | `'auto'` | 文本修复指引的目标平台（`structuredContent` 始终包含 Windows / macOS / Linux 三平台）。 |

</details>

### 资源（Resources）

| 资源 URI | MIME 类型 | 说明 |
| :--- | :--- | :--- |
| `latex://projects` | `application/json` | 已注册项目清单、构建状态、预览地址与已连接预览端数量。 |
| `latex://projects/{projectId}/log` | `text/plain` | 指定项目的最新 UTF-8 编译日志。 |

### 提示词（Prompts）

| 提示词名称 | 参数 | 说明 |
| :--- | :--- | :--- |
| `latex-edit-and-preview` | `filePath?` | 标准的 LaTeX 修改、调用 `latex_preview` 编译、修复报错与按需图像核验流程。 |
| `latex-fix-build-errors` | `projectId?`, `filePath?` | 读取诊断与日志、按需清理损坏辅助文件并验证重新编译通过的排错流程。 |

## 配置项

CLI 参数优先级高于环境变量，同时支持 `--flag value` 与 `--flag=value` 写法。

| CLI 参数 | 环境变量 | 默认值 | 取值范围 | 说明 |
| :--- | :--- | :--- | :--- | :--- |
| `--port <number>` | `LATEX_PREVIEW_PORT` | `0` | `0..65535` | 本地回环 `127.0.0.1` 监听端口。`0` 表示分配临时端口；端口冲突时默认回退到 `0`。 |
| `--strict-port` | `LATEX_PREVIEW_STRICT_PORT` | `false` | 布尔值 | `--port` 被占用时直接报错退出，不回退到端口 `0`。 |
| `--data-dir <path>` | `LATEX_PREVIEW_DATA_DIR` | 系统缓存目录 | 路径 | 隔离构建缓存 `${dataDir}/builds/<projectId>/` 与调试日志的根目录。 |
| `--open-browser=<mode>` | `LATEX_PREVIEW_OPEN_BROWSER` | `never` | `never \| auto \| always` | 浏览器打开策略。`auto` 仅在 `activeViewerCount === 0` 且超出 10s 冷却时间时打开。 |
| `--shell-escape-mode=<mode>` | `LATEX_PREVIEW_SHELL_ESCAPE_MODE` | `restricted` | `restricted \| none \| full` | 分别对应 `-shell-restricted`、`-no-shell-escape` 与 `-shell-escape`。 |
| `--allow-latexmkrc` | `LATEX_PREVIEW_ALLOW_LATEXMKRC` | `false` | 布尔值 | 允许执行项目内的 `latexmkrc` / `.latexmkrc`，默认传入 `-norc` 禁用。 |
| `--debounce-ms <ms>` | `LATEX_PREVIEW_DEBOUNCE_MS` | `400` | `50..10000` | 监听触发重编前的防抖窗口（毫秒）。 |
| `--max-wait-ms <ms>` | `LATEX_PREVIEW_MAX_WAIT_MS` | `2000` | `100..30000` | 连续编辑期间强制触发重编的最大等待时间（毫秒）。 |
| `--compile-timeout-ms <ms>` | `LATEX_PREVIEW_COMPILE_TIMEOUT_MS` | `60000` | `5000..300000` | 单次编译超时上限（毫秒）。 |
| `--debug` | `LATEX_PREVIEW_DEBUG` | `false` | 布尔值 | 输出详细日志至 `stderr` 与 `${dataDir}/logs/server.log`。 |
| `--check-env` | - | - | 动作参数 | 一键检查本地 TeX / Poppler 工具链与常见宏包并输出系统修复命令后退出。 |

在 `mcpServers` 中传递 CLI 参数示例：

```json
{
  "mcpServers": {
    "latex-preview": {
      "command": "npx",
      "args": [
        "-y",
        "@tianeo/latex-preview-mcp",
        "--port=3123",
        "--open-browser=auto"
      ]
    }
  }
}
```

## 常见问题

<details>
<summary><strong>编译后的 PDF 存放在哪里？为什么项目目录里看不到产物？</strong></summary>

所有编译中间文件与 PDF 均保存在隔离目录 `${dataDir}/builds/<projectId>/{work,artifacts,renders}/`，以保证 Git 仓库 `git status` 干净。如需导出 PDF，可在预览页工具栏点击 **Recompile** 右侧下拉菜单中的 **Download PDF**，或直接访问 `latex_preview` 返回的 `pdfUrl`。

</details>

<details>
<summary><strong>项目包含 <code>.eps</code> 插图、<code>minted</code> 代码块或自定义 <code>.latexmkrc</code> 怎么办？</strong></summary>

默认 `--shell-escape-mode=restricted` 会向 `latexmk` 传递 `-shell-restricted` 与 `-norc`。在 TeX Live 环境下，受限白名单允许运行 `repstopdf`、`latexminted`、`bibtex` 与 `makeindex`，无需完全开启 shell escape 即可编译 `.eps` 与 `minted` v3，且 `epstopdf-base` 输出已重定向至 `work/`。若可信项目需要加载自带 `.latexmkrc`，可显式传入 `--allow-latexmkrc`；若宏包需要不受限的外部命令，可传入 `--shell-escape-mode=full`。

</details>

<details>
<summary><strong>调用 <code>latex_render_page_image</code> 提示缺少 <code>pdftoppm</code>？</strong></summary>

请安装 Poppler 或确认 TeX Live 自带的 Poppler 可执行文件已加入 `PATH`。缺少 `pdftoppm` 不影响编译与 PDF.js 预览功能；`pdfinfo` 同样为可选项，缺失时仅返回 `pageCount: null`。

</details>

<details>
<summary><strong>如何在 VS Code 或 Cursor 中内嵌打开实时预览？</strong></summary>

默认 `--open-browser=never` 仅返回 `http://127.0.0.1:<port>/p/<projectId>` 而不弹出外部浏览器。按下 `Ctrl+Shift+P` 执行 `Simple Browser: Show` 并粘贴该地址即可内嵌查看。本地服务省略了禁止内嵌的响应头（`X-Frame-Options: DENY` 与 `frame-ancestors 'none'`），支持 IDE Webview 直接嵌入。

</details>

## 安全

- **受限编译执行**：默认向 `latexmk` 传递 `-shell-restricted` 与 `-norc`，并在子进程环境设置 `shell_escape=p`、`openout_any=p` 与 `TEXMFOUTPUT=<workDir>`。TeX Live 内置安全命令（`repstopdf`、`latexminted`、`bibtex`、`makeindex`）可正常运行，同时阻止任意 `\write18` 命令与不可信 `.latexmkrc` 脚本。`.tex` 文件中的 Magic Comment 无法提升执行权限。
- **隔离缓存与防文件锁冲突**：辅助文件与 `epstopdf-base` 转换结果统一输出至 `${dataDir}/builds/<projectId>/work/`。编译后的 PDF 原子复制为不可变文件 `artifacts/build-<buildId>.pdf`，避免 Windows 下预览占用导致重编失败。
- **本地回环服务校验**：HTTP 服务严格绑定 `127.0.0.1`，校验 `Host` 请求头以防御 DNS Rebinding，路由仅暴露不透明的 `projectId`，变更类 `POST` 接口要求同源 `Origin` 或 `X-Requested-With: latex-preview` 请求头。
- **纯净 `stdio` 通道**：入口早于 ESM 模块加载重定向所有 `console.*` 至 `stderr`，确保 `process.stdout` 仅传输 JSON-RPC 报文。

## 许可证

本项目采用 **MIT + No Capture License（`MITNC-1.1`）** 许可，详见 [LICENSE](https://github.com/ttianeo/latex_preview_mcp/blob/main/LICENSE) 与上游仓库 [the-shop/mitnc](https://github.com/the-shop/mitnc)。
