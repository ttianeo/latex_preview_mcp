# LaTeX Editing Rules (`latex_preview_mcp`)

Follow these rules whenever you edit LaTeX projects in this workspace:

1. **Compile through MCP, not shell commands.** After modifying any `.tex`, `.bib`, `.cls`, or `.sty` file, call `latex_preview` with the edited file path instead of running `pdflatex`, `xelatex`, `lualatex`, or `latexmk` directly.
2. **Fix errors before finishing.** If `latex_preview` reports errors, inspect the returned diagnostics (or call `latex_get_diagnostics`), repair the source files, and re-run `latex_preview` until the build succeeds. If tools (`latexmk`, engines, `pdftoppm`) or `.sty`/`.cls` packages are missing, call `latex_check_environment` for OS-specific install commands.
3. **Share the preview link once.** On the first build in a session, show the returned `previewUrl` so the user can open it in a browser or IDE preview pane.
4. **Use visual page checks selectively.** Call `latex_render_page_image` (1 to 2 pages at a time) only when verifying complex equations, tables, figures, or potential layout overflow. Skip image rendering for routine prose edits.
5. **Keep the repository clean.** Build outputs live in the isolated cache directory managed by `latex_preview_mcp`. Do not commit `.pdf`, `.aux`, `.log`, or `*-eps-converted-to.pdf` files. Use `latex_clean` if stale auxiliary files cause a build error, and `latex_watch_control` to inspect or pause file watching.
