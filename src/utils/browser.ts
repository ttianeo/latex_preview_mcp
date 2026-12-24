import { spawn } from 'node:child_process';
import { platform } from 'node:os';

const LOOPBACK_PREVIEW_URL_REGEX = /^http:\/\/127\.0\.0\.1:\d+\/p\/[a-z0-9-]+$/;

export interface BrowserLaunchResult {
  launched: boolean;
  reason?: string;
}

export function isValidLoopbackPreviewUrl(url: string): boolean {
  return LOOPBACK_PREVIEW_URL_REGEX.test(url);
}

export function openPreviewInBrowser(url: string): BrowserLaunchResult {
  if (!isValidLoopbackPreviewUrl(url)) {
    return {
      launched: false,
      reason: `Refused to open invalid preview URL: ${url}`,
    };
  }

  const plat = platform();
  let command: string;
  let args: string[];

  if (plat === 'win32') {
    command = 'explorer.exe';
    args = [url];
  } else if (plat === 'darwin') {
    command = 'open';
    args = [url];
  } else {
    command = 'xdg-open';
    args = [url];
  }

  try {
    const child = spawn(command, args, {
      shell: false,
      stdio: 'ignore',
      detached: true,
      windowsHide: true,
    });
    child.once('error', () => {
      // Ignore asynchronous spawn errors; browser launch is best-effort.
    });
    child.unref();
    return { launched: true };
  } catch (err) {
    return {
      launched: false,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}
