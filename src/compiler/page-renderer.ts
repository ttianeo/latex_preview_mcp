import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type {
  BuildManagerInterface,
  PageRendererInterface,
  RenderedPageImage,
  RenderPageOptions,
  RenderPageResult,
  ServerConfig,
  ToolchainInfo,
} from '../types.js';
import type { Logger } from '../utils/logger.js';
import { runProcess } from '../utils/process.js';
import { detectTexDistribution, formatMissingBinaryHint } from './environment.js';

const MAX_PAGES_PER_CALL = 4;
const MIN_DPI = 72;
const MAX_DPI = 300;
const DEFAULT_DPI = 150;
const MIN_SCALE_TO = 400;
const MAX_SCALE_TO = 2400;

const DOWNSCALE_THRESHOLD_BYTES = 2 * 1024 * 1024;
const MAX_SINGLE_PAGE_BYTES = 3 * 1024 * 1024;
const MAX_TOTAL_PAYLOAD_BYTES = 6 * 1024 * 1024;
const PAGE_RENDER_TIMEOUT_MS = 15_000;
const MAX_CONCURRENT_RENDERS = 2;

interface RenderCacheMeta {
  actualDpi: number;
  downscaled: boolean;
}

interface SingleRenderOutcome {
  filePath: string;
  sizeBytes: number;
  cached: boolean;
  actualDpi: number;
  downscaled: boolean;
}

export class PageRenderer implements PageRendererInterface {
  private readonly inFlight = new Map<string, Promise<SingleRenderOutcome>>();
  private readonly cacheMeta = new Map<string, RenderCacheMeta>();

  constructor(
    private readonly buildManager: BuildManagerInterface,
    private readonly config: ServerConfig,
    private readonly toolchain: ToolchainInfo,
    private readonly logger: Logger,
  ) {}

