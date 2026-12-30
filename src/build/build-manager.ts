import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { detectEngine, detectLatexmkrc, detectRootTex } from '../compiler/detector.js';
import {
  getCompilerFlags,
  type LatexmkCompileOptions,
  type LatexmkCompileOutput,
  runLatexmkCompile,
} from '../compiler/latexmk-runner.js';
import type {
  ArtifactRef,
  BuildEvent,
  BuildManagerInterface,
  BuildResult,
  BuildStatus,
  BuildTrigger,
  CleanOptions,
  CleanResult,
  CompileOptions,
  DiagnosticsQueryOptions,
  DiagnosticsResult,
  LatexDiagnostic,
  LatexEngine,
  ProjectState,
  ProjectSummary,
  RegisterProjectOptions,
  RequestedEngine,
  ServerConfig,
  ToolchainInfo,
  WatchOptions,
  WatchState,
} from '../types.js';
import type { Logger } from '../utils/logger.js';
import { computeProjectId, normalizePathForComparison } from '../utils/paths.js';
import { killAllActiveProcesses } from '../utils/process.js';
import { ArtifactStore } from './artifact-store.js';
import { computeProjectSnapshotHash } from './snapshot.js';
import { ProjectWatcher, type WatchChangeEvent } from './watcher.js';

type SchedulerState = 'IDLE' | 'DEBOUNCING' | 'COMPILING' | 'COMPILING_DIRTY';

interface ActiveBuildEntry {
  buildId: number;
  snapshotHash: string;
  promise: Promise<BuildResult>;
}

interface ManagedProject {
  projectId: string;
  name: string;
  rootTexPath: string;
  projectRoot: string;
  requestedEngine: RequestedEngine;
  engine: LatexEngine;
  hasLatexmkrc: boolean;
  status: BuildStatus;
  schedulerState: SchedulerState;
  watchState: WatchState;
  debounceMs: number;
  maxWaitMs: number;
  cleanGeneration: number;
  nextBuildId: number;
  currentBuildId: number | null;
  lastGoodBuildId: number | null;
  pageCount: number | null;
  totalErrors: number;
  totalWarnings: number;
  lastBuildDurationMs: number | null;
  lastBuildAt: string | null;
  notices: string[];
  lastResult: BuildResult | null;
  lastDiagnostics: LatexDiagnostic[];
  logPath: string | null;
  lastCompletedSnapshotHash: string | null;
  activeBuild: ActiveBuildEntry | null;
  watcher: ProjectWatcher | null;
  debounceTimer: NodeJS.Timeout | null;
  maxWaitTimer: NodeJS.Timeout | null;
}

export interface BuildManagerDeps {
  compileRunner?: (opts: LatexmkCompileOptions) => Promise<LatexmkCompileOutput>;
  minCooldownMs?: number;
  disableRealWatcher?: boolean;
}

const DEFAULT_MIN_COOLDOWN_MS = 300;
const MAX_RAW_LOG_LINES = 200;

export class BuildManager implements BuildManagerInterface {
  private readonly emitter = new EventEmitter();
  private readonly projects = new Map<string, ManagedProject>();
  private readonly artifactStore: ArtifactStore;
  private readonly compileRunner: (opts: LatexmkCompileOptions) => Promise<LatexmkCompileOutput>;
  private readonly minCooldownMs: number;
  private readonly disableRealWatcher: boolean;
  private disposed = false;

  constructor(
    private readonly config: ServerConfig,
    private toolchain: ToolchainInfo,
    private readonly logger: Logger,
    deps: BuildManagerDeps = {},
  ) {
    this.artifactStore = new ArtifactStore(config.dataDir, logger.child('artifacts'));
    this.compileRunner = deps.compileRunner ?? runLatexmkCompile;
    this.minCooldownMs = deps.minCooldownMs ?? DEFAULT_MIN_COOLDOWN_MS;
    this.disableRealWatcher = deps.disableRealWatcher ?? false;
    this.emitter.setMaxListeners(64);
  }

  getToolchain(): ToolchainInfo {
    return this.toolchain;
  }

  updateToolchain(toolchain: ToolchainInfo): void {
    this.toolchain = toolchain;
  }

