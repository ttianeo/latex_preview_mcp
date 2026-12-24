import type { IncomingMessage, ServerResponse } from 'node:http';
import type { BuildEvent } from '../types.js';
import type { Logger } from '../utils/logger.js';

interface SseClient {
  id: number;
  projectId: string;
  res: ServerResponse;
}

const HEARTBEAT_INTERVAL_MS = 25_000;

export class SseHub {
  private readonly clientsByProject = new Map<string, Set<SseClient>>();
  private readonly allClients = new Set<SseClient>();
  private readonly logger: Logger;
  private nextClientId = 1;
  private nextEventId = 1;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(logger: Logger) {
    this.logger = logger;
    this.heartbeatTimer = setInterval(() => {
      this.sendHeartbeat();
    }, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref();
  }

  addClient(
    projectId: string,
    req: IncomingMessage,
    res: ServerResponse,
    initialStatePayload: Record<string, unknown>,
  ): void {
    if (this.closed) {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Server is shutting down' }));
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    res.flushHeaders?.();

    const client: SseClient = {
      id: this.nextClientId++,
      projectId,
      res,
    };

    let projectSet = this.clientsByProject.get(projectId);
    if (!projectSet) {
      projectSet = new Set<SseClient>();
      this.clientsByProject.set(projectId, projectSet);
    }
    projectSet.add(client);
    this.allClients.add(client);

    const cleanup = () => {
      this.removeClient(client);
    };
    req.once('close', cleanup);
    res.once('close', cleanup);
    res.once('error', cleanup);

    this.writeRaw(client, 'retry: 2000\n\n');
    this.writeEvent(client, 'state', initialStatePayload);

    this.logger.debug('SSE client connected', {
      projectId,
      clientId: client.id,
      activeViewerCount: this.getActiveViewerCount(projectId),
    });
  }

  getActiveViewerCount(projectId: string): number {
    return this.clientsByProject.get(projectId)?.size ?? 0;
  }

  getTotalViewerCount(): number {
    return this.allClients.size;
  }

  broadcast(projectId: string, eventName: string, payload: Record<string, unknown>): void {
    const clients = this.clientsByProject.get(projectId);
    if (!clients || clients.size === 0) {
      return;
    }
    const frame = this.formatEvent(eventName, payload);
    for (const client of [...clients]) {
      this.writeRaw(client, frame);
    }
  }

  broadcastJump(projectId: string, page: number): void {
    this.broadcast(projectId, 'jump', { projectId, page });
  }

  broadcastBuildEvent(
    event: BuildEvent,
    getPdfUrl: (projectId: string, buildId: number) => string,
    getLastGoodBuildId: (projectId: string) => number | null,
  ): void {
    switch (event.type) {
      case 'build_started':
        this.broadcast(event.projectId, 'build_started', {
          projectId: event.projectId,
          buildId: event.buildId,
          trigger: event.trigger,
          engine: event.engine,
          startedAt: event.startedAt,
        });
        break;
      case 'build_succeeded':
        this.broadcast(event.projectId, 'build_succeeded', {
          projectId: event.projectId,
          buildId: event.buildId,
          engine: event.result.engine,
          durationMs: event.result.durationMs,
          pageCount: event.result.pageCount,
          pdfSizeBytes: event.result.artifact?.sizeBytes ?? null,
          pdfUrl: event.result.artifact ? getPdfUrl(event.projectId, event.result.artifact.buildId) : null,
          totalErrors: event.result.totalErrors,
          totalWarnings: event.result.totalWarnings,
          diagnostics: event.result.diagnostics,
          notices: event.result.notices,
          completedAt: event.result.completedAt,
        });
        break;
      case 'build_failed': {
        const lastGoodBuildId = getLastGoodBuildId(event.projectId);
        this.broadcast(event.projectId, 'build_failed', {
          projectId: event.projectId,
          buildId: event.buildId,
          engine: event.result.engine,
          durationMs: event.result.durationMs,
          totalErrors: event.result.totalErrors,
          totalWarnings: event.result.totalWarnings,
          diagnostics: event.result.diagnostics,
          notices: event.result.notices,
          timedOut: event.result.timedOut,
          exitCode: event.result.exitCode,
          keptPreviousPdf: lastGoodBuildId !== null,
          lastGoodBuildId,
          completedAt: event.result.completedAt,
        });
        break;
      }
      case 'watch_changed':
        this.broadcast(event.projectId, 'watch_changed', {
          projectId: event.projectId,
          watchState: event.watchState,
          debounceMs: event.debounceMs,
          maxWaitMs: event.maxWaitMs,
        });
        break;
      case 'project_registered':
        break;
    }
  }

  shutdown(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    const frame = this.formatEvent('shutdown', { reason: 'server_shutdown' });
    for (const client of [...this.allClients]) {
      try {
        if (!client.res.destroyed && !client.res.writableEnded) {
          client.res.write(frame);
          client.res.end();
        }
      } catch {
        // Ignore errors while tearing down clients.
      }
      try {
        client.res.destroy();
      } catch {
        // Ignore destroy errors.
      }
      this.removeClient(client);
    }
    this.clientsByProject.clear();
    this.allClients.clear();
  }

  private sendHeartbeat(): void {
    if (this.allClients.size === 0) {
      return;
    }
    const frame = this.formatEvent('heartbeat', { ts: Date.now() });
    for (const client of [...this.allClients]) {
      this.writeRaw(client, frame);
    }
  }

  private formatEvent(eventName: string, payload: Record<string, unknown>): string {
    const id = this.nextEventId++;
    return `id: ${id}\nevent: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  }

  private writeEvent(client: SseClient, eventName: string, payload: Record<string, unknown>): void {
    this.writeRaw(client, this.formatEvent(eventName, payload));
  }

  private writeRaw(client: SseClient, chunk: string): void {
    if (client.res.destroyed || client.res.writableEnded) {
      this.removeClient(client);
      return;
    }
    try {
      client.res.write(chunk);
    } catch {
      try {
        client.res.destroy();
      } catch {
        // Ignore destroy error.
      }
      this.removeClient(client);
    }
  }

  private removeClient(client: SseClient): void {
    if (!this.allClients.delete(client)) {
      return;
    }
    const set = this.clientsByProject.get(client.projectId);
    if (set) {
      set.delete(client);
      if (set.size === 0) {
        this.clientsByProject.delete(client.projectId);
      }
    }
    this.logger.debug('SSE client disconnected', {
      projectId: client.projectId,
      clientId: client.id,
      activeViewerCount: this.getActiveViewerCount(client.projectId),
    });
  }
}