  async renderPages(projectId: string, opts: RenderPageOptions = {}): Promise<RenderPageResult> {
    const toolchain = this.buildManager.getToolchain() ?? this.toolchain;
    if (!toolchain.pdftoppm.available) {
      throw new Error(
        `pdftoppm is not installed or not found on PATH (required for latex_render_page_image). ${formatMissingBinaryHint('pdftoppm', undefined, detectTexDistribution(toolchain))}`,
      );
    }

    const project = this.buildManager.getProjectState(projectId);
    if (!project) {
      throw new Error(`Unknown project "${projectId}". Compile the document with latex_preview first.`);
    }

    const artifact = this.buildManager.getArtifact(projectId);
    if (!artifact || !existsSync(artifact.pdfPath)) {
      throw new Error(
        `No compiled PDF artifact is available for project "${projectId}". Run latex_preview first.`,
      );
    }

    const dpi = opts.dpi ?? DEFAULT_DPI;
    if (!Number.isInteger(dpi) || dpi < MIN_DPI || dpi > MAX_DPI) {
      throw new Error(`Invalid dpi "${dpi}" (expected integer between ${MIN_DPI} and ${MAX_DPI}).`);
    }

    const scaleTo = opts.scaleTo;
    if (
      scaleTo !== undefined &&
      (!Number.isInteger(scaleTo) || scaleTo < MIN_SCALE_TO || scaleTo > MAX_SCALE_TO)
    ) {
      throw new Error(
        `Invalid scaleTo "${scaleTo}" (expected integer between ${MIN_SCALE_TO} and ${MAX_SCALE_TO}).`,
      );
    }

    const rawPages = opts.pages && opts.pages.length > 0 ? opts.pages : [1];
    const uniquePages = Array.from(new Set(rawPages)).sort((a, b) => a - b);

    if (uniquePages.length > MAX_PAGES_PER_CALL) {
      throw new Error(
        `Too many pages requested (${uniquePages.length}). Maximum is ${MAX_PAGES_PER_CALL} pages per call.`,
      );
    }

    for (const p of uniquePages) {
      if (!Number.isInteger(p) || p < 1) {
        throw new Error(`Invalid page number "${p}" (pages are 1-indexed positive integers).`);
      }
      if (project.pageCount !== null && p > project.pageCount) {
        throw new Error(
          `Requested page ${p} is out of range (document has ${project.pageCount} page(s)).`,
        );
      }
    }

    const rendersDir = join(this.config.dataDir, 'builds', projectId, 'renders');
    mkdirSync(rendersDir, { recursive: true });

    const outcomes = await this.renderWithConcurrencyLimit(
      uniquePages,
      MAX_CONCURRENT_RENDERS,
      (page) =>
        this.renderSinglePage({
          projectId,
          buildId: artifact.buildId,
          pdfPath: artifact.pdfPath,
          rendersDir,
          page,
          dpi,
          scaleTo,
          knownPageCount: project.pageCount,
        }),
    );

    const warnings: string[] = [];
    const pages: RenderedPageImage[] = [];
    let totalBytes = 0;

    for (let idx = 0; idx < uniquePages.length; idx += 1) {
      const page = uniquePages[idx]!;
      const outcome = outcomes[idx]!;

      if (outcome.sizeBytes > MAX_SINGLE_PAGE_BYTES) {
        const reason = `Page ${page} PNG (${Math.round(outcome.sizeBytes / 1024)} KiB) exceeds the 3 MiB single-page cap even after downscaling. Retry with lower dpi (e.g. 96) or scaleTo.`;
        warnings.push(reason);
        pages.push({
          info: {
            page,
            sizeBytes: outcome.sizeBytes,
            cached: outcome.cached,
            dpi,
            actualDpi: outcome.actualDpi,
            downscaled: outcome.downscaled,
            skipped: true,
            skipReason: reason,
          },
          mimeType: 'image/png',
        });
        continue;
      }

      if (totalBytes + outcome.sizeBytes > MAX_TOTAL_PAYLOAD_BYTES) {
        const reason = `Page ${page} skipped because total response image bytes would exceed the 6 MiB limit. Request fewer pages or lower dpi.`;
        warnings.push(reason);
        pages.push({
          info: {
            page,
            sizeBytes: outcome.sizeBytes,
            cached: outcome.cached,
            dpi,
            actualDpi: outcome.actualDpi,
            downscaled: outcome.downscaled,
            skipped: true,
            skipReason: reason,
          },
          mimeType: 'image/png',
        });
        continue;
      }

      const dataBuf = readFileSync(outcome.filePath);
      totalBytes += dataBuf.length;

      if (outcome.downscaled) {
        warnings.push(
          `Page ${page} exceeded 2 MiB at ${dpi} DPI and was automatically downscaled to ${outcome.actualDpi} DPI (max 1600px).`,
        );
      }

      pages.push({
        info: {
          page,
          sizeBytes: dataBuf.length,
          cached: outcome.cached,
          dpi,
          actualDpi: outcome.actualDpi,
          downscaled: outcome.downscaled,
        },
        mimeType: 'image/png',
        base64Data: dataBuf.toString('base64'),
      });
    }

    return {
      projectId,
      buildId: artifact.buildId,
      pageCount: project.pageCount,
      requestedDpi: dpi,
      format: 'png',
      pages,
      warnings,
    };
  }

  private async renderWithConcurrencyLimit<T, R>(
    items: readonly T[],
    limit: number,
    worker: (item: T) => Promise<R>,
  ): Promise<R[]> {
    const results = new Array<R>(items.length);
    let nextIndex = 0;

    const runWorker = async () => {
      while (nextIndex < items.length) {
        const current = nextIndex;
        nextIndex += 1;
        results[current] = await worker(items[current]!);
      }
    };

    const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
    await Promise.all(workers);
    return results;
  }

  private async renderSinglePage(params: {
    projectId: string;
    buildId: number;
    pdfPath: string;
    rendersDir: string;
    page: number;
    dpi: number;
    scaleTo?: number;
    knownPageCount: number | null;
  }): Promise<SingleRenderOutcome> {
    const { buildId, pdfPath, rendersDir, page, dpi, scaleTo, knownPageCount } = params;
    const scaleSuffix = scaleTo !== undefined ? `-s${scaleTo}` : '';
    const fileName = `build-${buildId}-p${page}-d${dpi}${scaleSuffix}.png`;
    const targetPath = join(rendersDir, fileName);
    const key = targetPath;

    if (existsSync(targetPath)) {
      try {
        const stats = statSync(targetPath);
        if (stats.isFile() && stats.size > 0) {
          const meta = this.cacheMeta.get(key);
          return {
            filePath: targetPath,
            sizeBytes: stats.size,
            cached: true,
            actualDpi: meta?.actualDpi ?? dpi,
            downscaled: meta?.downscaled ?? false,
          };
        }
      } catch {
        // Re-render if cache stat fails.
      }
    }

    const existing = this.inFlight.get(key);
    if (existing) {
      return existing;
    }

    const promise = this.executePdftoppmRender({
      pdfPath,
      targetPath,
      page,
      dpi,
      scaleTo,
      knownPageCount,
    }).finally(() => {
      this.inFlight.delete(key);
    });

    this.inFlight.set(key, promise);
    return promise;
  }

