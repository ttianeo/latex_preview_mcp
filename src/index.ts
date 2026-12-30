import './bootstrap-stdio.js';

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import packageJson from '../package.json' with { type: 'json' };
import { BuildManager } from './build/build-manager.js';
import {
  checkLatexEnvironment,
  formatEnvironmentReportText,
  formatStartupToolchainWarnings,
} from './compiler/environment.js';
import { PageRenderer } from './compiler/page-renderer.js';
import { probeToolchain } from './compiler/toolchain.js';
import { detectCliMetaAction, formatCliHelp, loadConfig } from './config.js';
import { createLatexMcpServer } from './mcp/server.js';
import { PreviewHttpServer } from './server/http-server.js';
import { createLogger } from './utils/logger.js';
import { killAllActiveProcesses } from './utils/process.js';

async function main(): Promise<void> {
  const metaAction = detectCliMetaAction();
  if (metaAction === 'version') {
    process.stdout.write(`${packageJson.version}\n`);
    return;
  }
  if (metaAction === 'help') {
    process.stdout.write(formatCliHelp(packageJson.version));
    return;
  }
  if (metaAction === 'check-env') {
    const result = await checkLatexEnvironment();
    process.stdout.write(`${formatEnvironmentReportText(result, result.platform)}\n`);
    if (result.status === 'missing_required') {
      process.exitCode = 1;
    }
    return;
  }

  const config = loadConfig();
  const logger = createLogger({
    debug: config.debug,
    dataDir: config.dataDir,
    scope: 'main',
  });

  const toolchain = await probeToolchain(logger.child('toolchain'));
  for (const warning of formatStartupToolchainWarnings(toolchain)) {
    logger.warn(warning);
  }
  const buildManager = new BuildManager(config, toolchain, logger.child('build'));
  const pageRenderer = new PageRenderer(buildManager, config, toolchain, logger.child('render'));
  const httpServer = new PreviewHttpServer({
    config,
    buildManager,
    logger: logger.child('http'),
  });

  // Bind loopback HTTP server BEFORE connecting MCP stdio transport so the exact port is ready.
  const serverAddress = await httpServer.start();

  const mcpServer = createLatexMcpServer({
    buildManager,
    pageRenderer,
    httpServer,
    config,
    logger: logger.child('mcp'),
  });

  let shuttingDown = false;
  const shutdown = async (reason: string, exitCode = 0): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info('Shutting down latex-preview-mcp', { reason });

    try {
      await buildManager.dispose();
    } catch (err) {
      logger.warn('Error while disposing BuildManager', {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    try {
      await killAllActiveProcesses(2000);
    } catch {
      // Best-effort orphan cleanup.
    }

    try {
      await httpServer.close();
    } catch (err) {
      logger.warn('Error while closing PreviewHttpServer', {
        error: err instanceof Error ? err.message : String(err),
      });
    }

    try {
      await mcpServer.close();
    } catch {
      // Ignore transport close errors on stdin EOF.
    }

    process.exit(exitCode);
  };

  process.stdin.once('end', () => {
    void shutdown('stdin_end');
  });
  process.stdin.once('close', () => {
    void shutdown('stdin_close');
  });
  process.stdin.once('error', () => {
    void shutdown('stdin_error');
  });
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.once('SIGBREAK', () => {
    void shutdown('SIGBREAK');
  });

  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);

  logger.info('latex-preview-mcp ready', {
    previewBaseUrl: serverAddress.baseUrl,
    dataDir: config.dataDir,
    openBrowser: config.openBrowser,
    shellEscapeMode: config.shellEscapeMode,
    latexmkAvailable: toolchain.latexmk.available,
    pdftoppmAvailable: toolchain.pdftoppm.available,
  });
}

main().catch((err) => {
  process.stderr.write(
    `[latex-preview-mcp] Fatal startup error: ${
      err instanceof Error ? err.stack ?? err.message : String(err)
    }\n`,
  );
  process.exit(1);
});
