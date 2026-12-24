import { format } from 'node:util';

let initialized = false;

function writeStderr(prefix: string, args: unknown[]): void {
  const line = args.length > 0 ? format(...args) : '';
  process.stderr.write(prefix ? `${prefix}${line}\n` : `${line}\n`);
}

/**
 * Must be imported as the very first static import of the entrypoint so ESM
 * module hoisting cannot execute console.* calls that would corrupt MCP
 * JSON-RPC traffic on process.stdout.
 */
export function initStdioBootstrap(): void {
  if (initialized) {
    return;
  }
  initialized = true;

  console.log = (...args: unknown[]) => writeStderr('', args);
  console.info = (...args: unknown[]) => writeStderr('', args);
  console.debug = (...args: unknown[]) => writeStderr('', args);
  console.warn = (...args: unknown[]) => writeStderr('', args);
  console.error = (...args: unknown[]) => writeStderr('', args);
  console.dir = (item?: unknown) => writeStderr('', [item]);
  console.trace = (...args: unknown[]) => {
    const stack = new Error(args.length > 0 ? format(...args) : 'Trace').stack ?? '';
    writeStderr('', [stack]);
  };
}

initStdioBootstrap();
