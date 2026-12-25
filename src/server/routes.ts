import { createReadStream, existsSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BuildManagerInterface, ProjectState, WatchState } from '../types.js';
import type { Logger } from '../utils/logger.js';
import { isPathInside } from '../utils/paths.js';
import type { SseHub } from './sse-hub.js';

const PROJECT_ID_REGEX = /^[a-z0-9-]+$/;
const MAX_JSON_BODY_BYTES = 16 * 1024;

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.bcmap': 'application/octet-stream',
  '.icc': 'application/vnd.iccprofile',
  '.pfb': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.map': 'application/json; charset=utf-8',
};

export interface RouteContext {
  buildManager: BuildManagerInterface;
  sseHub: SseHub;
  logger: Logger;
  getBaseUrl: () => string;
  getPreviewUrl: (projectId: string) => string;
  getPdfUrl: (projectId: string, buildId: number) => string;
}

interface AssetRoots {
  viewerDir: string;
  pdfjsBundledDir: string | null;
  pdfjsNodeModulesDir: string | null;
  basecoatBundledDir: string | null;
  basecoatNodeModulesDir: string | null;
}

function resolveAssetRoots(): AssetRoots {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const candidateRoots = [
    currentDir,
    resolve(currentDir, '..'),
    resolve(currentDir, '..', '..'),
    resolve(currentDir, '..', '..', '..'),
  ];

  let viewerDir = resolve(currentDir, 'assets', 'viewer');
  for (const base of candidateRoots) {
    const distViewer = resolve(base, 'assets', 'viewer');
    if (existsSync(resolve(distViewer, 'viewer.html'))) {
      viewerDir = distViewer;
      break;
    }
    const distSubViewer = resolve(base, 'dist', 'assets', 'viewer');
    if (existsSync(resolve(distSubViewer, 'viewer.html'))) {
      viewerDir = distSubViewer;
      break;
    }
    const srcWeb = resolve(base, 'web');
    if (existsSync(resolve(srcWeb, 'viewer.html'))) {
      viewerDir = srcWeb;
      break;
    }
  }

  let pdfjsBundledDir: string | null = null;
  let pdfjsNodeModulesDir: string | null = null;
  let basecoatBundledDir: string | null = null;
  let basecoatNodeModulesDir: string | null = null;
  for (const base of candidateRoots) {
    const directPdfjs = resolve(base, 'assets', 'pdfjs');
    if (!pdfjsBundledDir && existsSync(resolve(directPdfjs, 'pdf.min.mjs'))) {
      pdfjsBundledDir = directPdfjs;
    }
    const distPdfjs = resolve(base, 'dist', 'assets', 'pdfjs');
    if (!pdfjsBundledDir && existsSync(resolve(distPdfjs, 'pdf.min.mjs'))) {
      pdfjsBundledDir = distPdfjs;
    }
    const nmPdfjs = resolve(base, 'node_modules', 'pdfjs-dist');
    if (!pdfjsNodeModulesDir && existsSync(resolve(nmPdfjs, 'build', 'pdf.min.mjs'))) {
      pdfjsNodeModulesDir = nmPdfjs;
    }

    const directBasecoat = resolve(base, 'assets', 'basecoat');
    if (!basecoatBundledDir && existsSync(resolve(directBasecoat, 'basecoat.min.js'))) {
      basecoatBundledDir = directBasecoat;
    }
    const distBasecoat = resolve(base, 'dist', 'assets', 'basecoat');
    if (!basecoatBundledDir && existsSync(resolve(distBasecoat, 'basecoat.min.js'))) {
      basecoatBundledDir = distBasecoat;
    }
    const nmBasecoat = resolve(base, 'node_modules', 'basecoat-css', 'dist', 'js');
    if (!basecoatNodeModulesDir && existsSync(resolve(nmBasecoat, 'basecoat.min.js'))) {
      basecoatNodeModulesDir = nmBasecoat;
    }
  }

  return {
    viewerDir,
    pdfjsBundledDir,
    pdfjsNodeModulesDir,
    basecoatBundledDir,
    basecoatNodeModulesDir,
  };
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': String(Buffer.byteLength(payload)),
    ...extraHeaders,
  });
  res.end(payload);
}