  async registerProject(
    filePath: string,
    opts: RegisterProjectOptions = {},
  ): Promise<ProjectState> {
    this.assertNotDisposed();

    const detectedRoot = detectRootTex(filePath);
    const projectId = computeProjectId(detectedRoot.rootTexPath);
    const existing = this.projects.get(projectId);

    if (existing) {
      if (opts.engine !== undefined) {
        existing.requestedEngine = opts.engine;
        const engRes = detectEngine(existing.rootTexPath, existing.requestedEngine, this.toolchain);
        existing.engine = engRes.engine;
      }
      if (opts.debounceMs !== undefined) {
        existing.debounceMs = opts.debounceMs;
      }
      if (opts.maxWaitMs !== undefined) {
        existing.maxWaitMs = Math.max(opts.maxWaitMs, existing.debounceMs);
      }
      if (opts.watch === true && existing.watchState !== 'running') {
        await this.setWatch(projectId, 'running', {
          debounceMs: existing.debounceMs,
          maxWaitMs: existing.maxWaitMs,
        });
      } else if (opts.watch === false && existing.watchState === 'running') {
        await this.setWatch(projectId, 'paused');
      }
      return this.toProjectState(existing);
    }

    const requestedEngine: RequestedEngine = opts.engine ?? 'auto';
    const engineDetection = detectEngine(detectedRoot.rootTexPath, requestedEngine, this.toolchain);
    const debounceMs = opts.debounceMs ?? this.config.debounceMs;
    const maxWaitMs = Math.max(opts.maxWaitMs ?? this.config.maxWaitMs, debounceMs);

    this.artifactStore.ensureProjectDirs(projectId);

    const project: ManagedProject = {
      projectId,
      name: basename(detectedRoot.rootTexPath),
      rootTexPath: detectedRoot.rootTexPath,
      projectRoot: detectedRoot.projectRoot,
      requestedEngine,
      engine: engineDetection.engine,
      hasLatexmkrc: detectedRoot.hasLatexmkrc,
      status: 'idle',
      schedulerState: 'IDLE',
      watchState: 'stopped',
      debounceMs,
      maxWaitMs,
      cleanGeneration: 0,
      nextBuildId: 1,
      currentBuildId: null,
      lastGoodBuildId: null,
      pageCount: null,
      totalErrors: 0,
      totalWarnings: 0,
      lastBuildDurationMs: null,
      lastBuildAt: null,
      notices: [...engineDetection.warnings],
      lastResult: null,
      lastDiagnostics: [],
      logPath: this.artifactStore.getWorkLogPath(projectId),
      lastCompletedSnapshotHash: null,
      activeBuild: null,
      watcher: null,
      debounceTimer: null,
      maxWaitTimer: null,
    };

    this.projects.set(projectId, project);
    this.emitEvent({ type: 'project_registered', project: this.toProjectSummary(project) });

    if (opts.watch ?? true) {
      await this.setWatch(projectId, 'running', { debounceMs, maxWaitMs });
    }

    return this.toProjectState(project);
  }

  resolveProject(ref: { projectId?: string; filePath?: string }): ProjectState | null {
    if (ref.projectId) {
      const found = this.projects.get(ref.projectId);
      return found ? this.toProjectState(found) : null;
    }

    if (ref.filePath) {
      try {
        const detected = detectRootTex(ref.filePath);
        const projectId = computeProjectId(detected.rootTexPath);
        const found = this.projects.get(projectId);
        if (found) {
          return this.toProjectState(found);
        }
      } catch {
        const normTarget = normalizePathForComparison(ref.filePath);
        for (const project of this.projects.values()) {
          if (normalizePathForComparison(project.rootTexPath) === normTarget) {
            return this.toProjectState(project);
          }
        }
      }
      return null;
    }

    if (this.projects.size === 1) {
      const only = this.projects.values().next().value;
      return only ? this.toProjectState(only) : null;
    }

    return null;
  }

  listProjects(): ProjectSummary[] {
    return Array.from(this.projects.values()).map((p) => this.toProjectSummary(p));
  }

  getProjectState(projectId: string): ProjectState | null {
    const project = this.projects.get(projectId);
    return project ? this.toProjectState(project) : null;
  }

