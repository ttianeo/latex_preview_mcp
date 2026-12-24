import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { platform, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  computeProjectSnapshotHash,
  isIgnoredFileName,
  isWatchedSourceFile,
} from '../../src/build/snapshot.js';
import { computeProjectId } from '../../src/utils/paths.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'latex-snapshot-'));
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

describe('snapshot & watch filters', () => {
  it('ignores aux files, eps-converted-to.pdf, _minted dirs, and editor swap files', () => {
    const root = makeTempDir();
    expect(isIgnoredFileName('foo-eps-converted-to.pdf')).toBe(true);
    expect(isIgnoredFileName('preview.aux')).toBe(true);
    expect(isIgnoredFileName('preview.synctex.gz')).toBe(true);
    expect(isIgnoredFileName('main.tex.swp')).toBe(true);
    expect(isIgnoredFileName('4913')).toBe(true);

    expect(isWatchedSourceFile(join(root, 'main.tex'), root, false)).toBe(true);
    expect(isWatchedSourceFile(join(root, 'figures', 'arch.eps'), root, false)).toBe(true);
    expect(isWatchedSourceFile(join(root, 'figures', 'arch-eps-converted-to.pdf'), root, false)).toBe(false);
    expect(isWatchedSourceFile(join(root, '_minted-preview', 'code.tex'), root, false)).toBe(false);
    expect(isWatchedSourceFile(join(root, '.git', 'HEAD'), root, false)).toBe(false);
    expect(isWatchedSourceFile(join(root, 'latexmkrc'), root, false)).toBe(false);
    expect(isWatchedSourceFile(join(root, 'latexmkrc'), root, true)).toBe(true);
  });

  it('invalidates snapshotHash on new subfile, edits, engine switch, or cleanGeneration, but not mtime-only touches', () => {
    const root = makeTempDir();
    const mainTex = join(root, 'main.tex');
    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}Hello\\end{document}\n');

    const baseOpts = {
      projectRoot: root,
      engine: 'pdflatex' as const,
      compilerFlags: ['-pdf', '-shell-restricted'],
      cleanGeneration: 0,
      allowLatexmkrc: false,
    };

    const h1 = computeProjectSnapshotHash(baseOpts);

    // Touch mtime without modifying content -> hash stays identical.
    const future = new Date(Date.now() + 60_000);
    utimesSync(mainTex, future, future);
    expect(computeProjectSnapshotHash(baseOpts)).toBe(h1);

    // Ignored aux & epstopdf files do not change hash.
    writeFileSync(join(root, 'main.aux'), 'aux');
    writeFileSync(join(root, 'fig-eps-converted-to.pdf'), '%PDF-1.4');
    expect(computeProjectSnapshotHash(baseOpts)).toBe(h1);

    // Adding a new \input file changes hash.
    mkdirSync(join(root, 'sections'), { recursive: true });
    writeFileSync(join(root, 'sections', 'sec2.tex'), '\\section{Two}\n');
    const h2 = computeProjectSnapshotHash(baseOpts);
    expect(h2).not.toBe(h1);

    // Engine switch & cleanGeneration invalidate hash.
    expect(computeProjectSnapshotHash({ ...baseOpts, engine: 'xelatex' })).not.toBe(h2);
    expect(computeProjectSnapshotHash({ ...baseOpts, cleanGeneration: 1 })).not.toBe(h2);
  });

  it('produces ASCII URL-safe projectId and normalizes Windows path case', () => {
    const root = makeTempDir();
    const cnFile = join(root, '论文.tex');
    writeFileSync(cnFile, 'hi');
    const id = computeProjectId(cnFile);
    expect(id).toMatch(/^doc-[a-f0-9]{12}$/);

    if (platform() === 'win32') {
      const upper = computeProjectId(cnFile.toUpperCase());
      const lower = computeProjectId(cnFile.toLowerCase());
      expect(upper).toBe(lower);
    }
  });
});
