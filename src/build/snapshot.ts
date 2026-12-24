import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative } from 'node:path';
import type { LatexEngine } from '../types.js';
import { isPathInside, toForwardSlashes } from '../utils/paths.js';

export const WATCHED_TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  '.tex',
  '.ltx',
  '.dtx',
  '.ins',
  '.bib',
  '.bst',
  '.bbx',
  '.cbx',
  '.ist',
  '.cls',
  '.sty',
  '.def',
  '.cfg',
  '.clo',
  '.fd',
  '.tikz',
  '.pgf',
  '.csv',
  '.dat',
]);

export const WATCHED_BINARY_EXTENSIONS: ReadonlySet<string> = new Set([
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.eps',
  '.svg',
]);

const IGNORED_DIRECTORY_NAMES: ReadonlySet<string> = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
]);

const IGNORED_AUX_EXTENSIONS: ReadonlySet<string> = new Set([
  '.aux',
  '.log',
  '.fls',
  '.fdb_latexmk',
  '.synctex',
  '.toc',
  '.lof',
  '.lot',
  '.bbl',
  '.blg',
  '.bcf',
  '.nav',
  '.snm',
  '.out',
  '.vrb',
  '.idx',
  '.ilg',
  '.ind',
  '.xdv',
  '.dvi',
  '.acn',
  '.acr',
  '.alg',
  '.glg',
  '.glo',
  '.gls',
  '.swp',
  '.swo',
  '.swx',
  '.tmp',
  '.bak',
  '.orig',
  '.part',
  '.crdownload',
]);

const MAX_TEXT_HASH_BYTES = 2 * 1024 * 1024;
const MAX_MANIFEST_ENTRIES = 10_000;
const MAX_MANIFEST_DEPTH = 12;

export function isIgnoredDirectoryName(dirName: string): boolean {
  const lower = dirName.toLowerCase();
  return IGNORED_DIRECTORY_NAMES.has(lower) || lower.startsWith('_minted');
}

export function isIgnoredFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (
    lower === '4913' ||
    lower.startsWith('~$') ||
    lower.startsWith('.#') ||
    lower.endsWith('~') ||
    (lower.startsWith('#') && lower.endsWith('#')) ||
    lower.endsWith('-eps-converted-to.pdf') ||
    lower.endsWith('.synctex.gz') ||
    lower.endsWith('.synctex(busy)') ||
    lower.endsWith('.run.xml')
  ) {
    return true;
  }

  const ext = extname(lower);
  return IGNORED_AUX_EXTENSIONS.has(ext);
}

export function isWatchedSourceFile(
  filePath: string,
  projectRoot: string,
  allowLatexmkrc = false,
): boolean {
  if (!isPathInside(projectRoot, filePath)) {
    return false;
  }

  const rel = toForwardSlashes(relative(projectRoot, filePath));
  if (!rel || rel.startsWith('..')) {
    return false;
  }

  const segments = rel.split('/');
  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i];
    if (seg && isIgnoredDirectoryName(seg)) {
      return false;
    }
  }

  const base = basename(filePath);
  if (isIgnoredFileName(base)) {
    return false;
  }

  const lowerBase = base.toLowerCase();
  if (allowLatexmkrc && (lowerBase === 'latexmkrc' || lowerBase === '.latexmkrc')) {
    return true;
  }

  const ext = extname(lowerBase);
  return WATCHED_TEXT_EXTENSIONS.has(ext) || WATCHED_BINARY_EXTENSIONS.has(ext);
}

export function computeFileFingerprint(filePath: string): string | null {
  try {
    const stats = statSync(filePath);
    if (!stats.isFile()) {
      return null;
    }

    const lowerBase = basename(filePath).toLowerCase();
    const ext = extname(lowerBase);
    const isTextSource =
      WATCHED_TEXT_EXTENSIONS.has(ext) ||
      lowerBase === 'latexmkrc' ||
      lowerBase === '.latexmkrc';

    if (isTextSource && stats.size <= MAX_TEXT_HASH_BYTES) {
      const content = readFileSync(filePath);
      const digest = createHash('sha1').update(content).digest('hex');
      return `t:${stats.size}:${digest}`;
    }

    return `b:${stats.size}:${Math.trunc(stats.mtimeMs)}`;
  } catch {
    return null;
  }
}

export interface SnapshotHashOptions {
  projectRoot: string;
  engine: LatexEngine;
  compilerFlags: readonly string[];
  cleanGeneration: number;
  allowLatexmkrc: boolean;
}

export function computeProjectSnapshotHash(options: SnapshotHashOptions): string {
  const { projectRoot, engine, compilerFlags, cleanGeneration, allowLatexmkrc } = options;
  const manifestEntries: Array<{ relPath: string; fingerprint: string }> = [];

  const queue: Array<{ dir: string; depth: number }> = [{ dir: projectRoot, depth: 0 }];
  let scanned = 0;

  while (queue.length > 0 && scanned < MAX_MANIFEST_ENTRIES) {
    const current = queue.shift();
    if (!current) {
      break;
    }

    let entries;
    try {
      entries = readdirSync(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      scanned += 1;
      if (scanned > MAX_MANIFEST_ENTRIES) {
        break;
      }

      if (entry.isDirectory()) {
        if (current.depth < MAX_MANIFEST_DEPTH && !isIgnoredDirectoryName(entry.name)) {
          queue.push({ dir: join(current.dir, entry.name), depth: current.depth + 1 });
        }
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      const fullPath = join(current.dir, entry.name);
      if (!isWatchedSourceFile(fullPath, projectRoot, allowLatexmkrc)) {
        continue;
      }

      const fingerprint = computeFileFingerprint(fullPath);
      if (fingerprint) {
        const relPath = toForwardSlashes(relative(projectRoot, fullPath));
        manifestEntries.push({ relPath, fingerprint });
      }
    }
  }

  manifestEntries.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0));

  const hash = createHash('sha256');
  hash.update(
    JSON.stringify({
      engine,
      compilerFlags,
      cleanGeneration,
      allowLatexmkrc,
    }),
  );
  hash.update('\n');

  for (const item of manifestEntries) {
    hash.update(item.relPath);
    hash.update('\0');
    hash.update(item.fingerprint);
    hash.update('\n');
  }

  return hash.digest('hex');
}
