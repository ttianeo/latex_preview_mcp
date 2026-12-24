import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import type { LatexEngine, RequestedEngine, ToolchainInfo } from '../types.js';
import {
  isDriveOrFilesystemRoot,
  isSafeScanDirectory,
  normalizeCanonicalPath,
  normalizePathForComparison,
  toForwardSlashes,
  validateTexFilePath,
} from '../utils/paths.js';

export interface RootDetectionResult {
  rootTexPath: string;
  projectRoot: string;
  hasLatexmkrc: boolean;
  latexmkrcPath?: string;
  reason: string;
}

export interface EngineDetectionResult {
  engine: LatexEngine;
  reason: string;
  warnings: string[];
}

const MAGIC_ROOT_REGEX = /^\s*%\s*!TEX\s+root\s*=\s*(.+?)\s*$/i;
const MAGIC_PROGRAM_REGEX = /^\s*%\s*!TEX\s+(?:TS-)?program\s*=\s*([a-zA-Z0-9_-]+)\s*$/i;
const SUBFILES_CLASS_REGEX = /\\documentclass\s*\[\s*([^\]]+?)\s*\]\s*\{subfiles\}/;
const DOCUMENTCLASS_REGEX = /\\documentclass(?:\s*\[[^\]]*\])?\s*\{([^}]+)\}/;
const INPUT_PREAMBLE_REGEX = /\\(?:input|include)\s*\{([^}]+)\}/g;

const XELATEX_PACKAGE_REGEX =
  /\\(?:usepackage(?:\s*\[[^\]]*\])?\s*\{[^}]*\b(?:fontspec|xeCJK|ctex)\b[^}]*\}|documentclass(?:\s*\[[^\]]*\])?\s*\{(?:ctexart|ctexrep|ctexbook|ctexbeamer)\})/;
const LUALATEX_REGEX =
  /\\(?:usepackage(?:\s*\[[^\]]*\])?\s*\{[^}]*\bluacode\b[^}]*\}|directlua\b)/;
const CJK_UNICODE_REGEX = /[\u3000-\u303f\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;

const MAX_READ_BYTES = 256 * 1024;

function readTexHead(filePath: string): string {
  try {
    const buf = readFileSync(filePath);
    const slice = buf.length > MAX_READ_BYTES ? buf.subarray(0, MAX_READ_BYTES) : buf;
    return slice.toString('utf8');
  } catch {
    return '';
  }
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

function resolveCandidateTexFile(baseDir: string, relTarget: string): string | null {
  const trimmed = relTarget.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) {
    return null;
  }
  const direct = resolve(baseDir, trimmed);
  if (existsSync(direct) && statSync(direct).isFile()) {
    return normalizeCanonicalPath(direct);
  }
  if (!extname(direct)) {
    const withTex = `${direct}.tex`;
    if (existsSync(withTex) && statSync(withTex).isFile()) {
      return normalizeCanonicalPath(withTex);
    }
  }
  return null;
}

function hasRegularDocumentClass(content: string): boolean {
  const uncommented = stripTexComments(content);
  const match = DOCUMENTCLASS_REGEX.exec(uncommented);
  if (!match || !match[1]) {
    return false;
  }
  return match[1].trim() !== 'subfiles';
}

export function detectLatexmkrc(projectRoot: string): string | null {
  for (const name of ['latexmkrc', '.latexmkrc']) {
    const candidate = join(projectRoot, name);
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Ignore inaccessible candidate.
    }
  }
  return null;
}

