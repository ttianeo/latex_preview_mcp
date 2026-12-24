import { existsSync, openSync, readFileSync, readSync, closeSync, statSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import type { DiagnosticSeverity, DiagnosticSource, LatexDiagnostic } from '../types.js';
import { isPathInside, toForwardSlashes } from '../utils/paths.js';

export interface ParseLatexLogsOptions {
  logPath: string;
  blgPath?: string;
  projectRoot: string;
  rootTexPath: string;
  maxErrors?: number;
  maxWarnings?: number;
}

export interface ParsedLogsResult {
  diagnostics: LatexDiagnostic[];
  totalErrors: number;
  totalWarnings: number;
}

const MAX_LOG_READ_BYTES = 5 * 1024 * 1024;
const FILE_LINE_ERROR_REGEX =
  /^(?:(?:\.[\\/])?((?:[a-zA-Z]:[\\/])?[^:\r\n]+?\.(?:tex|ltx|sty|cls|bib|bbl|def|cfg|clo))):(\d+):\s*(.+)$/;
const TEX_LINE_MARKER_REGEX = /^l\.(\d+)\s?(.*)$/;
const WARNING_HEADER_REGEX =
  /^(LaTeX(?:\s+Font)?|Package\s+([^\s]+)|Class\s+([^\s]+))\s+Warning:\s*(.*)$/;
const INPUT_LINE_REGEX = /on input line (\d+)/i;
const BIBTEX_LINE_REGEX = /^---line\s+(\d+)\s+of\s+file\s+(.+)$/i;
const BIBER_ERROR_REGEX = /^ERROR\s*-\s*(.+)$/;
const BIBER_WARN_REGEX = /^WARN\s*-\s*(.+)$/;

function readUtf8Capped(filePath: string, maxBytes = MAX_LOG_READ_BYTES): string | null {
  if (!existsSync(filePath)) {
    return null;
  }
  try {
    const stats = statSync(filePath);
    if (!stats.isFile()) {
      return null;
    }
    if (stats.size <= maxBytes) {
      return readFileSync(filePath, 'utf8');
    }
    const fd = openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(maxBytes);
      const bytesRead = readSync(fd, buf, 0, maxBytes, stats.size - maxBytes);
      return buf.subarray(0, bytesRead).toString('utf8');
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

/**
 * TeX wraps .log output lines at 79 bytes. Rejoin wrapped continuation lines
 * without merging across blank lines or explicit error/line markers.
 */
export function unwrapTexLog(raw: string): string[] {
  const physicalLines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const logicalLines: string[] = [];

  for (let i = 0; i < physicalLines.length; i += 1) {
    let line = physicalLines[i] ?? '';
    while (
      Buffer.byteLength(line, 'utf8') === 79 &&
      i + 1 < physicalLines.length
    ) {
      const next = physicalLines[i + 1] ?? '';
      if (
        next === '' ||
        next.startsWith('! ') ||
        TEX_LINE_MARKER_REGEX.test(next) ||
        FILE_LINE_ERROR_REGEX.test(next) ||
        WARNING_HEADER_REGEX.test(next)
      ) {
        break;
      }
      line += next;
      i += 1;
      if (Buffer.byteLength(next, 'utf8') < 79) {
        break;
      }
    }
    logicalLines.push(line);
  }

  return logicalLines;
}

function normalizeDiagnosticFile(rawFile: string | undefined, projectRoot: string, rootTexPath: string): string {
  if (!rawFile || rawFile.trim() === '') {
    return toForwardSlashes(relative(projectRoot, rootTexPath)) || basename(rootTexPath);
  }
  const cleaned = rawFile.trim().replace(/^["']|["']$/g, '').replace(/^\.[\\/]/, '');
  const candidate = isAbsolute(cleaned) ? cleaned : resolve(projectRoot, cleaned);
  if (isPathInside(projectRoot, candidate)) {
    return toForwardSlashes(relative(projectRoot, candidate)) || basename(candidate);
  }
  return toForwardSlashes(cleaned);
}

const sourceFileCache = new Map<string, string[] | null>();

export function readSourceSnippet(
  projectRoot: string,
  diagnosticFile: string,
  line: number | undefined,
  radius = 2,
): string | undefined {
  if (!line || line < 1) {
    return undefined;
  }
  const candidate = isAbsolute(diagnosticFile)
    ? diagnosticFile
    : resolve(projectRoot, diagnosticFile);

  if (!isPathInside(projectRoot, candidate) || !existsSync(candidate)) {
    return undefined;
  }

  let lines: string[] | null;
  try {
    const stat = statSync(candidate);
    const cacheKey = `${candidate}:${stat.mtimeMs}:${stat.size}`;
    if (sourceFileCache.has(cacheKey)) {
      lines = sourceFileCache.get(cacheKey) ?? null;
    } else {
      if (sourceFileCache.size > 64) {
        sourceFileCache.clear();
      }
      lines = readFileSync(candidate, 'utf8').replace(/\r\n/g, '\n').split('\n');
      sourceFileCache.set(cacheKey, lines);
    }
  } catch {
    return undefined;
  }

  if (!lines || line > lines.length) {
    return undefined;
  }

  const start = Math.max(1, line - radius);
  const end = Math.min(lines.length, line + radius);
  const snippetLines: string[] = [];

  for (let ln = start; ln <= end; ln += 1) {
    const marker = ln === line ? '>' : ' ';
    const content = lines[ln - 1] ?? '';
    snippetLines.push(`${marker} ${ln} | ${content}`);
  }

  return snippetLines.join('\n');
}

function updateFileStack(line: string, stack: string[]): void {
  const tokenRegex = /\(([^\s()]+?\.(?:tex|ltx|sty|cls|bib|bbl|def|cfg))|\)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(line)) !== null) {
    if (match[1]) {
      stack.push(match[1]);
    } else if (match[0] === ')' && stack.length > 0) {
      stack.pop();
    }
  }
}

function parseBlgDiagnostics(
  blgText: string,
  projectRoot: string,
  rootTexPath: string,
): LatexDiagnostic[] {
  const lines = blgText.replace(/\r\n/g, '\n').split('\n');
  const out: LatexDiagnostic[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = (lines[i] ?? '').trim();
    if (!line) {
      continue;
    }

    const biberErr = BIBER_ERROR_REGEX.exec(line);
    if (biberErr && biberErr[1]) {
      out.push({
        severity: 'error',
        file: normalizeDiagnosticFile(undefined, projectRoot, rootTexPath),
        message: biberErr[1].trim(),
        source: 'biber',
      });
      continue;
    }

    const biberWarn = BIBER_WARN_REGEX.exec(line);
    if (biberWarn && biberWarn[1]) {
      out.push({
        severity: 'warning',
        file: normalizeDiagnosticFile(undefined, projectRoot, rootTexPath),
        message: biberWarn[1].trim(),
        source: 'biber',
      });
      continue;
    }

    const bibLineMatch = BIBTEX_LINE_REGEX.exec(line);
    if (bibLineMatch && bibLineMatch[1] && bibLineMatch[2]) {
      const prevMessage = i > 0 ? (lines[i - 1] ?? '').trim() : 'BibTeX error';
      const lineNum = Number.parseInt(bibLineMatch[1], 10);
      const file = normalizeDiagnosticFile(bibLineMatch[2], projectRoot, rootTexPath);
      out.push({
        severity: 'error',
        file,
        line: Number.isFinite(lineNum) ? lineNum : undefined,
        message: prevMessage || line,
        sourceSnippet: readSourceSnippet(projectRoot, file, lineNum),
        source: 'bibtex',
      });
      continue;
    }

    if (line.startsWith('Warning--')) {
      out.push({
        severity: 'warning',
        file: normalizeDiagnosticFile(undefined, projectRoot, rootTexPath),
        message: line.replace(/^Warning--/, '').trim(),
        source: 'bibtex',
      });
    }
  }

  return out;
}

export async function parseLatexLogs(options: ParseLatexLogsOptions): Promise<ParsedLogsResult> {
  const maxErrors = options.maxErrors ?? 20;
  const maxWarnings = options.maxWarnings ?? 20;
  const rawList: LatexDiagnostic[] = [];

  const logContent = readUtf8Capped(options.logPath);
  if (logContent !== null) {
    const lines = unwrapTexLog(logContent);
    const fileStack: string[] = [];
    let lastFileLineErrorMsg = '';
    let lastFileLineErrorIndex = -10;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      updateFileStack(line, fileStack);

      const fileLineMatch = FILE_LINE_ERROR_REGEX.exec(line);
      if (fileLineMatch && fileLineMatch[1] && fileLineMatch[2] && fileLineMatch[3]) {
        const file = normalizeDiagnosticFile(fileLineMatch[1], options.projectRoot, options.rootTexPath);
        const lineNum = Number.parseInt(fileLineMatch[2], 10);
        const message = fileLineMatch[3].trim();
        const contextLines: string[] = [];

        for (let k = i + 1; k <= Math.min(lines.length - 1, i + 4); k += 1) {
          const look = lines[k] ?? '';
          if (TEX_LINE_MARKER_REGEX.test(look)) {
            contextLines.push(look);
            const nextCtx = lines[k + 1];
            if (nextCtx && nextCtx.trim().length > 0 && !nextCtx.startsWith('! ')) {
              contextLines.push(nextCtx);
            }
            break;
          }
          if (look === '' || look.startsWith('! ') || FILE_LINE_ERROR_REGEX.test(look)) {
            break;
          }
        }

        const source: DiagnosticSource = message.startsWith('LaTeX Error:') ? 'latex' : 'tex';
        rawList.push({
          severity: 'error',
          file,
          line: Number.isFinite(lineNum) ? lineNum : undefined,
          message,
          sourceSnippet: readSourceSnippet(options.projectRoot, file, lineNum),
          rawContext: contextLines.length > 0 ? contextLines.join('\n') : undefined,
          source,
        });
        lastFileLineErrorMsg = message;
        lastFileLineErrorIndex = i;
        continue;
      }

      if (line.startsWith('! ')) {
        const message = line.slice(2).trim();
        if (i - lastFileLineErrorIndex <= 3 && message === lastFileLineErrorMsg) {
          continue;
        }
        let lineNum: number | undefined;
        const contextLines: string[] = [];

        for (let k = i + 1; k <= Math.min(lines.length - 1, i + 6); k += 1) {
          const look = lines[k] ?? '';
          const marker = TEX_LINE_MARKER_REGEX.exec(look);
          if (marker && marker[1]) {
            lineNum = Number.parseInt(marker[1], 10);
            contextLines.push(look);
            const nextCtx = lines[k + 1];
            if (nextCtx && nextCtx.trim().length > 0 && !nextCtx.startsWith('! ')) {
              contextLines.push(nextCtx);
            }
            break;
          }
          if (look === '' || look.startsWith('! ') || FILE_LINE_ERROR_REGEX.test(look)) {
            break;
          }
        }

        const currentFile = fileStack.length > 0 ? fileStack[fileStack.length - 1] : undefined;
        const file = normalizeDiagnosticFile(currentFile, options.projectRoot, options.rootTexPath);
        const source: DiagnosticSource = message.startsWith('LaTeX Error:') ? 'latex' : 'tex';
        rawList.push({
          severity: 'error',
          file,
          line: lineNum,
          message,
          sourceSnippet: readSourceSnippet(options.projectRoot, file, lineNum),
          rawContext: contextLines.length > 0 ? contextLines.join('\n') : undefined,
          source,
        });
        continue;
      }

      if (line.startsWith('Runaway argument?')) {
        const detail = (lines[i + 1] ?? '').trim();
        const currentFile = fileStack.length > 0 ? fileStack[fileStack.length - 1] : undefined;
        const file = normalizeDiagnosticFile(currentFile, options.projectRoot, options.rootTexPath);
        rawList.push({
          severity: 'error',
          file,
          message: detail ? `Runaway argument: ${detail}` : 'Runaway argument',
          source: 'tex',
        });
        continue;
      }

      const warnMatch = WARNING_HEADER_REGEX.exec(line);
      if (warnMatch) {
        let fullWarning = line.trim();
        let j = i + 1;
        while (j < lines.length && j <= i + 4) {
          const cont = lines[j] ?? '';
          if (
            cont.startsWith('               ') ||
            /^\([a-zA-Z0-9_-]+\)\s+/.test(cont)
          ) {
            fullWarning += ` ${cont.trim()}`;
            j += 1;
          } else {
            break;
          }
        }
        i = j - 1;

        const lineMatch = INPUT_LINE_REGEX.exec(fullWarning);
        const lineNum = lineMatch && lineMatch[1] ? Number.parseInt(lineMatch[1], 10) : undefined;
        const currentFile = fileStack.length > 0 ? fileStack[fileStack.length - 1] : undefined;
        const file = normalizeDiagnosticFile(currentFile, options.projectRoot, options.rootTexPath);

        rawList.push({
          severity: 'warning',
          file,
          line: Number.isFinite(lineNum ?? NaN) ? lineNum : undefined,
          message: fullWarning,
          sourceSnippet: readSourceSnippet(options.projectRoot, file, lineNum),
          source: 'latex',
        });
      }
    }
  }

  if (options.blgPath) {
    const blgContent = readUtf8Capped(options.blgPath, 1024 * 1024);
    if (blgContent !== null) {
      rawList.push(...parseBlgDiagnostics(blgContent, options.projectRoot, options.rootTexPath));
    }
  }

  const seen = new Set<string>();
  const errors: LatexDiagnostic[] = [];
  const warnings: LatexDiagnostic[] = [];

  for (const diag of rawList) {
    const key = `${diag.severity}|${diag.file}|${diag.line ?? ''}|${diag.message}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);

    const sev: DiagnosticSeverity = diag.severity;
    if (sev === 'error') {
      errors.push(diag);
    } else {
      warnings.push(diag);
    }
  }

  return {
    diagnostics: [...errors.slice(0, maxErrors), ...warnings.slice(0, maxWarnings)],
    totalErrors: errors.length,
    totalWarnings: warnings.length,
  };
}
