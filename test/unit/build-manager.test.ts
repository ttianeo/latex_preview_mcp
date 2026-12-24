import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BuildManager } from '../../src/build/build-manager.js';
import type { LatexmkCompileOptions, LatexmkCompileOutput } from '../../src/compiler/latexmk-runner.js';
import type { ServerConfig, ToolchainInfo } from '../../src/types.js';
import { createLogger } from '../../src/utils/logger.js';

const MOCK_TOOLCHAIN: ToolchainInfo = {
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
const managers: BuildManager[] = [];

function makeTempDir(prefix = 'latex-bm-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeConfig(dataDir: string, overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    dataDir,
    port: 0,
    strictPort: false,
    openBrowser: 'never',
    shellEscapeMode: 'restricted',
    allowLatexmkrc: false,
    debounceMs: 80,
    maxWaitMs: 220,
    compileTimeoutMs: 5000,
    debug: false,
    ...overrides,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

afterEach(async () => {
  while (managers.length > 0) {
    const bm = managers.pop();
    if (bm) {
      await bm.dispose();
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('BuildManager scheduler & 4-way coalescing', () => {
  it('reuses cached build on Fresh Cache Hit and skips delayed watcher echo', async () => {
    const projDir = makeTempDir('bm-proj-');
    const dataDir = makeTempDir('bm-data-');
    const mainTex = join(projDir, 'main.tex');
    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}v1\\end{document}\n');

    let compileCalls = 0;
    const runner = async (opts: LatexmkCompileOptions): Promise<LatexmkCompileOutput> => {
      compileCalls += 1;
      const pdfPath = join(opts.workDir, 'preview.pdf');
      mkdirSync(opts.workDir, { recursive: true });
      writeFileSync(pdfPath, `%PDF-1.4 build ${compileCalls}`);
      writeFileSync(join(opts.workDir, 'preview.log'), 'OK\n');
      return {
        succeeded: true,
        pdfPath,
        logPath: join(opts.workDir, 'preview.log'),
        pageCount: 1,
        diagnostics: [],
        totalErrors: 0,
        totalWarnings: 0,
        notices: [],
        exitCode: 0,
        timedOut: false,
        durationMs: 10,
      };
    };

    const bm = new BuildManager(makeConfig(dataDir), MOCK_TOOLCHAIN, createLogger(), {
      compileRunner: runner,
      disableRealWatcher: true,
      minCooldownMs: 50,
    });
    managers.push(bm);

    const state = await bm.registerProject(mainTex, { watch: true });
    const r1 = await bm.compile(state.projectId, { trigger: 'mcp' });
    expect(r1.status).toBe('succeeded');
    expect(r1.reusedBuild).toBe(false);
    expect(compileCalls).toBe(1);

    // Explicit compile with no source change -> Fresh Cache Hit.
    const r2 = await bm.compile(state.projectId, { trigger: 'mcp' });
    expect(r2.reusedBuild).toBe(true);
    expect(r2.buildId).toBe(r1.buildId);
    expect(compileCalls).toBe(1);

    // Delayed watcher echo for same unchanged snapshot -> no duplicate compile.
    bm.notifySourceChanged(state.projectId, 'main.tex');
    await sleep(140);
    expect(compileCalls).toBe(1);
  });

  it('preempts debounce, coalesces In-Flight Match, and rebuilds on In-Flight Stale', async () => {
    const projDir = makeTempDir('bm-proj-');
    const dataDir = makeTempDir('bm-data-');
    const mainTex = join(projDir, 'main.tex');
    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}v1\\end{document}\n');

    let compileCalls = 0;
    let releaseFirstBuild: () => void = () => {};
    let firstBuildStarted!: () => void;
    const firstBuildStartedPromise = new Promise<void>((r) => {
      firstBuildStarted = r;
    });

    const runner = async (opts: LatexmkCompileOptions): Promise<LatexmkCompileOutput> => {
      compileCalls += 1;
      const callNum = compileCalls;
      if (callNum === 1) {
        firstBuildStarted();
        await new Promise<void>((resolve) => {
          releaseFirstBuild = resolve;
        });
      }
      const pdfPath = join(opts.workDir, 'preview.pdf');
      mkdirSync(opts.workDir, { recursive: true });
      writeFileSync(pdfPath, `%PDF-1.4 build ${callNum}`);
      return {
        succeeded: true,
        pdfPath,
        logPath: join(opts.workDir, 'preview.log'),
        pageCount: callNum,
        diagnostics: [],
        totalErrors: 0,
        totalWarnings: 0,
        notices: [],
        exitCode: 0,
        timedOut: false,
        durationMs: 15,
      };
    };

    const bm = new BuildManager(makeConfig(dataDir), MOCK_TOOLCHAIN, createLogger(), {
      compileRunner: runner,
      disableRealWatcher: true,
      minCooldownMs: 50,
    });
    managers.push(bm);

    const state = await bm.registerProject(mainTex, { watch: true });

    // Start debouncing from watcher, then immediately preempt via explicit compile.
    bm.notifySourceChanged(state.projectId, 'main.tex');
    const p1 = bm.compile(state.projectId, { trigger: 'mcp' });
    await firstBuildStartedPromise;

    // Second explicit compile while exact same snapshot is in flight -> In-Flight Match.
    const p2 = bm.compile(state.projectId, { trigger: 'mcp' });

    // Now edit source mid-compile -> third explicit compile is In-Flight Stale and must trigger build #2.
    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}v2\\end{document}\n');
    const p3 = bm.compile(state.projectId, { trigger: 'mcp' });

    releaseFirstBuild();

    const [res1, res2, res3] = await Promise.all([p1, p2, p3]);
    expect(res1.buildId).toBe(1);
    expect(res2.buildId).toBe(1);
    expect(res2.coalesced).toBe(true);
    expect(res3.buildId).toBe(2);
    expect(res3.pageCount).toBe(2);
    expect(compileCalls).toBe(2);
  });

  it('debounces rapid edits, retains last N=3 artifacts, and supports cleanGeneration invalidation', async () => {
    const projDir = makeTempDir('bm-proj-');
    const dataDir = makeTempDir('bm-data-');
    const mainTex = join(projDir, 'main.tex');
    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}v1\\end{document}\n');

    let compileCalls = 0;
    const runner = async (opts: LatexmkCompileOptions): Promise<LatexmkCompileOutput> => {
      compileCalls += 1;
      const pdfPath = join(opts.workDir, 'preview.pdf');
      mkdirSync(opts.workDir, { recursive: true });
      writeFileSync(pdfPath, `%PDF-1.4 build ${compileCalls}`);
      writeFileSync(join(opts.workDir, 'preview.aux'), 'auxdata');
      return {
        succeeded: true,
        pdfPath,
        logPath: join(opts.workDir, 'preview.log'),
        pageCount: 1,
        diagnostics: [],
        totalErrors: 0,
        totalWarnings: 0,
        notices: [],
        exitCode: 0,
        timedOut: false,
        durationMs: 5,
      };
    };

    const bm = new BuildManager(makeConfig(dataDir), MOCK_TOOLCHAIN, createLogger(), {
      compileRunner: runner,
      disableRealWatcher: true,
      minCooldownMs: 40,
    });
    managers.push(bm);

    const state = await bm.registerProject(mainTex, { watch: true });

    // Rapid burst of 3 watcher edits collapses into 1 debounced compile.
    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}burst1\\end{document}\n');
    bm.notifySourceChanged(state.projectId);
    await sleep(25);
    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}burst2\\end{document}\n');
    bm.notifySourceChanged(state.projectId);
    await sleep(25);
    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}burst3\\end{document}\n');
    bm.notifySourceChanged(state.projectId);

    await sleep(160);
    expect(compileCalls).toBe(1);

    // Produce builds #2, #3, #4 -> artifact #1 should be evicted (retain N=3).
    const r2 = await bm.compile(state.projectId, { force: true });
    const r3 = await bm.compile(state.projectId, { force: true });
    const r4 = await bm.compile(state.projectId, { force: true });
    expect([r2.buildId, r3.buildId, r4.buildId]).toEqual([2, 3, 4]);
    expect(bm.getArtifact(state.projectId, 1)).toBeNull();
    expect(bm.getArtifact(state.projectId, 2)).not.toBeNull();
    expect(bm.getArtifact(state.projectId, 4)).not.toBeNull();

    // Clean removes work files, increments cleanGeneration, and invalidates cache.
    const cleaned = await bm.clean(state.projectId, { recompile: false });
    expect(cleaned.cleanGeneration).toBe(1);
    expect(cleaned.cleanedFiles).toBeGreaterThan(0);
    const workAux = join(dataDir, 'builds', state.projectId, 'work', 'preview.aux');
    expect(existsSync(workAux)).toBe(false);

    const r5 = await bm.compile(state.projectId);
    expect(r5.reusedBuild).toBe(false);
    expect(r5.buildId).toBe(5);
  });
});
