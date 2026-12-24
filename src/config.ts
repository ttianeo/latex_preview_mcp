import { resolve } from 'node:path';
import type { OpenBrowserMode, ServerConfig, ShellEscapeMode } from './types.js';
import { getDefaultDataDir } from './utils/paths.js';

const OPEN_BROWSER_MODES: ReadonlySet<string> = new Set(['never', 'auto', 'always']);
const SHELL_ESCAPE_MODES: ReadonlySet<string> = new Set(['restricted', 'none', 'full']);

function parseBooleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  if (normalized === '0' || normalized === 'false' || normalized === 'no' || normalized === 'off') {
    return false;
  }
  return fallback;
}

function parseInteger(
  raw: string | undefined,
  flagName: string,
  min: number,
  max: number,
  fallback: number,
): number {
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || Number.isNaN(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid value for ${flagName}: "${raw}" (expected integer between ${min} and ${max})`);
  }
  return parsed;
}

function parseOpenBrowserMode(raw: string | undefined, fallback: OpenBrowserMode): OpenBrowserMode {
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const normalized = raw.trim().toLowerCase();
  if (!OPEN_BROWSER_MODES.has(normalized)) {
    throw new Error(`Invalid --open-browser value: "${raw}" (expected never | auto | always)`);
  }
  return normalized as OpenBrowserMode;
}

function parseShellEscapeMode(raw: string | undefined, fallback: ShellEscapeMode): ShellEscapeMode {
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const normalized = raw.trim().toLowerCase();
  if (!SHELL_ESCAPE_MODES.has(normalized)) {
    throw new Error(`Invalid --shell-escape-mode value: "${raw}" (expected restricted | none | full)`);
  }
  return normalized as ShellEscapeMode;
}

interface RawCliArgs {
  dataDir?: string;
  port?: string;
  strictPort?: boolean;
  openBrowser?: string;
  shellEscapeMode?: string;
  allowLatexmkrc?: boolean;
  debounceMs?: string;
  maxWaitMs?: string;
  compileTimeoutMs?: string;
  debug?: boolean;
}

function parseCliArgs(argv: readonly string[]): RawCliArgs {
  const parsed: RawCliArgs = {};

  const readValue = (index: number, flag: string, inlineVal?: string): { val: string; nextIndex: number } => {
    if (inlineVal !== undefined) {
      return { val: inlineVal, nextIndex: index };
    }
    const next = argv[index + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`Missing value for CLI option ${flag}`);
    }
    return { val: next, nextIndex: index + 1 };
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token || !token.startsWith('--')) {
      continue;
    }
    const eqIndex = token.indexOf('=');
    const flag = eqIndex >= 0 ? token.slice(0, eqIndex) : token;
    const inlineVal = eqIndex >= 0 ? token.slice(eqIndex + 1) : undefined;

    switch (flag) {
      case '--data-dir': {
        const res = readValue(i, flag, inlineVal);
        parsed.dataDir = res.val;
        i = res.nextIndex;
        break;
      }
      case '--port': {
        const res = readValue(i, flag, inlineVal);
        parsed.port = res.val;
        i = res.nextIndex;
        break;
      }
      case '--strict-port': {
        parsed.strictPort = inlineVal === undefined ? true : parseBooleanEnv(inlineVal, true);
        break;
      }
      case '--open-browser': {
        const res = readValue(i, flag, inlineVal);
        parsed.openBrowser = res.val;
        i = res.nextIndex;
        break;
      }
      case '--shell-escape-mode': {
        const res = readValue(i, flag, inlineVal);
        parsed.shellEscapeMode = res.val;
        i = res.nextIndex;
        break;
      }
      case '--allow-latexmkrc': {
        parsed.allowLatexmkrc = inlineVal === undefined ? true : parseBooleanEnv(inlineVal, true);
        break;
      }
      case '--debounce-ms': {
        const res = readValue(i, flag, inlineVal);
        parsed.debounceMs = res.val;
        i = res.nextIndex;
        break;
      }
      case '--max-wait-ms': {
        const res = readValue(i, flag, inlineVal);
        parsed.maxWaitMs = res.val;
        i = res.nextIndex;
        break;
      }
      case '--compile-timeout-ms': {
        const res = readValue(i, flag, inlineVal);
        parsed.compileTimeoutMs = res.val;
        i = res.nextIndex;
        break;
      }
      case '--debug': {
        parsed.debug = inlineVal === undefined ? true : parseBooleanEnv(inlineVal, true);
        break;
      }
      default:
        break;
    }
  }

  return parsed;
}

export function loadConfig(
  argv: readonly string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env,
): ServerConfig {
  const cli = parseCliArgs(argv);

  const rawDataDir = cli.dataDir ?? env['LATEX_PREVIEW_DATA_DIR'];
  const dataDir = rawDataDir && rawDataDir.trim() !== '' ? resolve(rawDataDir) : getDefaultDataDir();

  const port = parseInteger(cli.port ?? env['LATEX_PREVIEW_PORT'], '--port', 0, 65535, 0);
  const strictPort = cli.strictPort ?? parseBooleanEnv(env['LATEX_PREVIEW_STRICT_PORT'], false);
  const openBrowser = parseOpenBrowserMode(
    cli.openBrowser ?? env['LATEX_PREVIEW_OPEN_BROWSER'],
    'never',
  );
  const shellEscapeMode = parseShellEscapeMode(
    cli.shellEscapeMode ?? env['LATEX_PREVIEW_SHELL_ESCAPE_MODE'],
    'restricted',
  );
  const allowLatexmkrc =
    cli.allowLatexmkrc ?? parseBooleanEnv(env['LATEX_PREVIEW_ALLOW_LATEXMKRC'], false);
  const debounceMs = parseInteger(
    cli.debounceMs ?? env['LATEX_PREVIEW_DEBOUNCE_MS'],
    '--debounce-ms',
    50,
    10000,
    400,
  );
  const maxWaitMs = parseInteger(
    cli.maxWaitMs ?? env['LATEX_PREVIEW_MAX_WAIT_MS'],
    '--max-wait-ms',
    100,
    30000,
    2000,
  );
  const compileTimeoutMs = parseInteger(
    cli.compileTimeoutMs ?? env['LATEX_PREVIEW_COMPILE_TIMEOUT_MS'],
    '--compile-timeout-ms',
    5000,
    300000,
    60000,
  );
  const debug = cli.debug ?? parseBooleanEnv(env['LATEX_PREVIEW_DEBUG'], false);

  return {
    dataDir,
    port,
    strictPort,
    openBrowser,
    shellEscapeMode,
    allowLatexmkrc,
    debounceMs,
    maxWaitMs: Math.max(maxWaitMs, debounceMs),
    compileTimeoutMs,
    debug,
  };
}
