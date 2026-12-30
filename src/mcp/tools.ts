import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { detectRootTex } from '../compiler/detector.js';
import { checkLatexEnvironment, formatEnvironmentReportText } from '../compiler/environment.js';
import type { PreviewHttpServer } from '../server/http-server.js';
import type {
  BuildManagerInterface,
  BuildResult,
  LatexDiagnostic,
  OpenBrowserMode,
  PageRendererInterface,
  ProjectState,
  ServerConfig,
  TargetPlatform,
  WatchState,
} from '../types.js';
import { openPreviewInBrowser } from '../utils/browser.js';
import type { Logger } from '../utils/logger.js';
import { findTexFilesBounded, isSafeScanDirectory } from '../utils/paths.js';

const BROWSER_GRACE_MS = 10_000;

export interface McpToolDeps {
  mcpServer: McpServer;
  buildManager: BuildManagerInterface;
  pageRenderer: PageRendererInterface;
  httpServer: PreviewHttpServer;
  config: ServerConfig;
  logger: Logger;
}

function formatDiagnosticLine(d: LatexDiagnostic): string {
  const loc = d.line != null ? `${d.file}:${d.line}` : d.file;
  const header = `[${d.severity.toUpperCase()}] ${loc}: ${d.message}`;
  if (d.sourceSnippet) {
    return `${header}\n${d.sourceSnippet}`;
  }
  return header;
}

function formatBuildSummaryText(
  project: ProjectState,
  result: BuildResult,
  previewUrl: string,
  pdfUrl: string | null,
  activeViewerCount: number,
  browserOpened: boolean,
): string {
  const lines: string[] = [];
  const viewerConnected = activeViewerCount > 0;
  const statusLabel = result.status === 'succeeded' ? 'SUCCEEDED' : 'FAILED';
  const tags: string[] = [];
  if (result.reusedBuild) tags.push('cached');
  if (result.coalesced) tags.push('coalesced');
  if (result.timedOut) tags.push('timed out');
  const tagStr = tags.length > 0 ? ` (${tags.join(', ')})` : '';

  lines.push(`LaTeX build #${result.buildId} ${statusLabel}${tagStr}`);
  lines.push(`- Project: ${project.name} (${project.projectId})`);
  lines.push(`- Root file: ${project.rootTexPath}`);
  lines.push(
    `- Engine: ${result.engine} | Duration: ${result.durationMs}ms | Pages: ${
      result.pageCount ?? 'unknown'
    } | Watch: ${project.watchState}`,
  );
  lines.push(`- Preview URL: ${previewUrl}`);
  if (pdfUrl) {
    lines.push(`- PDF URL: ${pdfUrl}`);
  }
  lines.push(
    `- Preview viewers connected: ${activeViewerCount}${browserOpened ? ' (browser opened)' : ''}`,
  );

  if (result.notices.length > 0) {
    lines.push('');
    lines.push('Notices:');
    for (const notice of result.notices) {
      lines.push(`- ${notice}`);
    }
  }

  const errors = result.diagnostics.filter((d) => d.severity === 'error');
  const warnings = result.diagnostics.filter((d) => d.severity === 'warning');

  if (errors.length > 0) {
    lines.push('');
    lines.push(`Errors (${result.totalErrors} total, showing ${errors.length}):`);
    for (const err of errors) {
      lines.push(formatDiagnosticLine(err));
    }
  }

  if (warnings.length > 0) {
    lines.push('');
    lines.push(`Warnings (${result.totalWarnings} total, showing ${Math.min(warnings.length, 10)}):`);
    for (const warn of warnings.slice(0, 10)) {
      lines.push(formatDiagnosticLine(warn));
    }
  }

  lines.push('');
  if (result.status === 'failed') {
    lines.push(
      'Next step: Fix the LaTeX error(s) above in the source files, then call latex_preview again to verify and refresh the preview.',
    );
  } else if (!viewerConnected && !browserOpened) {
    lines.push(
      `Next step: Share ${previewUrl} with the user (or open it in the IDE preview panel). Future edits will auto-recompile and refresh it live.`,
    );
  } else {
    lines.push('Preview refreshed in-place via live SSE.');
  }

  return lines.join('\n');
}

