import { existsSync, readFileSync, statSync } from 'node:fs';
import { platform as osPlatform } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import type {
  EnvironmentCheckResult,
  EnvironmentCheckStatus,
  EnvironmentIssue,
  LatexDiagnostic,
  LatexEngine,
  PackageCategory,
  PackageCheckEntry,
  PlatformRemediation,
  TargetPlatform,
  TexDistribution,
  ToolchainInfo,
} from '../types.js';
import type { Logger } from '../utils/logger.js';
import { runProcess } from '../utils/process.js';
import { probeToolchain } from './toolchain.js';

export interface CommonPackageSpec {
  name: string;
  file: string;
  tlmgrPackage: string;
  category: Exclude<PackageCategory, 'project' | 'custom'>;
  description: string;
}

export const COMMON_LATEX_PACKAGES: readonly CommonPackageSpec[] = [
  // Core math & document layout
  {
    name: 'amsmath',
    file: 'amsmath.sty',
    tlmgrPackage: 'amsmath',
    category: 'core',
    description: 'AMS math environments and equations',
  },
  {
    name: 'amssymb',
    file: 'amssymb.sty',
    tlmgrPackage: 'amsfonts',
    category: 'core',
    description: 'AMS mathematical symbols',
  },
  {
    name: 'geometry',
    file: 'geometry.sty',
    tlmgrPackage: 'geometry',
    category: 'core',
    description: 'Page layout and margin settings',
  },
  {
    name: 'hyperref',
    file: 'hyperref.sty',
    tlmgrPackage: 'hyperref',
    category: 'core',
    description: 'PDF hyperlinks, cross-references, and bookmarks',
  },
  {
    name: 'xcolor',
    file: 'xcolor.sty',
    tlmgrPackage: 'xcolor',
    category: 'core',
    description: 'Color support for text, tables, and diagrams',
  },
  {
    name: 'booktabs',
    file: 'booktabs.sty',
    tlmgrPackage: 'booktabs',
    category: 'core',
    description: 'Publication-quality horizontal table rules',
  },
  {
    name: 'microtype',
    file: 'microtype.sty',
    tlmgrPackage: 'microtype',
    category: 'core',
    description: 'Micro-typographic font protrusion and expansion',
  },
  // Graphics & figures
  {
    name: 'graphicx',
    file: 'graphicx.sty',
    tlmgrPackage: 'graphics',
    category: 'graphics',
    description: 'Image inclusion via \\includegraphics',
  },
  {
    name: 'tikz',
    file: 'tikz.sty',
    tlmgrPackage: 'pgf',
    category: 'graphics',
    description: 'PGF/TikZ vector graphics',
  },
  {
    name: 'subcaption',
    file: 'subcaption.sty',
    tlmgrPackage: 'caption',
    category: 'graphics',
    description: 'Subfigures and subtables',
  },
  {
    name: 'epstopdf-base',
    file: 'epstopdf-base.sty',
    tlmgrPackage: 'epstopdf-pkg',
    category: 'graphics',
    description: 'On-the-fly EPS-to-PDF conversion in isolated work/',
  },
  // Bibliography & code listings
  {
    name: 'natbib',
    file: 'natbib.sty',
    tlmgrPackage: 'natbib',
    category: 'bibliography',
    description: 'Author-year and numeric BibTeX citations',
  },
  {
    name: 'biblatex',
    file: 'biblatex.sty',
    tlmgrPackage: 'biblatex',
    category: 'bibliography',
    description: 'Modern Biber-backed bibliography management',
  },
  {
    name: 'listings',
    file: 'listings.sty',
    tlmgrPackage: 'listings',
    category: 'code',
    description: 'Source code listings without external dependencies',
  },
  {
    name: 'minted',
    file: 'minted.sty',
    tlmgrPackage: 'minted',
    category: 'code',
    description: 'Pygments syntax-highlighted code blocks',
  },
  // CJK & Unicode fonts
  {
    name: 'fontspec',
    file: 'fontspec.sty',
    tlmgrPackage: 'fontspec',
    category: 'cjk',
    description: 'System OpenType/TrueType fonts for XeLaTeX/LuaLaTeX',
  },
  {
    name: 'xeCJK',
    file: 'xeCJK.sty',
    tlmgrPackage: 'xecjk',
    category: 'cjk',
    description: 'CJK typesetting support under XeLaTeX',
  },
  {
    name: 'ctex',
    file: 'ctex.sty',
    tlmgrPackage: 'ctex',
    category: 'cjk',
    description: 'Chinese LaTeX macro collection and document classes',
  },
];

