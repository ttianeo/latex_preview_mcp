import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';
import type {
  LatexDiagnostic,
  LatexEngine,
  ServerConfig,
  ShellEscapeMode,
  ToolchainInfo,
} from '../types.js';
import type { Logger } from '../utils/logger.js';
import { toForwardSlashes } from '../utils/paths.js';
import { runProcess } from '../utils/process.js';
import {
  detectTexDistribution,
  extractMissingTexFiles,
  formatMissingBinaryHint,
  formatMissingPackageHint,
} from './environment.js';
import { parseLatexLogs } from './log-parser.js';

export interface LatexmkCompileOptions {
  rootTexPath: string;
  projectRoot: string;
  workDir: string;
  engine: LatexEngine;
  config: ServerConfig;
  toolchain: ToolchainInfo;
  hasLatexmkrc: boolean;
  logger: Logger;
  signal?: AbortSignal;
}

export interface LatexmkCompileOutput {
  succeeded: boolean;
  pdfPath: string | null;
  logPath: string;
  pageCount: number | null;
  diagnostics: LatexDiagnostic[];
  totalErrors: number;
  totalWarnings: number;
  notices: string[];
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
}

const IGNORED_MIRROR_DIRS: ReadonlySet<string> = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
]);

export function getCompilerFlags(
  engine: LatexEngine,
  shellEscapeMode: ShellEscapeMode,
  allowLatexmkrc: boolean,
): string[] {
  const engineFlag =
    engine === 'xelatex' ? '-xelatex' : engine === 'lualatex' ? '-lualatex' : '-pdf';
  const shellFlag =
    shellEscapeMode === 'restricted'
      ? '-shell-restricted'
      : shellEscapeMode === 'full'
        ? '-shell-escape'
        : '-no-shell-escape';

  const flags = [
    engineFlag,
    shellFlag,
    '-interaction=nonstopmode',
    '-file-line-error',
    '-synctex=1',
    '-recorder',
    '-jobname=preview',
  ];

  if (!allowLatexmkrc) {
    flags.push('-norc');
  }

  return flags;
}

/**
 * TeX engines require subdirectories to already exist under -outdir when
 * documents use \include{sections/ch1}. Mirror any subdirectories containing
 * .tex/.ltx files into workDir (capped at 200 directories).
 */
export function mirrorSourceSubdirs(
  projectRoot: string,
  workDir: string,
  maxDirs = 200,
): number {
  let created = 0;
  const queue: string[] = [projectRoot];

  while (queue.length > 0 && created < maxDirs) {
    const dir = queue.shift();
    if (!dir) {
      break;
    }

    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    let hasTex = false;
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (
          !IGNORED_MIRROR_DIRS.has(entry.name) &&
          !entry.name.startsWith('_minted')
        ) {
          queue.push(join(dir, entry.name));
        }
      } else if (entry.isFile()) {
        const ext = extname(entry.name).toLowerCase();
        if (ext === '.tex' || ext === '.ltx') {
          hasTex = true;
        }
      }
    }

    if (hasTex && dir !== projectRoot) {
      const rel = relative(projectRoot, dir);
      if (rel && !rel.startsWith('..')) {
        mkdirSync(join(workDir, rel), { recursive: true });
        created += 1;
      }
    }
  }

  return created;
}

