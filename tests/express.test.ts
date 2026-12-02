import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { handoffMiddleware, type NodeRequest, type NodeResponse } from '../src/express.js';
import { HostSignIn } from '../src/index.js';
import { FakeFrame, TestKeys } from '../src/testing/index.js';
import { staticMembers, type SiteUser } from './support.js';

interface FakeRequest extends NodeRequest {
  user?: SiteUser;
}

function request(method: string, headers: Record<string, string>, body: string, extra: Partial<FakeRequest> = {}): FakeRequest {
  const stream = Readable.from(body === '' ? [] : [Buffer.from(body)]) as unknown as FakeRequest;
  const lower = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
  return Object.assign(stream, { method, headers: { host: 'www.example.com', ...lower }, protocol: 'https' }, extra);
}

function response(): NodeResponse & { headers: Record<string, string>; body: string | undefined } {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    end(body?: string) {
      this.body = body;
    },
  };
}

describe('predoza/express', () => {
  it("answers a ticket for the request's user", async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const middleware = handoffMiddleware<SiteUser, FakeRequest>({
      hostSignIn: HostSignIn.create(keys.envValue, staticMembers),
      currentUser: (req) => req.user ?? null,
    });
    const res = response();

    await middleware(request('POST', frame.headers('https://www.example.com'), frame.body(), { user: { id: '48213' } }), res);

    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    const { ticket } = JSON.parse(res.body!) as { ticket: string };
    expect((await keys.opener().open(ticket, frame.game, frame.verifier, Math.floor(Date.now() / 1000))).claims.sub).toBe('48213');
  });

  it('answers 204 for a guest and 403 for another origin', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const middleware = handoffMiddleware<SiteUser, FakeRequest>({
      hostSignIn: HostSignIn.create(keys.envValue, staticMembers),
      currentUser: (req) => req.user ?? null,
    });
    const guest = response();
    const evil = response();

    await middleware(request('POST', frame.headers('https://www.example.com'), frame.body()), guest);
    await middleware(request('POST', frame.headers('https://evil.example.net'), frame.body(), { user: { id: '1' } }), evil);

    expect(guest.statusCode).toBe(204);
    expect(evil.statusCode).toBe(403);
    expect(evil.headers['Cache-Control']).toBe('no-store');
  });

  it('works after express.json() has read the body', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const middleware = handoffMiddleware<SiteUser, FakeRequest>({
      hostSignIn: HostSignIn.create(keys.envValue, staticMembers),
      currentUser: (req) => req.user ?? null,
    });
    const res = response();
    const parsed = request('POST', frame.headers('https://www.example.com'), '', {
      user: { id: '48213' },
      body: JSON.parse(frame.body()) as unknown,
      _body: true,
    } as Partial<FakeRequest>);

    await middleware(parsed, res);

    expect(res.statusCode).toBe(200);
  });

  it('takes the page origin from the request unless one is configured', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const options = { hostSignIn: HostSignIn.create(keys.envValue, staticMembers), currentUser: () => ({ id: '1' }) };
    const behindProxy = () => {
      const req = request('POST', frame.headers('https://www.example.com'), frame.body(), { protocol: 'http' });
      req.headers.host = 'app:3000';
      return req;
    };
    const fromRequest = response();
    const configured = response();

    await handoffMiddleware<SiteUser, FakeRequest>(options)(behindProxy(), fromRequest);
    await handoffMiddleware<SiteUser, FakeRequest>({ ...options, pageOrigin: 'https://www.example.com' })(behindProxy(), configured);

    expect(fromRequest.statusCode).toBe(403);
    expect(configured.statusCode).toBe(200);
  });

  it('passes errors to next', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const middleware = handoffMiddleware<SiteUser, FakeRequest>({
      hostSignIn: HostSignIn.create(keys.envValue, () => ({ id: 'not an id' })),
      currentUser: () => ({ id: '1' }),
    });
    const next = vi.fn();

    await middleware(request('POST', frame.headers('https://www.example.com'), frame.body()), response(), next);

    expect(next).toHaveBeenCalledWith(expect.any(TypeError));
  });
});
