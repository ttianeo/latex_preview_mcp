<div align="center">

# LaTeX Preview MCP

**Local LaTeX compilation, live PDF.js loopback preview, and on-demand page image checks for MCP coding tools, keeping your Git working tree clean.**

<p>
  <a href="https://www.npmjs.com/package/@tianeo/latex-preview-mcp"><img src="https://img.shields.io/npm/v/%40tianeo%2Flatex-preview-mcp?logo=npm&color=CB3837" alt="npm version" /></a>
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22.13-339933?logo=nodedotjs&logoColor=white" alt="Node.js >= 22.13" />
  <img src="https://img.shields.io/badge/MCP-stdio-4A90E2" alt="MCP stdio" />
  <img src="https://img.shields.io/badge/Viewer-PDF.js%20%2B%20SSE-E34F26" alt="Viewer PDF.js + SSE" />
  <a href="https://github.com/ttianeo/latex_preview_mcp/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MITNC--1.1-blue" alt="License MITNC-1.1" /></a>
</p>

<p>
  <strong>English</strong> | <a href="https://github.com/ttianeo/latex_preview_mcp/blob/main/README_zh.md">简体中文</a>
</p>

<p>
  <a href="#features">Features</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#client-setup">Client Setup</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#mcp-reference">Tools</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#troubleshooting">Troubleshooting</a> ·
  <a href="#security">Security</a>
</p>

<p>
  <img src="https://raw.githubusercontent.com/ttianeo/latex_preview_mcp/main/docs/images/showcase.png" alt="LaTeX Preview MCP side-by-side showcase: AI coding client running MCP tools on the left and live loopback PDF.js preview on the right" width="100%" />
</p>

</div>

---

## Overview

`latex_preview_mcp` is a standard Model Context Protocol (MCP) server over `stdio` for local LaTeX projects. It compiles documents with `latexmk` inside an isolated cache directory and watches source edits with `chokidar`. A loopback server on `127.0.0.1` serves an offline PDF.js previewer with Server-Sent Events (SSE) updates, and `pdftoppm` renders selected pages to lossless PNG when a model inspects visual layout.

```mermaid
flowchart LR
    AI["AI Coding Client<br/>(edits .tex / .bib)"] -->|"MCP stdio<br/>latex_preview / latex_render_page_image"| Server["latex_preview_mcp"]
    Server -->|"latexmk + chokidar"| Cache["Isolated Cache<br/>work/ · artifacts/ · renders/"]
    Cache -->|"SSE + Range PDF"| Viewer["127.0.0.1 Offline PDF.js<br/>(Browser / IDE Simple Browser)"]
    Cache -->|"pdftoppm PNG"| AI
```

## Features

- **Multi-file resolution**: Pass a subfile such as `sections/method.tex` and the server resolves the root `.tex` file via `% !TEX root`, `\documentclass[...]{subfiles}`, or parent-directory lookup up to 2 levels (stopping at `.git`).
- **Engine selection**: Picks `xelatex`, `lualatex`, or `pdflatex` from explicit parameters, `% !TEX [TS-]program`, or source detection (`ctex`, `xeCJK`, `fontspec`, CJK characters, `luacode`, `\directlua`).
- **Clean Git working tree**: Stores `work/`, immutable `artifacts/build-<buildId>.pdf` (retaining the latest 3 builds), and `renders/` under `${dataDir}/builds/<projectId>/`. Redirects `epstopdf-base` output into `work/` so `.pdf`, `.aux`, `.log`, and `*-eps-converted-to.pdf` never land in the project directory.
- **Offline PDF.js viewer with SSE**: Bundles `pdfjs-dist` with a local Web Worker, CJK `cmaps/`, `standard_fonts/`, `wasm/`, and `iccs/`. Refreshes in-place on rebuild while preserving `(page, offsetRatio, scale)`, and keeps the last working PDF visible alongside a collapsible diagnostics drawer when a build fails.
- **Debounced watching and 4-way build coalescing**: Uses `chokidar` v6 (`400ms` debounce, `2000ms` max wait) and `snapshotHash` checks to coalesce debounce timers, fresh cache hits, in-flight matching builds, and stale in-flight follow-ups.
- **On-demand PNG page inspection**: Exposes `latex_render_page_image` using `pdftoppm` to return lossless PNG `ImageContent` so multimodal models can check formulas, tables, figures, and page overflow.
- **One-click environment diagnostics**: Exposes `latex_check_environment` (and CLI `--check-env`) to inspect `latexmk`, `xelatex`/`pdflatex`/`lualatex`, `pdftoppm`, `pdfinfo`, `kpsewhich`, and common or project-used LaTeX packages with tailored Windows, macOS, and Linux repair commands.

