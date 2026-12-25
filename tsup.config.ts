import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'tsup';

const rootDir = dirname(fileURLToPath(import.meta.url));

function compileViewerCss(): void {
  const inputCss = resolve(rootDir, 'web', 'src', 'styles.css');
  const outputCss = resolve(rootDir, 'web', 'viewer.css');
  if (!existsSync(inputCss)) {
    throw new Error(`Missing viewer Tailwind source stylesheet: ${inputCss}`);
  }
  const tailwindCli = resolve(
    rootDir,
    'node_modules',
    '@tailwindcss',
    'cli',
    'dist',
    'index.mjs',
  );
  if (!existsSync(tailwindCli)) {
    throw new Error(`Missing @tailwindcss/cli entrypoint: ${tailwindCli}`);
  }
  execFileSync(process.execPath, [tailwindCli, '-i', inputCss, '-o', outputCss, '--minify'], {
    cwd: rootDir,
    stdio: 'inherit',
  });
}

function copyAssets(): void {
  compileViewerCss();

  const distAssetsDir = resolve(rootDir, 'dist', 'assets');
  const viewerDest = resolve(distAssetsDir, 'viewer');
  const pdfjsDest = resolve(distAssetsDir, 'pdfjs');
  const basecoatDest = resolve(distAssetsDir, 'basecoat');

  mkdirSync(viewerDest, { recursive: true });
  mkdirSync(pdfjsDest, { recursive: true });
  mkdirSync(basecoatDest, { recursive: true });

  const webDir = resolve(rootDir, 'web');
  const viewerFiles = ['hub.html', 'hub.js', 'viewer.html', 'viewer.css', 'viewer.js'] as const;
  for (const fileName of viewerFiles) {
    const src = resolve(webDir, fileName);
    if (!existsSync(src)) {
      throw new Error(`Missing required viewer asset: ${src}`);
    }
    cpSync(src, resolve(viewerDest, fileName), { force: true });
  }

  const basecoatRoot = resolve(rootDir, 'node_modules', 'basecoat-css');
  const basecoatFiles = [
    ['dist/js/basecoat.min.js', 'basecoat.min.js'],
    ['dist/js/dropdown-menu.min.js', 'dropdown-menu.min.js'],
    ['dist/js/select.min.js', 'select.min.js'],
    ['dist/js/tabs.min.js', 'tabs.min.js'],
    ['dist/js/toast.min.js', 'toast.min.js'],
    ['dist/js/popover.min.js', 'popover.min.js'],
    ['LICENSE.md', 'LICENSE.md'],
  ] as const;

  for (const [srcRel, destRel] of basecoatFiles) {
    const src = resolve(basecoatRoot, srcRel);
    if (!existsSync(src)) {
      throw new Error(`Missing required basecoat-css asset: ${src}`);
    }
    cpSync(src, resolve(basecoatDest, destRel), { force: true });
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
