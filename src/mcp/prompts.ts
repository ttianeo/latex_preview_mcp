import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

export function registerMcpPrompts(mcpServer: McpServer): void {
  mcpServer.registerPrompt(
    'latex-edit-and-preview',
    {
      title: 'Edit and Preview LaTeX Document',
      description:
        'Standard workflow for editing LaTeX files, compiling via latex_preview, fixing diagnostics, and selectively inspecting rendered pages.',
      argsSchema: {
        filePath: z
          .string()
          .optional()
          .describe('Optional path to the main or section .tex file being edited.'),
      },
    },
    async (args) => {
      const targetHint = args.filePath
        ? `Target LaTeX file: ${args.filePath}`
        : 'Identify the main .tex file in the project (or pass the edited section .tex file).';

      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                targetHint,
                '',
                'Follow this LaTeX editing and preview loop:',
                '1. Make the requested edits to the .tex / .bib / .cls / .sty source files.',
                '2. Call the `latex_preview` MCP tool (do not invoke pdflatex, xelatex, or latexmk via shell).',
                '3. If compilation fails, read the returned diagnostics, fix the root cause in the source files, and re-call `latex_preview` until `status` is `succeeded`.',
                '4. Share the loopback `previewUrl` with the user on first open (or open it in the IDE built-in preview panel if available).',
                '5. Only when verifying complex equations, tables, figures, or suspected layout overflow, call `latex_render_page_image` on the 1-2 relevant pages.',
              ].join('\n'),
            },
          },
        ],
      };
    },
  );

  mcpServer.registerPrompt(
    'latex-fix-build-errors',
    {
      title: 'Diagnose and Fix LaTeX Build Errors',
      description:
        'Inspect LaTeX diagnostics and raw build log, fix compilation errors, and verify a clean build via latex_preview.',
      argsSchema: {
        projectId: z.string().optional().describe('Optional registered projectId.'),
        filePath: z.string().optional().describe('Optional path to the .tex file.'),
      },
    },
    async (args) => {
      const refLine = args.projectId
        ? `Target projectId: ${args.projectId}`
        : args.filePath
          ? `Target filePath: ${args.filePath}`
          : 'Use the currently active LaTeX project.';

      return {
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                refLine,
                '',
                'Diagnose and resolve the LaTeX build errors:',
                '1. Call `latex_get_diagnostics` (with `includeRawLogLines: 80` if needed) or read `latex://projects/{projectId}/log`.',
                '2. If errors indicate missing binaries (latexmk/xelatex/pdflatex/lualatex/pdftoppm) or missing `.sty`/`.cls` packages, call `latex_check_environment` to get OS-specific repair instructions.',
                '3. If corrupted auxiliary files (.aux, .toc, .bbl) appear to be causing cascading errors, call `latex_clean` with `recompile: true`.',
                '4. Patch the root cause in the corresponding .tex or .bib files.',
                '5. Call `latex_preview` to recompile and confirm zero errors.',
              ].join('\n'),
            },
          },
        ],
      };
    },
  );
}
