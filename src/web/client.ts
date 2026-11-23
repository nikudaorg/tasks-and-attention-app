import { QueryClient } from '@tanstack/react-query';
import { createTRPCClient, httpBatchLink, TRPCClientError } from '@trpc/client';
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query';
import type { AppRouter } from '../api/index.ts';

const TOKEN_KEY = 'todo-app.token';

export const tokenStore = {
  read: (): string | null => localStorage.getItem(TOKEN_KEY),
  write: (token: string): void => localStorage.setItem(TOKEN_KEY, token),
  clear: (): void => localStorage.removeItem(TOKEN_KEY),
};

export const isUnauthorized = (error: unknown): boolean =>
  error instanceof TRPCClientError && error.data?.httpStatus === 401;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: (count, error) => !isUnauthorized(error) && count < 2, refetchInterval: 60_000 },
  },
});

const client = createTRPCClient<AppRouter>({
  links: [httpBatchLink({ url: `${import.meta.env.BASE_URL}trpc`, headers: () => ({ authorization: `Bearer ${tokenStore.read() ?? ''}` }) })],
});

export const trpc = createTRPCOptionsProxy<AppRouter>({ client, queryClient });

/** Refreshes everything a mutation can affect: tasks, lists and history. */
export const invalidateAll = (): Promise<void> => queryClient.invalidateQueries();