function findRootInDirectory(dirPath: string, originalFilePath: string): string | null {
  let entries;
  try {
    entries = readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return null;
  }

  const texCandidates = entries
    .filter((e) => e.isFile() && ['.tex', '.ltx'].includes(extname(e.name).toLowerCase()))
    .map((e) => join(dirPath, e.name));

  if (texCandidates.length === 0) {
    return null;
  }

  const normOrig = normalizePathForComparison(originalFilePath);
  const mainCandidates: Array<{ path: string; isMainName: boolean; referencesOrig: boolean }> = [];

  const relFromDirNoExt = toForwardSlashes(relative(dirPath, originalFilePath)).replace(/\.tex$/i, '');
  const origBaseNoExt = basename(originalFilePath, extname(originalFilePath));

  for (const candidate of texCandidates) {
    if (normalizePathForComparison(candidate) === normOrig) {
      continue;
    }
    const content = readTexHead(candidate);
    if (!hasRegularDocumentClass(content)) {
      continue;
    }
    const uncommented = stripTexComments(content);
    const isMainName = basename(candidate).toLowerCase() === 'main.tex';
    const referencesOrig =
      uncommented.includes(relFromDirNoExt) ||
      uncommented.includes(`{${origBaseNoExt}}`) ||
      uncommented.includes(`/${origBaseNoExt}`);
    mainCandidates.push({ path: normalizeCanonicalPath(candidate), isMainName, referencesOrig });
  }

  if (mainCandidates.length === 0) {
    return null;
  }

  const mainTexRef = mainCandidates.find((c) => c.isMainName && c.referencesOrig);
  if (mainTexRef) {
    return mainTexRef.path;
  }

  const anyRef = mainCandidates.filter((c) => c.referencesOrig);
  if (anyRef.length === 1 && anyRef[0]) {
    return anyRef[0].path;
  }

  const mainNamed = mainCandidates.find((c) => c.isMainName);
  if (mainNamed) {
    return mainNamed.path;
  }

  if (mainCandidates.length === 1 && mainCandidates[0]) {
    return mainCandidates[0].path;
  }

  return null;
}

export function detectRootTex(inputFilePath: string): RootDetectionResult {
  const canonicalInput = validateTexFilePath(inputFilePath);
  const visited = new Set<string>([normalizePathForComparison(canonicalInput)]);
  let current = canonicalInput;
  let reason = 'input file';

  // Step 1 & 2: Follow % !TEX root and \documentclass[...]{subfiles} up to depth 3.
  for (let depth = 0; depth < 3; depth += 1) {
    const content = readTexHead(current);
    const firstLines = content.replace(/\r\n/g, '\n').split('\n').slice(0, 50);

    let nextPath: string | null = null;
    let nextReason = '';

    for (const line of firstLines) {
      const magicMatch = MAGIC_ROOT_REGEX.exec(line);
      if (magicMatch && magicMatch[1]) {
        const resolved = resolveCandidateTexFile(dirname(current), magicMatch[1]);
        if (resolved) {
          nextPath = resolved;
          nextReason = 'resolved via % !TEX root magic comment';
          break;
        }
      }
    }

    if (!nextPath) {
      const uncommented = stripTexComments(content);
      const subfilesMatch = SUBFILES_CLASS_REGEX.exec(uncommented);
      if (subfilesMatch && subfilesMatch[1]) {
        const resolved = resolveCandidateTexFile(dirname(current), subfilesMatch[1]);
        if (resolved) {
          nextPath = resolved;
          nextReason = 'resolved via \\documentclass[...]{subfiles}';
        }
      }
    }

    if (!nextPath) {
      break;
    }

    const normNext = normalizePathForComparison(nextPath);
    if (visited.has(normNext)) {
      break;
    }
    visited.add(normNext);
    current = nextPath;
    reason = nextReason;
  }

  // Step 3: If resolved file already has a regular \documentclass, use it.
  const currentContent = readTexHead(current);
  if (hasRegularDocumentClass(currentContent)) {
    const projectRoot = dirname(current);
    const latexmkrcPath = detectLatexmkrc(projectRoot) ?? undefined;
    return {
      rootTexPath: current,
      projectRoot,
      hasLatexmkrc: Boolean(latexmkrcPath),
      latexmkrcPath,
      reason: reason === 'input file' ? 'contains \\documentclass' : reason,
    };
  }

  // Step 4: Walk up at most 2 parent directories, stopping at .git and never scanning unsafe dirs.
  let scanDir = dirname(current);
  for (let level = 0; level <= 2; level += 1) {
    if (!isSafeScanDirectory(scanDir) || isDriveOrFilesystemRoot(scanDir)) {
      break;
    }

    const foundRoot = findRootInDirectory(scanDir, current);
    if (foundRoot) {
      const projectRoot = dirname(foundRoot);
      const latexmkrcPath = detectLatexmkrc(projectRoot) ?? undefined;
      return {
        rootTexPath: foundRoot,
        projectRoot,
        hasLatexmkrc: Boolean(latexmkrcPath),
        latexmkrcPath,
        reason:
          level === 0
            ? 'discovered sibling root document in project directory'
            : `discovered root document ${level} parent level(s) up`,
      };
    }

    // Stop walking above a Git repository root.
    if (existsSync(join(scanDir, '.git'))) {
      break;
    }

    const parent = dirname(scanDir);
    if (normalizePathForComparison(parent) === normalizePathForComparison(scanDir)) {
      break;
    }
    scanDir = parent;
  }

  const projectRoot = dirname(current);
  const latexmkrcPath = detectLatexmkrc(projectRoot) ?? undefined;
  return {
    rootTexPath: current,
    projectRoot,
    hasLatexmkrc: Boolean(latexmkrcPath),
    latexmkrcPath,
    reason,
  };
}

