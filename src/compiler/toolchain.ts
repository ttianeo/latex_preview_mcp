import { platform } from 'node:os';
import type { LatexEngine, ToolBinaryInfo, ToolchainInfo } from '../types.js';
import type { Logger } from '../utils/logger.js';
import { runProcess } from '../utils/process.js';

const WIN_CP_NOISE_REGEX = /^(?:Initial Win CP|I changed them all|Reverting Windows console CPs)/i;

function extractVersionLine(stdout: string, stderr: string): string | undefined {
  const combined = `${stdout}\n${stderr}`
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !WIN_CP_NOISE_REGEX.test(line));

  return combined[0];
}

async function resolveBinaryPath(binaryName: string): Promise<string | undefined> {
  const lookupCmd = platform() === 'win32' ? 'where' : 'which';
  try {
    const res = await runProcess(lookupCmd, [binaryName], { timeoutMs: 3000 });
    if (res.exitCode !== 0) {
      return undefined;
    }
    const firstLine = res.stdout
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0);
    return firstLine;
  } catch {
    return undefined;
  }
}

async function probeBinary(
  binaryName: string,
  versionArgs: readonly string[],
  timeoutMs = 5000,
): Promise<ToolBinaryInfo> {
  try {
    const [pathResult, versionResult] = await Promise.all([
      resolveBinaryPath(binaryName),
      runProcess(binaryName, versionArgs, { timeoutMs }),
    ]);

    const version = extractVersionLine(versionResult.stdout, versionResult.stderr);
    const available =
      !versionResult.timedOut &&
      (versionResult.exitCode === 0 || (version !== undefined && pathResult !== undefined));

    if (!available) {
      return { available: false };
    }

    return {
      available: true,
      path: pathResult,
      version,
    };
  } catch {
    return { available: false };
  }
}

export async function probeToolchain(logger?: Logger): Promise<ToolchainInfo> {
  const [latexmk, xelatex, pdflatex, lualatex, pdfinfo, pdftoppm, kpsewhich] = await Promise.all([
    probeBinary('latexmk', ['-v']),
    probeBinary('xelatex', ['--version']),
    probeBinary('pdflatex', ['--version']),
    probeBinary('lualatex', ['--version']),
    probeBinary('pdfinfo', ['-v']),
    probeBinary('pdftoppm', ['-v']),
    probeBinary('kpsewhich', ['--version']),
  ]);

  const engines: Record<LatexEngine, ToolBinaryInfo> = {
    xelatex,
    pdflatex,
    lualatex,
  };

  const info: ToolchainInfo = {
    latexmk,
    engines,
    pdfinfo,
    pdftoppm,
    kpsewhich,
  };

  logger?.info('Probed local LaTeX toolchain', {
    latexmk: latexmk.available,
    xelatex: xelatex.available,
    pdflatex: pdflatex.available,
    lualatex: lualatex.available,
    pdfinfo: pdfinfo.available,
    pdftoppm: pdftoppm.available,
    kpsewhich: kpsewhich.available,
  });

  return info;
}
