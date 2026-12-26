import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { platform, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { isWatchedSourceFile } from '../../src/build/snapshot.js';
import {
  isPathInside,
  isSafeScanDirectory,
  normalizeCanonicalPath,
} from '../../src/utils/paths.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'latex-paths-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('paths canonicalization & safety', () => {
  it('canonicalizes existing ancestor directories for non-existent paths through symlinks/junctions', () => {
    const root = makeTempDir();
    const realDir = join(root, 'real');
    const aliasDir = join(root, 'alias');
    mkdirSync(realDir, { recursive: true });
    symlinkSync(realDir, aliasDir, platform() === 'win32' ? 'junction' : 'dir');

    const nonExistentViaAlias = join(aliasDir, 'figures', 'missing.eps');
    const nonExistentViaReal = join(realDir, 'figures', 'missing.eps');

    expect(normalizeCanonicalPath(nonExistentViaAlias)).toBe(
      normalizeCanonicalPath(nonExistentViaReal),
    );
    expect(isPathInside(aliasDir, nonExistentViaAlias)).toBe(true);
    expect(isPathInside(realDir, nonExistentViaAlias)).toBe(true);
    expect(isWatchedSourceFile(join(aliasDir, 'main.tex'), aliasDir, false)).toBe(true);
  });

  it('blocks os.tmpdir() itself while allowing subdirectories inside it', () => {
    const subDir = makeTempDir();
    expect(isSafeScanDirectory(tmpdir())).toBe(false);
    expect(isSafeScanDirectory(subDir)).toBe(true);
  });
});
