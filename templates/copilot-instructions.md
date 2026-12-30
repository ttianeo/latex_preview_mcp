# LaTeX Preview Instructions (`latex_preview_mcp`)

When editing LaTeX files (`.tex`, `.bib`, `.cls`, `.sty`) in this workspace:

1. Call the `latex_preview` MCP tool after edits rather than running `latexmk`, `pdflatex`, `xelatex`, or `lualatex` in the terminal.
2. If compilation reports errors, inspect the returned diagnostics (or call `latex_get_diagnostics`), fix the issue in the source files, and re-run `latex_preview` until compilation succeeds. If TeX binaries or `.sty`/`.cls` packages are missing, call `latex_check_environment` for OS-specific repair instructions.
3. Show the returned `previewUrl` on the first build so the user can open the preview in VS Code Simple Browser or an external browser.
4. Use `latex_render_page_image` (1 to 2 pages per call) only when verifying complex formulas, tables, figures, or layout overflow. Skip image rendering for ordinary text edits.
5. Do not generate compiled PDFs or auxiliary files inside the repository; `latex_preview_mcp` stores all build outputs in an isolated cache directory. Use `latex_clean` when a clean rebuild is needed.
