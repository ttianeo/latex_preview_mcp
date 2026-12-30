import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: number | string;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
  method?: string;
}

class RawStdioMcpClient {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<
    number,
    { resolve: (msg: JsonRpcResponse) => void; reject: (err: Error) => void }
  >();
  private stdoutBuffer = '';
  private nextId = 1;
  readonly invalidStdoutLines: string[] = [];
  readonly stderrChunks: string[] = [];

  constructor(distEntry: string, dataDir: string) {
    this.child = spawn(process.execPath, [distEntry, '--data-dir', dataDir], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => {
      this.stdoutBuffer += chunk;
      let nl = this.stdoutBuffer.indexOf('\n');
      while (nl >= 0) {
        const line = this.stdoutBuffer.slice(0, nl).replace(/\r$/, '');
        this.stdoutBuffer = this.stdoutBuffer.slice(nl + 1);
        nl = this.stdoutBuffer.indexOf('\n');

        if (line.trim() === '') {
          continue;
        }
        try {
          const parsed = JSON.parse(line) as JsonRpcResponse;
          if (parsed.jsonrpc !== '2.0') {
            this.invalidStdoutLines.push(line);
            continue;
          }
          if (typeof parsed.id === 'number') {
            const waiter = this.pending.get(parsed.id);
            if (waiter) {
              this.pending.delete(parsed.id);
              waiter.resolve(parsed);
            }
          }
        } catch {
          this.invalidStdoutLines.push(line);
        }
      }
    });

    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk: string) => {
      this.stderrChunks.push(chunk);
    });
  }

  request(method: string, params: Record<string, unknown> = {}, timeoutMs = 45_000): Promise<JsonRpcResponse> {
    const id = this.nextId;
    this.nextId += 1;

    return new Promise<JsonRpcResponse>((resolveReq, rejectReq) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectReq(
          new Error(
            `Timed out waiting for JSON-RPC response to ${method} (id=${id}). stderr:\n${this.stderrChunks.join('')}`,
          ),
        );
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolveReq(msg);
        },
        reject: (err) => {
          clearTimeout(timer);
          rejectReq(err);
        },
      });

      const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params });
      this.child.stdin.write(`${payload}\n`);
    });
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    const payload = JSON.stringify({ jsonrpc: '2.0', method, params });
    this.child.stdin.write(`${payload}\n`);
  }

  async closeAndWaitForExit(timeoutMs = 10_000): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
    return new Promise((resolveExit, rejectExit) => {
      if (this.child.exitCode !== null) {
        resolveExit({ code: this.child.exitCode, signal: null });
        return;
      }
      const timer = setTimeout(() => {
        this.child.kill('SIGKILL');
        rejectExit(new Error(`MCP server did not exit cleanly within ${timeoutMs}ms after stdin EOF`));
      }, timeoutMs);

      this.child.once('exit', (code, signal) => {
        clearTimeout(timer);
        resolveExit({ code, signal });
      });

      this.child.stdin.end();
    });
  }

  forceKill(): void {
    if (this.child.exitCode === null) {
      this.child.kill('SIGKILL');
    }
  }
}

