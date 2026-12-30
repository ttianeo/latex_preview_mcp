import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import packageJson from '../../package.json' with { type: 'json' };
import type { PreviewHttpServer } from '../server/http-server.js';
import type { BuildManagerInterface, PageRendererInterface, ServerConfig } from '../types.js';
import type { Logger } from '../utils/logger.js';
import { registerMcpPrompts } from './prompts.js';
import { registerMcpResources } from './resources.js';
import { registerMcpTools } from './tools.js';

export const MCP_SERVER_INSTRUCTIONS = [
  'After editing or creating LaTeX files (.tex, .bib, .cls, .sty), call `latex_preview` instead of running pdflatex, xelatex, or latexmk via shell.',
  'If compilation fails, inspect the returned diagnostics, fix the source files, and re-call `latex_preview` until `status` is `succeeded`.',
  'If compilation or page rendering fails due to missing TeX binaries (latexmk, xelatex/pdflatex/lualatex, pdftoppm) or missing .sty/.cls packages, call `latex_check_environment` to inspect the local toolchain and obtain Windows/macOS/Linux repair instructions.',
  'Present the returned local `previewUrl` (http://127.0.0.1:<port>/p/<projectId>) to the user on first open (or open it in the IDE built-in preview/Simple Browser panel if available); subsequent edits refresh the open preview live via SSE without opening duplicate tabs.',
  'Use `latex_render_page_image` selectively (1-2 pages at a time) only when visually checking complex equations, tables, figures, or suspected layout overflows; skip it for routine text edits.',
].join(' ');

export interface CreateLatexMcpServerDeps {
  buildManager: BuildManagerInterface;
  pageRenderer: PageRendererInterface;
  httpServer: PreviewHttpServer;
  config: ServerConfig;
  logger: Logger;
}

export function createLatexMcpServer(deps: CreateLatexMcpServerDeps): McpServer {
  const mcpServer = new McpServer(
    {
      name: 'latex-preview-mcp',
      version: packageJson.version,
    },
    {
      instructions: MCP_SERVER_INSTRUCTIONS,
    },
  );

  registerMcpTools({
    mcpServer,
    buildManager: deps.buildManager,
    pageRenderer: deps.pageRenderer,
    httpServer: deps.httpServer,
    config: deps.config,
    logger: deps.logger.child('tools'),
  });

  registerMcpResources({
    mcpServer,
    buildManager: deps.buildManager,
    httpServer: deps.httpServer,
  });

  registerMcpPrompts(mcpServer);

  return mcpServer;
}
