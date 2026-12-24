import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BuildManager } from '../../src/build/build-manager.js';
import { PageRenderer } from '../../src/compiler/page-renderer.js';
import { probeToolchain } from '../../src/compiler/toolchain.js';
import { loadConfig } from '../../src/config.js';
import { createLogger } from '../../src/utils/logger.js';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('E2E: Visual page rendering via real pdftoppm', () => {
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
    'renders valid PNG bytes, serves cache hit on repeat call, rejects out-of-range page, and invalidates cache after rebuild',
    async () => {
      const baseTmp = mkdtempSync(join(tmpdir(), 'latex-e2e-render-'));
      tempDirs.push(baseTmp);

      const projDir = join(baseTmp, 'proj');
      const dataDir = join(baseTmp, 'cache');
      mkdirSync(projDir, { recursive: true });

      const texPath = join(projDir, 'main.tex');
      writeFileSync(
        texPath,
        [
          '\\documentclass{article}',
          '\\begin{document}',
          'Page 1 equation: $f(x) = \\int_0^x t^2 \\, dt$.',
          '\\newpage',
          'Page 2 content.',
          '\\end{document}',
          '',
        ].join('\n'),
        'utf8',
      );

      const config = loadConfig(['--data-dir', dataDir], {});
      const logger = createLogger({ debug: false });
      const toolchain = await probeToolchain(logger);
      expect(toolchain.pdftoppm.available).toBe(true);

      buildManager = new BuildManager(config, toolchain, logger);
      const pageRenderer = new PageRenderer(buildManager, config, toolchain, logger);

      const project = await buildManager.registerProject(texPath, { watch: false });
      const build1 = await buildManager.compile(project.projectId, { trigger: 'mcp' });
      expect(build1.status).toBe('succeeded');
      expect(build1.pageCount).toBe(2);

      // 1) Fresh render of page 1
      const render1 = await pageRenderer.renderPages(project.projectId, {
        pages: [1],
        dpi: 120,
      });
      expect(render1.format).toBe('png');
      expect(render1.buildId).toBe(1);
      expect(render1.pages).toHaveLength(1);
      expect(render1.pages[0]!.info.cached).toBe(false);
      expect(render1.pages[0]!.mimeType).toBe('image/png');
      expect(render1.pages[0]!.base64Data).toBeTruthy();

      const png1 = Buffer.from(render1.pages[0]!.base64Data!, 'base64');
      expect(png1.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);

      // 2) Second identical call hits renders/ cache
      const render2 = await pageRenderer.renderPages(project.projectId, {
        pages: [1],
        dpi: 120,
      });
      expect(render2.pages[0]!.info.cached).toBe(true);
      expect(render2.pages[0]!.base64Data).toBe(render1.pages[0]!.base64Data);

      // 3) Out-of-range page returns clean error
      await expect(
        pageRenderer.renderPages(project.projectId, { pages: [99], dpi: 120 }),
      ).rejects.toThrow(/out of range/i);

      // 4) Rebuild invalidates old buildId render cache
      writeFileSync(
        texPath,
        [
          '\\documentclass{article}',
          '\\begin{document}',
          'Updated page 1 after rebuild.',
          '\\newpage',
          'Updated page 2.',
          '\\end{document}',
          '',
        ].join('\n'),
        'utf8',
      );
      const build2 = await buildManager.compile(project.projectId, { trigger: 'mcp' });
      expect(build2.status).toBe('succeeded');
      expect(build2.buildId).toBe(2);

      const render3 = await pageRenderer.renderPages(project.projectId, {
        pages: [1],
        dpi: 120,
      });
      expect(render3.buildId).toBe(2);
      expect(render3.pages[0]!.info.cached).toBe(false);
      const png3 = Buffer.from(render3.pages[0]!.base64Data!, 'base64');
      expect(png3.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);
    },
    90_000,
  );
});