const KNOWN_TLMGR_MAP: Readonly<Record<string, string>> = {
  amsmath: 'amsmath',
  amssymb: 'amsfonts',
  amsfonts: 'amsfonts',
  amsthm: 'amscls',
  graphicx: 'graphics',
  graphics: 'graphics',
  tikz: 'pgf',
  pgfplots: 'pgfplots',
  subcaption: 'caption',
  caption: 'caption',
  'epstopdf-base': 'epstopdf-pkg',
  epstopdf: 'epstopdf-pkg',
  xecjk: 'xecjk',
  ctex: 'ctex',
  ctexart: 'ctex',
  ctexrep: 'ctex',
  ctexbook: 'ctex',
  ctexbeamer: 'ctex',
  algorithm: 'algorithms',
  algorithmic: 'algorithms',
  algpseudocode: 'algorithmicx',
  algorithm2e: 'algorithm2e',
  tabularx: 'tools',
  longtable: 'tools',
  array: 'tools',
  bm: 'tools',
  multicol: 'tools',
  verbatim: 'tools',
  xspace: 'tools',
  calc: 'tools',
  multirow: 'multirow',
  enumitem: 'enumitem',
  fancyhdr: 'fancyhdr',
  titlesec: 'titlesec',
  siunitx: 'siunitx',
  cleveref: 'cleveref',
  tcolorbox: 'tcolorbox',
  adjustbox: 'adjustbox',
  wrapfig: 'wrapfig',
  float: 'float',
  setspace: 'setspace',
  footmisc: 'footmisc',
  appendix: 'appendix',
  ieeetran: 'ieeetran',
  beamer: 'beamer',
  acmart: 'acmart',
  'revtex4-2': 'revtex',
  'revtex4-1': 'revtex',
  revtex: 'revtex',
  subfiles: 'subfiles',
  standalone: 'standalone',
  luacode: 'luacode',
  fontawesome5: 'fontawesome5',
  fontawesome: 'fontawesome',
  soul: 'soul',
  ulem: 'ulem',
  url: 'url',
  inputenc: 'latex',
  fontenc: 'latex',
  babel: 'babel',
};

const BUILTIN_LATEX_CLASSES: ReadonlySet<string> = new Set([
  'article',
  'report',
  'book',
  'letter',
  'minimal',
  'proc',
  'slides',
  'ltxdoc',
  'ltxguide',
  'ltnews',
]);

const BUILTIN_LATEX_PACKAGES: ReadonlySet<string> = new Set([
  'inputenc',
  'fontenc',
  'ifthen',
  'latexsym',
  'makeidx',
  'showidx',
  'syntonly',
  'tracefnt',
  'alltt',
  'doc',
  'exscale',
  'fixltx2e',
  'flafter',
  'graphpap',
  'newlfont',
  'oldlfont',
  'shortvrb',
]);

