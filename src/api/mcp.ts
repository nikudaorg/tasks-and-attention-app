import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { z } from 'zod';
import type { Service } from '../service/index.ts';
import { agentOperations, runAgentOperation, type AgentOperationName } from './agentOperations.ts';

const buildServer = (service: Service, agentName: string | null): McpServer => {
  const server = new McpServer(
    { name: 'todo-app', version: '1.0.0' },
    {
      instructions:
        'A personal GTD-style task list. Tasks are open, later (to be done, not now), waiting (on something outside, with reminders), ' +
        'maybe (undecided), done or archived. ' +
        'An open task with unfinished blockers is blocked; one whose time slot starts more than 24 hours ahead is ' +
        '"scheduled"; otherwise it is "next". Functional lists group tasks by context. ' +
        'Tasks can be scheduled into a time slot (`schedule: {start, minutes}`) or a whole day (`schedule: {start: "2026-11-28"}`). ' +
        'Any future time is a day or an exact time; send exact times with the user\'s UTC offset. ' +
        'Every change you make is recorded and can be undone by the owner.',
    },
  );
  for (const name of Object.keys(agentOperations) as AgentOperationName[]) {
    const op = agentOperations[name];
    server.registerTool(
      name,
      { description: op.description, inputSchema: op.input.shape as z.ZodRawShape, annotations: { readOnlyHint: op.readOnly } },
      (input: unknown) => {
        const outcome = runAgentOperation(service, { kind: 'agent', agentName }, name, input);
        return outcome.kind === 'ok'
          ? { content: [{ type: 'text' as const, text: JSON.stringify(outcome.value, null, 2) }] }
          : { content: [{ type: 'text' as const, text: outcome.message }], isError: true };
      },
    );
  }
  return server;
};

/** Stateless MCP (no session id generator) over streamable HTTP: a fresh server per request, nothing to clean up between calls. */
export const createMcpHandler = (service: Service) => async (request: Request): Promise<Response> => {
  const server = buildServer(service, request.headers.get('x-agent-name'));
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
};