function parseMagicProgram(content: string): LatexEngine | null {
  const firstLines = content.replace(/\r\n/g, '\n').split('\n').slice(0, 25);
  for (const line of firstLines) {
    const match = MAGIC_PROGRAM_REGEX.exec(line);
    if (!match || !match[1]) {
      continue;
    }
    const raw = match[1].trim().toLowerCase();
    if (raw === 'xelatex' || raw === 'pdflatex' || raw === 'lualatex') {
      return raw;
    }
  }
  return null;
}

function collectPreambleText(rootTexPath: string, rootContent: string): string {
  const parts = [rootContent];
  const baseDir = dirname(rootTexPath);
  const beginDocIdx = rootContent.indexOf('\\begin{document}');
  const preamble = beginDocIdx >= 0 ? rootContent.slice(0, beginDocIdx) : rootContent.slice(0, 8192);
  const uncommentedPreamble = stripTexComments(preamble);

  let count = 0;
  INPUT_PREAMBLE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INPUT_PREAMBLE_REGEX.exec(uncommentedPreamble)) !== null && count < 5) {
    const target = match[1];
    if (!target) {
      continue;
    }
    const resolved = resolveCandidateTexFile(baseDir, target);
    if (resolved) {
      parts.push(readTexHead(resolved));
      count += 1;
    }
  }

  return parts.join('\n');
}

function resolveAvailableEngine(
  preferred: LatexEngine,
  toolchain: ToolchainInfo,
  reason: string,
): EngineDetectionResult {
  const warnings: string[] = [];
  if (toolchain.engines[preferred]?.available) {
    return { engine: preferred, reason, warnings };
  }

  const fallbackOrder: LatexEngine[] =
    preferred === 'xelatex'
      ? ['lualatex', 'pdflatex']
      : preferred === 'lualatex'
        ? ['xelatex', 'pdflatex']
        : ['xelatex', 'lualatex'];

  for (const candidate of fallbackOrder) {
    if (toolchain.engines[candidate]?.available) {
      warnings.push(
        `Preferred engine "${preferred}" is not available; falling back to "${candidate}".`,
      );
      return {
        engine: candidate,
        reason: `${reason} (fallback from unavailable ${preferred})`,
        warnings,
      };
    }
  }

  warnings.push(`Engine "${preferred}" is not available in the probed toolchain.`);
  return { engine: preferred, reason, warnings };
}

export function detectEngine(
  rootTexPath: string,
  requested: RequestedEngine,
  toolchain: ToolchainInfo,
): EngineDetectionResult {
  if (requested !== 'auto') {
    return resolveAvailableEngine(requested, toolchain, 'explicitly requested');
  }

  const rootContent = readTexHead(rootTexPath);
  const magicEngine = parseMagicProgram(rootContent);
  if (magicEngine) {
    return resolveAvailableEngine(magicEngine, toolchain, 'detected via % !TEX program');
  }

  const combinedRaw = collectPreambleText(rootTexPath, rootContent);
  const combinedUncommented = stripTexComments(combinedRaw);

  if (XELATEX_PACKAGE_REGEX.test(combinedUncommented) || CJK_UNICODE_REGEX.test(combinedRaw)) {
    return resolveAvailableEngine(
      'xelatex',
      toolchain,
      'auto-detected CJK/fontspec/ctex usage',
    );
  }

  if (LUALATEX_REGEX.test(combinedUncommented)) {
    return resolveAvailableEngine('lualatex', toolchain, 'auto-detected LuaTeX usage');
  }

  return resolveAvailableEngine('pdflatex', toolchain, 'default engine for standard LaTeX');
}
