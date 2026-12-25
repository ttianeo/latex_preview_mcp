import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'tsup';

const rootDir = dirname(fileURLToPath(import.meta.url));

function copyAssets(): void {
  const distAssetsDir = resolve(rootDir, 'dist', 'assets');
  const viewerDest = resolve(distAssetsDir, 'viewer');
  const pdfjsDest = resolve(distAssetsDir, 'pdfjs');

  mkdirSync(viewerDest, { recursive: true });
  mkdirSync(pdfjsDest, { recursive: true });

  const webDir = resolve(rootDir, 'web');
  if (existsSync(webDir)) {
    cpSync(webDir, viewerDest, { recursive: true, force: true });
  }

  const pdfjsRoot = resolve(rootDir, 'node_modules', 'pdfjs-dist');
  const pdfjsFiles = [
    ['build/pdf.min.mjs', 'pdf.min.mjs'],
    ['build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'],
    ['LICENSE', 'LICENSE'],
  ] as const;

  for (const [srcRel, destRel] of pdfjsFiles) {
    const src = resolve(pdfjsRoot, srcRel);
    if (!existsSync(src)) {
      throw new Error(`Missing required pdfjs-dist asset: ${src}`);
    }
    cpSync(src, resolve(pdfjsDest, destRel), { force: true });
  }

  for (const dirName of ['cmaps', 'standard_fonts', 'wasm', 'iccs'] as const) {
    const src = resolve(pdfjsRoot, dirName);
    if (!existsSync(src)) {
      throw new Error(`Missing required pdfjs-dist directory: ${src}`);
    }
    cpSync(src, resolve(pdfjsDest, dirName), { recursive: true, force: true });
  }
}

export default defineConfig({
  entry: ['src/index.ts'],
  outDir: 'dist',
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  splitting: false,
  sourcemap: true,
  clean: true,
  banner: {
    js: '#!/usr/bin/env node',
  },
  onSuccess: async () => {
    copyAssets();
  },
});
