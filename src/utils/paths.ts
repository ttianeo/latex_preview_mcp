import { createHash } from 'node:crypto';
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir, platform, tmpdir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, parse, relative, resolve } from 'node:path';

const IGNORED_SCAN_DIRS: ReadonlySet<string> = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  'dist',
  'build',
  'out',
]);

const TEX_EXTENSIONS: ReadonlySet<string> = new Set(['.tex', '.ltx']);

export function toForwardSlashes(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

export function getDefaultDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const plat = platform();
  if (plat === 'win32') {
    const localAppData = env['LOCALAPPDATA'] || join(homedir(), 'AppData', 'Local');
    return join(localAppData, 'latex-preview-mcp');
  }
  if (plat === 'darwin') {
    return join(homedir(), 'Library', 'Caches', 'latex-preview-mcp');
  }
  const xdgCache = env['XDG_CACHE_HOME'] || join(homedir(), '.cache');
  return join(xdgCache, 'latex-preview-mcp');
}

export function normalizeCanonicalPath(inputPath: string): string {
  const resolved = resolve(inputPath);
  try {
    return realpathSync.native(resolved);
  } catch {
    // Walk up to the nearest existing ancestor so symlinks (e.g. macOS /var -> /private/var)
    // and 8.3 short paths (e.g. Windows RUNNER~1) are canonicalized even for non-existent paths.
    const trailing: string[] = [];
    let current = resolved;
    while (true) {
      const parent = dirname(current);
      if (parent === current) {
        return resolved;
      }
      trailing.push(basename(current));
      current = parent;
      try {
        const canonicalAncestor = realpathSync.native(current);
        return join(canonicalAncestor, ...trailing.reverse());
      } catch {
        // Keep walking up.
      }
    }
  }
}

export function normalizePathForComparison(filePath: string): string {
  const canonical = normalizeCanonicalPath(filePath);
  return platform() === 'win32' ? canonical.toLowerCase() : canonical;
}

export function computeProjectId(canonicalMainTexPath: string): string {
  const normalized = normalizePathForComparison(canonicalMainTexPath);
  const hash = createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 12);

  const ext = extname(canonicalMainTexPath);
  const rawStem = basename(canonicalMainTexPath, ext);
  const asciiStem = rawStem
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 16)
    .replace(/-+$/g, '');

  const stem = asciiStem || 'doc';
  return `${stem}-${hash}`;
}

export function isPathInside(parentDir: string, targetPath: string): boolean {
  const normParent = normalizePathForComparison(parentDir);
  const normTarget = normalizePathForComparison(targetPath);
  const rel = relative(normParent, normTarget);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function isValidControlFreePath(inputPath: string): boolean {
  return !/[\0\r\n]/.test(inputPath);
}

export function validateTexFilePath(filePath: string): string {
  if (!filePath || typeof filePath !== 'string' || !isValidControlFreePath(filePath)) {
    throw new Error('Invalid TeX file path: path is empty or contains illegal control characters.');
  }
  const canonical = normalizeCanonicalPath(filePath);
  if (!existsSync(canonical)) {
    throw new Error(`TeX file does not exist: ${canonical}`);
  }
  const stats = statSync(canonical);
  if (!stats.isFile()) {
    throw new Error(`TeX path is not a regular file: ${canonical}`);
  }
  const ext = extname(canonical).toLowerCase();
  if (!TEX_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported file extension "${ext}" (expected .tex or .ltx): ${canonical}`);
  }
  return canonical;
}

export function isDriveOrFilesystemRoot(dirPath: string): boolean {
  const canonical = normalizeCanonicalPath(dirPath);
  const parsed = parse(canonical);
  const normDir = platform() === 'win32' ? canonical.toLowerCase() : canonical;
  const normRoot = platform() === 'win32' ? parsed.root.toLowerCase() : parsed.root;
  return normDir === normRoot;
}

export function isSafeScanDirectory(dirPath: string): boolean {
  if (!dirPath || !isValidControlFreePath(dirPath)) {
    return false;
  }
  let canonical: string;
  try {
    canonical = normalizeCanonicalPath(dirPath);
    if (!existsSync(canonical) || !statSync(canonical).isDirectory()) {
      return false;
    }
  } catch {
    return false;
  }

  if (isDriveOrFilesystemRoot(canonical)) {
    return false;
  }

  const norm = normalizePathForComparison(canonical);
  const normTmp = normalizePathForComparison(tmpdir());
  const blockedExact = new Set<string>([
    normalizePathForComparison(homedir()),
    normTmp,
  ]);

  if (blockedExact.has(norm)) {
    return false;
  }

  if (platform() === 'win32') {
    const winDir = process.env['SystemRoot'] || process.env['WINDIR'] || 'C:\\Windows';
    blockedExact.add(normalizePathForComparison(winDir));
    blockedExact.add(normalizePathForComparison(join(winDir, 'System32')));
    blockedExact.add(normalizePathForComparison(join(winDir, 'SysWOW64')));
    if (process.env['ProgramFiles']) {
      blockedExact.add(normalizePathForComparison(process.env['ProgramFiles']));
    }
    if (process.env['ProgramFiles(x86)']) {
      blockedExact.add(normalizePathForComparison(process.env['ProgramFiles(x86)']));
    }
    if (isPathInside(winDir, canonical)) {
      return false;
    }
  } else {
    // Allow subdirectories inside os.tmpdir() (e.g. macOS /var/folders/.../T/<proj>)
    // while still blocking os.tmpdir() itself and system paths under /var.
    const insideTmpSubdir = norm !== normTmp && isPathInside(normTmp, canonical);
    if (!insideTmpSubdir) {
      for (const sysDir of ['/etc', '/usr', '/bin', '/sbin', '/var', '/proc', '/sys', '/dev']) {
        if (norm === sysDir || isPathInside(sysDir, canonical)) {
          return false;
        }
      }
    }
  }

  return !blockedExact.has(norm);
}

export interface BoundedScanResult {
  texFiles: string[];
  entriesScanned: number;
  truncated: boolean;
}

export function findTexFilesBounded(
  rootDir: string,
  maxDepth = 2,
  maxEntries = 500,
): BoundedScanResult {
  if (!isSafeScanDirectory(rootDir)) {
    return { texFiles: [], entriesScanned: 0, truncated: false };
  }

  const canonicalRoot = normalizeCanonicalPath(rootDir);
  const texFiles: string[] = [];
  let entriesScanned = 0;
  let truncated = false;

  const queue: Array<{ dir: string; depth: number }> = [{ dir: canonicalRoot, depth: 0 }];

  while (queue.length > 0 && !truncated) {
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

    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      entriesScanned += 1;
      if (entriesScanned > maxEntries) {
        truncated = true;
        break;
      }

      if (entry.isDirectory()) {
        if (current.depth < maxDepth && !IGNORED_SCAN_DIRS.has(entry.name)) {
          queue.push({ dir: join(current.dir, entry.name), depth: current.depth + 1 });
        }
      } else if (entry.isFile()) {
        const ext = extname(entry.name).toLowerCase();
        if (TEX_EXTENSIONS.has(ext)) {
          texFiles.push(join(current.dir, entry.name));
        }
      }
    }
  }

  return { texFiles, entriesScanned, truncated };
}
