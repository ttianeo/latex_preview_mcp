import chokidar, { type FSWatcher } from 'chokidar';
import { basename, relative } from 'node:path';
import type { Logger } from '../utils/logger.js';
import { toForwardSlashes } from '../utils/paths.js';
import {
  computeFileFingerprint,
  isIgnoredDirectoryName,
  isWatchedSourceFile,
} from './snapshot.js';

export type WatchChangeKind = 'add' | 'change' | 'unlink';

export interface WatchChangeEvent {
  kind: WatchChangeKind;
  filePath: string;
  relPath: string;
}

export interface ProjectWatcherOptions {
  projectRoot: string;
  allowLatexmkrc: boolean;
  logger: Logger;
  onChange: (event: WatchChangeEvent) => void;
}

export class ProjectWatcher {
  private watcher: FSWatcher | null = null;
  private paused = false;
  private closed = false;
  private readonly fingerprints = new Map<string, string>();

  constructor(private readonly options: ProjectWatcherOptions) {}

  start(): void {
    if (this.watcher || this.closed) {
      return;
    }

    const { projectRoot, allowLatexmkrc, logger } = this.options;

    const watcher = chokidar.watch(projectRoot, {
      ignoreInitial: true,
      persistent: true,
      awaitWriteFinish: {
        stabilityThreshold: 120,
        pollInterval: 50,
      },
      ignored: (targetPath, stats) => {
        if (targetPath === projectRoot) {
          return false;
        }
        const name = basename(targetPath);
        if (stats?.isDirectory()) {
          return isIgnoredDirectoryName(name);
        }
        if (stats?.isFile()) {
          return !isWatchedSourceFile(targetPath, projectRoot, allowLatexmkrc);
        }
        // When stats are unavailable (e.g. initial path check), only skip known ignored directories.
        const rel = toForwardSlashes(relative(projectRoot, targetPath));
        const segments = rel.split('/');
        return segments.some((seg) => seg.length > 0 && isIgnoredDirectoryName(seg));
      },
    });

    const handleEvent = (kind: WatchChangeKind, filePath: string) => {
      if (this.closed || this.paused) {
        return;
      }
      if (!isWatchedSourceFile(filePath, projectRoot, allowLatexmkrc)) {
        return;
      }

      const relPath = toForwardSlashes(relative(projectRoot, filePath));

      if (kind === 'unlink') {
        this.fingerprints.delete(relPath);
        this.options.onChange({ kind, filePath, relPath });
        return;
      }

      const nextFingerprint = computeFileFingerprint(filePath);
      if (!nextFingerprint) {
        return;
      }

      const prevFingerprint = this.fingerprints.get(relPath);
      if (prevFingerprint === nextFingerprint) {
        logger.debug('Skipped unchanged file event via content-hash guard', { relPath });
        return;
      }

      this.fingerprints.set(relPath, nextFingerprint);
      this.options.onChange({ kind, filePath, relPath });
    };

    watcher.on('add', (filePath) => handleEvent('add', filePath));
    watcher.on('change', (filePath) => handleEvent('change', filePath));
    watcher.on('unlink', (filePath) => handleEvent('unlink', filePath));
    watcher.on('error', (err) => {
      logger.warn('File watcher error', {
        projectRoot,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    this.watcher = watcher;
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    if (this.closed) {
      return;
    }
    this.paused = false;
    if (!this.watcher) {
      this.start();
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    this.fingerprints.clear();
    if (this.watcher) {
      const current = this.watcher;
      this.watcher = null;
      await current.close();
    }
  }
}
