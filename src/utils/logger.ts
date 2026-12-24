import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LoggerOptions {
  debug?: boolean;
  dataDir?: string;
  scope?: string;
}

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
  child(scope: string): Logger;
}

function serializeMeta(meta?: Record<string, unknown>): string {
  if (!meta || Object.keys(meta).length === 0) {
    return '';
  }
  try {
    return ` ${JSON.stringify(meta)}`;
  } catch {
    return ' [unserializable-meta]';
  }
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const debugEnabled = Boolean(options.debug);
  const logFilePath =
    debugEnabled && options.dataDir ? join(options.dataDir, 'logs', 'server.log') : undefined;
  let logDirEnsured = false;

  const write = (level: LogLevel, scope: string | undefined, message: string, meta?: Record<string, unknown>) => {
    if (level === 'debug' && !debugEnabled) {
      return;
    }
    const ts = new Date().toISOString();
    const tag = scope ? `[latex-preview-mcp:${scope}]` : '[latex-preview-mcp]';
    const line = `${ts} ${tag} [${level.toUpperCase()}] ${message}${serializeMeta(meta)}\n`;

    process.stderr.write(line);

    if (logFilePath) {
      try {
        if (!logDirEnsured && options.dataDir) {
          mkdirSync(join(options.dataDir, 'logs'), { recursive: true });
          logDirEnsured = true;
        }
        appendFileSync(logFilePath, line, 'utf8');
      } catch {
        // Fail open on debug file logging; stderr remains the primary diagnostic sink.
      }
    }
  };

  const makeScoped = (scope?: string): Logger => ({
    debug: (message, meta) => write('debug', scope, message, meta),
    info: (message, meta) => write('info', scope, message, meta),
    warn: (message, meta) => write('warn', scope, message, meta),
    error: (message, meta) => write('error', scope, message, meta),
    child: (childScope: string) => makeScoped(scope ? `${scope}.${childScope}` : childScope),
  });

  return makeScoped(options.scope);
}