## Prerequisites

- **Node.js** >= 22.13 (`npx` ships with Node.js)
- **TeX Live** (or an equivalent TeX distribution) with `latexmk` and at least one engine (`pdflatex`, `xelatex`, `lualatex`) on `PATH`
- **Poppler utilities** on `PATH`:
  - `pdftoppm` (required for `latex_render_page_image`)
  - `pdfinfo` (optional, reads `pageCount`; falls back to `null` if unavailable)

## Quick Start

Run the server directly with `npx`:

```bash
npx -y @tianeo/latex-preview-mcp
```

Add the standard `mcpServers` entry to your MCP client:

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

## Client Setup

The server speaks standard MCP over `stdio` and works across MCP-compatible coding clients.

<details>
<summary><strong>Cursor</strong></summary>

Add to `.cursor/mcp.json` or `~/.cursor/mcp.json`:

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

Add to `.vscode/mcp.json`:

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

Add to your Windsurf MCP config (`mcp_config.json`):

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

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.latex-preview]
command = "npx"
args = ["-y", "@tianeo/latex-preview-mcp"]
```

</details>

<details>
<summary><strong>OpenCode</strong></summary>

Add to `opencode.json`:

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

### Agent Rules Templates

Ready-to-copy client snippets and model instruction templates live in `templates/` so your AI tool calls `latex_preview` automatically after editing `.tex` files instead of invoking shell TeX commands.

| File | Purpose |
| :--- | :--- |
| [templates/AGENTS.md](https://github.com/ttianeo/latex_preview_mcp/blob/main/templates/AGENTS.md) | Universal agent instructions for LaTeX editing and preview |
| [templates/latex-preview.mdc](https://github.com/ttianeo/latex_preview_mcp/blob/main/templates/latex-preview.mdc) | Cursor rule file for `.cursor/rules/` (`*.tex`, `*.bib`, `*.cls`, `*.sty`) |
| [templates/copilot-instructions.md](https://github.com/ttianeo/latex_preview_mcp/blob/main/templates/copilot-instructions.md) | VS Code Copilot instructions (`.github/copilot-instructions.md`) |
| [templates/mcp-configs.json](https://github.com/ttianeo/latex_preview_mcp/blob/main/templates/mcp-configs.json) | Combined JSON/TOML reference snippets for supported clients |

## Usage

Once connected, you can prompt your AI tool to work directly on your LaTeX repository.

- **Edit and preview a paper**: *"Update the experimental setup table in `sections/experiments.tex`, compile the paper with `latex_preview`, and share the preview URL."*
- **Diagnose and fix compilation errors**: *"The paper failed to compile after I added new citations. Check the diagnostics, fix the LaTeX errors, and verify a clean build."*
- **Inspect complex layout visually**: *"Render pages 3 and 4 with `latex_render_page_image` and check whether Table 2 or the multi-line equation overflows the column margin."*
- **Preview inside your IDE**: Copy the returned `http://127.0.0.1:<port>/p/<projectId>` link into VS Code Simple Browser (or your browser). Subsequent edits recompile automatically and refresh in-place without losing scroll position.

## MCP Reference

### Tools

