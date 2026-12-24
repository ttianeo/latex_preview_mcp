import { type McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PreviewHttpServer } from '../server/http-server.js';
import type { BuildManagerInterface } from '../types.js';

export interface McpResourceDeps {
  mcpServer: McpServer;
  buildManager: BuildManagerInterface;
  httpServer: PreviewHttpServer;
}

export function registerMcpResources(deps: McpResourceDeps): void {
  const { mcpServer, buildManager, httpServer } = deps;

  mcpServer.registerResource(
    'latex-projects',
    'latex://projects',
    {
      title: 'Active LaTeX Preview Projects',
      description:
        'JSON manifest of registered LaTeX projects, build statuses, loopback preview URLs, and connected viewer counts.',
      mimeType: 'application/json',
    },
    async (uri) => {
      const projects = buildManager.listProjects().map((p) => ({
        ...p,
        previewUrl: httpServer.getPreviewUrl(p.projectId),
        pdfUrl:
          p.lastGoodBuildId !== null
            ? httpServer.getPdfUrl(p.projectId, p.lastGoodBuildId)
            : null,
        activeViewerCount: httpServer.getActiveViewerCount(p.projectId),
      }));

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify({ projects }, null, 2),
          },
        ],
      };
    },
  );

  const logTemplate = new ResourceTemplate('latex://projects/{projectId}/log', {
    list: async () => {
      const projects = buildManager.listProjects();
      return {
        resources: projects.map((p) => ({
          uri: `latex://projects/${p.projectId}/log`,
          name: `${p.name} Build Log`,
          description: `Latest UTF-8 LaTeX compilation log for ${p.rootTexPath}`,
          mimeType: 'text/plain',
        })),
      };
    },
  });

  mcpServer.registerResource(
    'latex-project-log',
    logTemplate,
    {
      title: 'LaTeX Project Build Log',
      description: 'Latest UTF-8 compilation log for a registered LaTeX project.',
      mimeType: 'text/plain',
    },
    async (uri, variables) => {
      const rawId = variables['projectId'];
      const projectId = Array.isArray(rawId) ? rawId[0] : rawId;
      if (!projectId) {
        throw new Error('Missing projectId in resource URI');
      }

      const state = buildManager.getProjectState(projectId);
      if (!state) {
        throw new Error(`Unknown LaTeX project: ${projectId}`);
      }

      const logContent = await buildManager.readFullLog(projectId);
      const text =
        logContent ?? `No build log available yet for ${state.name} (${projectId}). Run latex_preview first.`;

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'text/plain',
            text,
          },
        ],
      };
    },
  );
}