function sendText(
  res: ServerResponse,
  statusCode: number,
  body: string,
  contentType = 'text/plain; charset=utf-8',
): void {
  res.writeHead(statusCode, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': String(Buffer.byteLength(body)),
  });
  res.end(body);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        req.destroy();
        rejectBody(new Error('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });

    req.once('error', rejectBody);
    req.once('end', () => {
      if (chunks.length === 0) {
        resolveBody({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolveBody({});
        return;
      }
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          resolveBody(parsed as Record<string, unknown>);
        } else {
          rejectBody(new Error('Expected JSON object body'));
        }
      } catch {
        rejectBody(new Error('Invalid JSON body'));
      }
    });
  });
}

function parseSingleByteRange(
  rangeHeader: string,
  totalSize: number,
): { ok: true; start: number; end: number } | { ok: false } {
  const trimmed = rangeHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bytes=')) {
    return { ok: false };
  }
  const spec = trimmed.slice(6).trim();
  if (!spec || spec.includes(',')) {
    return { ok: false };
  }
  const dashIdx = spec.indexOf('-');
  if (dashIdx === -1) {
    return { ok: false };
  }
  const startRaw = spec.slice(0, dashIdx).trim();
  const endRaw = spec.slice(dashIdx + 1).trim();

  if (totalSize <= 0) {
    return { ok: false };
  }

  if (startRaw === '') {
    // Suffix range: bytes=-N
    if (!/^\d+$/.test(endRaw)) {
      return { ok: false };
    }
    const suffixLen = Number.parseInt(endRaw, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
      return { ok: false };
    }
    const start = Math.max(0, totalSize - suffixLen);
    return { ok: true, start, end: totalSize - 1 };
  }

  if (!/^\d+$/.test(startRaw)) {
    return { ok: false };
  }
  const start = Number.parseInt(startRaw, 10);
  if (!Number.isFinite(start) || start < 0 || start >= totalSize) {
    return { ok: false };
  }

  if (endRaw === '') {
    return { ok: true, start, end: totalSize - 1 };
  }

  if (!/^\d+$/.test(endRaw)) {
    return { ok: false };
  }
  const parsedEnd = Number.parseInt(endRaw, 10);
  if (!Number.isFinite(parsedEnd) || parsedEnd < start) {
    return { ok: false };
  }
  const end = Math.min(parsedEnd, totalSize - 1);
  return { ok: true, start, end };
}

