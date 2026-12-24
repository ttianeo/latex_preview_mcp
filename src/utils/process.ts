import { type ChildProcess, spawn } from 'node:child_process';
import { platform } from 'node:os';

export interface RunProcessOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  maxOutputBytes?: number;
  signal?: AbortSignal;
  onSpawn?: (child: ChildProcess) => void;
}

export interface RunProcessResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  durationMs: number;
}

const DEFAULT_MAX_OUTPUT_BYTES = 5 * 1024 * 1024;
const activeChildren = new Set<ChildProcess>();

export function getActiveChildPids(): number[] {
  const pids: number[] = [];
  for (const child of activeChildren) {
    if (typeof child.pid === 'number' && child.exitCode === null) {
      pids.push(child.pid);
    }
  }
  return pids;
}

export async function killProcessTree(pid: number, timeoutMs = 2000): Promise<void> {
  if (!Number.isInteger(pid) || pid <= 0) {
    return;
  }

  if (platform() === 'win32') {
    await new Promise<void>((resolveDone) => {
      let settled = false;
      const finish = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolveDone();
        }
      };

      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        shell: false,
        stdio: 'ignore',
        windowsHide: true,
      });

      const timer = setTimeout(() => {
        try {
          killer.kill('SIGKILL');
        } catch {
          // Ignore kill errors on already-exited taskkill.
        }
        finish();
      }, timeoutMs);

      killer.once('error', finish);
      killer.once('close', finish);
    });
    return;
  }

  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return;
  }

  await new Promise<void>((resolveDone) => {
    const start = Date.now();
    const check = () => {
      try {
        process.kill(pid, 0);
      } catch {
        resolveDone();
        return;
      }
      if (Date.now() - start >= timeoutMs) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // Process already exited.
        }
        resolveDone();
        return;
      }
      setTimeout(check, 50);
    };
    setTimeout(check, 50);
  });
}

export async function killAllActiveProcesses(timeoutMs = 2000): Promise<void> {
  const pids = getActiveChildPids();
  await Promise.all(pids.map((pid) => killProcessTree(pid, timeoutMs)));
}

export async function runProcess(
  command: string,
  args: readonly string[],
  options: RunProcessOptions = {},
): Promise<RunProcessResult> {
  const startedAt = Date.now();
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;

  return new Promise<RunProcessResult>((resolveResult, rejectResult) => {
    let stdoutChunks: Buffer[] = [];
    let stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let aborted = false;
    let settled = false;

    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    activeChildren.add(child);
    options.onSpawn?.(child);

    let timeoutHandle: NodeJS.Timeout | undefined;
    const onAbort = () => {
      aborted = true;
      if (typeof child.pid === 'number') {
        void killProcessTree(child.pid, 2000);
      } else {
        child.kill('SIGKILL');
      }
    };

    if (options.signal) {
      if (options.signal.aborted) {
        onAbort();
      } else {
        options.signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    if (options.timeoutMs && options.timeoutMs > 0) {
      timeoutHandle = setTimeout(() => {
        timedOut = true;
        if (typeof child.pid === 'number') {
          void killProcessTree(child.pid, 2000);
        } else {
          child.kill('SIGKILL');
        }
      }, options.timeoutMs);
    }

    const cleanup = () => {
      activeChildren.delete(child);
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
      if (options.signal) {
        options.signal.removeEventListener('abort', onAbort);
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdoutBytes >= maxOutputBytes) {
        return;
      }
      const remaining = maxOutputBytes - stdoutBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      stdoutChunks.push(slice);
      stdoutBytes += slice.length;
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderrBytes >= maxOutputBytes) {
        return;
      }
      const remaining = maxOutputBytes - stderrBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      stderrChunks.push(slice);
      stderrBytes += slice.length;
    });

    child.once('error', (err) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      rejectResult(err);
    });

    child.once('close', (code, sig) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      const stdout = Buffer.concat(stdoutChunks).toString('utf8');
      const stderr = Buffer.concat(stderrChunks).toString('utf8');
      stdoutChunks = [];
      stderrChunks = [];
      resolveResult({
        exitCode: code,
        signal: sig,
        stdout,
        stderr,
        timedOut,
        aborted,
        durationMs: Date.now() - startedAt,
      });
    });
  });
}
