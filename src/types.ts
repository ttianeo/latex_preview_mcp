export type LatexEngine = 'xelatex' | 'pdflatex' | 'lualatex';
export type RequestedEngine = LatexEngine | 'auto';
export type ShellEscapeMode = 'restricted' | 'none' | 'full';
export type OpenBrowserMode = 'never' | 'auto' | 'always';

export interface ServerConfig {
  dataDir: string;
  port: number;
  strictPort: boolean;
  openBrowser: OpenBrowserMode;
  shellEscapeMode: ShellEscapeMode;
  allowLatexmkrc: boolean;
  debounceMs: number;
  maxWaitMs: number;
  compileTimeoutMs: number;
  debug: boolean;
}

export interface ToolBinaryInfo {
  available: boolean;
  path?: string;
  version?: string;
}

export interface ToolchainInfo {
  latexmk: ToolBinaryInfo;
  engines: Record<LatexEngine, ToolBinaryInfo>;
  pdfinfo: ToolBinaryInfo;
  pdftoppm: ToolBinaryInfo;
  kpsewhich?: ToolBinaryInfo;
}

export type TargetPlatform = 'windows' | 'macos' | 'linux';
export type TexDistribution = 'texlive' | 'miktex' | 'unknown';
export type PackageCategory =
  | 'core'
  | 'graphics'
  | 'bibliography'
  | 'code'
  | 'cjk'
  | 'project'
  | 'custom';

export interface PackageCheckEntry {
  name: string;
  file: string;
  tlmgrPackage: string;
  category: PackageCategory;
  available: boolean;
  path?: string;
  description?: string;
}

export interface PlatformRemediation {
  platform: TargetPlatform;
  summary: string;
  commands: string[];
  notes: string[];
}

export interface EnvironmentIssue {
  id: string;
  severity: 'error' | 'warning';
  component: string;
  message: string;
  remediation: Record<TargetPlatform, string[]>;
}

export type EnvironmentCheckStatus = 'ready' | 'degraded' | 'missing_required';

export interface EnvironmentCheckResult {
  status: EnvironmentCheckStatus;
  platform: TargetPlatform;
  nodeVersion: string;
  distribution: TexDistribution;
  toolchain: ToolchainInfo;
  packages: {
    checked: boolean;
    kpsewhichAvailable: boolean;
    totalChecked: number;
    availableCount: number;
    missingCount: number;
    missingCoreCount: number;
    items: PackageCheckEntry[];
    projectRootTexPath?: string;
    projectPackages?: string[];
  };
  issues: EnvironmentIssue[];
  remediation: {
    currentPlatform: TargetPlatform;
    byPlatform: Record<TargetPlatform, PlatformRemediation>;
  };
}

export type DiagnosticSeverity = 'error' | 'warning';
export type DiagnosticSource = 'tex' | 'latex' | 'bibtex' | 'biber' | 'latexmk';

export interface LatexDiagnostic {
  severity: DiagnosticSeverity;
  file: string;
  line?: number;
  message: string;
  sourceSnippet?: string;
  rawContext?: string;
  source: DiagnosticSource;
}

export interface ArtifactRef {
  projectId: string;
  buildId: number;
  pdfPath: string;
  sizeBytes: number;
  createdAt: string;
}

export type BuildStatus = 'idle' | 'compiling' | 'succeeded' | 'failed';
export type BuildTrigger = 'manual' | 'watch' | 'mcp' | 'api' | 'clean';

export interface BuildResult {
  projectId: string;
  buildId: number;
  status: 'succeeded' | 'failed';
  engine: LatexEngine;
  trigger: BuildTrigger;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  pageCount: number | null;
  artifact: ArtifactRef | null;
  diagnostics: LatexDiagnostic[];
  totalErrors: number;
  totalWarnings: number;
  notices: string[];
  reusedBuild: boolean;
  coalesced: boolean;
  logPath: string;
  exitCode: number | null;
  timedOut: boolean;
}

export type WatchState = 'running' | 'paused' | 'stopped';

export interface WatchOptions {
  debounceMs?: number;
  maxWaitMs?: number;
}

