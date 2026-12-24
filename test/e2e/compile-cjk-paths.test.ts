import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BuildManager } from '../../src/build/build-manager.js';
import { probeToolchain } from '../../src/compiler/toolchain.js';
import { loadConfig } from '../../src/config.js';
import { createLogger } from '../../src/utils/logger.js';

describe('E2E: CJK XeLaTeX compilation and Windows Chinese/space paths', () => {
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
    'compiles XeLaTeX ctex document inside Chinese path with spaces and reports UTF-8 diagnostics without CP936 mojibake',
    async () => {
      const baseTmp = mkdtempSync(join(tmpdir(), 'latex-e2e-cjk-'));
      tempDirs.push(baseTmp);

      const projDir = join(baseTmp, '测试 项目');
      const dataDir = join(baseTmp, 'cache');
      mkdirSync(projDir, { recursive: true });

      const texPath = join(projDir, '论文.tex');
      const validSource = [
        '\\documentclass{ctexart}',
        '\\begin{document}',
        '\\section{中文标题测试}',
        '这是一段用于验证中文路径与空格兼容性的文档：勾股定理 $a^2 + b^2 = c^2$。',
        '\\end{document}',
        '',
      ].join('\n');
      writeFileSync(texPath, validSource, 'utf8');

      const config = loadConfig(['--data-dir', dataDir], {});
      const logger = createLogger({ debug: false });
      const toolchain = await probeToolchain(logger);
      expect(toolchain.latexmk.available).toBe(true);
      expect(toolchain.engines.xelatex.available).toBe(true);

      buildManager = new BuildManager(config, toolchain, logger);
      const project = await buildManager.registerProject(texPath, { engine: 'auto', watch: false });

      expect(project.engine).toBe('xelatex');

      const okResult = await buildManager.compile(project.projectId, { trigger: 'mcp' });
      expect(okResult.status).toBe('succeeded');
      expect(okResult.engine).toBe('xelatex');
      expect(okResult.artifact).not.toBeNull();
      expect(okResult.pageCount).not.toBeNull();
      expect(okResult.pageCount!).toBeGreaterThanOrEqual(1);

      const pdfBytes = readFileSync(okResult.artifact!.pdfPath);
      expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');

      // Introduce deliberate syntax error on line 5 with Chinese context
      const brokenSource = [
        '\\documentclass{ctexart}',
        '\\begin{document}',
        '\\section{中文诊断测试}',
        '正常中文段落内容。',
        '触发错误：\\undefinedChineseMacro 结束。',
        '\\end{document}',
        '',
      ].join('\n');
      writeFileSync(texPath, brokenSource, 'utf8');

      const errResult = await buildManager.compile(project.projectId, {
        trigger: 'mcp',
        force: true,
      });

      expect(errResult.status).toBe('failed');
      expect(errResult.totalErrors).toBeGreaterThanOrEqual(1);

      const errDiag = errResult.diagnostics.find(
        (d) => d.severity === 'error' && /Undefined control sequence/i.test(d.message),
      );
      expect(errDiag).toBeDefined();
      expect(errDiag!.line).toBe(5);
      // Verify source snippet preserves exact UTF-8 Chinese characters with zero CP936 mojibake
      expect(errDiag!.sourceSnippet).toBeDefined();
      expect(errDiag!.sourceSnippet).toContain('触发错误：\\undefinedChineseMacro');
      expect(errDiag!.sourceSnippet).toContain('正常中文段落内容');
    },
    90_000,
  );
});