export async function getPdfPageCount(
  pdfPath: string,
  toolchain: ToolchainInfo,
  timeoutMs = 2000,
): Promise<number | null> {
  if (!toolchain.pdfinfo.available || !existsSync(pdfPath)) {
    return null;
  }

  try {
    const res = await runProcess('pdfinfo', [pdfPath], { timeoutMs });
    if (res.timedOut || res.exitCode !== 0) {
      return null;
    }
    const match = /^Pages:\s+(\d+)/m.exec(res.stdout);
    if (!match || !match[1]) {
      return null;
    }
    const parsed = Number.parseInt(match[1], 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export async function runLatexmkCompile(
  options: LatexmkCompileOptions,
): Promise<LatexmkCompileOutput> {
  const { rootTexPath, projectRoot, workDir, engine, config, toolchain, hasLatexmkrc, logger } =
    options;

  mkdirSync(workDir, { recursive: true });
  mirrorSourceSubdirs(projectRoot, workDir, 200);

  const notices: string[] = [];
  if (hasLatexmkrc && !config.allowLatexmkrc) {
    notices.push(
      'Detected project latexmkrc/.latexmkrc (ignored via -norc for security). Enable --allow-latexmkrc or LATEX_PREVIEW_ALLOW_LATEXMKRC=1 if custom build rules are required.',
    );
  }

  const logPath = join(workDir, 'preview.log');
  const blgPath = join(workDir, 'preview.blg');
  const workPdfPath = join(workDir, 'preview.pdf');
  const distribution = detectTexDistribution(toolchain);

  if (!toolchain.latexmk.available) {
    return {
      succeeded: false,
      pdfPath: null,
      logPath,
      pageCount: null,
      diagnostics: [
        {
          severity: 'error',
          file: basename(rootTexPath),
          message: `latexmk is not installed or not found on PATH. ${formatMissingBinaryHint('latexmk', undefined, distribution)}`,
          source: 'latexmk',
        },
      ],
      totalErrors: 1,
      totalWarnings: 0,
      notices,
      exitCode: null,
      timedOut: false,
      durationMs: 0,
    };
  }

  if (!toolchain.engines[engine]?.available) {
    return {
      succeeded: false,
      pdfPath: null,
      logPath,
      pageCount: null,
      diagnostics: [
        {
          severity: 'error',
          file: basename(rootTexPath),
          message: `TeX engine "${engine}" is not installed or not found on PATH. ${formatMissingBinaryHint(engine, undefined, distribution)}`,
          source: 'latexmk',
        },
      ],
      totalErrors: 1,
      totalWarnings: 0,
      notices,
      exitCode: null,
      timedOut: false,
      durationMs: 0,
    };
  }

  const forwardWorkDir = toForwardSlashes(workDir).replace(/\/+$/, '');
  const baseFlags = getCompilerFlags(engine, config.shellEscapeMode, config.allowLatexmkrc);
  const rawFilename = basename(rootTexPath);
  const safeFilename = rawFilename.startsWith('-') ? `./${rawFilename}` : rawFilename;

  // Redirect epstopdf-base converted outputs inside isolated workDir so Git
  // working trees stay clean and chokidar never loops on *-eps-converted-to.pdf.
  // pdftex.def loads epstopdf-base directly (not epstopdf), which configures outdir via \epstopdfsetup.
  const epstopdfPretex = `\\AddToHook{package/epstopdf-base/after}{\\epstopdfsetup{outdir=${forwardWorkDir}/}}`;

  const args = [
    ...baseFlags,
    `-outdir=${forwardWorkDir}`,
    `-usepretex=${epstopdfPretex}`,
    safeFilename,
  ];

  const shellEscapeEnv =
    config.shellEscapeMode === 'restricted'
      ? 'p'
      : config.shellEscapeMode === 'full'
        ? '1'
        : '0';

  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    shell_escape: shellEscapeEnv,
    openout_any: 'p',
    TEXMFOUTPUT: workDir,
  };

  logger.debug('Spawning latexmk', { cwd: projectRoot, engine, args });

  const procResult = await runProcess('latexmk', args, {
    cwd: projectRoot,
    env: childEnv,
    timeoutMs: config.compileTimeoutMs,
    signal: options.signal,
  });

  const parsed = await parseLatexLogs({
    logPath,
    blgPath,
    projectRoot,
    rootTexPath,
  });

  const diagnostics = [...parsed.diagnostics];
  let totalErrors = parsed.totalErrors;

  const missingTexFiles = extractMissingTexFiles(diagnostics);
  if (missingTexFiles.length > 0) {
    notices.push(formatMissingPackageHint(missingTexFiles, undefined, distribution));
  }

  if (procResult.timedOut) {
    diagnostics.unshift({
      severity: 'error',
      file: basename(rootTexPath),
      message: `LaTeX compilation timed out after ${config.compileTimeoutMs}ms and was terminated.`,
      source: 'latexmk',
    });
    totalErrors += 1;
  } else if (procResult.exitCode !== 0 && totalErrors === 0) {
    const fallbackMsg =
      procResult.stderr
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !/^(?:Initial Win CP|I changed them|Reverting Windows)/i.test(l))
        .slice(-3)
        .join(' | ') || `latexmk exited with code ${procResult.exitCode}`;
    diagnostics.unshift({
      severity: 'error',
      file: basename(rootTexPath),
      message: fallbackMsg,
      source: 'latexmk',
    });
    totalErrors += 1;
  }

  let pdfExists = false;
  try {
    pdfExists = existsSync(workPdfPath) && statSync(workPdfPath).size > 0;
  } catch {
    pdfExists = false;
  }

  const succeeded =
    procResult.exitCode === 0 && !procResult.timedOut && !procResult.aborted && pdfExists;

  const pageCount = pdfExists ? await getPdfPageCount(workPdfPath, toolchain, 2000) : null;

  return {
    succeeded,
    pdfPath: pdfExists ? workPdfPath : null,
    logPath,
    pageCount,
    diagnostics,
    totalErrors,
    totalWarnings: parsed.totalWarnings,
    notices,
    exitCode: procResult.exitCode,
    timedOut: procResult.timedOut,
    durationMs: procResult.durationMs,
  };
}