function isLikelyRootTexFile(filePath: string): boolean {
  try {
    const head = readFileSync(filePath, 'utf8').slice(0, 4096);
    if (/\\documentclass\s*\[[^\]]*\]\s*\{subfiles\}/.test(head)) {
      return false;
    }
    return /\\documentclass(?:\s*\[[^\]]*\])?\s*\{/.test(head);
  } catch {
    return false;
  }
}

async function discoverCandidateTexFiles(mcpServer: McpServer): Promise<string[]> {
  const dirsToScan: string[] = [];

  try {
    const caps = mcpServer.server.getClientCapabilities();
    if (caps?.roots) {
      const rootsResult = await mcpServer.server.listRoots();
      for (const root of rootsResult.roots) {
        if (root.uri.startsWith('file://')) {
          try {
            const localPath = fileURLToPath(root.uri);
            if (isSafeScanDirectory(localPath)) {
              dirsToScan.push(localPath);
            }
          } catch {
            // Skip malformed file URI.
          }
        }
      }
    }
  } catch {
    // Client does not support roots/list or request failed; fall back safely.
  }

  if (dirsToScan.length === 0) {
    const cwd = process.cwd();
    if (isSafeScanDirectory(cwd)) {
      dirsToScan.push(cwd);
    }
  }

  const found: string[] = [];
  const seen = new Set<string>();
  for (const dir of dirsToScan) {
    const scan = findTexFilesBounded(dir, 2, 500);
    for (const file of scan.texFiles) {
      if (!seen.has(file)) {
        seen.add(file);
        found.push(file);
      }
    }
  }
  return found;
}

function pickSingleRootCandidate(candidates: string[]): string | null {
  if (candidates.length === 0) {
    return null;
  }
  if (candidates.length === 1) {
    return candidates[0] ?? null;
  }

  const rootDocs = candidates.filter(isLikelyRootTexFile);
  if (rootDocs.length === 1) {
    return rootDocs[0] ?? null;
  }

  const mainMatches = (rootDocs.length > 0 ? rootDocs : candidates).filter(
    (f) => basename(f).toLowerCase() === 'main.tex',
  );
  if (mainMatches.length === 1) {
    return mainMatches[0] ?? null;
  }

  return null;
}

function errorToolResult(message: string): CallToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  };
}

