import { QueryClient } from '@tanstack/react-query';
import { createTRPCClient, httpBatchLink, TRPCClientError } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import type { AppRouter } from '../api/index.ts';
import { createSession } from './session.ts';
import { localZone } from './zone.ts';

/** The server rejects the token before tRPC sees the request, so only the raw response tells. */
export const isUnauthorized = (error: unknown): boolean => {
  const response = error instanceof TRPCClientError ? error.meta?.['response'] : undefined;
  return response instanceof Response && response.status === 401;
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (count, error) => !isUnauthorized(error) && count < 2, refetchInterval: 60_000 },
  },
});

const trpcUrl = `${import.meta.env.BASE_URL}trpc`;

export const session = createSession({
  storage: localStorage,
  request: (input, init) => fetch(input, init),
  checkUrl: `${trpcUrl}/state`,
  onSignedOut: () => queryClient.clear(),
});
window.addEventListener('storage', session.storageChanged);

const client = createTRPCClient<AppRouter>({
  links: [httpBatchLink({ url: trpcUrl, headers: { 'x-time-zone': localZone }, fetch: (input, init) => session.fetch(input, init as RequestInit) })],
});

export const trpc = createTRPCOptionsProxy<AppRouter>({ client, queryClient });

/** Refreshes everything a mutation can affect: tasks, lists and history. */
export const invalidateAll = (): Promise<void> => queryClient.invalidateQueries();