  async compile(projectId: string, opts: CompileOptions = {}): Promise<BuildResult> {
    this.assertNotDisposed();
    const project = this.requireProject(projectId);
    const trigger: BuildTrigger = opts.trigger ?? 'mcp';
    const force = Boolean(opts.force);

    // 1. Preempt any pending watcher debounce timers immediately for explicit calls.
    this.cancelPendingDebounce(project);

    if (opts.engine !== undefined) {
      project.requestedEngine = opts.engine;
    }

    while (true) {
      const { engine, engineWarnings, snapshotHash } = this.computeSnapshotForProject(project);

      // 2A. Fresh Cache Hit (IDLE & identical snapshot & !force).
      if (
        !project.activeBuild &&
        !force &&
        project.lastResult &&
        project.lastCompletedSnapshotHash === snapshotHash
      ) {
        this.logger.debug('Fresh cache hit on explicit compile', {
          projectId,
          buildId: project.lastResult.buildId,
        });
        return {
          ...project.lastResult,
          reusedBuild: true,
          coalesced: false,
        };
      }

      // 2B. In-Flight Match (active build is already compiling this exact snapshot).
      if (project.activeBuild && !force && project.activeBuild.snapshotHash === snapshotHash) {
        this.logger.debug('Coalescing explicit compile onto matching in-flight build', {
          projectId,
          buildId: project.activeBuild.buildId,
        });
        const result = await project.activeBuild.promise;
        return {
          ...result,
          coalesced: true,
          reusedBuild: false,
        };
      }

      // 2C. In-Flight Stale (active build is compiling an older snapshot or force=true).
      if (project.activeBuild) {
        this.logger.debug('Waiting for stale in-flight build before starting fresh compile', {
          projectId,
          activeBuildId: project.activeBuild.buildId,
        });
        await project.activeBuild.promise.catch(() => undefined);
        // Clear any pending trailing timer scheduled by COMPILING_DIRTY so we compile immediately.
        this.cancelPendingDebounce(project);
        // Re-evaluate against the latest disk state on the next iteration.
        continue;
      }

      // 2D. Dirty / Unbuilt: start a new build immediately.
      return this.startBuild(project, engine, snapshotHash, trigger, engineWarnings);
    }
  }

  async setWatch(
    projectId: string,
    state: WatchState,
    opts: WatchOptions = {},
  ): Promise<ProjectState> {
    this.assertNotDisposed();
    const project = this.requireProject(projectId);

    if (opts.debounceMs !== undefined) {
      project.debounceMs = Math.max(50, Math.min(10000, Math.trunc(opts.debounceMs)));
    }
    if (opts.maxWaitMs !== undefined) {
      project.maxWaitMs = Math.max(
        project.debounceMs,
        Math.min(30000, Math.trunc(opts.maxWaitMs)),
      );
    }

    if (state === 'running') {
      if (!this.disableRealWatcher) {
        if (!project.watcher) {
          project.watcher = new ProjectWatcher({
            projectRoot: project.projectRoot,
            allowLatexmkrc: this.config.allowLatexmkrc,
            logger: this.logger.child(`watch:${projectId}`),
            onChange: (event) => this.handleWatcherChange(project, event),
          });
          project.watcher.start();
        } else {
          project.watcher.resume();
        }
      }
      project.watchState = 'running';
    } else if (state === 'paused') {
      this.clearTimers(project);
      if (project.schedulerState === 'DEBOUNCING') {
        project.schedulerState = 'IDLE';
      }
      project.watcher?.pause();
      project.watchState = 'paused';
    } else {
      this.clearTimers(project);
      if (project.schedulerState === 'DEBOUNCING') {
        project.schedulerState = 'IDLE';
      }
      if (project.watcher) {
        await project.watcher.close();
        project.watcher = null;
      }
      project.watchState = 'stopped';
    }

    this.emitEvent({
      type: 'watch_changed',
      projectId,
      watchState: project.watchState,
      debounceMs: project.debounceMs,
      maxWaitMs: project.maxWaitMs,
    });

    return this.toProjectState(project);
  }

  /**
   * Exposed primarily for deterministic unit tests and internal watcher hooks.
   */
  notifySourceChanged(projectId: string, relPath = 'main.tex'): void {
    const project = this.projects.get(projectId);
    if (!project || project.watchState !== 'running') {
      return;
    }
    this.handleWatcherChange(project, {
      kind: 'change',
      filePath: project.rootTexPath,
      relPath,
    });
  }