const SAFE_TEX_FILE_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$/;
const TEX_EXTENSION_REGEX = /\.(?:sty|cls|def|cfg|clo|fd|bbx|cbx)$/i;
const MISSING_FILE_ERROR_PATTERNS: readonly RegExp[] = [
  /File\s+[`'"]([^`'"\s]+?\.(?:sty|cls|def|cfg|clo|fd|bbx|cbx))[`'"]\s+not\s+found/i,
  /I can't find file\s+[`'"]([^`'"\s]+?\.(?:sty|cls|def|cfg|clo))[`'"]/i,
];
const MAX_TEX_SCAN_BYTES = 256 * 1024;
const INPUT_PREAMBLE_REGEX = /\\(?:input|include)\s*\{([^}]+)\}/g;
const USEPACKAGE_REGEX = /\\(?:usepackage|RequirePackage)(?:\s*\[[^\]]*\])?\s*\{([^}]+)\}/g;
const DOCUMENTCLASS_REGEX = /\\documentclass(?:\s*\[[^\]]*\])?\s*\{([^}]+)\}/;

export type PackageLookupFn = (
  files: readonly string[],
) => Promise<Map<string, string | undefined>>;

export interface CheckEnvironmentOptions {
  rootTexPath?: string;
  projectRoot?: string;
  packages?: readonly string[];
  includeCommonPackages?: boolean;
  platform?: TargetPlatform;
  logger?: Logger;
  toolchain?: ToolchainInfo;
  toolchainProber?: (logger?: Logger) => Promise<ToolchainInfo>;
  packageLookup?: PackageLookupFn;
}

export function detectTargetPlatform(nodePlatform: string = osPlatform()): TargetPlatform {
  if (nodePlatform === 'win32') {
    return 'windows';
  }
  if (nodePlatform === 'darwin') {
    return 'macos';
  }
  return 'linux';
}

export function detectTexDistribution(toolchain: ToolchainInfo): TexDistribution {
  const candidates = [
    toolchain.engines.xelatex.version,
    toolchain.engines.xelatex.path,
    toolchain.engines.pdflatex.version,
    toolchain.engines.pdflatex.path,
    toolchain.engines.lualatex.version,
    toolchain.engines.lualatex.path,
    toolchain.latexmk.version,
    toolchain.latexmk.path,
    toolchain.kpsewhich?.version,
    toolchain.kpsewhich?.path,
  ]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .join('\n');

  if (/miktex/i.test(candidates)) {
    return 'miktex';
  }
  if (/tex\s*live|texlive|mactex/i.test(candidates)) {
    return 'texlive';
  }
  return 'unknown';
}

export function resolveTlmgrPackageName(pkgOrFile: string): string {
  const stripped = pkgOrFile.trim().replace(TEX_EXTENSION_REGEX, '');
  const lower = stripped.toLowerCase();
  return KNOWN_TLMGR_MAP[lower] ?? lower;
}

export function normalizePackageQuery(raw: string): { name: string; file: string } | null {
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_TEX_FILE_REGEX.test(trimmed)) {
    return null;
  }
  if (TEX_EXTENSION_REGEX.test(trimmed)) {
    return {
      name: trimmed.replace(TEX_EXTENSION_REGEX, ''),
      file: trimmed,
    };
  }
  return {
    name: trimmed,
    file: `${trimmed}.sty`,
  };
}

function stripTexComments(content: string): string {
  return content
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => {
      for (let i = 0; i < line.length; i += 1) {
        if (line[i] === '%') {
          let backslashes = 0;
          for (let j = i - 1; j >= 0 && line[j] === '\\'; j -= 1) {
            backslashes += 1;
          }
          if (backslashes % 2 === 0) {
            return line.slice(0, i);
          }
        }
      }
      return line;
    })
    .join('\n');
}

function readTexHead(filePath: string): string {
  try {
    const buf = readFileSync(filePath);
    const slice = buf.length > MAX_TEX_SCAN_BYTES ? buf.subarray(0, MAX_TEX_SCAN_BYTES) : buf;
    return slice.toString('utf8');
  } catch {
    return '';
  }
}

function resolvePreambleInclude(baseDir: string, target: string): string | null {
  const cleaned = target.trim().replace(/^["']|["']$/g, '');
  if (!cleaned) {
    return null;
  }
  const direct = resolve(baseDir, cleaned);
  if (existsSync(direct) && statSync(direct).isFile()) {
    return direct;
  }
  if (!extname(direct)) {
    const withTex = `${direct}.tex`;
    if (existsSync(withTex) && statSync(withTex).isFile()) {
      return withTex;
    }
  }
  return null;
}

function existsLocallyInProject(fileName: string, projectRoot: string, rootTexDir: string): boolean {
  const candidates = [join(projectRoot, fileName), join(rootTexDir, fileName)];
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return true;
      }
    } catch {
      // Ignore filesystem errors.
    }
  }
  return false;
}

/**
 * Scan a root .tex file (and up to 5 preamble \input/\include files) for
 * external \documentclass and \usepackage/\RequirePackage dependencies,
 * skipping built-in LaTeX2e classes and local .sty/.cls files in the project.
 */
export function extractProjectPackages(rootTexPath: string, projectRoot?: string): string[] {
  const rootDir = dirname(rootTexPath);
  const effectiveRoot = projectRoot ?? rootDir;
  const rootContent = readTexHead(rootTexPath);
  if (!rootContent) {
    return [];
  }

  const parts: string[] = [];
  const beginDocIdx = rootContent.indexOf('\\begin{document}');
  const preamble = beginDocIdx >= 0 ? rootContent.slice(0, beginDocIdx) : rootContent.slice(0, 16384);
  const uncommentedPreamble = stripTexComments(preamble);
  parts.push(uncommentedPreamble);

  let includedCount = 0;
  INPUT_PREAMBLE_REGEX.lastIndex = 0;
  let incMatch: RegExpExecArray | null;
  while ((incMatch = INPUT_PREAMBLE_REGEX.exec(uncommentedPreamble)) !== null && includedCount < 5) {
    const target = incMatch[1];
    if (!target) {
      continue;
    }
    const resolved = resolvePreambleInclude(rootDir, target);
    if (resolved) {
      parts.push(stripTexComments(readTexHead(resolved)));
      includedCount += 1;
    }
  }

  const combined = parts.join('\n');
  const seen = new Set<string>();
  const results: string[] = [];

  const addIfExternal = (rawFile: string) => {
    const norm = normalizePackageQuery(rawFile);
    if (!norm) {
      return;
    }
    const key = norm.file.toLowerCase();
    if (seen.has(key)) {
      return;
    }
    if (existsLocallyInProject(norm.file, effectiveRoot, rootDir)) {
      return;
    }
    seen.add(key);
    results.push(norm.file);
  };

  const clsMatch = DOCUMENTCLASS_REGEX.exec(combined);
  if (clsMatch && clsMatch[1]) {
    const clsName = clsMatch[1].trim();
    if (clsName && !BUILTIN_LATEX_CLASSES.has(clsName.toLowerCase())) {
      addIfExternal(clsName.endsWith('.cls') ? clsName : `${clsName}.cls`);
    }
  }

  USEPACKAGE_REGEX.lastIndex = 0;
  let pkgMatch: RegExpExecArray | null;
  while ((pkgMatch = USEPACKAGE_REGEX.exec(combined)) !== null) {
    const list = pkgMatch[1];
    if (!list) {
      continue;
    }
    for (const token of list.split(',')) {
      const cleaned = token.trim();
      if (!cleaned || BUILTIN_LATEX_PACKAGES.has(cleaned.toLowerCase())) {
        continue;
      }
      addIfExternal(cleaned);
    }
  }

  return results;
}

export async function probeLatexPackages(
  files: readonly string[],
  timeoutMs = 10_000,
): Promise<Map<string, string | undefined>> {
  const result = new Map<string, string | undefined>();
  const safeFiles = Array.from(
    new Set(files.map((f) => f.trim()).filter((f) => SAFE_TEX_FILE_REGEX.test(f))),
  );

  for (const file of safeFiles) {
    result.set(file.toLowerCase(), undefined);
  }

  if (safeFiles.length === 0) {
    return result;
  }

  const chunkSize = 60;
  for (let offset = 0; offset < safeFiles.length; offset += chunkSize) {
    const chunk = safeFiles.slice(offset, offset + chunkSize);
    try {
      const proc = await runProcess('kpsewhich', chunk, { timeoutMs });
      if (proc.timedOut) {
        continue;
      }
      const lines = proc.stdout
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);

      for (const foundPath of lines) {
        const base = foundPath.split(/[\\/]/).pop();
        if (!base) {
          continue;
        }
        const key = base.toLowerCase();
        if (result.has(key) && result.get(key) === undefined) {
          result.set(key, foundPath);
        }
      }
    } catch {
      // Leave unprobed entries as undefined if kpsewhich fails to spawn.
    }
  }

  return result;
}

export function extractMissingTexFiles(diagnostics: readonly LatexDiagnostic[]): string[] {
  const found: string[] = [];
  const seen = new Set<string>();

  for (const diag of diagnostics) {
    if (diag.severity !== 'error') {
      continue;
    }
    const text = diag.rawContext ? `${diag.message}\n${diag.rawContext}` : diag.message;
    for (const pattern of MISSING_FILE_ERROR_PATTERNS) {
      const match = pattern.exec(text);
      if (match && match[1]) {
        const file = match[1].trim();
        const key = file.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          found.push(file);
        }
      }
    }
  }

  return found;
}

function dedupeStrings(items: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function buildTexInstallRemediation(
  missingLatexmk: boolean,
  missingEngines: readonly LatexEngine[],
  allEnginesMissing: boolean,
  distribution: TexDistribution,
): Record<TargetPlatform, string[]> {
  const needsFullTex = allEnginesMissing || (missingLatexmk && missingEngines.length >= 2);
  const tlmgrTargets: string[] = [];
  if (missingLatexmk) tlmgrTargets.push('latexmk');
  if (missingEngines.includes('xelatex')) tlmgrTargets.push('xetex');
  if (missingEngines.includes('lualatex')) tlmgrTargets.push('luatex');
  if (missingEngines.includes('pdflatex')) tlmgrTargets.push('pdftex');

  if (needsFullTex) {
    return {
      windows: [
        'winget install -e --id TeXLive.TeXLive   # Recommended: bundles latexmk, xelatex, pdflatex, lualatex, pdftoppm, pdfinfo',
        '# Or download the TeX Live installer from https://tug.org/texlive/windows.html',
        '# Alternative (MiKTeX + Strawberry Perl for latexmk): winget install -e --id MiKTeX.MiKTeX && winget install -e --id StrawberryPerl.StrawberryPerl',
      ],
      macos: [
        'brew install --cask mactex-no-gui   # Full MacTeX without GUI apps (or: brew install --cask mactex)',
        '# Lightweight BasicTeX alternative: brew install --cask basictex && eval "$(/usr/libexec/path_helper)" && sudo tlmgr update --self && sudo tlmgr install latexmk',
      ],
      linux: [
        'sudo apt update && sudo apt install -y latexmk texlive-latex-base texlive-latex-recommended texlive-latex-extra texlive-xetex texlive-luatex   # Debian/Ubuntu',
        'sudo dnf install -y latexmk texlive-scheme-medium texlive-xetex texlive-luatex   # Fedora/RHEL',
        'sudo pacman -S texlive-binextra texlive-latexrecommended texlive-latexextra texlive-xetex texlive-luatex   # Arch Linux',
      ],
    };
  }

  const pkgList = dedupeStrings(tlmgrTargets).join(' ');
  const linuxAptPkgs: string[] = [];
  if (missingLatexmk) linuxAptPkgs.push('latexmk');
  if (missingEngines.includes('xelatex')) linuxAptPkgs.push('texlive-xetex');
  if (missingEngines.includes('lualatex')) linuxAptPkgs.push('texlive-luatex');
  if (missingEngines.includes('pdflatex')) linuxAptPkgs.push('texlive-latex-base');

  const linuxDnfPkgs: string[] = [];
  if (missingLatexmk) linuxDnfPkgs.push('latexmk');
  if (missingEngines.includes('xelatex')) linuxDnfPkgs.push('texlive-xetex');
  if (missingEngines.includes('lualatex')) linuxDnfPkgs.push('texlive-luatex');
  if (missingEngines.includes('pdflatex')) linuxDnfPkgs.push('texlive-latex');

  const linuxPacmanPkgs: string[] = [];
  if (missingLatexmk) linuxPacmanPkgs.push('texlive-binextra');
  if (missingEngines.includes('xelatex')) linuxPacmanPkgs.push('texlive-xetex');
  if (missingEngines.includes('lualatex')) linuxPacmanPkgs.push('texlive-luatex');
  if (missingEngines.includes('pdflatex')) linuxPacmanPkgs.push('texlive-latex');

  const winCmds: string[] = [];
  if (distribution === 'miktex') {
    if (missingLatexmk) {
      winCmds.push(
        'winget install -e --id StrawberryPerl.StrawberryPerl   # Required by latexmk on MiKTeX, then install latexmk in MiKTeX Console',
      );
    }
    winCmds.push(
      `# Open MiKTeX Console -> Packages and install: ${pkgList}`,
    );
  } else {
    winCmds.push(`tlmgr install ${pkgList}`);
    if (missingLatexmk) {
      winCmds.push(
        '# If using MiKTeX instead of TeX Live, also install Strawberry Perl: winget install -e --id StrawberryPerl.StrawberryPerl',
      );
    }
  }

  return {
    windows: winCmds,
    macos: [`sudo tlmgr update --self && sudo tlmgr install ${pkgList}`],
    linux: [
      `sudo apt update && sudo apt install -y ${dedupeStrings(linuxAptPkgs).join(' ')}   # Debian/Ubuntu`,
      `sudo dnf install -y ${dedupeStrings(linuxDnfPkgs).join(' ')}   # Fedora/RHEL`,
      `sudo pacman -S ${dedupeStrings(linuxPacmanPkgs).join(' ')}   # Arch Linux`,
    ],
  };
}

