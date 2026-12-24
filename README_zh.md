[English](README.md) | 简体中文

# `latex_preview_mcp`

`latex_preview_mcp` 是面向本地克隆 Overleaf 项目的标准 MCP 服务，提供 LaTeX 编译、本地预览、文件监听与页面图像渲染功能。服务通过标准 `stdio` 接入 MCP 客户端，并在本地回环地址 `127.0.0.1` 启动离线 PDF.js 预览服务，借助 SSE 实时同步最新编译结果。

所有编译中间文件与 PDF 产物都存放在隔离缓存目录中，不向项目源码目录写入任何文件，以保持 Git 工作区整洁。

## 主要功能

- **Overleaf 多文件主文档识别**：传入 `sections/method.tex` 等子文件时，按 `% !TEX root`、`\documentclass[...]{subfiles}` 或向上最多 2 层父目录查找（遇 `.git` 停止）自动定位主文档。
- **编译引擎自动选择**：按显式参数、`% !TEX [TS-]program` 注释与源码内容（`ctex`、`xeCJK`、`fontspec`、CJK 字符、`luacode`、`\directlua`）自动选择 `xelatex`、`lualatex` 或 `pdflatex`。
- **隔离缓存目录**：编译中间文件 `work/`、不可变产物 `artifacts/build-<buildId>.pdf`（保留最近 3 份）与页面渲染缓存 `renders/` 均位于 `${dataDir}/builds/<projectId>/`。`epstopdf` 转换输出同步重定向至 `work/`，源码目录不产生 `.pdf`、`.aux`、`.log` 或 `*-eps-converted-to.pdf`。
- **离线 PDF.js 预览器**：本地打包 `pdfjs-dist`、Web Worker、离线中文 `cmaps/` 与 `standard_fonts/`。收到 SSE 更新后后台刷新 PDF 并保持当前 `(page, offsetRatio, scale)` 状态，编译失败时保留上一版可用 PDF 并在可折叠抽屉中展示结构化诊断。
- **文件监听与编译合并**：使用 `chokidar` v4 监听白名单源码与资源文件，支持防抖（默认 `400ms`，最大等待 `2000ms`）与基于 `snapshotHash` 的缓存命中及在途编译去重。
- **按需页面图像渲染**：通过 `latex_render_page_image` 调用 `pdftoppm` 生成无损 PNG 并返回标准 MCP `ImageContent`，供多模态模型检查复杂公式、表格、插图与排版溢出。

## 环境要求

- **Node.js** >= 20
- **TeX Live**（或同类 TeX 发行版），`PATH` 中需包含 `latexmk` 及所需引擎（`pdflatex`、`xelatex` 或 `lualatex`）
- **Poppler 工具集**（需位于 `PATH` 中）：
  - `pdftoppm`（`latex_render_page_image` 必需）
  - `pdfinfo`（可选，用于读取 `pageCount`，缺失时降级返回 `null`）

## 快速开始

通过 `npx` 直接运行 MCP 服务：

```bash
npx -y github:ttianeo/latex_preview_mcp
```

## 客户端配置

本服务遵循标准 `stdio` MCP 协议，兼容 Claude Code、Cursor、VS Code Copilot、Windsurf、Codex、Claude Desktop 与 OpenCode 等客户端。

### 通用 `mcpServers` 配置

```json
{
  "mcpServers": {
    "latex-preview": {
      "command": "npx",
      "args": ["-y", "github:ttianeo/latex_preview_mcp"]
    }
  }
}
```

### 客户端模板与规则文件

仓库的 `templates/` 目录提供各客户端的配置与模型规则模板。

- [templates/mcp-configs.json](templates/mcp-configs.json)：Claude Code、Cursor、VS Code Copilot、Windsurf、Codex、Claude Desktop 与 OpenCode 的接入配置示例。
- [templates/AGENTS.md](templates/AGENTS.md)：通用 LaTeX 编辑与预览规则。
- [templates/CLAUDE.md](templates/CLAUDE.md)：Claude Code 规则模板。
- [templates/latex-preview.mdc](templates/latex-preview.mdc)：Cursor `.cursor/rules/` 规则模板。
- [templates/copilot-instructions.md](templates/copilot-instructions.md)：VS Code Copilot 规则模板（`.github/copilot-instructions.md`）。

## CLI 参数与环境变量

