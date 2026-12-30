import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  COMMON_LATEX_PACKAGES,
  checkLatexEnvironment,
  detectTexDistribution,
  extractMissingTexFiles,
  extractProjectPackages,
  formatEnvironmentReportText,
  formatMissingBinaryHint,
  formatMissingPackageHint,
  formatStartupToolchainWarnings,
  resolveTlmgrPackageName,
} from '../../src/compiler/environment.js';
import { runLatexmkCompile } from '../../src/compiler/latexmk-runner.js';
import { loadConfig } from '../../src/config.js';
import type { LatexDiagnostic, ToolchainInfo } from '../../src/types.js';
import { createLogger } from '../../src/utils/logger.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'latex-env-test-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeToolchain(overrides: Partial<ToolchainInfo> = {}): ToolchainInfo {
  return {
    latexmk: { available: true, path: '/usr/bin/latexmk', version: 'Latexmk 4.85' },
    engines: {
      xelatex: {
        available: true,
        path: '/usr/bin/xelatex',
        version: 'XeTeX 3.141592653 (TeX Live 2026)',
      },
      pdflatex: {
        available: true,
        path: '/usr/bin/pdflatex',
        version: 'pdfTeX 3.141592653 (TeX Live 2026)',
      },
      lualatex: {
        available: true,
        path: '/usr/bin/lualatex',
        version: 'LuaHBTeX 1.22 (TeX Live 2026)',
      },
    },
    pdfinfo: { available: true, path: '/usr/bin/pdfinfo', version: 'pdfinfo version 25.02.0' },
    pdftoppm: { available: true, path: '/usr/bin/pdftoppm', version: 'pdftoppm version 25.02.0' },
    kpsewhich: { available: true, path: '/usr/bin/kpsewhich', version: 'kpathsea version 6.4.1' },
    ...overrides,
  };
}