export function registerMcpTools(deps: McpToolDeps): void {
  const { mcpServer, buildManager, pageRenderer, httpServer, config, logger } = deps;
  let lastActiveProjectId: string | null = null;
  const lastBrowserOpenedAt = new Map<string, number>();

  const resolveExistingProject = (
    projectId?: string,
    filePath?: string,
  ): { project: ProjectState | null; error?: string } => {
    if (projectId || filePath) {
      const found = buildManager.resolveProject({ projectId, filePath });
      if (!found) {
        return {
          project: null,
          error: projectId
            ? `No registered LaTeX project with projectId "${projectId}". Call latex_preview with filePath first.`
            : `No registered LaTeX project matching "${filePath}". Call latex_preview with filePath first.`,
        };
      }
      return { project: found };
    }

    if (lastActiveProjectId) {
      const active = buildManager.getProjectState(lastActiveProjectId);
      if (active) {
        return { project: active };
      }
    }

    const projects = buildManager.listProjects();
    if (projects.length === 1 && projects[0]) {
      const only = buildManager.getProjectState(projects[0].projectId);
      if (only) {
        return { project: only };
      }
    }

    if (projects.length === 0) {
      return {
        project: null,
        error: 'No active LaTeX project yet. Call latex_preview with filePath pointing to your .tex file.',
      };
    }

    const listText = projects.map((p) => `- ${p.projectId}: ${p.rootTexPath}`).join('\n');
    return {
      project: null,
      error: `Multiple LaTeX projects are active. Specify projectId or filePath:\n${listText}`,
    };
  };

  // 1. latex_preview
  mcpServer.registerTool(
    'latex_preview',
    {
      title: 'Compile and Preview LaTeX',
      description:
        'Compile a LaTeX project to PDF, enable debounced auto-recompile watching, and return the local 127.0.0.1 live preview URL plus structured diagnostics. ALWAYS call this tool after editing .tex, .bib, .cls, or .sty files instead of running pdflatex/xelatex/latexmk manually. Re-calling updates open browser or IDE preview panels in-place via SSE without opening duplicate tabs.',
      inputSchema: {
        filePath: z
          .string()
          .optional()
          .describe(
            'Path to the main or included .tex file (automatically resolves % !TEX root, subfiles, or parent main.tex). Optional if a project is already active.',
          ),
        projectId: z
          .string()
          .optional()
          .describe('Existing projectId returned by a previous latex_preview call.'),
        engine: z
          .enum(['auto', 'xelatex', 'pdflatex', 'lualatex'])
          .optional()
          .describe('TeX engine override. Defaults to "auto" (magic comment + CJK/XeLaTeX detection).'),
        watch: z
          .boolean()
          .optional()
          .describe('Enable debounced/throttled file watching for automatic live recompiles (default true).'),
        forceRecompile: z
          .boolean()
          .optional()
          .describe('Bypass up-to-date snapshot caching and force a fresh compile (default false).'),
        openBrowser: z
          .enum(['never', 'auto', 'always'])
          .optional()
          .describe(
            'Override browser launch policy: "never" (default, return URL only), "auto" (open only if no viewer is connected), or "always".',
          ),
        jumpToPage: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('Optional 1-indexed page number to focus in connected preview viewers.'),
      },
    },
    async (args) => {
      try {
        let project: ProjectState | null = null;

        if (args.projectId) {
          project = buildManager.resolveProject({ projectId: args.projectId });
          if (!project) {
            return errorToolResult(
              `Unknown projectId "${args.projectId}". Pass filePath to register a LaTeX project.`,
            );
          }
        } else if (args.filePath) {
          project = await buildManager.registerProject(args.filePath, {
            engine: args.engine,
            watch: args.watch ?? true,
          });
        } else {
          const existing = resolveExistingProject();
          if (existing.project) {
            project = existing.project;
          } else {
            const candidates = await discoverCandidateTexFiles(mcpServer);
            const picked = pickSingleRootCandidate(candidates);
            if (!picked) {
              if (candidates.length === 0) {
                return errorToolResult(
                  'No .tex file specified and none discovered automatically. Call latex_preview with filePath pointing to your main .tex file.',
                );
              }
              const list = candidates
                .slice(0, 15)
                .map((c) => `- ${c}`)
                .join('\n');
              return errorToolResult(
                `Multiple .tex files found; please pass filePath explicitly:\n${list}`,
              );
            }
            project = await buildManager.registerProject(picked, {
              engine: args.engine,
              watch: args.watch ?? true,
            });
          }
        }

        if (args.watch !== undefined) {
          const desiredWatch: WatchState = args.watch ? 'running' : 'paused';
          if (project.watchState !== desiredWatch) {
            project = await buildManager.setWatch(project.projectId, desiredWatch);
          }
        }

        const result = await buildManager.compile(project.projectId, {
          trigger: 'mcp',
          engine: args.engine,
          force: args.forceRecompile ?? false,
        });

        project = buildManager.getProjectState(project.projectId) ?? project;
        lastActiveProjectId = project.projectId;

        if (args.jumpToPage !== undefined && project.lastGoodBuildId !== null) {
          httpServer.pushJumpToPage(project.projectId, args.jumpToPage);
        }

        const previewUrl = httpServer.getPreviewUrl(project.projectId);
        const pdfUrl =
          project.lastGoodBuildId !== null
            ? httpServer.getPdfUrl(project.projectId, project.lastGoodBuildId)
            : null;
        const activeViewerCount = httpServer.getActiveViewerCount(project.projectId);
        const effectiveOpenMode: OpenBrowserMode = args.openBrowser ?? config.openBrowser;

        let browserOpened = false;
        if (effectiveOpenMode === 'always') {
          const launch = openPreviewInBrowser(previewUrl);
          browserOpened = launch.launched;
          if (launch.launched) {
            lastBrowserOpenedAt.set(project.projectId, Date.now());
          }
        } else if (effectiveOpenMode === 'auto') {
          const lastOpened = lastBrowserOpenedAt.get(project.projectId) ?? 0;
          const withinGrace = Date.now() - lastOpened < BROWSER_GRACE_MS;
          if (activeViewerCount === 0 && !withinGrace) {
            const launch = openPreviewInBrowser(previewUrl);
            browserOpened = launch.launched;
            if (launch.launched) {
              lastBrowserOpenedAt.set(project.projectId, Date.now());
            }
          }
        }

        const text = formatBuildSummaryText(
          project,
          result,
          previewUrl,
          pdfUrl,
          activeViewerCount,
          browserOpened,
        );

        const structuredContent: Record<string, unknown> = {
          projectId: project.projectId,
          name: project.name,
          rootTexPath: project.rootTexPath,
          status: result.status,
          buildId: result.buildId,
          lastGoodBuildId: project.lastGoodBuildId,
          reusedBuild: result.reusedBuild,
          coalesced: result.coalesced,
          engine: result.engine,
          durationMs: result.durationMs,
          pageCount: result.pageCount,
          pdfSizeBytes: result.artifact?.sizeBytes ?? null,
          previewUrl,
          pdfUrl,
          watching: project.watchState === 'running',
          watchState: project.watchState,
          viewerConnected: activeViewerCount > 0,
          activeViewerCount,
          browserOpened,
          totalErrors: result.totalErrors,
          totalWarnings: result.totalWarnings,
          notices: result.notices,
          diagnostics: result.diagnostics,
          ...(args.jumpToPage !== undefined ? { jumpToPage: args.jumpToPage } : {}),
        };

        return {
          content: [{ type: 'text', text }],
          structuredContent,
        };
      } catch (err) {
        logger.error('latex_preview failed', {
          error: err instanceof Error ? err.message : String(err),
        });
        return errorToolResult(
          `latex_preview failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  );

  // 2. latex_render_page_image
  mcpServer.registerTool(
    'latex_render_page_image',
    {
      title: 'Render PDF Page Images',
      description:
        'Render 1 to 4 pages of the compiled LaTeX PDF as lossless PNG ImageContent for visual layout inspection. Use selectively (typically 1-2 pages) when checking complex equations, tables, figures, or suspected overfull/overflow issues; skip for routine text-only edits.',
      inputSchema: {
        projectId: z.string().optional().describe('Target projectId (defaults to active project).'),
        filePath: z.string().optional().describe('Target .tex file path if projectId is omitted.'),
        pages: z
          .array(z.number().int().min(1))
          .min(1)
          .max(4)
          .optional()
          .describe('1-indexed page numbers to render (default [1], max 4 pages per call).'),
        dpi: z
          .number()
          .int()
          .min(72)
          .max(300)
          .optional()
          .describe('Render resolution in DPI (72-300, default 150).'),
        scaleTo: z
          .number()
          .int()
          .min(400)
          .max(2400)
          .optional()
          .describe('Optional max pixel dimension for the longest edge (400-2400).'),
        compileIfMissing: z
          .boolean()
          .optional()
          .describe('Compile automatically if no PDF artifact exists yet (default false).'),
      },
    },
    async (args) => {
      try {
        let project: ProjectState | null = null;
        const resolved = resolveExistingProject(args.projectId, args.filePath);
        if (resolved.project) {
          project = resolved.project;
        } else if (args.filePath && args.compileIfMissing) {
          project = await buildManager.registerProject(args.filePath, { watch: true });
        } else {
          return errorToolResult(
            resolved.error ??
              'No compiled PDF found. Run latex_preview first, or pass filePath with compileIfMissing: true.',
          );
        }

        const existingArtifact = buildManager.getArtifact(project.projectId);
        if (!existingArtifact) {
          if (!args.compileIfMissing) {
            return errorToolResult(
              `Project "${project.name}" (${project.projectId}) has no compiled PDF yet. Call latex_preview first (or pass compileIfMissing: true).`,
            );
          }
          const build = await buildManager.compile(project.projectId, { trigger: 'mcp' });
          if (build.status !== 'succeeded' || !build.artifact) {
            return errorToolResult(
              `Compilation failed while preparing page image (${build.totalErrors} error(s)). Run latex_get_diagnostics to inspect errors.`,
            );
          }
        }

        const rendered = await pageRenderer.renderPages(project.projectId, {
          pages: args.pages ?? [1],
          dpi: args.dpi ?? 150,
          scaleTo: args.scaleTo,
        });

        lastActiveProjectId = project.projectId;
        const previewUrl = httpServer.getPreviewUrl(project.projectId);

        const summaryLines: string[] = [
          `Rendered ${rendered.pages.filter((p) => !p.info.skipped).length} page(s) for ${project.name} (build #${rendered.buildId})`,
          `- Total pages: ${rendered.pageCount ?? 'unknown'} | Requested DPI: ${rendered.requestedDpi} | Format: PNG`,
          `- Preview URL: ${previewUrl}`,
        ];

        for (const page of rendered.pages) {
          const info = page.info;
          if (info.skipped) {
            summaryLines.push(`- Page ${info.page}: SKIPPED (${info.skipReason ?? 'size limit'})`);
          } else {
            const flags = [
              `${info.actualDpi} DPI`,
              `${Math.round(info.sizeBytes / 1024)} KB`,
              info.cached ? 'cached' : 'fresh',
              ...(info.downscaled ? ['downscaled'] : []),
            ].join(', ');
            summaryLines.push(`- Page ${info.page}: ${flags}`);
          }
        }

        if (rendered.warnings.length > 0) {
          summaryLines.push('');
          summaryLines.push('Warnings:');
          for (const w of rendered.warnings) {
            summaryLines.push(`- ${w}`);
          }
        }

        const content: CallToolResult['content'] = [
          { type: 'text', text: summaryLines.join('\n') },
        ];

        for (const page of rendered.pages) {
          if (!page.info.skipped && page.base64Data) {
            content.push({
              type: 'image',
              mimeType: 'image/png',
              data: page.base64Data,
            });
          }
        }

        const structuredContent: Record<string, unknown> = {
          projectId: rendered.projectId,
          buildId: rendered.buildId,
          pageCount: rendered.pageCount,
          requestedDpi: rendered.requestedDpi,
          format: rendered.format,
          previewUrl,
          pages: rendered.pages.map((p) => p.info),
          warnings: rendered.warnings,
        };

        return { content, structuredContent };
      } catch (err) {
        logger.error('latex_render_page_image failed', {
          error: err instanceof Error ? err.message : String(err),
        });
        return errorToolResult(
          `latex_render_page_image failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  );

  // 3. latex_get_diagnostics
  mcpServer.registerTool(
    'latex_get_diagnostics',
    {
      title: 'Get LaTeX Build Diagnostics',
      description:
        'Retrieve structured LaTeX errors, warnings, notices, and optional raw log tail from the most recent build without triggering a new compilation.',
      inputSchema: {
        projectId: z.string().optional().describe('Target projectId (defaults to active project).'),
        filePath: z.string().optional().describe('Target .tex file path if projectId is omitted.'),
        includeWarnings: z
          .boolean()
          .optional()
          .describe('Include LaTeX/package warnings in addition to errors (default true).'),
        includeRawLogLines: z
          .number()
          .int()
          .min(0)
          .max(200)
          .optional()
          .describe('Append up to N trailing lines from the raw UTF-8 build log (0-200, default 0).'),
      },
    },
    async (args) => {
      try {
        const resolved = resolveExistingProject(args.projectId, args.filePath);
        if (!resolved.project) {
          return errorToolResult(resolved.error ?? 'Project not found.');
        }

        const project = resolved.project;
        const diag = await buildManager.getDiagnostics(project.projectId, {
          includeWarnings: args.includeWarnings ?? true,
          includeRawLogLines: args.includeRawLogLines ?? 0,
        });

        const lines: string[] = [
          `Diagnostics for ${project.name} (${project.projectId})`,
          `- Status: ${diag.status} | Build: ${diag.buildId ?? 'none'} | Errors: ${diag.totalErrors} | Warnings: ${diag.totalWarnings}`,
        ];

        if (diag.notices.length > 0) {
          lines.push('');
          lines.push('Notices:');
          for (const n of diag.notices) {
            lines.push(`- ${n}`);
          }
        }

        if (diag.diagnostics.length === 0) {
          lines.push('');
          lines.push('No diagnostics recorded.');
        } else {
          lines.push('');
          for (const item of diag.diagnostics) {
            lines.push(formatDiagnosticLine(item));
          }
        }

        if (diag.rawLogTail) {
          lines.push('');
          lines.push('Raw log tail:');
          lines.push(diag.rawLogTail);
        }

        return {
          content: [{ type: 'text', text: lines.join('\n') }],
          structuredContent: { ...diag } as Record<string, unknown>,
        };
      } catch (err) {
        return errorToolResult(
          `latex_get_diagnostics failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  );

  // 4. latex_watch_control
  mcpServer.registerTool(
    'latex_watch_control',
    {
      title: 'Control LaTeX File Watcher',
      description:
        'List active LaTeX preview sessions or start, pause, stop, and tune debounce/throttle timings for automatic recompilation on file edits.',
      inputSchema: {
        action: z
          .enum(['status', 'start', 'pause', 'stop', 'list'])
          .describe('Watcher control action.'),
        projectId: z.string().optional().describe('Target projectId (defaults to active project).'),
        filePath: z.string().optional().describe('Target .tex file path if projectId is omitted.'),
        debounceMs: z
          .number()
          .int()
          .min(50)
          .max(10000)
          .optional()
          .describe('Quiet debounce window in milliseconds (50-10000).'),
        maxWaitMs: z
          .number()
          .int()
          .min(100)
          .max(30000)
          .optional()
          .describe('Maximum throttle wait ceiling in milliseconds (100-30000).'),
      },
    },
    async (args) => {
      try {
        if (args.action === 'list' || (args.action === 'status' && !args.projectId && !args.filePath)) {
          const projects = buildManager.listProjects().map((p) => ({
            ...p,
            previewUrl: httpServer.getPreviewUrl(p.projectId),
            activeViewerCount: httpServer.getActiveViewerCount(p.projectId),
          }));

          const text =
            projects.length === 0
              ? 'No active LaTeX projects registered.'
              : projects
                  .map(
                    (p) =>
                      `- ${p.name} (${p.projectId}): status=${p.status}, watch=${p.watchState} (debounce=${p.debounceMs}ms, maxWait=${p.maxWaitMs}ms), viewers=${p.activeViewerCount}, url=${p.previewUrl}`,
                  )
                  .join('\n');

          return {
            content: [{ type: 'text', text }],
            structuredContent: { projects },
          };
        }

        const resolved = resolveExistingProject(args.projectId, args.filePath);
        if (!resolved.project) {
          return errorToolResult(resolved.error ?? 'Project not found.');
        }

        let project = resolved.project;
        if (args.action === 'start' || args.action === 'pause' || args.action === 'stop') {
          const nextState: WatchState =
            args.action === 'start' ? 'running' : args.action === 'pause' ? 'paused' : 'stopped';
          project = await buildManager.setWatch(project.projectId, nextState, {
            debounceMs: args.debounceMs,
            maxWaitMs: args.maxWaitMs,
          });
        }

        const previewUrl = httpServer.getPreviewUrl(project.projectId);
        const activeViewerCount = httpServer.getActiveViewerCount(project.projectId);

        const text = [
          `Watcher ${args.action} for ${project.name} (${project.projectId})`,
          `- Watch state: ${project.watchState} (debounce=${project.debounceMs}ms, maxWait=${project.maxWaitMs}ms)`,
          `- Build status: ${project.status} | Viewers: ${activeViewerCount}`,
          `- Preview URL: ${previewUrl}`,
        ].join('\n');

        return {
          content: [{ type: 'text', text }],
          structuredContent: {
            projectId: project.projectId,
            name: project.name,
            watchState: project.watchState,
            debounceMs: project.debounceMs,
            maxWaitMs: project.maxWaitMs,
            status: project.status,
            previewUrl,
            activeViewerCount,
          },
        };
      } catch (err) {
        return errorToolResult(
          `latex_watch_control failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  );

  // 5. latex_clean
  mcpServer.registerTool(
    'latex_clean',
    {
      title: 'Clean Isolated Build Artifacts',
      description:
        'Clean isolated auxiliary build files (.aux, .toc, .bbl, .fdb_latexmk, etc.) in the cache directory to recover from corrupted auxiliary state without touching source files. Optionally triggers an immediate fresh recompile.',
      inputSchema: {
        projectId: z.string().optional().describe('Target projectId (defaults to active project).'),
        filePath: z.string().optional().describe('Target .tex file path if projectId is omitted.'),
        recompile: z
          .boolean()
          .optional()
          .describe('Immediately run a fresh compile after cleaning (default false).'),
      },
    },
    async (args) => {
      try {
        const resolved = resolveExistingProject(args.projectId, args.filePath);
        if (!resolved.project) {
          return errorToolResult(resolved.error ?? 'Project not found.');
        }

        const project = resolved.project;
        const cleanResult = await buildManager.clean(project.projectId, {
          recompile: args.recompile ?? false,
        });

        const lines: string[] = [
          `Cleaned isolated work directory for ${project.name} (${project.projectId})`,
          `- Removed files: ${cleanResult.cleanedFiles} | Clean generation: ${cleanResult.cleanGeneration}`,
        ];
        if (cleanResult.recompileResult) {
          const r = cleanResult.recompileResult;
          lines.push(
            `- Recompile build #${r.buildId}: ${r.status} (${r.durationMs}ms, ${r.totalErrors} error(s), ${r.totalWarnings} warning(s))`,
          );
        }

        return {
          content: [{ type: 'text', text: lines.join('\n') }],
          structuredContent: { ...cleanResult } as Record<string, unknown>,
        };
      } catch (err) {
        return errorToolResult(
          `latex_clean failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  );

  // 6. latex_check_environment
  mcpServer.registerTool(
    'latex_check_environment',
    {
      title: 'Check LaTeX Environment and Packages',
      description:
        'Check local LaTeX environment readiness in one call: probes latexmk, xelatex/pdflatex/lualatex, pdftoppm, pdfinfo, kpsewhich, and common (or project-specific) LaTeX packages, returning actionable repair commands for Windows, macOS, and Linux.',
      inputSchema: {
        filePath: z
          .string()
          .optional()
          .describe(
            'Optional path to a .tex file to also scan and verify external packages/classes used by that project.',
          ),
        projectId: z
          .string()
          .optional()
          .describe('Optional registered projectId whose root .tex dependencies should also be checked.'),
        packages: z
          .array(z.string().min(1).max(64))
          .max(50)
          .optional()
          .describe(
            'Optional additional LaTeX package or class names (e.g. ["siunitx", "algorithm2e", "IEEEtran.cls"]) to check via kpsewhich.',
          ),
        includeCommonPackages: z
          .boolean()
          .optional()
          .describe('Include the built-in common LaTeX package checklist (default true).'),
        platform: z
          .enum(['auto', 'windows', 'macos', 'linux', 'all'])
          .optional()
          .describe(
            'Target platform for text repair guidance: "auto" (current OS, default), "windows", "macos", "linux", or "all". structuredContent always includes all three platforms.',
          ),
      },
    },
    async (args) => {
      try {
        let rootTexPath: string | undefined;
        let projectRoot: string | undefined;

        if (args.projectId) {
          const project = buildManager.resolveProject({ projectId: args.projectId });
          if (!project) {
            return errorToolResult(
              `Unknown projectId "${args.projectId}". Omit projectId or pass filePath to scan a .tex file.`,
            );
          }
          rootTexPath = project.rootTexPath;
          projectRoot = project.projectRoot;
        } else if (args.filePath) {
          const detected = detectRootTex(args.filePath);
          rootTexPath = detected.rootTexPath;
          projectRoot = detected.projectRoot;
        }

        const requestedPlatform = args.platform ?? 'auto';
        const overridePlatform: TargetPlatform | undefined =
          requestedPlatform === 'auto' || requestedPlatform === 'all'
            ? undefined
            : requestedPlatform;

        const envResult = await checkLatexEnvironment({
          rootTexPath,
          projectRoot,
          packages: args.packages,
          includeCommonPackages: args.includeCommonPackages ?? true,
          platform: overridePlatform,
          logger: logger.child('env-check'),
        });

        // Refresh the live toolchain in BuildManager so newly installed binaries work without restart.
        buildManager.updateToolchain?.(envResult.toolchain);

        const displayPlatform: TargetPlatform | 'all' =
          requestedPlatform === 'all' ? 'all' : envResult.platform;
        const text = formatEnvironmentReportText(envResult, displayPlatform);

        return {
          content: [{ type: 'text', text }],
          structuredContent: { ...envResult } as Record<string, unknown>,
        };
      } catch (err) {
        logger.error('latex_check_environment failed', {
          error: err instanceof Error ? err.message : String(err),
        });
        return errorToolResult(
          `latex_check_environment failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  );
}