export interface ProjectSummary {
  projectId: string;
  name: string;
  rootTexPath: string;
  projectRoot: string;
  engine: LatexEngine;
  requestedEngine: RequestedEngine;
  status: BuildStatus;
  watchState: WatchState;
  debounceMs: number;
  maxWaitMs: number;
  currentBuildId: number | null;
  lastGoodBuildId: number | null;
  pageCount: number | null;
  totalErrors: number;
  totalWarnings: number;
  lastBuildDurationMs: number | null;
  lastBuildAt: string | null;
  notices: string[];
  hasLatexmkrc: boolean;
}

export interface ProjectState extends ProjectSummary {
  lastResult: BuildResult | null;
  lastDiagnostics: LatexDiagnostic[];
  logPath: string | null;
}

export type BuildEvent =
  | {
      type: 'build_started';
      projectId: string;
      buildId: number;
      trigger: BuildTrigger;
      engine: LatexEngine;
      startedAt: string;
    }
  | {
      type: 'build_succeeded';
      projectId: string;
      buildId: number;
      result: BuildResult;
    }
  | {
      type: 'build_failed';
      projectId: string;
      buildId: number;
      result: BuildResult;
    }
  | {
      type: 'watch_changed';
      projectId: string;
      watchState: WatchState;
      debounceMs: number;
      maxWaitMs: number;
    }
  | {
      type: 'project_registered';
      project: ProjectSummary;
    };

export interface RegisterProjectOptions {
  engine?: RequestedEngine;
  watch?: boolean;
  debounceMs?: number;
  maxWaitMs?: number;
}

export interface CompileOptions {
  trigger?: BuildTrigger;
  engine?: RequestedEngine;
  force?: boolean;
}

export interface DiagnosticsQueryOptions {
  includeWarnings?: boolean;
  includeRawLogLines?: number;
}

export interface DiagnosticsResult {
  projectId: string;
  buildId: number | null;
  status: BuildStatus;
  diagnostics: LatexDiagnostic[];
  totalErrors: number;
  totalWarnings: number;
  notices: string[];
  rawLogTail?: string;
}

export interface CleanOptions {
  recompile?: boolean;
}

export interface CleanResult {
  projectId: string;
  cleanedFiles: number;
  cleanGeneration: number;
  recompileResult?: BuildResult;
}

export interface RenderPageOptions {
  pages?: number[];
  dpi?: number;
  scaleTo?: number;
}

export interface RenderedPageInfo {
  page: number;
  sizeBytes: number;
  cached: boolean;
  dpi: number;
  actualDpi: number;
  downscaled: boolean;
  skipped?: boolean;
  skipReason?: string;
}

export interface RenderedPageImage {
  info: RenderedPageInfo;
  mimeType: 'image/png';
  base64Data?: string;
}

export interface RenderPageResult {
  projectId: string;
  buildId: number;
  pageCount: number | null;
  requestedDpi: number;
  format: 'png';
  pages: RenderedPageImage[];
  warnings: string[];
}

export interface BuildManagerInterface {
  getToolchain(): ToolchainInfo;
  updateToolchain?(toolchain: ToolchainInfo): void;
  registerProject(filePath: string, opts?: RegisterProjectOptions): Promise<ProjectState>;
  resolveProject(ref: { projectId?: string; filePath?: string }): ProjectState | null;
  listProjects(): ProjectSummary[];
  getProjectState(projectId: string): ProjectState | null;
  compile(projectId: string, opts?: CompileOptions): Promise<BuildResult>;
  setWatch(projectId: string, state: WatchState, opts?: WatchOptions): Promise<ProjectState>;
  getArtifact(projectId: string, buildId?: number): ArtifactRef | null;
  getDiagnostics(projectId: string, opts?: DiagnosticsQueryOptions): Promise<DiagnosticsResult>;
  readFullLog(projectId: string): Promise<string | null>;
  clean(projectId: string, opts?: CleanOptions): Promise<CleanResult>;
  onBuildEvent(listener: (event: BuildEvent) => void): () => void;
  dispose(): Promise<void>;
}

export interface PageRendererInterface {
  renderPages(projectId: string, opts?: RenderPageOptions): Promise<RenderPageResult>;
}