| Tool | Purpose |
| :--- | :--- |
| `latex_preview` | Compile a LaTeX project (or coalesce with cache/in-flight builds), start watching, and return `previewUrl`, `structuredContent`, and UTF-8 diagnostics. |
| `latex_render_page_image` | Render 1 to 4 PDF pages via `pdftoppm` as lossless PNG `ImageContent` for visual inspection. |
| `latex_get_diagnostics` | Read the latest structured errors, warnings, notices, and optional raw log tail without recompiling. |
| `latex_watch_control` | List active projects or start, pause, stop, and tune file-watcher debounce and throttle timings. |
| `latex_clean` | Clear auxiliary files in the isolated `work/` directory, increment `cleanGeneration`, and optionally recompile. |
| `latex_check_environment` | Check `latexmk`, `xelatex`/`pdflatex`/`lualatex`, `pdftoppm`, `pdfinfo`, `kpsewhich`, and common/project LaTeX packages with Windows, macOS, and Linux repair instructions. |

<details>
<summary><strong>Tool Parameters and Defaults</strong></summary>

#### `latex_preview`

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `filePath` | `string` | Active project / auto-discover | Path to the main or subfile `.tex` (resolves `% !TEX root`, `subfiles`, or parent `main.tex`). |
| `projectId` | `string` | - | Existing `projectId` from a previous `latex_preview` call. |
| `engine` | `'auto' \| 'xelatex' \| 'pdflatex' \| 'lualatex'` | `'auto'` | Engine override; `'auto'` inspects magic comments and source packages. |
| `watch` | `boolean` | `true` | Enable debounced/throttled automatic recompilation on file edits. |
| `forceRecompile` | `boolean` | `false` | Bypass up-to-date `snapshotHash` caching and force a fresh compile. |
| `openBrowser` | `'never' \| 'auto' \| 'always'` | Server `--open-browser` (`'never'`) | Override browser launch behavior for this call. |
| `jumpToPage` | `integer >= 1` | - | 1-indexed page number to focus in connected preview viewers via SSE. |

#### `latex_render_page_image`

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `projectId` | `string` | Active project | Target registered `projectId`. |
| `filePath` | `string` | - | Target `.tex` file path when `projectId` is omitted. |
| `pages` | `integer[]` (1..4 items, >= 1) | `[1]` | 1-indexed page numbers to render (deduplicated and sorted). |
| `dpi` | `integer` (72..300) | `150` | Render resolution in DPI. |
| `scaleTo` | `integer` (400..2400) | - | Optional maximum pixel length for the longest edge. |
| `compileIfMissing` | `boolean` | `false` | Compile automatically if no PDF artifact exists yet. |

Pages larger than `2 MiB` are downscaled once (`min(dpi, 120)` and `-scale-to 1600`). Pages still over `3 MiB` or total payloads over `6 MiB` are skipped with a notice.

#### `latex_get_diagnostics`

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `projectId` | `string` | Active project | Target registered `projectId`. |
| `filePath` | `string` | - | Target `.tex` file path when `projectId` is omitted. |
| `includeWarnings` | `boolean` | `true` | Include LaTeX and package warnings alongside errors. |
| `includeRawLogLines` | `integer` (0..200) | `0` | Append up to N trailing lines from the raw UTF-8 build log. |

#### `latex_watch_control`

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `action` | `'status' \| 'start' \| 'pause' \| 'stop' \| 'list'` | Required | Watcher action to execute. |
| `projectId` | `string` | Active project | Target registered `projectId`. |
| `filePath` | `string` | - | Target `.tex` file path when `projectId` is omitted. |
| `debounceMs` | `integer` (50..10000) | Server default (`400`) | Quiet debounce window in milliseconds. |
| `maxWaitMs` | `integer` (100..30000) | Server default (`2000`) | Maximum throttle wait ceiling in milliseconds. |