  getArtifact(projectId: string, buildId?: number): ArtifactRef | null {
    return this.artifactStore.getArtifact(projectId, buildId);
  }

  async getDiagnostics(
    projectId: string,
    opts: DiagnosticsQueryOptions = {},
  ): Promise<DiagnosticsResult> {
    const project = this.requireProject(projectId);
    const includeWarnings = opts.includeWarnings ?? true;
    const rawLogLines = Math.max(
      0,
      Math.min(MAX_RAW_LOG_LINES, Math.trunc(opts.includeRawLogLines ?? 0)),
    );

    const diagnostics = includeWarnings
      ? [...project.lastDiagnostics]
      : project.lastDiagnostics.filter((d) => d.severity === 'error');

    let rawLogTail: string | undefined;
    if (rawLogLines > 0 && project.logPath && existsSync(project.logPath)) {
      try {
        const text = readFileSync(project.logPath, 'utf8').replace(/\r\n/g, '\n');
        const lines = text.split('\n');
        rawLogTail = lines.slice(-rawLogLines).join('\n');
      } catch {
        rawLogTail = undefined;
      }
    }

    return {
      projectId,
      buildId: project.currentBuildId,
      status: project.status,
      diagnostics,
      totalErrors: project.totalErrors,
      totalWarnings: project.totalWarnings,
      notices: [...project.notices],
      rawLogTail,
    };
  }

  async readFullLog(projectId: string): Promise<string | null> {
    const project = this.projects.get(projectId);
    if (!project || !project.logPath || !existsSync(project.logPath)) {
      return null;
    }
    try {
      return readFileSync(project.logPath, 'utf8');
    } catch {
      return null;
    }
  }

  async clean(projectId: string, opts: CleanOptions = {}): Promise<CleanResult> {
    this.assertNotDisposed();
    const project = this.requireProject(projectId);

    if (project.activeBuild) {
      await project.activeBuild.promise.catch(() => undefined);
    }

    this.clearTimers(project);
    if (project.schedulerState === 'DEBOUNCING') {
      project.schedulerState = 'IDLE';
    }

    const cleanedFiles = this.artifactStore.cleanWorkDir(projectId);
    project.cleanGeneration += 1;
    project.lastCompletedSnapshotHash = null;

    let recompileResult: BuildResult | undefined;
    if (opts.recompile) {
      recompileResult = await this.compile(projectId, { trigger: 'clean', force: true });
    }

    return {
      projectId,
      cleanedFiles,
      cleanGeneration: project.cleanGeneration,
      recompileResult,
    };
  }

  onBuildEvent(listener: (event: BuildEvent) => void): () => void {
    this.emitter.on('build', listener);
    return () => {
      this.emitter.off('build', listener);
    };
  }

  async dispose(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    const closePromises: Array<Promise<void>> = [];
    for (const project of this.projects.values()) {
      this.clearTimers(project);
      if (project.watcher) {
        closePromises.push(project.watcher.close());
        project.watcher = null;
      }
      project.watchState = 'stopped';
    }

    await Promise.allSettled(closePromises);
    await killAllActiveProcesses(2000);
    this.emitter.removeAllListeners();
  }

  private handleWatcherChange(project: ManagedProject, event: WatchChangeEvent): void {
    if (this.disposed || project.watchState !== 'running') {
      return;
    }

    this.logger.debug('Watcher detected change', {
      projectId: project.projectId,
      kind: event.kind,
      relPath: event.relPath,
      state: project.schedulerState,
    });

    if (project.schedulerState === 'COMPILING' || project.schedulerState === 'COMPILING_DIRTY') {
      project.schedulerState = 'COMPILING_DIRTY';
      return;
    }

    if (project.schedulerState === 'IDLE') {
      project.schedulerState = 'DEBOUNCING';
      project.maxWaitTimer = setTimeout(() => {
        void this.flushDebouncedWatchBuild(project);
      }, project.maxWaitMs);
    }

    if (project.debounceTimer) {
      clearTimeout(project.debounceTimer);
    }
    project.debounceTimer = setTimeout(() => {
      void this.flushDebouncedWatchBuild(project);
    }, project.debounceMs);
  }