function buildPopplerRemediation(): Record<TargetPlatform, string[]> {
  return {
    windows: [
      'winget install -e --id oschwartz10612.Poppler   # Or: choco install poppler / scoop install poppler',
      '# Note: TeX Live on Windows already includes pdftoppm.exe and pdfinfo.exe under <TeXLive>\\bin\\windows — add that folder to PATH if TeX Live is installed.',
    ],
    macos: ['brew install poppler'],
    linux: [
      'sudo apt update && sudo apt install -y poppler-utils   # Debian/Ubuntu',
      'sudo dnf install -y poppler-utils   # Fedora/RHEL',
      'sudo pacman -S poppler   # Arch Linux',
    ],
  };
}

function buildPackagesRemediation(
  missingItems: readonly PackageCheckEntry[],
  distribution: TexDistribution,
): Record<TargetPlatform, string[]> {
  const tlmgrPackages = dedupeStrings(missingItems.map((p) => p.tlmgrPackage));
  const pkgArgs = tlmgrPackages.join(' ');
  const hasCjkMissing = missingItems.some(
    (p) =>
      p.category === 'cjk' ||
      ['xecjk', 'ctex'].includes(p.tlmgrPackage.toLowerCase()),
  );
  const hasBiblatexMissing = missingItems.some((p) => p.tlmgrPackage === 'biblatex');

  const aptExtras = ['texlive-latex-extra', 'texlive-fonts-recommended'];
  if (hasBiblatexMissing) aptExtras.push('texlive-bibtex-extra', 'biber');
  if (hasCjkMissing) aptExtras.push('texlive-xetex', 'texlive-lang-chinese');

  const pacmanExtras = ['texlive-latexextra'];
  if (hasBiblatexMissing) pacmanExtras.push('texlive-bibtexextra', 'biber');
  if (hasCjkMissing) pacmanExtras.push('texlive-langchinese');

  const dnfTargets = missingItems
    .slice(0, 6)
    .map((p) => `'tex(${p.file})'`)
    .join(' ');

  const winCmds: string[] = [];
  if (distribution === 'miktex') {
    winCmds.push(
      `# Open MiKTeX Console -> Packages (or enable automatic package installation) and install: ${pkgArgs}`,
    );
    winCmds.push(`tlmgr install ${pkgArgs}   # If using TeX Live`);
  } else {
    winCmds.push(`tlmgr install ${pkgArgs}   # TeX Live (run in an elevated terminal if installed system-wide)`);
    winCmds.push(
      `# If using MiKTeX: open MiKTeX Console -> Packages and install: ${pkgArgs}`,
    );
  }

  return {
    windows: winCmds,
    macos: [`sudo tlmgr update --self && sudo tlmgr install ${pkgArgs}`],
    linux: [
      `tlmgr install ${pkgArgs}   # Upstream TeX Live (add sudo if installed system-wide)`,
      `sudo apt update && sudo apt install -y ${dedupeStrings(aptExtras).join(' ')}   # Debian/Ubuntu distro TeX Live`,
      `sudo dnf install -y ${dnfTargets}   # Fedora/RHEL`,
      `sudo pacman -S ${dedupeStrings(pacmanExtras).join(' ')}   # Arch Linux`,
    ],
  };
}

