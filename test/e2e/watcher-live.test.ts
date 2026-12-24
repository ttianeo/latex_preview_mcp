import { request as httpRequest, type ClientRequest } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BuildManager } from '../../src/build/build-manager.js';
import { probeToolchain } from '../../src/compiler/toolchain.js';
import { loadConfig } from '../../src/config.js';
import { PreviewHttpServer } from '../../src/server/http-server.js';
import { createLogger } from '../../src/utils/logger.js';

interface SseMessage {
  event: string;
  data: unknown;
}

function connectSse(urlStr: string): {
  events: SseMessage[];
  waitForEvent: (predicate: (msg: SseMessage) => boolean, timeoutMs?: number) => Promise<SseMessage>;
  close: () => void;
} {
  const url = new URL(urlStr);
  const events: SseMessage[] = [];
  const waiters: Array<{
    predicate: (msg: SseMessage) => boolean;
    resolve: (msg: SseMessage) => void;
  }> = [];

  let buffer = '';
  let req: ClientRequest | null = null;

  req = httpRequest(
    {
      hostname: url.hostname,
      port: Number(url.port),
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      headers: {
        Host: `${url.hostname}:${url.port}`,
        Accept: 'text/event-stream',
      },
    },
    (res) => {
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buffer += chunk.replace(/\r\n/g, '\n');
        let sepIndex = buffer.indexOf('\n\n');
        while (sepIndex >= 0) {
          const block = buffer.slice(0, sepIndex);
          buffer = buffer.slice(sepIndex + 2);
          sepIndex = buffer.indexOf('\n\n');

          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) {
            continue;
          }
          const rawData = dataLines.join('\n');
          let parsed: unknown = rawData;
          try {
            parsed = JSON.parse(rawData);
          } catch {
            // Keep string payload.
          }
          const msg: SseMessage = { event: eventName, data: parsed };
          events.push(msg);

          for (let i = waiters.length - 1; i >= 0; i -= 1) {
            const w = waiters[i]!;
            if (w.predicate(msg)) {
              waiters.splice(i, 1);
              w.resolve(msg);
            }
          }
        }
      });
    },
  );
  req.on('error', () => {
    // Ignore abort errors on close.
  });
  req.end();

  return {
    events,
    waitForEvent(predicate, timeoutMs = 30_000) {
      const existing = events.find(predicate);
      if (existing) {
        return Promise.resolve(existing);
      }
      return new Promise<SseMessage>((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`Timed out after ${timeoutMs}ms waiting for SSE event`));
        }, timeoutMs);
        waiters.push({
          predicate,
          resolve: (msg) => {
            clearTimeout(timer);
            resolve(msg);
          },
        });
      });
    },
    close() {
      req?.destroy();
    },
  };
}

describe('E2E: File watcher, live SSE push, HTTP Range PDF streaming, and AI coalescing', () => {
  const tempDirs: string[] = [];
  let buildManager: BuildManager | null = null;
  let httpServer: PreviewHttpServer | null = null;

  afterEach(async () => {
    if (httpServer) {
      await httpServer.close();
      httpServer = null;
    }
    if (buildManager) {
      await buildManager.dispose();
      buildManager = null;
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it(
    'pushes debounced watcher rebuild over SSE, streams PDF via HEAD & Range 206, and prevents duplicate echo rebuilds on immediate explicit compile',
    async () => {
      const baseTmp = mkdtempSync(join(tmpdir(), 'latex-e2e-watch-'));
      tempDirs.push(baseTmp);

      const projDir = join(baseTmp, 'proj');
      const dataDir = join(baseTmp, 'cache');
      mkdirSync(projDir, { recursive: true });

      const texPath = join(projDir, 'main.tex');
      writeFileSync(
        texPath,
        '\\documentclass{article}\n\\begin{document}\nVersion 1.\n\\end{document}\n',
        'utf8',
      );

      const config = loadConfig(
        ['--data-dir', dataDir, '--debounce-ms', '250', '--max-wait-ms', '1000'],
        {},
      );
      const logger = createLogger({ debug: false });
      const toolchain = await probeToolchain(logger);

      buildManager = new BuildManager(config, toolchain, logger);
      httpServer = new PreviewHttpServer({ config, buildManager, logger });
      const addr = await httpServer.start();

      const project = await buildManager.registerProject(texPath, {
        watch: true,
        debounceMs: 250,
        maxWaitMs: 1000,
      });

      const build1 = await buildManager.compile(project.projectId, { trigger: 'mcp' });
      expect(build1.status).toBe('succeeded');
      expect(build1.buildId).toBe(1);

      // Connect real SSE viewer
      const sse = connectSse(`${addr.baseUrl}/api/projects/${project.projectId}/events`);
      try {
        await sse.waitForEvent((m) => m.event === 'state', 5_000);
        expect(httpServer.getActiveViewerCount(project.projectId)).toBe(1);

        // Give chokidar a moment to finish initial scan before editing
        await new Promise((r) => setTimeout(r, 400));

        // 1) Edit file and verify watcher triggers debounced build #2 + SSE push
        writeFileSync(
          texPath,
          '\\documentclass{article}\n\\begin{document}\nVersion 2 from watcher.\n\\end{document}\n',
          'utf8',
        );

        const sseBuild2 = await sse.waitForEvent(
          (m) =>
            m.event === 'build_succeeded' &&
            typeof m.data === 'object' &&
            m.data !== null &&
            (m.data as { buildId?: number }).buildId === 2,
          45_000,
        );
        expect(sseBuild2).toBeDefined();

        // Verify HTTP HEAD and Range 206 on build #2 PDF
        const pdfUrl = `${addr.baseUrl}/api/projects/${project.projectId}/pdf?v=2`;
        const headResp = await fetch(pdfUrl, { method: 'HEAD' });
        expect(headResp.status).toBe(200);
        expect(headResp.headers.get('accept-ranges')).toBe('bytes');
        expect(headResp.headers.get('etag')).toBe('"2"');
        const contentLength = Number(headResp.headers.get('content-length'));
        expect(contentLength).toBeGreaterThan(1000);

        const rangeResp = await fetch(pdfUrl, { headers: { Range: 'bytes=0-1023' } });
        expect(rangeResp.status).toBe(206);
        const chunk = Buffer.from(await rangeResp.arrayBuffer());
        expect(chunk.length).toBe(1024);
        expect(chunk.subarray(0, 5).toString('ascii')).toBe('%PDF-');

        // 2) AI edit + immediate explicit compile: verify single compile & zero watcher echo rebuild
        let buildStartedCount = 0;
        const unsub = buildManager.onBuildEvent((ev) => {
          if (ev.type === 'build_started' && ev.projectId === project.projectId) {
            buildStartedCount += 1;
          }
        });

        writeFileSync(
          texPath,
          '\\documentclass{article}\n\\begin{document}\nVersion 3 immediate AI compile.\n\\end{document}\n',
          'utf8',
        );
        const build3 = await buildManager.compile(project.projectId, { trigger: 'mcp' });
        expect(build3.status).toBe('succeeded');
        expect(build3.buildId).toBe(3);

        // Wait longer than awaitWriteFinish (120ms) + debounceMs (250ms) + safety margin
        await new Promise((r) => setTimeout(r, 1200));
        unsub();

        expect(buildStartedCount).toBe(1);
        expect(buildManager.getProjectState(project.projectId)?.currentBuildId).toBe(3);
      } finally {
        sse.close();
      }
    },
    90_000,
  );
});
