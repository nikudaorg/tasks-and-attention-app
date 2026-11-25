import { Hono } from 'hono';
import { z } from 'zod';
import type { Service } from '../service/index.ts';
import { agentOperations, runAgentOperation, type AgentOperationName } from './agentOperations.ts';

const operationNameSchema = z.enum(Object.keys(agentOperations) as [AgentOperationName, ...AgentOperationName[]]);

/**
 * Plain JSON API for agents: `POST /api/<operation>` with the input as the JSON body.
 * `GET /api` describes every operation with its JSON Schema. Send `X-Agent-Name` to label changes in history.
 */
export const createRestApi = (service: Service) =>
  new Hono()
    .get('/', (c) =>
      c.json({
        usage: 'POST /api/<operation> with a JSON body. Header: Authorization: Bearer <token>. Optional: X-Agent-Name.',
        operations: Object.fromEntries(
          Object.entries(agentOperations).map(([name, op]) => [
            name,
            { description: op.description, readOnly: op.readOnly, input: z.toJSONSchema(op.input, { io: 'input' }) },
          ]),
        ),
      }),
    )
    .post('/:operation', async (c) => {
      const name = operationNameSchema.safeParse(c.req.param('operation'));
      if (!name.success) return c.json({ error: `Unknown operation. GET /api lists them.` }, 404);
      const body: unknown = await c.req.json().catch(() => ({ __invalidJson: true }));
      if (typeof body === 'object' && body !== null && '__invalidJson' in body) {
        return c.json({ error: 'Request body must be JSON.' }, 400);
      }
      const agentName = c.req.header('x-agent-name') ?? null;
      const outcome = runAgentOperation(service, { kind: 'agent', agentName }, name.data, body);
      return outcome.kind === 'ok'
        ? c.json({ result: outcome.value })
        : c.json({ error: outcome.message }, outcome.notFound ? 404 : 400);
    });
