import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import type { ArtifactRef } from '../types.js';
import type { Logger } from '../utils/logger.js';

export interface ProjectBuildDirs {
  baseDir: string;
  workDir: string;
  artifactsDir: string;
  rendersDir: string;
}

const DEFAULT_RETAIN_COUNT = 3;

export class ArtifactStore {
  private readonly retainedByProject = new Map<string, ArtifactRef[]>();
  private readonly pendingDeletions = new Set<string>();

  constructor(
    private readonly dataDir: string,
    private readonly logger: Logger,
    private readonly retainCount = DEFAULT_RETAIN_COUNT,
  ) {}

  getProjectDirs(projectId: string): ProjectBuildDirs {
    const baseDir = join(this.dataDir, 'builds', projectId);
    return {
      baseDir,
      workDir: join(baseDir, 'work'),
      artifactsDir: join(baseDir, 'artifacts'),
      rendersDir: join(baseDir, 'renders'),
    };
  }

  ensureProjectDirs(projectId: string): ProjectBuildDirs {
    const dirs = this.getProjectDirs(projectId);
    mkdirSync(dirs.workDir, { recursive: true });
    mkdirSync(dirs.artifactsDir, { recursive: true });
    mkdirSync(dirs.rendersDir, { recursive: true });
    return dirs;
  }

  getWorkLogPath(projectId: string): string {
    return join(this.getProjectDirs(projectId).workDir, 'preview.log');
  }

  publishArtifact(projectId: string, buildId: number, sourcePdfPath: string): ArtifactRef {
    const dirs = this.ensureProjectDirs(projectId);
    const finalPdfPath = join(dirs.artifactsDir, `build-${buildId}.pdf`);
    const tempPdfPath = `${finalPdfPath}.tmp.${randomUUID().slice(0, 8)}`;

    try {
      copyFileSync(sourcePdfPath, tempPdfPath);
      renameSync(tempPdfPath, finalPdfPath);
    } catch (err) {
      this.tryDeleteFile(tempPdfPath);
      throw err;
    }

    const sizeBytes = statSync(finalPdfPath).size;
    const artifact: ArtifactRef = {
      projectId,
      buildId,
      pdfPath: finalPdfPath,
      sizeBytes,
      createdAt: new Date().toISOString(),
    };

    const retained = this.retainedByProject.get(projectId) ?? [];
    retained.push(artifact);
    this.retainedByProject.set(projectId, retained);

    this.pruneOldArtifacts(projectId, dirs);
    this.retryPendingDeletions();

    return artifact;
  }

  getArtifact(projectId: string, buildId?: number): ArtifactRef | null {
    const retained = this.retainedByProject.get(projectId);
    if (!retained || retained.length === 0) {
      return null;
    }

    const found =
      buildId !== undefined
        ? retained.find((item) => item.buildId === buildId)
        : retained[retained.length - 1];

    if (!found || !existsSync(found.pdfPath)) {
      return null;
    }
    return found;
  }

  cleanWorkDir(projectId: string): number {
    const dirs = this.ensureProjectDirs(projectId);
    let cleaned = 0;

    let entries;
    try {
      entries = readdirSync(dirs.workDir, { withFileTypes: true });
    } catch {
      return 0;
    }

    for (const entry of entries) {
      const target = join(dirs.workDir, entry.name);
      try {
        rmSync(target, { recursive: true, force: true });
        cleaned += 1;
      } catch (err) {
        this.logger.warn('Failed to remove work entry during clean', {
          target,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    return cleaned;
  }

  private pruneOldArtifacts(projectId: string, dirs: ProjectBuildDirs): void {
    const retained = this.retainedByProject.get(projectId);
    if (!retained) {
      return;
    }

    while (retained.length > this.retainCount) {
      const evicted = retained.shift();
      if (!evicted) {
        break;
      }
      this.tryDeleteFile(evicted.pdfPath);
      this.pruneRendersForBuild(dirs.rendersDir, evicted.buildId);
    }
  }

  private pruneRendersForBuild(rendersDir: string, buildId: number): void {
    const prefix = `build-${buildId}-`;
    let names: string[];
    try {
      names = readdirSync(rendersDir);
    } catch {
      return;
    }

    for (const name of names) {
      if (name.startsWith(prefix)) {
        this.tryDeleteFile(join(rendersDir, name));
      }
    }
  }

  private tryDeleteFile(filePath: string): void {
    try {
      if (existsSync(filePath)) {
        unlinkSync(filePath);
      }
      this.pendingDeletions.delete(filePath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
        this.pendingDeletions.add(filePath);
        this.logger.debug('Deferred locked artifact deletion', { filePath, code });
      }
    }
  }

  private retryPendingDeletions(): void {
    for (const filePath of Array.from(this.pendingDeletions)) {
      this.tryDeleteFile(filePath);
    }
  }
}
