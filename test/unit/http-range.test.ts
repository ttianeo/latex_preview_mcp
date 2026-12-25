import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PreviewHttpServer } from '../../src/server/http-server.js';
import type {
  ArtifactRef,
  BuildEvent,
  BuildManagerInterface,
  BuildResult,
  CleanResult,
  DiagnosticsResult,
  ProjectState,
  ProjectSummary,
  ServerConfig,
  ToolchainInfo,
  WatchState,
} from '../../src/types.js';
import { createLogger } from '../../src/utils/logger.js';

interface RawHttpResponse {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

function sendRawRequest(options: {
  port: number;
  path: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<RawHttpResponse> {
  return new Promise((resolveReq, rejectReq) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port: options.port,
        path: options.path,
        method: options.method ?? 'GET',
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.once('end', () => {
          resolveReq({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.once('error', rejectReq);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

class MockBuildManager implements BuildManagerInterface {
  readonly projectId = 'main-abcdef123456';
  readonly pdfContent: Buffer;
  readonly pdfPath: string;
  watchState: WatchState = 'running';
  compileCalls = 0;
  private readonly listeners = new Set<(event: BuildEvent) => void>();

  constructor(tempDir: string) {
    this.pdfContent = Buffer.from('%PDF-1.7\n0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ\n%%EOF\n', 'utf8');
    this.pdfPath = join(tempDir, 'build-4.pdf');
    writeFileSync(this.pdfPath, this.pdfContent);
  }

  emitEvent(event: BuildEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  getToolchain(): ToolchainInfo {
    return {
      latexmk: { available: true },
      engines: {
        xelatex: { available: true },
        pdflatex: { available: true },
        lualatex: { available: true },
      },
      pdfinfo: { available: true },
      pdftoppm: { available: true },
    };
  }

  async registerProject(): Promise<ProjectState> {
    return this.getProjectState(this.projectId)!;
  }

  resolveProject(ref: { projectId?: string; filePath?: string }): ProjectState | null {
    if (ref.projectId === this.projectId) {
      return this.getProjectState(this.projectId);
    }
    return null;
  }

  listProjects(): ProjectSummary[] {
    const state = this.getProjectState(this.projectId)!;
    return [state];
  }

  getProjectState(projectId: string): ProjectState | null {
    if (projectId !== this.projectId) {
      return null;
    }
    return {
      projectId: this.projectId,
      name: 'main.tex',
      rootTexPath: 'D:\\mock\\main.tex',
      projectRoot: 'D:\\mock',
      engine: 'xelatex',
      requestedEngine: 'auto',
      status: 'succeeded',
      watchState: this.watchState,
      debounceMs: 400,
      maxWaitMs: 2000,
      currentBuildId: 4,
      lastGoodBuildId: 4,
      pageCount: 3,
      totalErrors: 0,
      totalWarnings: 0,
      lastBuildDurationMs: 500,
      lastBuildAt: new Date().toISOString(),
      notices: [],
      hasLatexmkrc: false,
      lastResult: null,
      lastDiagnostics: [],
      logPath: null,
    };
  }

  async compile(projectId: string): Promise<BuildResult> {
    this.compileCalls += 1;
    const now = new Date().toISOString();
    return {
      projectId,
      buildId: 4,
      status: 'succeeded',
      engine: 'xelatex',
      trigger: 'api',
      startedAt: now,
      completedAt: now,
      durationMs: 120,
      pageCount: 3,
      artifact: this.getArtifact(projectId, 4),
      diagnostics: [],
      totalErrors: 0,
      totalWarnings: 0,
      notices: [],
      reusedBuild: false,
      coalesced: false,
      logPath: '',
      exitCode: 0,
      timedOut: false,
    };
  }

  async setWatch(projectId: string, state: WatchState): Promise<ProjectState> {
    this.watchState = state;
    this.emitEvent({
      type: 'watch_changed',
      projectId,
      watchState: state,
      debounceMs: 400,
      maxWaitMs: 2000,
    });
    return this.getProjectState(projectId)!;
  }

  getArtifact(projectId: string, buildId?: number): ArtifactRef | null {
    if (projectId !== this.projectId) {
      return null;
    }
    if (buildId !== undefined && buildId !== 4) {
      return null;
    }
    return {
      projectId: this.projectId,
      buildId: 4,
      pdfPath: this.pdfPath,
      sizeBytes: this.pdfContent.length,
      createdAt: new Date().toISOString(),
    };
  }

  async getDiagnostics(projectId: string): Promise<DiagnosticsResult> {
    return {
      projectId,
      buildId: 4,
      status: 'succeeded',
      diagnostics: [],
      totalErrors: 0,
      totalWarnings: 0,
      notices: [],
    };
  }

  async readFullLog(): Promise<string | null> {
    return 'Mock log';
  }

  async clean(projectId: string): Promise<CleanResult> {
    return { projectId, cleanedFiles: 0, cleanGeneration: 1 };
  }

  onBuildEvent(listener: (event: BuildEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async dispose(): Promise<void> {
    this.listeners.clear();
  }
}

describe('PreviewHttpServer, HTTP Range, CSRF & SSE', () => {
  let tempDir: string;
  let buildManager: MockBuildManager;
  let httpServer: PreviewHttpServer;
  let port: number;

  beforeEach(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'latex-preview-http-test-'));
    buildManager = new MockBuildManager(tempDir);
    const config: ServerConfig = {
      dataDir: tempDir,
      port: 0,
      strictPort: false,
      openBrowser: 'never',
      shellEscapeMode: 'restricted',
      allowLatexmkrc: false,
      debounceMs: 400,
      maxWaitMs: 2000,
      compileTimeoutMs: 60000,
      debug: false,
    };
    httpServer = new PreviewHttpServer({
      config,
      buildManager,
      logger: createLogger({ debug: false }),
    });
    const addr = await httpServer.start();
    port = addr.port;
  });

  afterEach(async () => {
    await httpServer.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('enforces strict Host header validation against DNS rebinding', async () => {
    const badHost = await sendRawRequest({
      port,
      path: '/api/projects',
      headers: { Host: 'evil.example.com' },
    });
    expect(badHost.statusCode).toBe(403);

    const localhostHost = await sendRawRequest({
      port,
      path: '/api/projects',
      headers: { Host: `localhost:${port}` },
    });
    expect(localhostHost.statusCode).toBe(403);

    const validHost = await sendRawRequest({
      port,
      path: '/api/projects',
      headers: { Host: `127.0.0.1:${port}` },
    });
    expect(validHost.statusCode).toBe(200);
    const parsed = JSON.parse(validHost.body.toString('utf8')) as { projects: unknown[] };
    expect(parsed.projects).toHaveLength(1);
  });

  it('serves PDF with HEAD, full GET 200, Range 206, invalid Range 416, and evicted 404', async () => {
    const baseHeaders = { Host: `127.0.0.1:${port}` };
    const totalLen = buildManager.pdfContent.length;
    const pdfPath = `/api/projects/${buildManager.projectId}/pdf?v=4`;

    // HEAD 200
    const headResp = await sendRawRequest({
      port,
      method: 'HEAD',
      path: pdfPath,
      headers: baseHeaders,
    });
    expect(headResp.statusCode).toBe(200);
    expect(headResp.headers['content-type']).toBe('application/pdf');
    expect(headResp.headers['accept-ranges']).toBe('bytes');
    expect(headResp.headers['content-length']).toBe(String(totalLen));
    expect(headResp.headers['etag']).toBe('"4"');
    expect(headResp.headers['x-content-type-options']).toBe('nosniff');
    expect(String(headResp.headers['cache-control'])).toContain('no-store');
    expect(headResp.body.length).toBe(0);

    // GET 200
    const fullResp = await sendRawRequest({
      port,
      path: pdfPath,
      headers: baseHeaders,
    });
    expect(fullResp.statusCode).toBe(200);
    expect(fullResp.body.equals(buildManager.pdfContent)).toBe(true);

    // GET Range: bytes=0-9 -> 206
    const rangeStartEnd = await sendRawRequest({
      port,
      path: pdfPath,
      headers: { ...baseHeaders, Range: 'bytes=0-9' },
    });
    expect(rangeStartEnd.statusCode).toBe(206);
    expect(rangeStartEnd.headers['content-range']).toBe(`bytes 0-9/${totalLen}`);
    expect(rangeStartEnd.headers['content-length']).toBe('10');
    expect(rangeStartEnd.body.equals(buildManager.pdfContent.subarray(0, 10))).toBe(true);

    // GET Range: bytes=10- -> 206
    const rangeOpenEnd = await sendRawRequest({
      port,
      path: pdfPath,
      headers: { ...baseHeaders, Range: 'bytes=10-' },
    });
    expect(rangeOpenEnd.statusCode).toBe(206);
    expect(rangeOpenEnd.headers['content-range']).toBe(`bytes 10-${totalLen - 1}/${totalLen}`);
    expect(rangeOpenEnd.body.equals(buildManager.pdfContent.subarray(10))).toBe(true);

    // GET Range: bytes=-6 -> 206
    const rangeSuffix = await sendRawRequest({
      port,
      path: pdfPath,
      headers: { ...baseHeaders, Range: 'bytes=-6' },
    });
    expect(rangeSuffix.statusCode).toBe(206);
    expect(rangeSuffix.body.equals(buildManager.pdfContent.subarray(totalLen - 6))).toBe(true);

    // Invalid / unsatisfiable ranges -> 416
    const rangeOob = await sendRawRequest({
      port,
      path: pdfPath,
      headers: { ...baseHeaders, Range: `bytes=${totalLen}-` },
    });
    expect(rangeOob.statusCode).toBe(416);
    expect(rangeOob.headers['content-range']).toBe(`bytes */${totalLen}`);

    const rangeInverted = await sendRawRequest({
      port,
      path: pdfPath,
      headers: { ...baseHeaders, Range: 'bytes=20-10' },
    });
    expect(rangeInverted.statusCode).toBe(416);

    // Evicted buildId -> 404 with latestBuildId
    const evicted = await sendRawRequest({
      port,
      path: `/api/projects/${buildManager.projectId}/pdf?v=1`,
      headers: baseHeaders,
    });
    expect(evicted.statusCode).toBe(404);
    const evictedJson = JSON.parse(evicted.body.toString('utf8')) as { latestBuildId: number };
    expect(evictedJson.latestBuildId).toBe(4);
  });

  it('enforces CSRF Origin or X-Requested-With header on mutating POST routes', async () => {
    const compilePath = `/api/projects/${buildManager.projectId}/compile`;

    // Missing both Origin and X-Requested-With -> 403
    const noHeaders = await sendRawRequest({
      port,
      method: 'POST',
      path: compilePath,
      headers: {
        Host: `127.0.0.1:${port}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ force: true }),
    });
    expect(noHeaders.statusCode).toBe(403);

    // Cross-origin Origin -> 403 even with X-Requested-With
    const badOrigin = await sendRawRequest({
      port,
      method: 'POST',
      path: compilePath,
      headers: {
        Host: `127.0.0.1:${port}`,
        Origin: 'https://evil.example',
        'X-Requested-With': 'latex-preview',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ force: true }),
    });
    expect(badOrigin.statusCode).toBe(403);

    // Same-origin Origin -> 200
    const sameOrigin = await sendRawRequest({
      port,
      method: 'POST',
      path: compilePath,
      headers: {
        Host: `127.0.0.1:${port}`,
        Origin: `http://127.0.0.1:${port}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ force: true }),
    });
    expect(sameOrigin.statusCode).toBe(200);

    // Custom header without Origin (webview-friendly) -> 200
    const customHeader = await sendRawRequest({
      port,
      method: 'POST',
      path: `/api/projects/${buildManager.projectId}/watch`,
      headers: {
        Host: `127.0.0.1:${port}`,
        'X-Requested-With': 'latex-preview',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ state: 'paused' }),
    });
    expect(customHeader.statusCode).toBe(200);
    expect(buildManager.watchState).toBe('paused');
    expect(buildManager.compileCalls).toBe(1);
  });

  it('serves IDE-webview-compatible viewer HTML and offline PDF.js assets', async () => {
    const baseHeaders = { Host: `127.0.0.1:${port}` };

    const viewerResp = await sendRawRequest({
      port,
      path: `/p/${buildManager.projectId}`,
      headers: baseHeaders,
    });
    expect(viewerResp.statusCode).toBe(200);
    expect(viewerResp.headers['x-frame-options']).toBeUndefined();
    const csp = String(viewerResp.headers['content-security-policy'] ?? '');
    expect(csp).not.toContain("frame-ancestors 'none'");
    expect(viewerResp.body.toString('utf8')).toContain('/assets/viewer/viewer.js');

    const pdfjsResp = await sendRawRequest({
      port,
      method: 'HEAD',
      path: '/assets/pdfjs/pdf.min.mjs',
      headers: baseHeaders,
    });
    expect(pdfjsResp.statusCode).toBe(200);

    const workerResp = await sendRawRequest({
      port,
      method: 'HEAD',
      path: '/assets/pdfjs/pdf.worker.min.mjs',
      headers: baseHeaders,
    });
    expect(workerResp.statusCode).toBe(200);

    const wasmResp = await sendRawRequest({
      port,
      method: 'HEAD',
      path: '/assets/pdfjs/wasm/qcms_bg.wasm',
      headers: baseHeaders,
    });
    expect(wasmResp.statusCode).toBe(200);
    expect(wasmResp.headers['content-type']).toBe('application/wasm');

    const iccResp = await sendRawRequest({
      port,
      method: 'HEAD',
      path: '/assets/pdfjs/iccs/CGATS001Compat-v2-micro.icc',
      headers: baseHeaders,
    });
    expect(iccResp.statusCode).toBe(200);

    const traversal = await sendRawRequest({
      port,
      path: '/assets/pdfjs/..%2Fpackage.json',
      headers: baseHeaders,
    });
    expect(traversal.statusCode).toBe(404);

    const basecoatResp = await sendRawRequest({
      port,
      method: 'HEAD',
      path: '/assets/basecoat/basecoat.min.js',
      headers: baseHeaders,
    });
    expect(basecoatResp.statusCode).toBe(200);

    const basecoatTraversal = await sendRawRequest({
      port,
      path: '/assets/basecoat/..%2Fpackage.json',
      headers: baseHeaders,
    });
    expect(basecoatTraversal.statusCode).toBe(404);
  });

  it('tracks SSE activeViewerCount, pushes events, and closes cleanly without hanging', async () => {
    expect(httpServer.getActiveViewerCount(buildManager.projectId)).toBe(0);

    const receivedChunks: string[] = [];
    const sseReq = httpRequest({
      hostname: '127.0.0.1',
      port,
      path: `/api/projects/${buildManager.projectId}/events`,
      method: 'GET',
      headers: { Host: `127.0.0.1:${port}` },
    });

    await new Promise<void>((resolveConnected, rejectConnected) => {
      sseReq.once('error', rejectConnected);
      sseReq.once('response', (res) => {
        expect(res.statusCode).toBe(200);
        expect(String(res.headers['content-type'])).toContain('text/event-stream');
        res.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf8');
          receivedChunks.push(text);
          if (receivedChunks.join('').includes('event: state')) {
            resolveConnected();
          }
        });
      });
      sseReq.end();
    });

    expect(httpServer.getActiveViewerCount(buildManager.projectId)).toBe(1);

    httpServer.pushJumpToPage(buildManager.projectId, 2);
    buildManager.emitEvent({
      type: 'build_started',
      projectId: buildManager.projectId,
      buildId: 5,
      trigger: 'watch',
      engine: 'xelatex',
      startedAt: new Date().toISOString(),
    });

    await new Promise((r) => setTimeout(r, 80));
    const joined = receivedChunks.join('');
    expect(joined).toContain('event: jump');
    expect(joined).toContain('"page":2');
    expect(joined).toContain('event: build_started');

    sseReq.destroy();
    await new Promise((r) => setTimeout(r, 80));
    expect(httpServer.getActiveViewerCount(buildManager.projectId)).toBe(0);
  });
});