| CLI 参数 | 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `--port <number>` | `LATEX_PREVIEW_PORT` | `0` | 本地回环 `127.0.0.1` 监听端口。`0` 表示由系统分配临时端口，指定端口冲突时默认回退到 `0`。 |
| `--strict-port` | `LATEX_PREVIEW_STRICT_PORT` | `false` | 指定端口被占用时直接报错退出，不自动回退到端口 `0`。 |
| `--data-dir <path>` | `LATEX_PREVIEW_DATA_DIR` | 系统缓存目录 | 隔离构建缓存 `${dataDir}/builds/<projectId>/` 与调试日志的根目录。 |
| `--open-browser=<mode>` | `LATEX_PREVIEW_OPEN_BROWSER` | `never` | 浏览器自动打开策略，可选 `never`、`auto`（无活跃预览连接且超过 10s 冷却时间时打开）或 `always`。 |
| `--shell-escape-mode=<mode>` | `LATEX_PREVIEW_SHELL_ESCAPE_MODE` | `restricted` | TeX 外部命令策略，可选 `restricted`（`-shell-restricted`）、`none`（`-no-shell-escape`）或 `full`（`-shell-escape`）。 |
| `--allow-latexmkrc` | `LATEX_PREVIEW_ALLOW_LATEXMKRC` | `false` | 显式允许项目根目录的 `latexmkrc` 或 `.latexmkrc`，默认传递 `-norc` 禁止执行。 |
| `--debounce-ms <ms>` | `LATEX_PREVIEW_DEBOUNCE_MS` | `400` | 文件监听触发重编前的防抖时间。 |
| `--max-wait-ms <ms>` | `LATEX_PREVIEW_MAX_WAIT_MS` | `2000` | 连续编辑期间触发重编的最大等待时间。 |
| `--compile-timeout-ms <ms>` | `LATEX_PREVIEW_COMPILE_TIMEOUT_MS` | `60000` | 单次编译超时上限，单位为毫秒。 |
| `--debug` | `LATEX_PREVIEW_DEBUG` | `false` | 开启详细日志输出至 `stderr` 与 `${dataDir}/logs/`。 |

## MCP 接口说明

### 工具（Tools）

- **`latex_preview`**：执行编译或复用缓存与在途编译，开启文件监听，返回文本摘要、`structuredContent`、`previewUrl` 以及按 UTF-8 解析 `work/preview.log` 得到的诊断信息。
- **`latex_render_page_image`**：调用 `pdftoppm` 将指定页渲染为无损 PNG，返回 1 个 `TextContent` 及每页 1 个 `image/png` 格式的 `ImageContent`。支持 1-indexed 的 `pages`（默认 `[1]`，单次最多 4 页）、分辨率 `dpi` 范围 `72..300`（默认 `150`）、可选像素长边上限 `scaleTo` 范围 `400..2400`，以及默认 `false` 的 `compileIfMissing`。单页超过 `2 MiB` 时自动以 `min(dpi, 120)` 和 `-scale-to 1600` 重新渲染一次。若仍大于 `3 MiB` 或单次总负载超过 `6 MiB`，则跳过超限页并给出提示。
- **`latex_get_diagnostics`**：不触发编译，直接读取最新结构化诊断与日志尾部。
- **`latex_watch_control`**：控制文件监听状态（`status`、`start`、`pause`、`stop`、`list`），并支持动态调整防抖与节流参数。
- **`latex_clean`**：清理隔离目录 `work/` 下的辅助文件并递增 `cleanGeneration`。

### 资源（Resources）

- `latex://projects`：列出已注册项目及其当前构建状态。
- `latex://projects/{projectId}/log`：读取指定项目的 UTF-8 编译日志。

### 提示词（Prompts）

- `latex-edit-and-preview`：引导完成 LaTeX 文档修改、编译与预览。
- `latex-fix-build-errors`：引导定位并修复 LaTeX 编译错误。

## 安全边界与缓存隔离

- **受限编译模式**：默认向 `latexmk` 传递 `-shell-restricted` 与 `-norc`，并在子进程环境设置 `shell_escape=p`、`openout_any=p` 与 `TEXMFOUTPUT=<workDir>`。该配置允许 TeX Live 白名单中的 `repstopdf`、`latexminted`、`bibtex` 与 `makeindex`，同时阻止任意 `\write18` 命令与项目内的 `.latexmkrc` 执行。`.tex` 文件中的 Magic Comment 无法提升执行权限。
- **源码目录保持整洁**：所有中间文件与 `epstopdf` 转换产物均输出至 `${dataDir}/builds/<projectId>/work/`。PDF 产物原子复制为不可变文件 `artifacts/build-<buildId>.pdf`，避免 Windows 下预览器占用文件导致重编失败。
- **本地回环服务校验**：HTTP 服务仅监听 `127.0.0.1`，校验 `Host` 请求头以防御 DNS Rebinding，路由仅暴露不透明的 `projectId`。变更类 `POST` 接口要求同源 `Origin` 或 `X-Requested-With: latex-preview` 请求头。响应头不设置拦截内嵌的帧策略，支持 VS Code Simple Browser、Cursor 与 Windsurf 等 IDE 内置预览直接嵌入。
- **`stdio` 通道隔离**：入口先于 ESM 模块加载重定向所有 `console.*` 至 `stderr`，保证 `process.stdout` 仅输出 JSON-RPC 报文。

## 许可证

本项目采用 **MIT + NO CLAUDE License（`MITNC-1.0`）** 许可，详见 [LICENSE](LICENSE) 及上游仓库 [the-shop/mitnc](https://github.com/the-shop/mitnc)。
