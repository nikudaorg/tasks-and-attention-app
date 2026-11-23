import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSession } from './session.ts';

const KEY = 'todo-app.token';

/** A server that accepts `serverToken` (changeable), plus a fake localStorage. */
const setup = (stored: string | null, serverToken: string | 'down' | 'broken') => {
  const saved = new Map<string, string>(stored === null ? [] : [[KEY, stored]]);
  const server = { token: serverToken, hold: Promise.resolve() };
  const log = { signedOut: 0 };
  const session = createSession({
    storage: {
      getItem: (k) => saved.get(k) ?? null,
      setItem: (k, v) => void saved.set(k, v),
      removeItem: (k) => void saved.delete(k),
    },
    request: async (_, init) => {
      const { token } = server;
      await server.hold;
      if (token === 'down') throw new TypeError('Failed to fetch');
      if (token === 'broken') return new Response('', { status: 502 });
      const ok = new Headers(init?.headers).get('authorization') === `Bearer ${token}`;
      return new Response('', { status: ok ? 200 : 401 });
    },
    checkUrl: '/trpc/state',
    onSignedOut: () => void (log.signedOut += 1),
  });
  return { session, saved, server, log };
};

const signedOut = (reason: 'noToken' | 'tokenRejected') => ({ kind: 'signedOut', reason }) as const;

test('a wrong token is reported and never saved', async () => {
  const { session, saved } = setup(null, 'right');
  assert.deepEqual(await session.signIn('wrong'), { kind: 'wrongToken' });
  assert.deepEqual(await session.signIn('неверный'), { kind: 'wrongToken' });
  assert.deepEqual(session.current(), signedOut('noToken'));
  assert.equal(saved.size, 0);
});

test('a server that does not answer is not reported as a wrong token', async () => {
  assert.deepEqual(await setup(null, 'down').session.signIn('right'), { kind: 'noAnswer', status: null });
  assert.deepEqual(await setup(null, 'broken').session.signIn('right'), { kind: 'noAnswer', status: 502 });
});

test('the right token is saved', async () => {
  const { session, saved } = setup(null, 'right');
  assert.deepEqual(await session.signIn('right'), { kind: 'ok' });
  assert.deepEqual(session.current(), { kind: 'signedIn', token: 'right' });
  assert.equal(saved.get(KEY), 'right');
});

test('a saved token the server no longer accepts signs out and is dropped', async () => {
  const { session, saved, server, log } = setup('old', 'old');
  await session.fetch('/trpc/state');
  assert.equal(session.current().kind, 'signedIn');
  server.token = 'new';
  await session.fetch('/trpc/state');
  assert.deepEqual(session.current(), signedOut('tokenRejected'));
  assert.equal(saved.size, 0);
  assert.equal(log.signedOut, 1);
});

test('a saved token that cannot be sent is dropped at startup', () => {
  const { session, saved } = setup('неверный', 'right');
  assert.deepEqual(session.current(), signedOut('tokenRejected'));
  assert.equal(saved.size, 0);
});

test('a server outage keeps you signed in', async () => {
  const { session } = setup('right', 'broken');
  await session.fetch('/trpc/state');
  assert.equal(session.current().kind, 'signedIn');
});

test('a late rejection of an old token does not end a newer session', async () => {
  const { session, server } = setup('old', 'new');
  let release = () => {};
  server.hold = new Promise((r) => (release = r));
  const late = session.fetch('/trpc/state');
  server.hold = Promise.resolve();
  session.signOut();
  await session.signIn('new');
  release();
  await late;
  assert.deepEqual(session.current(), { kind: 'signedIn', token: 'new' });
});

test('signing out in another tab signs out here', () => {
  const { session, saved } = setup('right', 'right');
  saved.delete(KEY);
  session.storageChanged();
  assert.deepEqual(session.current(), signedOut('noToken'));
});
