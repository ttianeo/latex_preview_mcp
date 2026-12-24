import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseLatexLogs, unwrapTexLog } from '../../src/compiler/log-parser.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'latex-log-parser-'));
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

describe('unwrapTexLog', () => {
  it('rejoins 79-byte wrapped TeX log lines without merging across error markers', () => {
    const part1 = 'a'.repeat(79);
    const part2 = 'continued-tail';
    const raw = `${part1}\n${part2}\n! Undefined control sequence.\nl.12 \\badcmd`;

    const unwrapped = unwrapTexLog(raw);
    expect(unwrapped[0]).toBe(`${part1}${part2}`);
    expect(unwrapped[1]).toBe('! Undefined control sequence.');
    expect(unwrapped[2]).toBe('l.12 \\badcmd');
  });
});

describe('parseLatexLogs', () => {
  it('extracts file:line errors, source snippets, warnings, and BibTeX/Biber diagnostics', async () => {
    const dir = makeTempDir();
    const mainTex = join(dir, 'main.tex');
    const refsBib = join(dir, 'refs.bib');
    const logPath = join(dir, 'preview.log');
    const blgPath = join(dir, 'preview.blg');

    writeFileSync(
      mainTex,
      [
        '\\documentclass{article}',
        '\\begin{document}',
        'Hello 中文 world.',
        'Here is \\badcommand here.',
        'Reference \\ref{fig:missing}.',
        '\\end{document}',
      ].join('\n'),
      'utf8',
    );
    writeFileSync(refsBib, '@article{k1,\n  title={Test}\n  author={Alice}\n}\n', 'utf8');

    const logContent = [
      'This is XeTeX, Version 3.141592653',
      '(./main.tex',
      './main.tex:4: Undefined control sequence.',
      'l.4 Here is \\badcommand',
      '                        here.',
      '',
      'LaTeX Warning: Reference `fig:missing\' on page 1 undefined on input line 5.',
      ')',
    ].join('\n');
    writeFileSync(logPath, logContent, 'utf8');

    const blgContent = [
      'I was expecting a `,\' or a `}\'',
      '---line 3 of file refs.bib',
      'Warning--empty year in k1',
      'ERROR - Cannot find \'missing.bib\'!',
    ].join('\n');
    writeFileSync(blgPath, blgContent, 'utf8');

    const parsed = await parseLatexLogs({
      logPath,
      blgPath,
      projectRoot: dir,
      rootTexPath: mainTex,
    });

    expect(parsed.totalErrors).toBe(3);
    expect(parsed.totalWarnings).toBe(2);

    const texErr = parsed.diagnostics.find((d) => d.file === 'main.tex' && d.line === 4);
    expect(texErr).toBeDefined();
    expect(texErr?.severity).toBe('error');
    expect(texErr?.message).toContain('Undefined control sequence');
    expect(texErr?.sourceSnippet).toContain('> 4 | Here is \\badcommand here.');
    expect(texErr?.sourceSnippet).toContain('  3 | Hello 中文 world.');

    const bibErr = parsed.diagnostics.find((d) => d.source === 'bibtex' && d.severity === 'error');
    expect(bibErr?.file).toBe('refs.bib');
    expect(bibErr?.line).toBe(3);
    expect(bibErr?.sourceSnippet).toContain('> 3 |   author={Alice}');

    const warn = parsed.diagnostics.find((d) => d.severity === 'warning' && d.line === 5);
    expect(warn?.message).toContain('fig:missing');
  });

  it('enforces maxErrors and maxWarnings caps while reporting exact totals', async () => {
    const dir = makeTempDir();
    const mainTex = join(dir, 'main.tex');
    const logPath = join(dir, 'preview.log');

    writeFileSync(mainTex, '\\documentclass{article}\n\\begin{document}Hi\\end{document}\n');

    const lines: string[] = [];
    for (let i = 1; i <= 25; i += 1) {
      lines.push(`./main.tex:${i}: Synthetic error #${i}`);
    }
    for (let i = 1; i <= 24; i += 1) {
      lines.push(`LaTeX Warning: Synthetic warning #${i} on input line 1.`);
    }
    writeFileSync(logPath, lines.join('\n'), 'utf8');

    const parsed = await parseLatexLogs({
      logPath,
      projectRoot: dir,
      rootTexPath: mainTex,
      maxErrors: 20,
      maxWarnings: 20,
    });

    expect(parsed.totalErrors).toBe(25);
    expect(parsed.totalWarnings).toBe(24);
    expect(parsed.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(20);
    expect(parsed.diagnostics.filter((d) => d.severity === 'warning')).toHaveLength(20);
  });
});