#### `latex_clean`

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `projectId` | `string` | Active project | Target registered `projectId`. |
| `filePath` | `string` | - | Target `.tex` file path when `projectId` is omitted. |
| `recompile` | `boolean` | `false` | Run a fresh compile immediately after cleaning. |

#### `latex_check_environment`

| Parameter | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `filePath` | `string` | - | Optional `.tex` file path to also scan and check external packages/classes used by the project. |
| `projectId` | `string` | - | Optional registered `projectId` whose root `.tex` dependencies should also be checked. |
| `packages` | `string[]` (max 50) | - | Additional package or class names (e.g. `["siunitx", "IEEEtran.cls"]`) to probe via `kpsewhich`. |
| `includeCommonPackages` | `boolean` | `true` | Include the built-in common LaTeX package checklist. |
| `platform` | `'auto' \| 'windows' \| 'macos' \| 'linux' \| 'all'` | `'auto'` | Target platform for text repair guidance (`structuredContent` always includes Windows, macOS, and Linux). |

</details>

### Resources

| Resource URI | MIME Type | Description |
| :--- | :--- | :--- |
| `latex://projects` | `application/json` | Manifest of registered projects, build status, preview URLs, and connected viewer counts. |
| `latex://projects/{projectId}/log` | `text/plain` | Latest UTF-8 compilation log for a registered project. |

### Prompts

| Prompt Name | Arguments | Description |
| :--- | :--- | :--- |
| `latex-edit-and-preview` | `filePath?` | Standard loop for editing LaTeX files, compiling with `latex_preview`, fixing diagnostics, and selectively inspecting rendered pages. |
| `latex-fix-build-errors` | `projectId?`, `filePath?` | Workflow for reading diagnostics or raw logs, cleaning stale auxiliary files if needed, and verifying a clean build. |

## Configuration

CLI flags take precedence over environment variables. Both `--flag value` and `--flag=value` forms are supported.

| CLI Flag | Environment Variable | Default | Valid Range / Values | Description |
| :--- | :--- | :--- | :--- | :--- |
| `--port <number>` | `LATEX_PREVIEW_PORT` | `0` | `0..65535` | Loopback HTTP port on `127.0.0.1`. `0` picks an ephemeral port; occupied ports fall back to `0` unless `--strict-port` is set. |
| `--strict-port` | `LATEX_PREVIEW_STRICT_PORT` | `false` | boolean | Exit with an error instead of falling back to port `0` when `--port` is occupied. |
| `--data-dir <path>` | `LATEX_PREVIEW_DATA_DIR` | OS cache dir | path | Root directory for isolated build caches (`${dataDir}/builds/<projectId>/`) and debug logs. |
| `--open-browser=<mode>` | `LATEX_PREVIEW_OPEN_BROWSER` | `never` | `never \| auto \| always` | Browser launch policy. `auto` opens only when `activeViewerCount === 0` and outside the 10s cooldown. |
| `--shell-escape-mode=<mode>` | `LATEX_PREVIEW_SHELL_ESCAPE_MODE` | `restricted` | `restricted \| none \| full` | Maps to `-shell-restricted`, `-no-shell-escape`, or `-shell-escape`. |
| `--allow-latexmkrc` | `LATEX_PREVIEW_ALLOW_LATEXMKRC` | `false` | boolean | Allow project `latexmkrc` / `.latexmkrc` files instead of passing `-norc`. |
| `--debounce-ms <ms>` | `LATEX_PREVIEW_DEBOUNCE_MS` | `400` | `50..10000` | Debounce window before watcher-triggered rebuilds. |
| `--max-wait-ms <ms>` | `LATEX_PREVIEW_MAX_WAIT_MS` | `2000` | `100..30000` | Maximum wait before forcing a debounced rebuild during continuous edits. |
| `--compile-timeout-ms <ms>` | `LATEX_PREVIEW_COMPILE_TIMEOUT_MS` | `60000` | `5000..300000` | Per-build compilation timeout in milliseconds. |
| `--debug` | `LATEX_PREVIEW_DEBUG` | `false` | boolean | Enable verbose logging to `stderr` and `${dataDir}/logs/server.log`. |
| `--check-env` | - | - | action flag | Check local TeX/Poppler tools and common LaTeX packages, print OS repair commands, and exit. |

