import { z } from 'zod';

const configSchema = z.object({
  API_TOKEN: z.string().min(16, 'API_TOKEN must be at least 16 characters'),
  HOST: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535),
  DATABASE_PATH: z.string().min(1),
});

const parsed = configSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  console.error(z.prettifyError(parsed.error));
  process.exit(1);
}

export const config = Object.freeze({
  apiToken: parsed.data.API_TOKEN,
  host: parsed.data.HOST,
  port: parsed.data.PORT,
  databasePath: parsed.data.DATABASE_PATH,
});
