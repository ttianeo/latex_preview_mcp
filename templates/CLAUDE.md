# LaTeX Preview Workflow (`latex_preview_mcp`)

When working on `.tex`, `.bib`, `.cls`, or `.sty` files in this repository:

- Use the `latex_preview` MCP tool after edits instead of invoking `latexmk`, `pdflatex`, `xelatex`, or `lualatex` in Bash.
- Passing a subfile path (such as `sections/method.tex`) is supported; the server resolves the root `.tex` file automatically.
- If compilation fails, read the structured diagnostics from `latex_preview` or `latex_get_diagnostics`, fix the LaTeX source, and re-run `latex_preview` until compilation succeeds.
- Include the returned `previewUrl` in your reply the first time a project is built so the user can open the local PDF viewer.
- Call `latex_render_page_image` (1 to 2 pages per request) only to check rendered math, tables, figures, or suspected page overflow. Avoid rendering images after minor text edits.
- Use `latex_clean` to clear cached auxiliary files in the isolated build directory without touching the git working tree.