export async function checkLatexEnvironment(
  options: CheckEnvironmentOptions = {},
): Promise<EnvironmentCheckResult> {
  const currentPlatform = options.platform ?? detectTargetPlatform();
  const toolchain =
    options.toolchain ?? (await (options.toolchainProber ?? probeToolchain)(options.logger));
  const distribution = detectTexDistribution(toolchain);
  const kpsewhichAvailable = Boolean(toolchain.kpsewhich?.available);

  const includeCommon = options.includeCommonPackages ?? true;
  const specMap = new Map<
    string,
    { name: string; file: string; tlmgrPackage: string; category: PackageCategory; description?: string }
  >();

  if (includeCommon) {
    for (const spec of COMMON_LATEX_PACKAGES) {
      specMap.set(spec.file.toLowerCase(), { ...spec });
    }
  }

  let projectPackages: string[] | undefined;
  if (options.rootTexPath) {
    projectPackages = extractProjectPackages(options.rootTexPath, options.projectRoot);
    for (const rawFile of projectPackages) {
      const norm = normalizePackageQuery(rawFile);
      if (!norm) {
        continue;
      }
      const key = norm.file.toLowerCase();
      const existing = specMap.get(key);
      if (existing) {
        existing.category = 'project';
      } else {
        specMap.set(key, {
          name: norm.name,
          file: norm.file,
          tlmgrPackage: resolveTlmgrPackageName(norm.file),
          category: 'project',
          description: 'Used by the target LaTeX project',
        });
      }
    }
  }

  if (options.packages && options.packages.length > 0) {
    for (const rawPkg of options.packages) {
      const norm = normalizePackageQuery(rawPkg);
      if (!norm) {
        continue;
      }
      const key = norm.file.toLowerCase();
      if (!specMap.has(key)) {
        specMap.set(key, {
          name: norm.name,
          file: norm.file,
          tlmgrPackage: resolveTlmgrPackageName(norm.file),
          category: 'custom',
          description: 'Requested via latex_check_environment',
        });
      }
    }
  }

  const requestedFiles = Array.from(specMap.values()).map((s) => s.file);
  const shouldCheckPackages = requestedFiles.length > 0;
  let foundMap = new Map<string, string | undefined>();
  if (shouldCheckPackages && kpsewhichAvailable) {
    const lookupFn = options.packageLookup ?? probeLatexPackages;
    foundMap = await lookupFn(requestedFiles);
  }

  const packageItems: PackageCheckEntry[] = [];
  if (shouldCheckPackages && kpsewhichAvailable) {
    for (const spec of specMap.values()) {
      const foundPath = foundMap.get(spec.file.toLowerCase());
      packageItems.push({
        name: spec.name,
        file: spec.file,
        tlmgrPackage: spec.tlmgrPackage,
        category: spec.category,
        available: foundPath !== undefined,
        path: foundPath,
        description: spec.description,
      });
    }
  }

  const missingPackages = packageItems.filter((p) => !p.available);
  const missingCoreCount = missingPackages.filter(
    (p) => p.category === 'core' || p.category === 'project' || p.category === 'custom',
  ).length;

  const enginesList: LatexEngine[] = ['xelatex', 'pdflatex', 'lualatex'];
  const availableEngines = enginesList.filter((e) => toolchain.engines[e].available);
  const missingEngines = enginesList.filter((e) => !toolchain.engines[e].available);
  const allEnginesMissing = availableEngines.length === 0;

  const issues: EnvironmentIssue[] = [];

  if (!toolchain.latexmk.available) {
    issues.push({
      id: 'missing_latexmk',
      severity: 'error',
      component: 'latexmk',
      message: 'latexmk is not installed or not found on PATH. Compilation via latex_preview cannot run without latexmk.',
      remediation: buildTexInstallRemediation(true, missingEngines, allEnginesMissing, distribution),
    });
  }

  if (allEnginesMissing) {
    issues.push({
      id: 'missing_all_engines',
      severity: 'error',
      component: 'tex-engines',
      message: 'None of xelatex, pdflatex, or lualatex were found on PATH. Install a TeX distribution (TeX Live / MacTeX / MiKTeX).',
      remediation: buildTexInstallRemediation(!toolchain.latexmk.available, missingEngines, true, distribution),
    });
  } else if (missingEngines.length > 0) {
    const cjkNote = missingEngines.includes('xelatex')
      ? ' Documents using CJK/xeCJK/ctex/fontspec require xelatex.'
      : '';
    issues.push({
      id: 'missing_some_engines',
      severity: 'warning',
      component: 'tex-engines',
      message: `Optional TeX engine(s) not found on PATH: ${missingEngines.join(', ')} (available: ${availableEngines.join(', ')}).${cjkNote}`,
      remediation: buildTexInstallRemediation(false, missingEngines, false, distribution),
    });
  }

  if (!toolchain.pdftoppm.available) {
    issues.push({
      id: 'missing_pdftoppm',
      severity: 'warning',
      component: 'pdftoppm',
      message: 'pdftoppm (Poppler) is not installed or not found on PATH. Compilation and PDF.js preview still work, but latex_render_page_image is unavailable.',
      remediation: buildPopplerRemediation(),
    });
  }

  if (!toolchain.pdfinfo.available) {
    issues.push({
      id: 'missing_pdfinfo',
      severity: 'warning',
      component: 'pdfinfo',
      message: 'pdfinfo (Poppler) is not installed or not found on PATH. Builds still succeed, but pageCount will be reported as null.',
      remediation: buildPopplerRemediation(),
    });
  }

  if (shouldCheckPackages && !kpsewhichAvailable) {
    issues.push({
      id: 'missing_kpsewhich',
      severity: 'warning',
      component: 'kpsewhich',
      message: 'kpsewhich was not found on PATH, so installed LaTeX packages could not be inspected.',
      remediation: buildTexInstallRemediation(true, missingEngines, allEnginesMissing, distribution),
    });
  } else if (missingPackages.length > 0) {
    const missingProject = missingPackages.filter((p) => p.category === 'project');
    const missingNames = missingPackages.map((p) => p.name).join(', ');
    const projectPrefix =
      missingProject.length > 0
        ? `Includes ${missingProject.length} package(s) used by the target project (${missingProject.map((p) => p.name).join(', ')}). `
        : '';
    issues.push({
      id: 'missing_packages',
      severity: 'warning',
      component: 'latex-packages',
      message: `${missingPackages.length} checked LaTeX package(s) not found via kpsewhich: ${missingNames}. ${projectPrefix}`.trim(),
      remediation: buildPackagesRemediation(missingPackages, distribution),
    });
  }

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarning = issues.some((i) => i.severity === 'warning');
  const status: EnvironmentCheckStatus = hasError
    ? 'missing_required'
    : hasWarning
      ? 'degraded'
      : 'ready';

  const platforms: readonly TargetPlatform[] = ['windows', 'macos', 'linux'];
  const byPlatform = {} as Record<TargetPlatform, PlatformRemediation>;

  for (const plat of platforms) {
    const commands = dedupeStrings(issues.flatMap((issue) => issue.remediation[plat]));
    const notes: string[] = [];

    if (issues.length > 0) {
      if (plat === 'windows') {
        notes.push(
          'After installing TeX Live / MiKTeX / Poppler, restart your IDE or MCP host so the updated PATH takes effect.',
        );
      } else if (plat === 'macos') {
        notes.push(
          'Ensure /Library/TeX/texbin and Homebrew bin (/opt/homebrew/bin or /usr/local/bin) are in PATH, then restart your MCP client.',
        );
      } else {
        notes.push(
          'If you installed upstream TeX Live manually (not via apt/dnf/pacman), make sure its bin/<arch>-linux directory is on PATH before restarting your MCP client.',
        );
      }
      if (missingPackages.length > 0) {
        notes.push(
          'After installing missing TeX packages with tlmgr or your package manager, re-run latex_check_environment (no server restart needed for new packages).',
        );
      }
    }

    byPlatform[plat] = {
      platform: plat,
      summary:
        issues.length === 0
          ? 'All checked LaTeX tools and packages are installed and ready.'
          : hasError
            ? 'Required TeX compilation tools are missing. Run the commands below to install them.'
            : 'Core compilation is available, with optional tools or packages missing.',
      commands,
      notes,
    };
  }

  return {
    status,
    platform: currentPlatform,
    nodeVersion: process.version,
    distribution,
    toolchain,
    packages: {
      checked: shouldCheckPackages && kpsewhichAvailable,
      kpsewhichAvailable,
      totalChecked: packageItems.length,
      availableCount: packageItems.length - missingPackages.length,
      missingCount: missingPackages.length,
      missingCoreCount,
      items: packageItems,
      ...(options.rootTexPath ? { projectRootTexPath: options.rootTexPath } : {}),
      ...(projectPackages ? { projectPackages } : {}),
    },
    issues,
    remediation: {
      currentPlatform,
      byPlatform,
    },
  };
}

