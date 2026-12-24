import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { BuildManagerInterface, ServerConfig } from '../types.js';
import type { Logger } from '../utils/logger.js';
import { createRouteHandler } from './routes.js';
import { SseHub } from './sse-hub.js';

const LOOPBACK_HOST = '127.0.0.1';
const SAFE_READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface PreviewHttpServerDeps {
  config: ServerConfig;
  buildManager: BuildManagerInterface;
  logger: Logger;
}

export interface PreviewServerAddress {
  host: '127.0.0.1';
  port: number;
  baseUrl: string;
}

export class PreviewHttpServer {
  private readonly config: ServerConfig;
  private readonly buildManager: BuildManagerInterface;
  private readonly logger: Logger;
  private readonly sseHub: SseHub;
  private readonly server: Server;
  private readonly activeSockets = new Set<Socket>();
  private unsubscribeBuildEvents: (() => void) | null = null;
  private boundPort = 0;
  private started = false;
  private closed = false;

  constructor(deps: PreviewHttpServerDeps) {
    this.config = deps.config;
    this.buildManager = deps.buildManager;
    this.logger = deps.logger;
    this.sseHub = new SseHub(deps.logger.child('sse'));

    const handleRoute = createRouteHandler({
      buildManager: this.buildManager,
      sseHub: this.sseHub,
      logger: this.logger,
      getBaseUrl: () => this.getBaseUrl(),
      getPreviewUrl: (projectId) => this.getPreviewUrl(projectId),
      getPdfUrl: (projectId, buildId) => this.getPdfUrl(projectId, buildId),
    });

    this.server = createServer((req, res) => {
      void this.onRequest(req, res, handleRoute);
    });

    this.server.on('connection', (socket: Socket) => {
      this.activeSockets.add(socket);
      socket.once('close', () => {
        this.activeSockets.delete(socket);
      });
    });

    this.unsubscribeBuildEvents = this.buildManager.onBuildEvent((event) => {
      this.sseHub.broadcastBuildEvent(
        event,
        (projectId, buildId) => `/api/projects/${projectId}/pdf?v=${buildId}`,
        (projectId) => this.buildManager.getProjectState(projectId)?.lastGoodBuildId ?? null,
      );
    });
  }

  async start(): Promise<PreviewServerAddress> {
    if (this.started) {
      return {
        host: LOOPBACK_HOST,
        port: this.boundPort,
        baseUrl: this.getBaseUrl(),
      };
    }

    const desiredPort = this.config.port;
    try {
      await this.listenOnPort(desiredPort);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'EADDRINUSE' && desiredPort !== 0 && !this.config.strictPort) {
        this.logger.warn(
          `Port ${desiredPort} is already in use on ${LOOPBACK_HOST}; falling back to an ephemeral port`,
        );
        await this.listenOnPort(0);
      } else {
        throw err;
      }
    }

    const address = this.server.address() as AddressInfo | null;
    if (!address || typeof address.port !== 'number') {
      throw new Error('Failed to determine bound HTTP server port');
    }
    this.boundPort = address.port;
    this.started = true;

    this.logger.info('Loopback preview HTTP server listening', {
      baseUrl: this.getBaseUrl(),
    });

    return {
      host: LOOPBACK_HOST,
      port: this.boundPort,
      baseUrl: this.getBaseUrl(),
    };
  }

  getPort(): number {
    return this.boundPort;
  }

  getBaseUrl(): string {
    return `http://${LOOPBACK_HOST}:${this.boundPort}`;
  }

  getPreviewUrl(projectId: string): string {
    return `${this.getBaseUrl()}/p/${projectId}`;
  }

  getPdfUrl(projectId: string, buildId: number): string {
    return `${this.getBaseUrl()}/api/projects/${projectId}/pdf?v=${buildId}`;
  }

  getActiveViewerCount(projectId: string): number {
    return this.sseHub.getActiveViewerCount(projectId);
  }

  pushJumpToPage(projectId: string, page: number): void {
    this.sseHub.broadcastJump(projectId, page);
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;

    if (this.unsubscribeBuildEvents) {
      this.unsubscribeBuildEvents();
      this.unsubscribeBuildEvents = null;
    }

    this.sseHub.shutdown();

    for (const socket of [...this.activeSockets]) {
      try {
        socket.destroy();
      } catch {
        // Ignore socket destroy errors during shutdown.
      }
    }
    this.activeSockets.clear();

    if (!this.started) {
      return;
    }

    await new Promise<void>((resolveClose) => {
      this.server.close(() => resolveClose());
    });
  }

  private listenOnPort(port: number): Promise<void> {
    return new Promise((resolveListen, rejectListen) => {
      const onError = (err: Error) => {
        this.server.off('listening', onListening);
        rejectListen(err);
      };
      const onListening = () => {
        this.server.off('error', onError);
        resolveListen();
      };
      this.server.once('error', onError);
      this.server.once('listening', onListening);
      this.server.listen(port, LOOPBACK_HOST);
    });
  }

  private async onRequest(
    req: IncomingMessage,
    res: ServerResponse,
    handleRoute: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  ): Promise<void> {
    const expectedHost = `${LOOPBACK_HOST}:${this.boundPort}`;
    const rawHost = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
    if (rawHost !== expectedHost) {
      this.sendForbidden(res, `Invalid Host header (expected ${expectedHost})`);
      return;
    }

    const method = (req.method ?? 'GET').toUpperCase();
    if (!SAFE_READ_METHODS.has(method)) {
      const expectedOrigin = this.getBaseUrl();
      const rawOrigin =
        typeof req.headers.origin === 'string' ? req.headers.origin.trim().toLowerCase() : '';
      const xRequestedWith =
        typeof req.headers['x-requested-with'] === 'string'
          ? req.headers['x-requested-with'].trim().toLowerCase()
          : '';

      if (rawOrigin !== '' && rawOrigin !== expectedOrigin) {
        this.sendForbidden(res, 'Cross-origin request rejected');
        return;
      }

      const hasValidOrigin = rawOrigin === expectedOrigin;
      const hasCustomHeader = xRequestedWith === 'latex-preview';
      if (!hasValidOrigin && !hasCustomHeader) {
        this.sendForbidden(
          res,
          'Missing same-origin Origin header or X-Requested-With: latex-preview header',
        );
        return;
      }
    }

    try {
      await handleRoute(req, res);
    } catch (err) {
      this.logger.error('Unhandled HTTP route error', {
        method,
        url: req.url,
        error: err instanceof Error ? err.message : String(err),
      });
      if (!res.headersSent) {
        const body = JSON.stringify({ error: 'Internal server error' });
        res.writeHead(500, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Length': String(Buffer.byteLength(body)),
        });
        res.end(body);
      } else if (!res.destroyed) {
        res.destroy();
      }
    }
  }

  private sendForbidden(res: ServerResponse, message: string): void {
    const body = JSON.stringify({ error: message });
    res.writeHead(403, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': String(Buffer.byteLength(body)),
    });
    res.end(body);
  }
}
