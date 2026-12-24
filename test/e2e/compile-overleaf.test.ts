import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BuildManager } from '../../src/build/build-manager.js';
import { probeToolchain } from '../../src/compiler/toolchain.js';
import { loadConfig } from '../../src/config.js';
import { createLogger } from '../../src/utils/logger.js';

function listRelativeFiles(rootDir: string): string[] {
  const results: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else {
        results.push(relative(rootDir, fullPath).replace(/\\/g, '/'));
      }
    }
  };
  walk(rootDir);
  return results.sort();
}

describe('E2E: Overleaf multi-file project compilation', () => {
  const tempDirs: string[] = [];
  let buildManager: BuildManager | null = null;

  afterEach(async () => {
    if (buildManager) {
      await buildManager.dispose();
      buildManager = null;
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it(
    'resolves subfile to main.tex, converts EPS under restricted shell-escape, converges BibTeX, emits -norc notice, and keeps source tree 100% clean',
    async () => {
      const baseTmp = mkdtempSync(join(tmpdir(), 'latex-e2e-overleaf-'));
      tempDirs.push(baseTmp);

      const projDir = join(baseTmp, 'overleaf-clone');
      const dataDir = join(baseTmp, 'cache');
      const fixtureDir = resolve('test/fixtures/overleaf-project');
      cpSync(fixtureDir, projDir, { recursive: true });

      const filesBefore = listRelativeFiles(projDir);
      expect(filesBefore).toEqual([
        'figures/sample.eps',
        'latexmkrc',
        'main.tex',
        'refs.bib',
        'sections/intro.tex',
      ]);

      const config = loadConfig(['--data-dir', dataDir], {});
      const logger = createLogger({ debug: false });
      const toolchain = await probeToolchain(logger);
      expect(toolchain.latexmk.available).toBe(true);

      buildManager = new BuildManager(config, toolchain, logger);

      // Register via nested subfile sections/intro.tex
      const subfilePath = join(projDir, 'sections', 'intro.tex');
      const project = await buildManager.registerProject(subfilePath, { watch: false });

      expect(project.rootTexPath.toLowerCase()).toBe(join(projDir, 'main.tex').toLowerCase());
      expect(project.hasLatexmkrc).toBe(true);

      const result = await buildManager.compile(project.projectId, { trigger: 'mcp' });

      expect(result.status).toBe('succeeded');
      expect(result.totalErrors).toBe(0);
      expect(result.artifact).not.toBeNull();
      expect(result.pageCount).not.toBeNull();
      expect(result.pageCount!).toBeGreaterThanOrEqual(1);

      // Verify valid PDF output in isolated cache
      const pdfBytes = readFileSync(result.artifact!.pdfPath);
      expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(statSync(result.artifact!.pdfPath).size).toBeGreaterThan(1000);

      // Verify -norc notice is emitted because project contains latexmkrc
      expect(result.notices.some((n) => /latexmkrc/i.test(n) && /-norc|allow-latexmkrc/i.test(n))).toBe(
        true,
      );

      // Verify BibTeX converged (bbl exists in isolated work dir and no undefined citation warning)
      const workDir = join(dataDir, 'builds', project.projectId, 'work');
      expect(existsSync(join(workDir, 'preview.bbl'))).toBe(true);
      const undefCiteWarnings = result.diagnostics.filter((d) =>
        /Citation [`']knuth1984['`] on page .* undefined/i.test(d.message),
      );
      expect(undefCiteWarnings).toHaveLength(0);

      // CRITICAL: Overleaf source directory must have ZERO newly created files
      const filesAfter = listRelativeFiles(projDir);
      expect(filesAfter).toEqual(filesBefore);
    },
    90_000,
  );
});
