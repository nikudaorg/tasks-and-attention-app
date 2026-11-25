import { timingSafeEqual } from 'node:crypto';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { trpcServer } from '@hono/trpc-server';
import { Hono, type MiddlewareHandler } from 'hono';
import { createAppRouter, createMcpHandler, createRestApi } from './api/index.ts';
import { config } from './config/index.ts';
import { timeZoneSchema } from './domain/index.ts';
import { createService } from './service/index.ts';
import { createStore } from './store/index.ts';

const service = createService(createStore(config.databasePath), () => new Date());

const expected = Buffer.from(`Bearer ${config.apiToken}`);
const requireToken: MiddlewareHandler = async (c, next) => {
  const given = Buffer.from(c.req.header('authorization') ?? '');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return c.json({ error: 'Missing or wrong API token. Send Authorization: Bearer <token>.' }, 401);
  }
  return next();
};

const noteTimeZone: MiddlewareHandler = async (c, next) => {
  const zone = timeZoneSchema.safeParse(c.req.header('x-time-zone'));
  if (zone.success) service.seenInTimeZone(zone.data);
  return next();
};

const mcp = createMcpHandler(service);

const app = new Hono()
  .use('/trpc/*', requireToken)
  .use('/api/*', requireToken)
  .use('/mcp', requireToken)
  .use('/trpc/*', noteTimeZone)
  .use('/trpc/*', trpcServer({ router: createAppRouter(service) }))
  .route('/api', createRestApi(service))
  .all('/mcp', (c) => mcp(c.req.raw))
  .use('/*', serveStatic({ root: './dist' }))
  .get('*', serveStatic({ path: './dist/index.html' }));

serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
  console.log(`todo-app listening on http://${config.host}:${info.port}`);
});