  private async invokePdftoppm(
    pdfPath: string,
    targetPath: string,
    page: number,
    dpi: number,
    scaleTo: number | undefined,
    knownPageCount: number | null,
  ): Promise<{ tempPngPath: string; sizeBytes: number }> {
    const outPrefix = `${targetPath}.tmp.${randomUUID().slice(0, 8)}`;
    const expectedPng = `${outPrefix}.png`;

    const args = ['-png', '-r', String(dpi)];
    if (scaleTo !== undefined) {
      args.push('-scale-to', String(scaleTo));
    }
    args.push('-f', String(page), '-l', String(page), '-singlefile', pdfPath, outPrefix);

    const res = await runProcess('pdftoppm', args, { timeoutMs: PAGE_RENDER_TIMEOUT_MS });

    if (res.timedOut) {
      this.safeUnlink(expectedPng);
      throw new Error(`pdftoppm timed out after ${PAGE_RENDER_TIMEOUT_MS}ms while rendering page ${page}.`);
    }

    if (res.exitCode !== 0 || !existsSync(expectedPng)) {
      this.safeUnlink(expectedPng);
      const errDetail = res.stderr.trim();
      if (knownPageCount === null || /wrong page range|page.*out of range/i.test(errDetail) || !existsSync(expectedPng)) {
        throw new Error(
          `Page ${page} could not be rendered (likely out of range for this PDF).${errDetail ? ` pdftoppm: ${errDetail}` : ''}`,
        );
      }
      throw new Error(`pdftoppm failed on page ${page} (exit ${res.exitCode}): ${errDetail}`);
    }

    const sizeBytes = statSync(expectedPng).size;
    if (sizeBytes === 0) {
      this.safeUnlink(expectedPng);
      throw new Error(`Page ${page} rendered an empty PNG (page may be out of range).`);
    }

    return { tempPngPath: expectedPng, sizeBytes };
  }

  private async executePdftoppmRender(params: {
    pdfPath: string;
    targetPath: string;
    page: number;
    dpi: number;
    scaleTo?: number;
    knownPageCount: number | null;
  }): Promise<SingleRenderOutcome> {
    const { pdfPath, targetPath, page, dpi, scaleTo, knownPageCount } = params;
    let actualDpi = dpi;
    let downscaled = false;

    let rendered = await this.invokePdftoppm(
      pdfPath,
      targetPath,
      page,
      dpi,
      scaleTo,
      knownPageCount,
    );

    if (rendered.sizeBytes > DOWNSCALE_THRESHOLD_BYTES) {
      this.logger.debug('Rendered page exceeded 2 MiB; retrying downscaled', {
        page,
        dpi,
        sizeBytes: rendered.sizeBytes,
      });
      this.safeUnlink(rendered.tempPngPath);
      actualDpi = Math.min(dpi, 120);
      downscaled = true;
      const effectiveScale = scaleTo !== undefined ? Math.min(scaleTo, 1600) : 1600;
      rendered = await this.invokePdftoppm(
        pdfPath,
        targetPath,
        page,
        actualDpi,
        effectiveScale,
        knownPageCount,
      );
    }

    try {
      renameSync(rendered.tempPngPath, targetPath);
    } catch (err) {
      this.safeUnlink(rendered.tempPngPath);
      throw err;
    }

    this.cacheMeta.set(targetPath, { actualDpi, downscaled });
    if (this.cacheMeta.size > 256) {
      const oldestKey = this.cacheMeta.keys().next().value;
      if (oldestKey) {
        this.cacheMeta.delete(oldestKey);
      }
    }

    return {
      filePath: targetPath,
      sizeBytes: rendered.sizeBytes,
      cached: false,
      actualDpi,
      downscaled,
    };
  }

  private safeUnlink(filePath: string): void {
    try {
      if (existsSync(filePath)) {
        unlinkSync(filePath);
      }
    } catch {
      // Ignore cleanup errors on Windows locks.
    }
  }
}
