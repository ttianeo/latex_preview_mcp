English | [简体中文](README_zh.md)

# `latex_preview_mcp`

`latex_preview_mcp` is a standard Model Context Protocol (MCP) server for compiling, watching, and previewing local LaTeX projects, including repositories cloned from Overleaf. It runs over `stdio` alongside a loopback HTTP server on `127.0.0.1` that serves an offline PDF.js viewer with Server-Sent Events (SSE) updates.

All build outputs are written to an isolated cache directory rather than the project directory, so your Git working tree stays clean.

## Key Capabilities

- **Overleaf multi-file resolution**: Passing a subfile such as `sections/method.tex` resolves the root `.tex` file via `% !TEX root`, `\documentclass[...]{subfiles}`, or parent-directory lookup up to 2 levels (stopping at `.git`).
- **Engine selection**: Selects `xelatex`, `lualatex`, or `pdflatex` from explicit parameters, `% !TEX [TS-]program`, or source inspection (`ctex`, `xeCJK`, `fontspec`, CJK text, `luacode`, `\directlua`).
- **Isolated build cache**: Stores `work/`, immutable `artifacts/build-<buildId>.pdf` (keeping the latest 3 builds), and rendered page images under `${dataDir}/builds/<projectId>/`. Redirects `epstopdf` output into `work/` so no `.pdf`, `.aux`, `.log`, or `*-eps-converted-to.pdf` files appear in the source tree.
- **Offline PDF.js viewer**: Bundles `pdfjs-dist` with local Web Worker, CJK `cmaps/`, and `standard_fonts/`. Refreshes via SSE while preserving `(page, offsetRatio, scale)` and shows structured diagnostics in a collapsible drawer when compilation fails.
- **File watching and build coalescing**: Uses `chokidar` v4 with debouncing (`400ms` default, `2000ms` max wait) and `snapshotHash` deduplication across pending debounce timers, fresh cache hits, and in-flight builds.
- **On-demand page image rendering**: Exposes `latex_render_page_image` using `pdftoppm` to return lossless PNG `ImageContent` so multimodal models can inspect formulas, tables, figures, and page layout.

## Prerequisites

- **Node.js** >= 20
- **TeX Live** (or an equivalent TeX distribution) with `latexmk` and at least one engine (`pdflatex`, `xelatex`, `lualatex`) on `PATH`
- **Poppler utilities** on `PATH`:
  - `pdftoppm` (required for `latex_render_page_image`)
  - `pdfinfo` (optional, used to read `pageCount`; falls back to `null` if unavailable)

## Quick Start

Run the MCP server directly with `npx`:

```bash
npx -y github:ttianeo/latex_preview_mcp
```

## Client Configuration

The server uses standard MCP over `stdio` and works with Claude Code, Cursor, VS Code Copilot, Windsurf, Codex, Claude Desktop, and OpenCode.

### Standard `mcpServers` configuration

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

### Ready-to-use templates

Drop-in client configs and model rule files live in `templates/`.

- [templates/mcp-configs.json](templates/mcp-configs.json): Client snippets for Claude Code, Cursor, VS Code Copilot, Windsurf, Codex, Claude Desktop, and OpenCode.
- [templates/AGENTS.md](templates/AGENTS.md): Universal agent rules for LaTeX projects.
- [templates/CLAUDE.md](templates/CLAUDE.md): Rules for Claude Code.
- [templates/latex-preview.mdc](templates/latex-preview.mdc): Cursor rule file for `.cursor/rules/`.
- [templates/copilot-instructions.md](templates/copilot-instructions.md): Instructions for VS Code Copilot (`.github/copilot-instructions.md`).

## CLI Flags and Environment Variables