export function formatMissingBinaryHint(
  binary: 'latexmk' | LatexEngine | 'pdftoppm' | 'pdfinfo',
  targetPlatform: TargetPlatform = detectTargetPlatform(),
  distribution: TexDistribution = 'unknown',
): string {
  let commands: string[];
  if (binary === 'pdftoppm' || binary === 'pdfinfo') {
    commands = buildPopplerRemediation()[targetPlatform];
  } else if (binary === 'latexmk') {
    commands = buildTexInstallRemediation(true, ['xelatex', 'pdflatex', 'lualatex'], true, distribution)[
      targetPlatform
    ];
  } else {
    commands = buildTexInstallRemediation(false, [binary], false, distribution)[targetPlatform];
  }

  const label =
    targetPlatform === 'windows' ? 'Windows' : targetPlatform === 'macos' ? 'macOS' : 'Linux';
  const primaryCmd = commands[0] ?? '';
  return `Fix (${label}): ${primaryCmd}. Run latex_check_environment for full Windows/macOS/Linux diagnostics and package checks.`;
}

export function formatMissingPackageHint(
  missingFiles: readonly string[],
  targetPlatform: TargetPlatform = detectTargetPlatform(),
  distribution: TexDistribution = 'unknown',
): string {
  const entries: PackageCheckEntry[] = missingFiles.map((file) => ({
    name: file.replace(TEX_EXTENSION_REGEX, ''),
    file,
    tlmgrPackage: resolveTlmgrPackageName(file),
    category: 'project',
    available: false,
  }));

  const rem = buildPackagesRemediation(entries, distribution)[targetPlatform];
  const label =
    targetPlatform === 'windows' ? 'Windows' : targetPlatform === 'macos' ? 'macOS' : 'Linux';
  const primary = rem[0] ?? '';
  return `Missing LaTeX package file(s): ${missingFiles.join(', ')}. Fix (${label}): ${primary}. Call latex_check_environment for full cross-platform guidance.`;
}

