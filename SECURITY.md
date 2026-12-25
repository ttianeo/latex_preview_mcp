# Security Policy

## Supported Versions

Security fixes are applied to the latest release on `main`.

| Version | Supported |
| :--- | :--- |
| Latest `0.x` | Yes |
| Older releases | No |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, use GitHub's private vulnerability reporting:

- Open a private advisory at <https://github.com/ttianeo/latex_preview_mcp/security/advisories/new>

Please include:

- A clear description of the vulnerability and potential impact
- Steps to reproduce or a minimal proof of concept
- Affected version, OS, Node.js version, and TeX distribution details

You should receive an initial acknowledgment within 7 days.

## Security Model Summary

`latex_preview_mcp` compiles local LaTeX documents and serves a local preview UI. Its default security posture includes:

- **Restricted TeX execution**: `latexmk` runs with `-shell-restricted`, `-norc`, `shell_escape=p`, `openout_any=p`, and `TEXMFOUTPUT=<workDir>` unless `--shell-escape-mode=full` or `--allow-latexmkrc` is explicitly enabled by the user.
- **Loopback-only HTTP server**: The preview server binds strictly to `127.0.0.1`, validates the `Host` header against DNS rebinding, and enforces same-origin `Origin` or `X-Requested-With: latex-preview` on mutating `POST` routes.
- **Isolated cache directory**: Intermediate files and artifacts are stored outside the LaTeX source repository under `${dataDir}/builds/<projectId>/`.