  private async flushDebouncedWatchBuild(project: ManagedProject): Promise<void> {
    if (this.disposed || project.schedulerState !== 'DEBOUNCING') {
      return;
    }
    this.clearTimers(project);
    project.schedulerState = 'IDLE';

    if (project.watchState !== 'running') {
      return;
    }

    // Pre-spawn echo guard: skip if disk snapshot matches active or last completed build.
    const { engine, engineWarnings, snapshotHash } = this.computeSnapshotForProject(project);
    if (
      snapshotHash === project.lastCompletedSnapshotHash ||
      (project.activeBuild && project.activeBuild.snapshotHash === snapshotHash)
    ) {
      this.logger.debug('Watcher pre-spawn echo guard skipped identical snapshot', {
        projectId: project.projectId,
      });
      return;
    }

    if (project.activeBuild) {
      project.schedulerState = 'COMPILING_DIRTY';
      return;
    }

    try {
      await this.startBuild(project, engine, snapshotHash, 'watch', engineWarnings);
    } catch (err) {
      this.logger.error('Watcher-triggered build threw unexpectedly', {
        projectId: project.projectId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private computeSnapshotForProject(project: ManagedProject): {
    engine: LatexEngine;
    engineWarnings: string[];
    snapshotHash: string;
  } {
    const engRes = detectEngine(project.rootTexPath, project.requestedEngine, this.toolchain);
    project.engine = engRes.engine;
    project.hasLatexmkrc = Boolean(detectLatexmkrc(project.projectRoot));

    const compilerFlags = getCompilerFlags(
      engRes.engine,
      this.config.shellEscapeMode,
      this.config.allowLatexmkrc,
    );

    const snapshotHash = computeProjectSnapshotHash({
      projectRoot: project.projectRoot,
      engine: engRes.engine,
      compilerFlags,
      cleanGeneration: project.cleanGeneration,
      allowLatexmkrc: this.config.allowLatexmkrc,
    });

    return { engine: engRes.engine, engineWarnings: engRes.warnings, snapshotHash };
  }

  private startBuild(
    project: ManagedProject,
    engine: LatexEngine,
    snapshotHash: string,
    trigger: BuildTrigger,
    extraNotices: readonly string[] = [],
  ): Promise<BuildResult> {
    const buildId = project.nextBuildId;
    project.nextBuildId += 1;
    project.schedulerState = 'COMPILING';
    project.status = 'compiling';
    project.currentBuildId = buildId;

    const startedAt = new Date().toISOString();
    const dirs = this.artifactStore.ensureProjectDirs(project.projectId);

    this.emitEvent({
      type: 'build_started',
      projectId: project.projectId,
      buildId,
      trigger,
      engine,
      startedAt,
    });

    const promise = (async (): Promise<BuildResult> => {
      try {
        const output = await this.compileRunner({
          rootTexPath: project.rootTexPath,
          projectRoot: project.projectRoot,
          workDir: dirs.workDir,
          engine,
          config: this.config,
          toolchain: this.toolchain,
          hasLatexmkrc: project.hasLatexmkrc,
          logger: this.logger.child(`compile:${project.projectId}`),
        });

        let artifact: ArtifactRef | null = null;
        if (output.succeeded && output.pdfPath) {
          artifact = this.artifactStore.publishArtifact(
            project.projectId,
            buildId,
            output.pdfPath,
          );
          project.lastGoodBuildId = buildId;
          project.pageCount = output.pageCount;
        }

        const completedAt = new Date().toISOString();
        const status: 'succeeded' | 'failed' = output.succeeded ? 'succeeded' : 'failed';
        const mergedNotices = Array.from(new Set([...extraNotices, ...output.notices]));

        const result: BuildResult = {
          projectId: project.projectId,
          buildId,
          status,
          engine,
          trigger,
          startedAt,
          completedAt,
          durationMs: output.durationMs,
          pageCount: artifact ? output.pageCount : project.pageCount,
          artifact,
          diagnostics: output.diagnostics,
          totalErrors: output.totalErrors,
          totalWarnings: output.totalWarnings,
          notices: mergedNotices,
          reusedBuild: false,
          coalesced: false,
          logPath: output.logPath,
          exitCode: output.exitCode,
          timedOut: output.timedOut,
        };

        project.status = status;
        project.lastResult = result;
        project.lastDiagnostics = output.diagnostics;
        project.totalErrors = output.totalErrors;
        project.totalWarnings = output.totalWarnings;
        project.notices = mergedNotices;
        project.lastBuildDurationMs = output.durationMs;
        project.lastBuildAt = completedAt;
        project.logPath = output.logPath;
        project.lastCompletedSnapshotHash = snapshotHash;

        this.emitEvent(
          status === 'succeeded'
            ? { type: 'build_succeeded', projectId: project.projectId, buildId, result }
            : { type: 'build_failed', projectId: project.projectId, buildId, result },
        );

        return result;
      } catch (err) {
        const completedAt = new Date().toISOString();
        const message = err instanceof Error ? err.message : String(err);
        const diagnostics: LatexDiagnostic[] = [
          {
            severity: 'error',
            file: project.name,
            message,
            source: 'latexmk',
          },
        ];

        const result: BuildResult = {
          projectId: project.projectId,
          buildId,
          status: 'failed',
          engine,
          trigger,
          startedAt,
          completedAt,
          durationMs: 0,
          pageCount: project.pageCount,
          artifact: null,
          diagnostics,
          totalErrors: 1,
          totalWarnings: 0,
          notices: [],
          reusedBuild: false,
          coalesced: false,
          logPath: this.artifactStore.getWorkLogPath(project.projectId),
          exitCode: null,
          timedOut: false,
        };

        project.status = 'failed';
        project.lastResult = result;
        project.lastDiagnostics = diagnostics;
        project.totalErrors = 1;
        project.totalWarnings = 0;
        project.lastBuildAt = completedAt;

        this.emitEvent({
          type: 'build_failed',
          projectId: project.projectId,
          buildId,
          result,
        });

        return result;
      } finally {
        const wasDirty = project.schedulerState === 'COMPILING_DIRTY';
        project.activeBuild = null;

        if (!this.disposed && wasDirty && project.watchState === 'running') {
          project.schedulerState = 'DEBOUNCING';
          const trailingDelay = Math.min(project.debounceMs, this.minCooldownMs);
          project.debounceTimer = setTimeout(() => {
            void this.flushDebouncedWatchBuild(project);
          }, trailingDelay);
          project.maxWaitTimer = setTimeout(() => {
            void this.flushDebouncedWatchBuild(project);
          }, project.maxWaitMs);
        } else {
          project.schedulerState = 'IDLE';
        }
      }
    })();

    project.activeBuild = { buildId, snapshotHash, promise };
    return promise;
  }

  private cancelPendingDebounce(project: ManagedProject): void {
    if (project.schedulerState === 'DEBOUNCING') {
      this.clearTimers(project);
      project.schedulerState = 'IDLE';
    }
  }

  private clearTimers(project: ManagedProject): void {
    if (project.debounceTimer) {
      clearTimeout(project.debounceTimer);
      project.debounceTimer = null;
    }
    if (project.maxWaitTimer) {
      clearTimeout(project.maxWaitTimer);
      project.maxWaitTimer = null;
    }
  }

  private emitEvent(event: BuildEvent): void {
    this.emitter.emit('build', event);
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('BuildManager has been disposed.');
    }
  }

  private requireProject(projectId: string): ManagedProject {
    const project = this.projects.get(projectId);
    if (!project) {
      throw new Error(`Unknown project "${projectId}".`);
    }
    return project;
  }

  private toProjectSummary(p: ManagedProject): ProjectSummary {
    return {
      projectId: p.projectId,
      name: p.name,
      rootTexPath: p.rootTexPath,
      projectRoot: p.projectRoot,
      engine: p.engine,
      requestedEngine: p.requestedEngine,
      status: p.status,
      watchState: p.watchState,
      debounceMs: p.debounceMs,
      maxWaitMs: p.maxWaitMs,
      currentBuildId: p.currentBuildId,
      lastGoodBuildId: p.lastGoodBuildId,
      pageCount: p.pageCount,
      totalErrors: p.totalErrors,
      totalWarnings: p.totalWarnings,
      lastBuildDurationMs: p.lastBuildDurationMs,
      lastBuildAt: p.lastBuildAt,
      notices: [...p.notices],
      hasLatexmkrc: p.hasLatexmkrc,
    };
  }

  private toProjectState(p: ManagedProject): ProjectState {
    return {
      ...this.toProjectSummary(p),
      lastResult: p.lastResult,
      lastDiagnostics: [...p.lastDiagnostics],
      logPath: p.logPath,
    };
  }
}
