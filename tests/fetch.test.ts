import { describe, expect, it, vi } from 'vitest';
import { handoffHandler } from '../src/fetch.js';
import { HostSignIn } from '../src/index.js';
import { handoffRoute } from '../src/next.js';
import { FakeFrame, TestKeys } from '../src/testing/index.js';
import { staticMembers, type SiteUser } from './support.js';

const URL = 'https://www.example.com/predoza/handoff';

function now(): number {
  return Math.floor(Date.now() / 1000);
}

describe('predoza/fetch', () => {
  it("answers a ticket for the request's member", async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const currentUser = vi.fn((request: Request): SiteUser | null => (request.headers.get('Cookie') === 'session=member' ? { id: '48213' } : null));
    const handler = handoffHandler({ hostSignIn: HostSignIn.create(keys.envValue, staticMembers), currentUser });

    const response = await handler(frame.request(URL, { cookie: 'session=member' }));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Content-Type')).toBe('application/json');
    const { ticket } = (await response.json()) as { ticket: string };
    expect((await keys.opener().open(ticket, frame.game, frame.verifier, now())).claims.sub).toBe('48213');
    expect((await handler(frame.request(URL))).status).toBe(204);
  });

  it('refuses another site and other methods without asking who is logged in', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const currentUser = vi.fn(() => ({ id: '48213' }));
    const handler = handoffHandler({ hostSignIn: HostSignIn.create(keys.envValue, staticMembers), currentUser });

    const cross = await handler(frame.request(URL, { origin: 'https://evil.example.net' }));
    const get = await handler(new Request(URL));

    expect(cross.status).toBe(403);
    expect(cross.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(get.status).toBe(405);
    expect(get.headers.get('Allow')).toBe('POST');
    expect(get.headers.get('Cache-Control')).toBe('no-store');
    expect(currentUser).toHaveBeenCalledTimes(1);
  });

  it('uses the configured page origin and passes the context through', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const handler = handoffHandler<SiteUser, [{ user: SiteUser | null }]>({
      hostSignIn: HostSignIn.create(keys.envValue, staticMembers),
      currentUser: (_request, context) => context.user,
      pageOrigin: 'https://www.example.com/',
    });

    const response = await handler(frame.request('http://internal:8080/predoza/handoff', { origin: 'https://www.example.com' }), { user: { id: '7' } });

    expect(response.status).toBe(200);
  });

  it('refuses an oversized body', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const handler = handoffHandler({ hostSignIn: HostSignIn.create(keys.envValue, staticMembers), currentUser: () => ({ id: '1' }) });

    const response = await handler(
      new Request(URL, { method: 'POST', headers: frame.headers('https://www.example.com'), body: JSON.stringify({ challenge: frame.challenge, game: frame.game, pad: 'x'.repeat(20_000) }) }),
    );

    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('gives a member who should play as a guest a 204', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const handler = handoffHandler({ hostSignIn: HostSignIn.create(keys.envValue, staticMembers), currentUser: () => ({ id: '1', banned: true }) });

    expect((await handler(frame.request(URL))).status).toBe(204);
  });
});

describe('predoza/next', () => {
  it('answers every method of the route itself', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const route = handoffRoute({ hostSignIn: HostSignIn.create(keys.envValue, staticMembers), currentUser: async () => ({ id: '48213' }) });

    const response = await route.POST(frame.request(URL));
    const { ticket } = (await response.json()) as { ticket: string };

    expect((await keys.opener().open(ticket, frame.game, frame.verifier, now())).claims.sub).toBe('48213');
    for (const method of ['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] as const) {
      const answer = await route[method](new Request(URL, { method }));
      expect(answer.status).toBe(405);
      expect(answer.headers.get('Cache-Control')).toBe('no-store');
    }
  });
});