export function formatStartupToolchainWarnings(
  toolchain: ToolchainInfo,
  targetPlatform: TargetPlatform = detectTargetPlatform(),
): string[] {
  const warnings: string[] = [];
  const distribution = detectTexDistribution(toolchain);
  const availableEngines = (['xelatex', 'pdflatex', 'lualatex'] as const).filter(
    (e) => toolchain.engines[e].available,
  );

  if (!toolchain.latexmk.available) {
    warnings.push(
      `Missing required tool "latexmk" on PATH — LaTeX compilation will fail until installed. ${formatMissingBinaryHint('latexmk', targetPlatform, distribution)}`,
    );
  }
  if (availableEngines.length === 0) {
    warnings.push(
      `No TeX engine (xelatex/pdflatex/lualatex) found on PATH — LaTeX compilation will fail until installed. ${formatMissingBinaryHint('xelatex', targetPlatform, distribution)}`,
    );
  }
  if (!toolchain.pdftoppm.available) {
    warnings.push(
      `Optional tool "pdftoppm" not found on PATH — latex_render_page_image will be unavailable (PDF compilation & live preview still work). ${formatMissingBinaryHint('pdftoppm', targetPlatform, distribution)}`,
    );
  } else if (!toolchain.pdfinfo.available) {
    warnings.push(
      `Optional tool "pdfinfo" not found on PATH — pageCount will report null. ${formatMissingBinaryHint('pdfinfo', targetPlatform, distribution)}`,
    );
  }

  return warnings;
}