function makeAllFoundLookup(
  missingFiles: readonly string[] = [],
): (files: readonly string[]) => Promise<Map<string, string | undefined>> {
  const missingSet = new Set(missingFiles.map((f) => f.toLowerCase()));
  return async (files) => {
    const map = new Map<string, string | undefined>();
    for (const file of files) {
      const key = file.toLowerCase();
      map.set(key, missingSet.has(key) ? undefined : `/texmf-dist/tex/latex/${file}`);
    }
    return map;
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('environment checker', () => {
  it('reports ready when all binaries and common packages are available', async () => {
    const result = await checkLatexEnvironment({
      platform: 'linux',
      toolchain: makeToolchain(),
      packageLookup: makeAllFoundLookup(),
    });

    expect(result.status).toBe('ready');
    expect(result.distribution).toBe('texlive');
    expect(result.issues).toHaveLength(0);
    expect(result.packages.checked).toBe(true);
    expect(result.packages.totalChecked).toBe(COMMON_LATEX_PACKAGES.length);
    expect(result.packages.missingCount).toBe(0);
    expect(result.remediation.byPlatform.windows.commands).toEqual([]);
    expect(result.remediation.byPlatform.macos.commands).toEqual([]);
    expect(result.remediation.byPlatform.linux.commands).toEqual([]);

    const report = formatEnvironmentReportText(result, 'linux');
    expect(report).toContain('LaTeX Environment Check: READY');
    expect(report).toContain('[OK] latexmk');
    expect(report).toContain('[OK] pdftoppm');
    expect(report).toContain('All checked packages are installed.');
  });

  it('reports missing_required with Windows/macOS/Linux remediation when latexmk and engines are missing', async () => {
    const emptyToolchain: ToolchainInfo = {
      latexmk: { available: false },
      engines: {
        xelatex: { available: false },
        pdflatex: { available: false },
        lualatex: { available: false },
      },
      pdfinfo: { available: false },
      pdftoppm: { available: false },
      kpsewhich: { available: false },
    };

    const result = await checkLatexEnvironment({
      platform: 'windows',
      toolchain: emptyToolchain,
    });

    expect(result.status).toBe('missing_required');
    expect(result.packages.checked).toBe(false);
    expect(result.issues.some((i) => i.id === 'missing_latexmk' && i.severity === 'error')).toBe(true);
    expect(result.issues.some((i) => i.id === 'missing_all_engines' && i.severity === 'error')).toBe(true);
    expect(result.issues.some((i) => i.id === 'missing_pdftoppm' && i.severity === 'warning')).toBe(true);
    expect(result.issues.some((i) => i.id === 'missing_pdfinfo' && i.severity === 'warning')).toBe(true);

    expect(result.remediation.byPlatform.windows.commands.join('\n')).toContain('TeXLive.TeXLive');
    expect(result.remediation.byPlatform.windows.commands.join('\n')).toContain('Poppler');
    expect(result.remediation.byPlatform.macos.commands.join('\n')).toContain('mactex');
    expect(result.remediation.byPlatform.macos.commands.join('\n')).toContain('brew install poppler');
    expect(result.remediation.byPlatform.linux.commands.join('\n')).toContain('apt install');
    expect(result.remediation.byPlatform.linux.commands.join('\n')).toContain('poppler-utils');

    const allReport = formatEnvironmentReportText(result, 'all');
    expect(allReport).toContain('Repair Guide (Windows / macOS / Linux):');
    expect(allReport).toContain('### Windows');
    expect(allReport).toContain('### macOS');
    expect(allReport).toContain('### Linux');
  });

  it('reports degraded and exact tlmgr/MiKTeX/Linux commands when packages or pdftoppm are missing', async () => {
    const toolchain = makeToolchain({
      pdftoppm: { available: false },
      engines: {
        xelatex: { available: true, version: 'MiKTeX-XeTeX 4.10' },
        pdflatex: { available: true, version: 'MiKTeX-pdfTeX 4.10' },
        lualatex: { available: false },
      },
    });

    const result = await checkLatexEnvironment({
      platform: 'windows',
      toolchain,
      packages: ['siunitx', 'IEEEtran.cls'],
      packageLookup: makeAllFoundLookup(['xeCJK.sty', 'tikz.sty', 'siunitx.sty']),
    });

    expect(result.status).toBe('degraded');
    expect(result.distribution).toBe('miktex');
    expect(result.packages.missingCount).toBe(3);

    const missingNames = result.packages.items.filter((i) => !i.available).map((i) => i.name);
    expect(missingNames).toContain('xeCJK');
    expect(missingNames).toContain('tikz');
    expect(missingNames).toContain('siunitx');

    // Verify mapped tlmgr package names (tikz -> pgf, xeCJK -> xecjk).
    const winCmds = result.remediation.byPlatform.windows.commands.join('\n');
    const macCmds = result.remediation.byPlatform.macos.commands.join('\n');
    const linuxCmds = result.remediation.byPlatform.linux.commands.join('\n');

    expect(winCmds).toContain('MiKTeX Console');
    expect(winCmds).toContain('pgf');
    expect(winCmds).toContain('xecjk');
    expect(winCmds).toContain('siunitx');
    expect(macCmds).toContain('tlmgr install');
    expect(macCmds).toContain('brew install poppler');
    expect(linuxCmds).toContain('texlive-lang-chinese');
    expect(linuxCmds).toContain('poppler-utils');
  });

  it('scans project .tex preamble packages while skipping comments, built-ins, and local .sty/.cls files', async () => {
    const dir = makeTempDir();
    const preamble = join(dir, 'preamble.tex');
    const mainTex = join(dir, 'main.tex');
    writeFileSync(join(dir, 'localstyle.sty'), '% local project style\n', 'utf8');
    writeFileSync(join(dir, 'customcls.cls'), '% local project class\n', 'utf8');
    writeFileSync(
      preamble,
      [
        '% \\usepackage{commentedout}',
        '\\usepackage[utf8]{inputenc}',
        '\\usepackage{siunitx, algorithm2e}',
        '\\usepackage{localstyle}',
      ].join('\n'),
      'utf8',
    );
    writeFileSync(
      mainTex,
      [
        '\\documentclass{customcls}',
        '\\input{preamble}',
        '\\usepackage{booktabs}',
        '\\begin{document}',
        'Hello',
        '\\end{document}',
      ].join('\n'),
      'utf8',
    );

    const detected = extractProjectPackages(mainTex, dir);
    expect(detected).toEqual(['booktabs.sty', 'siunitx.sty', 'algorithm2e.sty']);

    const env = await checkLatexEnvironment({
      rootTexPath: mainTex,
      projectRoot: dir,
      includeCommonPackages: false,
      platform: 'macos',
      toolchain: makeToolchain(),
      packageLookup: makeAllFoundLookup(['algorithm2e.sty']),
    });

    expect(env.status).toBe('degraded');
    expect(env.packages.totalChecked).toBe(3);
    expect(env.packages.missingCount).toBe(1);
    expect(env.packages.items.find((i) => i.name === 'algorithm2e')?.category).toBe('project');
    expect(env.packages.items.find((i) => i.name === 'algorithm2e')?.available).toBe(false);
  });

  it('extracts missing .sty/.cls files from diagnostics and formats hints cleanly', () => {
    const diagnostics: LatexDiagnostic[] = [
      {
        severity: 'error',
        file: 'main.tex',
        line: 3,
        message: "LaTeX Error: File `xeCJK.sty' not found.",
        source: 'latex',
      },
      {
        severity: 'error',
        file: 'main.tex',
        line: 1,
        message: "LaTeX Error: File `ctexart.cls' not found.",
        source: 'latex',
      },
      {
        severity: 'warning',
        file: 'main.tex',
        message: "File `ignored.sty' not found.",
        source: 'latex',
      },
    ];

    const missing = extractMissingTexFiles(diagnostics);
    expect(missing).toEqual(['xeCJK.sty', 'ctexart.cls']);
    expect(resolveTlmgrPackageName('xeCJK.sty')).toBe('xecjk');
    expect(resolveTlmgrPackageName('ctexart.cls')).toBe('ctex');
    expect(resolveTlmgrPackageName('tikz.sty')).toBe('pgf');

    const hintWin = formatMissingPackageHint(missing, 'windows', 'texlive');
    expect(hintWin).toContain('tlmgr install xecjk ctex');
    expect(hintWin).toContain('latex_check_environment');

    const hintMac = formatMissingBinaryHint('pdftoppm', 'macos');
    expect(hintMac).toContain('brew install poppler');
    expect(hintMac).toContain('latex_check_environment');
  });

  it('produces startup warnings only for missing binaries and detects MiKTeX vs TeX Live', () => {
    const full = makeToolchain();
    expect(detectTexDistribution(full)).toBe('texlive');
    expect(formatStartupToolchainWarnings(full, 'linux')).toEqual([]);

    const partial = makeToolchain({
      latexmk: { available: false },
      pdftoppm: { available: false },
    });
    const warnings = formatStartupToolchainWarnings(partial, 'macos');
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('latexmk');
    expect(warnings[0]).toContain('macOS');
    expect(warnings[1]).toContain('pdftoppm');
    expect(warnings[1]).toContain('brew install poppler');
  });

  it('returns actionable OS remediation directly from runLatexmkCompile when latexmk or engine is missing', async () => {
    const dir = makeTempDir();
    const workDir = join(dir, 'work');
    mkdirSync(workDir, { recursive: true });
    const mainTex = join(dir, 'main.tex');
    writeFileSync(mainTex, '\\documentclass{article}\\begin{document}Hi\\end{document}\n');

    const config = loadConfig(['--data-dir', dir], {});
    const logger = createLogger({ debug: false });

    const noLatexmk = await runLatexmkCompile({
      rootTexPath: mainTex,
      projectRoot: dir,
      workDir,
      engine: 'pdflatex',
      config,
      toolchain: makeToolchain({ latexmk: { available: false } }),
      hasLatexmkrc: false,
      logger,
    });
    expect(noLatexmk.succeeded).toBe(false);
    expect(noLatexmk.diagnostics[0]?.message).toContain('latexmk is not installed');
    expect(noLatexmk.diagnostics[0]?.message).toContain('latex_check_environment');

    const noEngine = await runLatexmkCompile({
      rootTexPath: mainTex,
      projectRoot: dir,
      workDir,
      engine: 'xelatex',
      config,
      toolchain: makeToolchain({
        engines: {
          xelatex: { available: false },
          pdflatex: { available: true },
          lualatex: { available: false },
        },
      }),
      hasLatexmkrc: false,
      logger,
    });
    expect(noEngine.succeeded).toBe(false);
    expect(noEngine.diagnostics[0]?.message).toContain('TeX engine "xelatex" is not installed');
    expect(noEngine.diagnostics[0]?.message).toContain('latex_check_environment');
  });
});
