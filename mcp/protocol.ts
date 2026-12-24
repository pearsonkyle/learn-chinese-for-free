import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { systemPrompt } from '../src/ai/prompt';
import type { Workspace } from './workspace';

/** The MCP side: lists the shared tools and runs them against the workspace. */

/* eslint-disable @typescript-eslint/no-deprecated --
 * The low-level Server, on purpose: the tools already have JSON Schemas and
 * their own forgiving argument checks (shared with the in-app helper), which
 * McpServer would replace with stricter ones of its own. */
export function mcpServer(workspace: Workspace): Server {
  const instructions = systemPrompt({ ...workspace.ctx.settings(), locale: 'en', place: 'mcp' });
  const server = new Server(
    { name: 'free-live-translator', version: '0.31.0' },
    { capabilities: { tools: {} }, instructions },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: workspace.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.parameters as { type: 'object'; [key: string]: unknown },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) =>
    workspace.call(request.params.name, request.params.arguments ?? {}),
  );
  return server;
}
/* eslint-enable @typescript-eslint/no-deprecated */
