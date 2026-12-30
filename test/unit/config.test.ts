import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectCliMetaAction, formatCliHelp, loadConfig } from '../../src/config.js';

describe('config CLI & environment parsing', () => {
  it('returns documented defaults when no flags or env vars are set', () => {
    const cfg = loadConfig([], {});
    expect(cfg.port).toBe(0);
    expect(cfg.strictPort).toBe(false);
    expect(cfg.openBrowser).toBe('never');
    expect(cfg.shellEscapeMode).toBe('restricted');
    expect(cfg.allowLatexmkrc).toBe(false);
    expect(cfg.debounceMs).toBe(400);
    expect(cfg.maxWaitMs).toBe(2000);
    expect(cfg.compileTimeoutMs).toBe(60000);
    expect(cfg.debug).toBe(false);
  });

  it('prefers CLI flags over environment variables and supports both flag forms', () => {
    const cfg = loadConfig(
      [
        '--port=3123',
        '--strict-port',
        '--open-browser',
        'auto',
        '--shell-escape-mode=none',
        '--allow-latexmkrc=true',
        '--debounce-ms',
        '1500',
        '--max-wait-ms',
        '1000',
        '--compile-timeout-ms=15000',
        '--data-dir',
        './custom-cache',
        '--debug',
      ],
      {
        LATEX_PREVIEW_PORT: '4000',
        LATEX_PREVIEW_OPEN_BROWSER: 'always',
        LATEX_PREVIEW_SHELL_ESCAPE_MODE: 'full',
      },
    );

    expect(cfg.port).toBe(3123);
    expect(cfg.strictPort).toBe(true);
    expect(cfg.openBrowser).toBe('auto');
    expect(cfg.shellEscapeMode).toBe('none');
    expect(cfg.allowLatexmkrc).toBe(true);
    expect(cfg.debounceMs).toBe(1500);
    expect(cfg.maxWaitMs).toBe(1500); // clamped to at least debounceMs
    expect(cfg.compileTimeoutMs).toBe(15000);
    expect(cfg.dataDir).toBe(resolve('./custom-cache'));
    expect(cfg.debug).toBe(true);
  });

  it('throws descriptive errors for invalid option values', () => {
    expect(() => loadConfig(['--port', '70000'], {})).toThrow(/Invalid value for --port/);
    expect(() => loadConfig(['--open-browser=invalid'], {})).toThrow(/Invalid --open-browser/);
    expect(() => loadConfig(['--port'], {})).toThrow(/Missing value for CLI option --port/);
  });

  it('detects --help/-h, --version/-v, and --check-env without misinterpreting option values', () => {
    expect(detectCliMetaAction(['--help'])).toBe('help');
    expect(detectCliMetaAction(['-h'])).toBe('help');
    expect(detectCliMetaAction(['--version'])).toBe('version');
    expect(detectCliMetaAction(['-v'])).toBe('version');
    expect(detectCliMetaAction(['--check-env'])).toBe('check-env');
    expect(detectCliMetaAction(['--port', '3123', '--help'])).toBe('help');
    expect(detectCliMetaAction(['--data-dir', '-v'])).toBeNull();
    expect(detectCliMetaAction(['--data-dir', '--check-env'])).toBeNull();
    expect(detectCliMetaAction(['--', '--version'])).toBeNull();
    expect(detectCliMetaAction(['--port=3123'])).toBeNull();
  });

  it('formats CLI help text with version and options', () => {
    const help = formatCliHelp('0.1.2');
    expect(help).toContain('latex-preview-mcp v0.1.2');
    expect(help).toContain('--port <number>');
    expect(help).toContain('--shell-escape-mode=<mode>');
    expect(help).toContain('--check-env');
    expect(help).toContain('--version');
    expect(help).toContain('--help');
  });
});
