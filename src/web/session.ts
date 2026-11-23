const TOKEN_KEY = 'todo-app.token';

export type Session =
  | { readonly kind: 'signedIn'; readonly token: string }
  | { readonly kind: 'signedOut'; readonly reason: 'noToken' | 'tokenRejected' };

/** Anything else cannot be sent in an HTTP header, so it can't be the server's token. */
const isSendable = (token: string): boolean => /^[\x21-\x7e]+$/.test(token);

const fromStored = (token: string | null): Session =>
  token === null
    ? { kind: 'signedOut', reason: 'noToken' }
    : isSendable(token)
      ? { kind: 'signedIn', token }
      : { kind: 'signedOut', reason: 'tokenRejected' };

/**
 * Who is signed in. A token is saved only after the server accepted it, and dropped as soon
 * as the server rejects it, so the app never runs on a token known to be wrong.
 */
export const createSession = ({
  storage,
  request,
  checkUrl,
  onSignedOut,
}: {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  request: typeof fetch;
  checkUrl: string;
  onSignedOut: () => void;
}) => {
  let current = fromStored(storage.getItem(TOKEN_KEY));
  const listeners = new Set<() => void>();

  const become = (next: Session) => {
    if (next.kind === 'signedOut') storage.removeItem(TOKEN_KEY);
    else storage.setItem(TOKEN_KEY, next.token);
    current = next;
    listeners.forEach((l) => l());
    if (next.kind === 'signedOut') onSignedOut();
  };
  if (current.kind === 'signedOut') storage.removeItem(TOKEN_KEY);

  const send = (token: string, input: RequestInfo | URL | string, init: RequestInit): Promise<Response> => {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${token}`);
    return request(input, { ...init, headers });
  };

  return {
    current: (): Session => current,

    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Checks the token with the server and signs in only if it is accepted. */
    signIn: async (token: string) => {
      if (!isSendable(token)) return { kind: 'wrongToken' } as const;
      const status = await send(token, checkUrl, { signal: AbortSignal.timeout(10_000) }).then(
        (r) => r.status,
        () => null,
      );
      if (status === 401) return { kind: 'wrongToken' } as const;
      if (status !== 200) return { kind: 'noAnswer', status } as const;
      become({ kind: 'signedIn', token });
      return { kind: 'ok' } as const;
    },

    signOut: () => become({ kind: 'signedOut', reason: 'noToken' }),

    /** Every API request goes through here. A 401 signs out, unless the token changed in the meantime. */
    fetch: async (input: RequestInfo | URL | string, init: RequestInit = {}): Promise<Response> => {
      if (current.kind === 'signedOut') throw new Error('Not signed in.');
      const { token } = current;
      const response = await send(token, input, init);
      if (response.status === 401 && current.kind === 'signedIn' && current.token === token) {
        become({ kind: 'signedOut', reason: 'tokenRejected' });
      }
      return response;
    },

    /** Another tab signed in or out. */
    storageChanged: () => {
      const next = fromStored(storage.getItem(TOKEN_KEY));
      if (next.kind === current.kind && (next.kind === 'signedOut' || (current.kind === 'signedIn' && next.token === current.token))) return;
      become(next);
    },
  };
};
