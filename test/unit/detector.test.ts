import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectEngine, detectLatexmkrc, detectRootTex } from '../../src/compiler/detector.js';
import type { ToolchainInfo } from '../../src/types.js';
import { normalizeCanonicalPath } from '../../src/utils/paths.js';

const ALL_AVAILABLE_TOOLCHAIN: ToolchainInfo = {
  latexmk: { available: true },
  engines: {
    xelatex: { available: true },
    pdflatex: { available: true },
    lualatex: { available: true },
  },
  pdfinfo: { available: true },
  pdftoppm: { available: true },
};

const tempDirs: string[] = [];

function makeTempDir(prefix = 'latex-detector-'): string {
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

describe('detectRootTex', () => {
  it('resolves % !TEX root magic comment from a subfile', () => {
    const root = makeTempDir();
    mkdirSync(join(root, 'sections'), { recursive: true });
    const mainTex = join(root, 'main.tex');
    const subTex = join(root, 'sections', 'intro.tex');

    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}\n\\input{sections/intro}\n\\end{document}\n');
    writeFileSync(subTex, '% !TEX root = ../main.tex\n\\section{Intro}\nHello.\n');

    const res = detectRootTex(subTex);
    expect(res.rootTexPath).toBe(normalizeCanonicalPath(mainTex));
    expect(res.reason).toContain('!TEX root');
  });

  it('resolves \\documentclass[../main]{subfiles} without .tex extension', () => {
    const root = makeTempDir();
    mkdirSync(join(root, 'chapters'), { recursive: true });
    const mainTex = join(root, 'main.tex');
    const chTex = join(root, 'chapters', 'ch1.tex');

    writeFileSync(mainTex, '\\documentclass{report}\n\\usepackage{subfiles}\n\\begin{document}\n\\end{document}\n');
    writeFileSync(chTex, '\\documentclass[../main]{subfiles}\n\\begin{document}\nChapter 1\n\\end{document}\n');

    const res = detectRootTex(chTex);
    expect(res.rootTexPath).toBe(normalizeCanonicalPath(mainTex));
    expect(res.reason).toContain('subfiles');
  });

  it('walks up to 2 parent directories for Overleaf subfiles and stops at .git', () => {
    const outer = makeTempDir();
    const repo = join(outer, 'overleaf-clone');
    mkdirSync(join(repo, '.git'), { recursive: true });
    mkdirSync(join(repo, 'sections', 'nested'), { recursive: true });

    const mainTex = join(repo, 'main.tex');
    const nestedSub = join(repo, 'sections', 'nested', 'method.tex');

    writeFileSync(join(outer, 'main.tex'), '\\documentclass{article}\n\\begin{document}Outer\\end{document}\n');
    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}\n\\input{sections/nested/method}\n\\end{document}\n');
    writeFileSync(nestedSub, '\\subsection{Method}\nDetails.\n');

    const res = detectRootTex(nestedSub);
    expect(res.rootTexPath).toBe(normalizeCanonicalPath(mainTex));
    expect(res.projectRoot).toBe(normalizeCanonicalPath(repo));

    // When repo itself has no main.tex, .git boundary stops walking into outer dir.
    rmSync(mainTex);
    const stopped = detectRootTex(nestedSub);
    expect(stopped.rootTexPath).toBe(normalizeCanonicalPath(nestedSub));
  });

  it('detects project latexmkrc and .latexmkrc', () => {
    const root = makeTempDir();
    const mainTex = join(root, 'main.tex');
    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}Hi\\end{document}\n');
    expect(detectLatexmkrc(root)).toBeNull();

    writeFileSync(join(root, 'latexmkrc'), '$pdf_mode = 5;\n');
    const res = detectRootTex(mainTex);
    expect(res.hasLatexmkrc).toBe(true);
    expect(res.latexmkrcPath).toBe(join(normalizeCanonicalPath(root), 'latexmkrc'));
  });
});

describe('detectEngine', () => {
  it('honors explicit engine request over magic comments and heuristics', () => {
    const root = makeTempDir();
    const mainTex = join(root, 'main.tex');
    writeFileSync(mainTex, '% !TEX program = xelatex\n\\documentclass{article}\n\\begin{document}中文\\end{document}\n');

    const res = detectEngine(mainTex, 'lualatex', ALL_AVAILABLE_TOOLCHAIN);
    expect(res.engine).toBe('lualatex');
  });

  it('honors % !TEX TS-program magic comment', () => {
    const root = makeTempDir();
    const mainTex = join(root, 'main.tex');
    writeFileSync(mainTex, '% !TEX TS-program = lualatex\n\\documentclass{article}\n\\begin{document}Hi\\end{document}\n');

    const res = detectEngine(mainTex, 'auto', ALL_AVAILABLE_TOOLCHAIN);
    expect(res.engine).toBe('lualatex');
  });

  it('auto-detects xelatex for CJK text, xeCJK, ctex, or preamble-imported fontspec', () => {
    const root = makeTempDir();
    const preamble = join(root, 'preamble.tex');
    const mainTex = join(root, 'main.tex');
    writeFileSync(preamble, '\\usepackage{xeCJK}\n');
    writeFileSync(mainTex, '\\documentclass{article}\n\\input{preamble}\n\\begin{document}Hello\\end{document}\n');

    expect(detectEngine(mainTex, 'auto', ALL_AVAILABLE_TOOLCHAIN).engine).toBe('xelatex');

    const cjkTex = join(root, 'cjk.tex');
    writeFileSync(cjkTex, '\\documentclass{article}\n\\begin{document}\n你好世界\n\\end{document}\n');
    expect(detectEngine(cjkTex, 'auto', ALL_AVAILABLE_TOOLCHAIN).engine).toBe('xelatex');
  });

  it('auto-detects lualatex for luacode and pdflatex for standard Latin/math docs', () => {
    const root = makeTempDir();
    const luaTex = join(root, 'lua.tex');
    writeFileSync(luaTex, '\\documentclass{article}\n\\usepackage{luacode}\n\\begin{document}Hi\\end{document}\n');
    expect(detectEngine(luaTex, 'auto', ALL_AVAILABLE_TOOLCHAIN).engine).toBe('lualatex');

    const pdfTex = join(root, 'std.tex');
    writeFileSync(pdfTex, '\\documentclass{article}\n\\begin{document}$E=mc^2$\\end{document}\n');
    expect(detectEngine(pdfTex, 'auto', ALL_AVAILABLE_TOOLCHAIN).engine).toBe('pdflatex');
  });

  it('falls back with a warning when preferred engine is unavailable', () => {
    const root = makeTempDir();
    const mainTex = join(root, 'main.tex');
    writeFileSync(mainTex, '\\documentclass{ctexart}\n\\begin{document}中文\\end{document}\n');

    const limitedToolchain: ToolchainInfo = {
      ...ALL_AVAILABLE_TOOLCHAIN,
      engines: {
        xelatex: { available: false },
        pdflatex: { available: true },
        lualatex: { available: true },
      },
    };

    const res = detectEngine(mainTex, 'auto', limitedToolchain);
    expect(res.engine).toBe('lualatex');
    expect(res.warnings.length).toBeGreaterThan(0);
  });
});