describe('E2E: Compiled dist/index.js over MCP stdio transport', () => {
  const tempDirs: string[] = [];
  let client: RawStdioMcpClient | null = null;

  afterEach(() => {
    if (client) {
      client.forceKill();
      client = null;
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it(
    'keeps stdout 100% pure JSON-RPC, serves all 6 tools/resources/prompts, renders PDF & PNG, and exits cleanly on stdin EOF',
    async () => {
      const distEntry = resolve('dist/index.js');
      expect(existsSync(distEntry)).toBe(true);

      const baseTmp = mkdtempSync(join(tmpdir(), 'latex-e2e-stdio-'));
      tempDirs.push(baseTmp);

      const projDir = join(baseTmp, 'doc');
      const dataDir = join(baseTmp, 'cache');
      mkdirSync(projDir, { recursive: true });

      const texPath = join(projDir, 'main.tex');
      writeFileSync(
        texPath,
        '\\documentclass{article}\n\\begin{document}\nHello from MCP stdio E2E test!\n\\end{document}\n',
        'utf8',
      );

      client = new RawStdioMcpClient(distEntry, dataDir);

      // 1) initialize
      const initResp = await client.request('initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'e2e-test-client', version: '1.0.0' },
      });
      expect(initResp.error).toBeUndefined();
      const instructions = initResp.result?.['instructions'];
      expect(typeof instructions).toBe('string');
      expect(instructions as string).toContain('latex_preview');
      expect(instructions as string).toContain('latex_render_page_image');

      client.notify('notifications/initialized');

      // 2) tools/list
      const toolsResp = await client.request('tools/list');
      expect(toolsResp.error).toBeUndefined();
      const tools = (toolsResp.result?.['tools'] as Array<{ name: string }>) ?? [];
      const toolNames = tools.map((t) => t.name).sort();
      expect(toolNames).toEqual([
        'latex_check_environment',
        'latex_clean',
        'latex_get_diagnostics',
        'latex_preview',
        'latex_render_page_image',
        'latex_watch_control',
      ]);

      // 2b) tools/call latex_check_environment
      const envResp = await client.request(
        'tools/call',
        {
          name: 'latex_check_environment',
          arguments: { filePath: texPath, platform: 'all' },
        },
        30_000,
      );
      expect(envResp.error).toBeUndefined();
      const envResult = envResp.result as {
        isError?: boolean;
        content: Array<{ type: string; text?: string }>;
        structuredContent?: Record<string, unknown>;
      };
      expect(envResult.isError).toBeFalsy();
      expect(['ready', 'degraded']).toContain(envResult.structuredContent?.['status']);
      const remediation = envResult.structuredContent?.['remediation'] as {
        byPlatform?: Record<string, unknown>;
      };
      expect(remediation?.byPlatform?.['windows']).toBeDefined();
      expect(remediation?.byPlatform?.['macos']).toBeDefined();
      expect(remediation?.byPlatform?.['linux']).toBeDefined();

      // 3) resources/list & resources/templates/list
      const resResp = await client.request('resources/list');
      expect(resResp.error).toBeUndefined();
      const resources = (resResp.result?.['resources'] as Array<{ uri: string }>) ?? [];
      expect(resources.some((r) => r.uri === 'latex://projects')).toBe(true);

      const resTplResp = await client.request('resources/templates/list');
      expect(resTplResp.error).toBeUndefined();
      const templates = (resTplResp.result?.['resourceTemplates'] as Array<{ uriTemplate: string }>) ?? [];
      expect(templates.some((t) => t.uriTemplate === 'latex://projects/{projectId}/log')).toBe(true);

      // 4) prompts/list
      const promptsResp = await client.request('prompts/list');
      expect(promptsResp.error).toBeUndefined();
      const prompts = (promptsResp.result?.['prompts'] as Array<{ name: string }>) ?? [];
      const promptNames = prompts.map((p) => p.name).sort();
      expect(promptNames).toEqual(['latex-edit-and-preview', 'latex-fix-build-errors']);

      // 5) tools/call latex_preview
      const previewResp = await client.request(
        'tools/call',
        {
          name: 'latex_preview',
          arguments: { filePath: texPath },
        },
        60_000,
      );
      expect(previewResp.error).toBeUndefined();
      const previewResult = previewResp.result as {
        isError?: boolean;
        content: Array<{ type: string; text?: string }>;
        structuredContent?: Record<string, unknown>;
      };
      expect(previewResult.isError).toBeFalsy();
      expect(previewResult.structuredContent?.['status']).toBe('succeeded');
      expect(previewResult.structuredContent?.['browserOpened']).toBe(false);

      const previewUrl = previewResult.structuredContent?.['previewUrl'] as string;
      expect(previewUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/p\/[a-z0-9-]+$/);

      // Verify previewUrl actually serves 200 HTML over 127.0.0.1
      const pageResp = await fetch(previewUrl);
      expect(pageResp.status).toBe(200);
      const html = await pageResp.text();
      expect(html).toContain('viewer.js');

      // 6) tools/call latex_render_page_image
      const renderResp = await client.request(
        'tools/call',
        {
          name: 'latex_render_page_image',
          arguments: { filePath: texPath, pages: [1], dpi: 120 },
        },
        30_000,
      );
      expect(renderResp.error).toBeUndefined();
      const renderResult = renderResp.result as {
        isError?: boolean;
        content: Array<{ type: string; mimeType?: string; data?: string; text?: string }>;
      };
      expect(renderResult.isError).toBeFalsy();

      const imgBlock = renderResult.content.find((c) => c.type === 'image');
      expect(imgBlock).toBeDefined();
      expect(imgBlock!.mimeType).toBe('image/png');
      const pngBytes = Buffer.from(imgBlock!.data!, 'base64');
      expect(pngBytes.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);

      // 7) Strictly assert ZERO non-JSON-RPC bytes on stdout
      expect(client.invalidStdoutLines).toEqual([]);

      // 8) Close stdin and assert clean exit code 0
      const exitInfo = await client.closeAndWaitForExit(10_000);
      expect(exitInfo.code).toBe(0);
      client = null;
    },
    90_000,
  );
});