Example passing CLI flags in `mcpServers`:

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

## Troubleshooting

<details>
<summary><strong>Where is the compiled PDF stored, and why is my repository still clean?</strong></summary>

All intermediate files and PDFs are written under `${dataDir}/builds/<projectId>/{work,artifacts,renders}/` so `git status` in your repository stays clean. Open the **Recompile** dropdown menu in the preview toolbar and select **Download PDF**, or fetch the `pdfUrl` returned by `latex_preview`, whenever you need a copy of the PDF.

</details>

<details>
<summary><strong>My project uses <code>.eps</code> figures, <code>minted</code>, or a custom <code>.latexmkrc</code>.</strong></summary>

By default, `--shell-escape-mode=restricted` runs `latexmk -shell-restricted` with `-norc`. On TeX Live, this allows built-in safe helpers (`repstopdf`, `latexminted`, `bibtex`, `makeindex`) so `.eps` figures and `minted` v3 work without full shell escape, while redirecting `epstopdf-base` output into `work/`. If your project requires a trusted repository `.latexmkrc`, pass `--allow-latexmkrc`; if a package requires unrestricted commands, pass `--shell-escape-mode=full` explicitly.

</details>

<details>
<summary><strong><code>latex_render_page_image</code> reports that <code>pdftoppm</code> is missing.</strong></summary>

Install Poppler (or ensure TeX Live's bundled Poppler binaries are on `PATH`) so `pdftoppm` is executable. Compilation and the PDF.js previewer still work without `pdftoppm`, and `pdfinfo` is optional (missing `pdfinfo` reports `pageCount: null` without blocking builds).

</details>

<details>
<summary><strong>How do I embed the live preview inside VS Code or Cursor?</strong></summary>

The default `--open-browser=never` returns `http://127.0.0.1:<port>/p/<projectId>` without opening an external tab. Open that URL in **Simple Browser** (`Ctrl+Shift+P` -> `Simple Browser: Show`). The loopback server omits frame-blocking headers (`X-Frame-Options: DENY` and `frame-ancestors 'none'`) so IDE webviews can embed the viewer directly.

</details>

## Security

- **Restricted TeX execution**: By default, `latexmk` runs with `-shell-restricted`, `-norc`, `shell_escape=p`, `openout_any=p`, and `TEXMFOUTPUT=<workDir>`. Built-in safe TeX helpers (`repstopdf`, `latexminted`, `bibtex`, `makeindex`) work while arbitrary `\write18` commands and untrusted `.latexmkrc` scripts are blocked. `.tex` Magic Comments cannot elevate shell-escape permissions.
- **Isolated cache and file-lock safety**: Auxiliary files and `epstopdf-base` conversions are written to `${dataDir}/builds/<projectId>/work/`. Compiled PDFs are copied atomically to immutable `artifacts/build-<buildId>.pdf` files, preventing Windows viewer file locks from breaking rebuilds.
- **Loopback HTTP validation**: The HTTP server binds strictly to `127.0.0.1`, checks the `Host` header against DNS Rebinding, and exposes opaque `projectId` values in routes. Mutating `POST` requests require either a same-origin `Origin` header or `X-Requested-With: latex-preview`.
- **Clean `stdio` transport**: All `console.*` methods are redirected to `stderr` before ESM module evaluation so `process.stdout` carries only JSON-RPC messages.

## License

Licensed under the **MIT + No Capture License (`MITNC-1.1`)**. See [LICENSE](https://github.com/ttianeo/latex_preview_mcp/blob/main/LICENSE) for the full text and [the-shop/mitnc](https://github.com/the-shop/mitnc) for upstream details.