function sanitizeDownloadFilename(name: string): string {
  const cleaned = name
    .replace(/\.tex$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'preview';
}

function buildStatusPayload(state: ProjectState, ctx: RouteContext): Record<string, unknown> {
  const activeViewerCount = ctx.sseHub.getActiveViewerCount(state.projectId);
  const lastGoodBuildId = state.lastGoodBuildId;
  return {
    projectId: state.projectId,
    name: state.name,
    rootTexPath: state.rootTexPath,
    projectRoot: state.projectRoot,
    engine: state.engine,
    requestedEngine: state.requestedEngine,
    status: state.status,
    watchState: state.watchState,
    debounceMs: state.debounceMs,
    maxWaitMs: state.maxWaitMs,
    currentBuildId: state.currentBuildId,
    lastGoodBuildId,
    hasPdf: lastGoodBuildId !== null,
    pageCount: state.pageCount,
    totalErrors: state.totalErrors,
    totalWarnings: state.totalWarnings,
    lastBuildDurationMs: state.lastBuildDurationMs,
    lastBuildAt: state.lastBuildAt,
    notices: state.notices,
    hasLatexmkrc: state.hasLatexmkrc,
    diagnostics: state.lastDiagnostics,
    previewUrl: ctx.getPreviewUrl(state.projectId),
    pdfUrl: lastGoodBuildId !== null ? ctx.getPdfUrl(state.projectId, lastGoodBuildId) : null,
    activeViewerCount,
  };
}

function serveStaticFile(
  req: IncomingMessage,
  res: ServerResponse,
  filePath: string,
  cacheControl: string,
): void {
  if (!existsSync(filePath)) {
    sendText(res, 404, 'Not Found');
    return;
  }
  let stats;
  try {
    stats = statSync(filePath);
    if (!stats.isFile()) {
      sendText(res, 404, 'Not Found');
      return;
    }
  } catch {
    sendText(res, 404, 'Not Found');
    return;
  }

  const ext = extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': String(stats.size),
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = createReadStream(filePath);
  res.once('close', () => {
    if (!stream.destroyed) {
      stream.destroy();
    }
  });
  stream.once('error', () => {
    if (!res.headersSent) {
      sendText(res, 500, 'Failed to read static asset');
    } else if (!res.destroyed) {
      res.destroy();
    }
  });
  stream.pipe(res);
}

function resolvePdfjsAssetFile(relPath: string, roots: AssetRoots): string | null {
  if (!relPath || relPath.includes('\0') || relPath.includes('..') || relPath.includes('\\')) {
    return null;
  }

  if (roots.pdfjsBundledDir) {
    const candidate = resolve(roots.pdfjsBundledDir, relPath);
    if (isPathInside(roots.pdfjsBundledDir, candidate) && existsSync(candidate)) {
      return candidate;
    }
  }

  if (roots.pdfjsNodeModulesDir) {
    let mappedRel = relPath;
    if (relPath === 'pdf.min.mjs' || relPath === 'pdf.worker.min.mjs') {
      mappedRel = `build/${relPath}`;
    }
    const candidate = resolve(roots.pdfjsNodeModulesDir, mappedRel);
    if (isPathInside(roots.pdfjsNodeModulesDir, candidate) && existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

function resolveBasecoatAssetFile(relPath: string, roots: AssetRoots): string | null {
  if (!relPath || relPath.includes('\0') || relPath.includes('..') || relPath.includes('\\')) {
    return null;
  }

  if (roots.basecoatBundledDir) {
    const candidate = resolve(roots.basecoatBundledDir, relPath);
    if (isPathInside(roots.basecoatBundledDir, candidate) && existsSync(candidate)) {
      return candidate;
    }
  }

  if (roots.basecoatNodeModulesDir) {
    const candidate = resolve(roots.basecoatNodeModulesDir, relPath);
    if (isPathInside(roots.basecoatNodeModulesDir, candidate) && existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

export function createRouteHandler(ctx: RouteContext) {
  const assetRoots = resolveAssetRoots();

  return async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    const rawUrl = req.url ?? '/';
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl, ctx.getBaseUrl());
    } catch {
      sendJson(res, 400, { error: 'Malformed URL' });
      return;
    }

    const pathname = parsedUrl.pathname;

    // 1. Root hub or auto-redirect when exactly 1 project is active
    if (pathname === '/' && (method === 'GET' || method === 'HEAD')) {
      const showHub = parsedUrl.searchParams.get('hub') === '1';
      const projects = ctx.buildManager.listProjects();
      const onlyProject = projects.length === 1 ? projects[0] : undefined;
      if (!showHub && onlyProject) {
        res.writeHead(302, {
          Location: `/p/${onlyProject.projectId}`,
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        });
        res.end();
        return;
      }
      serveStaticFile(
        req,
        res,
        resolve(assetRoots.viewerDir, 'hub.html'),
        'no-store, no-cache, must-revalidate',
      );
      return;
    }

    // 2. Viewer page: GET /p/:projectId
    const pageMatch = /^\/p\/([a-z0-9-]+)$/.exec(pathname);
    if (pageMatch && (method === 'GET' || method === 'HEAD')) {
      serveStaticFile(
        req,
        res,
        resolve(assetRoots.viewerDir, 'viewer.html'),
        'no-store, no-cache, must-revalidate',
      );
      return;
    }

    // 3. Local static assets: /assets/viewer/* and /assets/pdfjs/*
    if (pathname.startsWith('/assets/viewer/') && (method === 'GET' || method === 'HEAD')) {
      const rel = decodeURIComponent(pathname.slice('/assets/viewer/'.length));
      if (!rel || rel.includes('\0') || rel.includes('..') || rel.includes('\\')) {
        sendText(res, 400, 'Invalid asset path');
        return;
      }
      const candidate = resolve(assetRoots.viewerDir, rel);
      if (!isPathInside(assetRoots.viewerDir, candidate)) {
        sendText(res, 403, 'Forbidden');
        return;
      }
      serveStaticFile(req, res, candidate, 'no-cache');
      return;
    }

    if (pathname.startsWith('/assets/pdfjs/') && (method === 'GET' || method === 'HEAD')) {
      let rel: string;
      try {
        rel = decodeURIComponent(pathname.slice('/assets/pdfjs/'.length));
      } catch {
        sendText(res, 400, 'Invalid asset encoding');
        return;
      }
      const filePath = resolvePdfjsAssetFile(rel, assetRoots);
      if (!filePath) {
        sendText(res, 404, 'PDF.js asset not found');
        return;
      }
      serveStaticFile(req, res, filePath, 'public, max-age=3600');
      return;
    }

    if (pathname.startsWith('/assets/basecoat/') && (method === 'GET' || method === 'HEAD')) {
      let rel: string;
      try {
        rel = decodeURIComponent(pathname.slice('/assets/basecoat/'.length));
      } catch {
        sendText(res, 400, 'Invalid asset encoding');
        return;
      }
      const filePath = resolveBasecoatAssetFile(rel, assetRoots);
      if (!filePath) {
        sendText(res, 404, 'Basecoat asset not found');
        return;
      }
      serveStaticFile(req, res, filePath, 'public, max-age=3600');
      return;
    }

    // 4. API: list projects
    if (pathname === '/api/projects' && method === 'GET') {
      const projects = ctx.buildManager.listProjects().map((p) => ({
        ...p,
        previewUrl: ctx.getPreviewUrl(p.projectId),
        pdfUrl: p.lastGoodBuildId !== null ? ctx.getPdfUrl(p.projectId, p.lastGoodBuildId) : null,
        activeViewerCount: ctx.sseHub.getActiveViewerCount(p.projectId),
      }));
      sendJson(res, 200, { projects });
      return;
    }

    // 5. Project-scoped API routes
    const apiMatch = /^\/api\/projects\/([a-z0-9-]+)\/(status|pdf|events|compile|watch)$/.exec(
      pathname,
    );
    if (apiMatch) {
      const projectId = apiMatch[1] ?? '';
      const action = apiMatch[2] ?? '';

      if (!PROJECT_ID_REGEX.test(projectId)) {
        sendJson(res, 400, { error: 'Invalid projectId' });
        return;
      }

      const projectState = ctx.buildManager.getProjectState(projectId);
      if (!projectState) {
        sendJson(res, 404, { error: `Project not found: ${projectId}` });
        return;
      }

      if (action === 'status' && method === 'GET') {
        sendJson(res, 200, buildStatusPayload(projectState, ctx));
        return;
      }

      if (action === 'events' && method === 'GET') {
        ctx.sseHub.addClient(projectId, req, res, buildStatusPayload(projectState, ctx));
        return;
      }

      if (action === 'pdf' && (method === 'GET' || method === 'HEAD')) {
        const versionParam = parsedUrl.searchParams.get('v');
        let requestedBuildId: number | undefined;
        if (versionParam !== null && versionParam !== '') {
          if (!/^\d+$/.test(versionParam)) {
            sendJson(res, 400, { error: `Invalid build version parameter: ${versionParam}` });
            return;
          }
          requestedBuildId = Number.parseInt(versionParam, 10);
          if (!Number.isInteger(requestedBuildId) || requestedBuildId <= 0) {
            sendJson(res, 400, { error: `Invalid build version parameter: ${versionParam}` });
            return;
          }
        }

        const artifact = ctx.buildManager.getArtifact(projectId, requestedBuildId);
        if (!artifact) {
          sendJson(res, 404, {
            error:
              requestedBuildId !== undefined
                ? `PDF build #${requestedBuildId} not found or evicted`
                : 'No compiled PDF artifact available yet',
            latestBuildId: projectState.lastGoodBuildId,
          });
          return;
        }

        let fileSize: number;
        try {
          const stats = statSync(artifact.pdfPath);
          if (!stats.isFile()) {
            sendJson(res, 404, {
              error: 'Artifact file unavailable',
              latestBuildId: projectState.lastGoodBuildId,
            });
            return;
          }
          fileSize = stats.size;
        } catch {
          sendJson(res, 404, {
            error: `PDF build #${artifact.buildId} is no longer on disk`,
            latestBuildId: projectState.lastGoodBuildId,
          });
          return;
        }

        const headers: Record<string, string> = {
          'Content-Type': 'application/pdf',
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          ETag: `"${artifact.buildId}"`,
          'X-Content-Type-Options': 'nosniff',
        };

        if (parsedUrl.searchParams.get('download') === '1') {
          const filename = `${sanitizeDownloadFilename(projectState.name)}.pdf`;
          headers['Content-Disposition'] = `attachment; filename="${filename}"`;
        }

        const rangeHeader = req.headers.range;
        if (typeof rangeHeader === 'string' && rangeHeader.trim() !== '') {
          const parsedRange = parseSingleByteRange(rangeHeader, fileSize);
          if (!parsedRange.ok) {
            res.writeHead(416, {
              ...headers,
              'Content-Range': `bytes */${fileSize}`,
              'Content-Length': '0',
            });
            res.end();
            return;
          }

          const { start, end } = parsedRange;
          const chunkLen = end - start + 1;
          res.writeHead(206, {
            ...headers,
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Content-Length': String(chunkLen),
          });

          if (method === 'HEAD') {
            res.end();
            return;
          }

          const stream = createReadStream(artifact.pdfPath, { start, end });
          res.once('close', () => {
            if (!stream.destroyed) {
              stream.destroy();
            }
          });
          stream.once('error', (err) => {
            ctx.logger.warn('Failed streaming PDF range', {
              projectId,
              buildId: artifact.buildId,
              error: err.message,
            });
            if (!res.destroyed) {
              res.destroy();
            }
          });
          stream.pipe(res);
          return;
        }

        res.writeHead(200, {
          ...headers,
          'Content-Length': String(fileSize),
        });

        if (method === 'HEAD') {
          res.end();
          return;
        }

        const stream = createReadStream(artifact.pdfPath);
        res.once('close', () => {
          if (!stream.destroyed) {
            stream.destroy();
          }
        });
        stream.once('error', (err) => {
          ctx.logger.warn('Failed streaming PDF', {
            projectId,
            buildId: artifact.buildId,
            error: err.message,
          });
          if (!res.destroyed) {
            res.destroy();
          }
        });
        stream.pipe(res);
        return;
      }

      if (action === 'compile' && method === 'POST') {
        let body: Record<string, unknown>;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request body' });
          return;
        }

        const force = typeof body['force'] === 'boolean' ? body['force'] : true;
        try {
          const result = await ctx.buildManager.compile(projectId, {
            trigger: 'api',
            force,
          });
          sendJson(res, 200, {
            projectId,
            buildId: result.buildId,
            status: result.status,
            durationMs: result.durationMs,
            pageCount: result.pageCount,
            totalErrors: result.totalErrors,
            totalWarnings: result.totalWarnings,
            pdfUrl: result.artifact ? ctx.getPdfUrl(projectId, result.artifact.buildId) : null,
          });
        } catch (err) {
          sendJson(res, 500, {
            error: err instanceof Error ? err.message : 'Compilation failed unexpectedly',
          });
        }
        return;
      }

      if (action === 'watch' && method === 'POST') {
        let body: Record<string, unknown>;
        try {
          body = await readJsonBody(req);
        } catch (err) {
          sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request body' });
          return;
        }

        let targetState: WatchState | undefined;
        if (
          body['state'] === 'running' ||
          body['state'] === 'paused' ||
          body['state'] === 'stopped'
        ) {
          targetState = body['state'];
        } else if (typeof body['enabled'] === 'boolean') {
          targetState = body['enabled'] ? 'running' : 'paused';
        }

        if (!targetState) {
          sendJson(res, 400, {
            error: 'Provide either "state" ("running"|"paused"|"stopped") or boolean "enabled"',
          });
          return;
        }

        const debounceMs =
          typeof body['debounceMs'] === 'number' && Number.isInteger(body['debounceMs'])
            ? body['debounceMs']
            : undefined;
        const maxWaitMs =
          typeof body['maxWaitMs'] === 'number' && Number.isInteger(body['maxWaitMs'])
            ? body['maxWaitMs']
            : undefined;

        try {
          const updated = await ctx.buildManager.setWatch(projectId, targetState, {
            debounceMs,
            maxWaitMs,
          });
          sendJson(res, 200, buildStatusPayload(updated, ctx));
        } catch (err) {
          sendJson(res, 500, {
            error: err instanceof Error ? err.message : 'Failed to update watch state',
          });
        }
        return;
      }

      sendJson(res, 405, { error: `Method ${method} not allowed for ${pathname}` });
      return;
    }

    sendJson(res, 404, { error: `Not Found: ${pathname}` });
  };
}