function platformDisplayName(p: TargetPlatform): string {
  return p === 'windows' ? 'Windows' : p === 'macos' ? 'macOS' : 'Linux';
}

function formatBinaryLine(
  label: string,
  info: { available: boolean; path?: string; version?: string } | undefined,
  role: string,
): string {
  if (!info?.available) {
    return `- [MISSING] ${label} (${role})`;
  }
  const detailParts: string[] = [];
  if (info.path) detailParts.push(info.path);
  if (info.version) detailParts.push(info.version);
  const detail = detailParts.length > 0 ? ` — ${detailParts.join(' | ')}` : '';
  return `- [OK] ${label} (${role})${detail}`;
}

export function formatEnvironmentReportText(
  result: EnvironmentCheckResult,
  displayPlatform: TargetPlatform | 'all' = result.platform,
): string {
  const statusTag =
    result.status === 'ready'
      ? 'READY'
      : result.status === 'degraded'
        ? 'DEGRADED'
        : 'MISSING REQUIRED TOOLS';

  const lines: string[] = [
    `LaTeX Environment Check: ${statusTag}`,
    `- Platform: ${platformDisplayName(result.platform)} | Node.js: ${result.nodeVersion} | TeX Distribution: ${result.distribution}`,
    '',
    'Toolchain:',
    formatBinaryLine('latexmk', result.toolchain.latexmk, 'required compiler orchestrator'),
    formatBinaryLine('xelatex', result.toolchain.engines.xelatex, 'engine — recommended for CJK/Unicode'),
    formatBinaryLine('pdflatex', result.toolchain.engines.pdflatex, 'engine — standard LaTeX'),
    formatBinaryLine('lualatex', result.toolchain.engines.lualatex, 'engine — LuaTeX'),
    formatBinaryLine('pdftoppm', result.toolchain.pdftoppm, 'required for latex_render_page_image'),
    formatBinaryLine('pdfinfo', result.toolchain.pdfinfo, 'optional — reads PDF pageCount'),
    formatBinaryLine('kpsewhich', result.toolchain.kpsewhich, 'optional — checks installed LaTeX packages'),
  ];

  lines.push('');
  if (result.packages.checked) {
    lines.push(
      `LaTeX Packages (${result.packages.availableCount}/${result.packages.totalChecked} available, ${result.packages.missingCount} missing):`,
    );
    if (result.packages.projectRootTexPath) {
      lines.push(
        `- Project scanned: ${result.packages.projectRootTexPath} (${result.packages.projectPackages?.length ?? 0} external package(s) detected)`,
      );
    }
    const missing = result.packages.items.filter((p) => !p.available);
    if (missing.length === 0) {
      lines.push('- All checked packages are installed.');
    } else {
      for (const pkg of missing) {
        const tlmgrHint = pkg.tlmgrPackage !== pkg.name.toLowerCase() ? `, tlmgr: ${pkg.tlmgrPackage}` : '';
        lines.push(`- [MISSING] ${pkg.name} (${pkg.file}, ${pkg.category}${tlmgrHint})`);
      }
    }
  } else if (!result.packages.kpsewhichAvailable) {
    lines.push('LaTeX Packages: skipped (kpsewhich not available on PATH)');
  } else {
    lines.push('LaTeX Packages: skipped (no packages requested)');
  }

  if (result.issues.length > 0) {
    lines.push('');
    lines.push(`Issues (${result.issues.length}):`);
    for (const issue of result.issues) {
      lines.push(`- [${issue.severity.toUpperCase()}] (${issue.component}) ${issue.message}`);
    }

    const platformsToShow: TargetPlatform[] =
      displayPlatform === 'all' ? ['windows', 'macos', 'linux'] : [displayPlatform];

    lines.push('');
    lines.push(
      displayPlatform === 'all'
        ? 'Repair Guide (Windows / macOS / Linux):'
        : `Repair Guide (${platformDisplayName(displayPlatform)}):`,
    );

    for (const plat of platformsToShow) {
      const guide = result.remediation.byPlatform[plat];
      if (platformsToShow.length > 1) {
        lines.push(`### ${platformDisplayName(plat)}`);
      }
      for (const cmd of guide.commands) {
        lines.push(`  ${cmd}`);
      }
      for (const note of guide.notes) {
        lines.push(`  Note: ${note}`);
      }
    }

    if (displayPlatform !== 'all') {
      lines.push(
        '(Tip: pass platform="all" to view Windows, macOS, and Linux repair commands together; structuredContent always includes all three.)',
      );
    }
  } else {
    lines.push('');
    lines.push('All checked LaTeX tools and packages are ready.');
  }

  return lines.join('\n');
}