| CLI Flag | Environment Variable | Default | Description |
| :--- | :--- | :--- | :--- |
| `--port <number>` | `LATEX_PREVIEW_PORT` | `0` | Loopback HTTP port on `127.0.0.1`. `0` picks an ephemeral OS port. Falls back to `0` on conflict unless `--strict-port` is set. |
| `--strict-port` | `LATEX_PREVIEW_STRICT_PORT` | `false` | Exit with an error instead of falling back to port `0` when `--port` is occupied. |
| `--data-dir <path>` | `LATEX_PREVIEW_DATA_DIR` | OS cache dir | Root directory for isolated build caches (`${dataDir}/builds/<projectId>/`) and optional debug logs. |
| `--open-browser=<mode>` | `LATEX_PREVIEW_OPEN_BROWSER` | `never` | Browser auto-open policy: `never`, `auto` (opens only when no viewer is connected and outside the 10s cooldown), or `always`. |
| `--shell-escape-mode=<mode>` | `LATEX_PREVIEW_SHELL_ESCAPE_MODE` | `restricted` | TeX shell-escape policy: `restricted` (`-shell-restricted`), `none` (`-no-shell-escape`), or `full` (`-shell-escape`). |
| `--allow-latexmkrc` | `LATEX_PREVIEW_ALLOW_LATEXMKRC` | `false` | Allow project `latexmkrc` / `.latexmkrc` files instead of passing `-norc`. |
| `--debounce-ms <ms>` | `LATEX_PREVIEW_DEBOUNCE_MS` | `400` | Debounce window before watcher-triggered rebuilds. |
| `--max-wait-ms <ms>` | `LATEX_PREVIEW_MAX_WAIT_MS` | `2000` | Maximum wait before forcing a debounced rebuild during continuous edits. |
| `--compile-timeout-ms <ms>` | `LATEX_PREVIEW_COMPILE_TIMEOUT_MS` | `60000` | Per-build compilation timeout in milliseconds. |
| `--debug` | `LATEX_PREVIEW_DEBUG` | `false` | Enable verbose logging to `stderr` and `${dataDir}/logs/`. |

## MCP Interface

### Tools

- **`latex_preview`**: Compiles a LaTeX project (or deduplicates against a fresh cache hit or in-flight build), enables file watching, and returns a text summary, `structuredContent`, `previewUrl`, and UTF-8 diagnostics parsed from `work/preview.log`.
- **`latex_render_page_image`**: Renders requested pages through `pdftoppm` into cached PNG files and returns 1 `TextContent` plus 1 PNG `ImageContent` per page. Accepts 1-indexed `pages` (default `[1]`, up to 4 per call), `dpi` from `72` to `300` (default `150`), optional `scaleTo` from `400` to `2400`, and `compileIfMissing` (default `false`). Pages larger than `2 MiB` are downscaled once with `min(dpi, 120)` and `-scale-to 1600`. Pages still over `3 MiB` or total payloads over `6 MiB` are skipped with a notice.
- **`latex_get_diagnostics`**: Returns the latest structured diagnostics and log tail without starting a new build.
- **`latex_watch_control`**: Manages file watching (`status`, `start`, `pause`, `stop`, `list`) and updates debounce or throttle timings at runtime.
- **`latex_clean`**: Removes auxiliary files inside the isolated `work/` directory and increments `cleanGeneration`.

### Resources

- `latex://projects`: Lists registered projects and their current build state.
- `latex://projects/{projectId}/log`: Exposes the UTF-8 build log for a project.

### Prompts

- `latex-edit-and-preview`: Guides editing, compiling, and previewing a LaTeX project.
- `latex-fix-build-errors`: Guides diagnosing and fixing LaTeX compilation errors.

## Security and Cache Isolation

- **Restricted TeX execution**: By default, `latexmk` runs with `-shell-restricted`, `-norc`, `shell_escape=p`, `openout_any=p`, and `TEXMFOUTPUT=<workDir>`. This permits TeX Live's built-in safe commands (`repstopdf`, `latexminted`, `bibtex`, `makeindex`) while blocking arbitrary `\write18` commands and untrusted `.latexmkrc` scripts. `.tex` Magic Comments can never elevate the shell-escape mode.
- **No source-tree pollution**: Intermediate outputs and `epstopdf` conversions are redirected to `${dataDir}/builds/<projectId>/work/`. Compiled PDFs are copied atomically to `artifacts/build-<buildId>.pdf`, avoiding Windows preview file locks.
- **Loopback HTTP protections**: The HTTP server binds only to `127.0.0.1`, checks the `Host` header against DNS Rebinding, and exposes opaque `projectId` identifiers in URLs. Mutating `POST` routes require either a same-origin `Origin` header or `X-Requested-With: latex-preview`. Frame-blocking headers are omitted so IDE built-in previews (such as VS Code Simple Browser, Cursor, and Windsurf) can embed the viewer.
- **Clean `stdio` channel**: All `console.*` methods are redirected to `stderr` before ESM module evaluation so `process.stdout` carries only JSON-RPC frames.

## License

Licensed under the **MIT + NO CLAUDE License (`MITNC-1.0`)**. See [LICENSE](LICENSE) for full terms and [the-shop/mitnc](https://github.com/the-shop/mitnc) for upstream details.
