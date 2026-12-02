import { afterEach, describe, expect, it, vi } from 'vitest';
import { Doctor, FetchTransport, HostSignIn, HttpResponse, type HttpTransport } from '../src/index.js';
import { TestKeys } from '../src/testing/index.js';
import { frozenClock, NOW } from './support.js';

interface Sent {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}

class FakeTransport implements HttpTransport {
  readonly sent: Sent[] = [];

  constructor(private readonly answer: (request: Sent) => Promise<HttpResponse> | HttpResponse) {}

  async send(method: string, url: string, headers: Record<string, string> = {}, body = ''): Promise<HttpResponse> {
    const request = { method, url, headers, body };
    this.sent.push(request);
    return this.answer(request);
  }
}

function predoza(keys: TestKeys, drift: number): FakeTransport {
  return new FakeTransport(async ({ body }) => {
    const opened = await keys.opener().check((JSON.parse(body) as { ticket: string }).ticket, NOW);
    return new HttpResponse(
      200,
      { Date: new Date((NOW - drift) * 1000).toUTCString() },
      JSON.stringify({ ok: true, client: 'protipster', site_key: opened.siteKeyId }),
    );
  });
}

async function doctorFor(transport: HttpTransport, keys?: TestKeys): Promise<Doctor> {
  const envValue = (keys ?? (await TestKeys.create())).envValue;
  return new Doctor(HostSignIn.create(envValue, () => null, { clock: frozenClock(NOW) }), transport);
}

describe('Doctor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('passes a working setup', async () => {
    const keys = await TestKeys.create();
    const transport = predoza(keys, 3);

    const report = await (await doctorFor(transport, keys)).run({ pageOrigin: 'https://www.example.com' });

    expect(report.passed()).toBe(true);
    expect(report.results.map((result) => result.name)).toStrictEqual(['Site key', 'Page origin', 'Predoza check', 'Clock']);
    expect(report.lines()[2]).toContain('client protipster');
    expect(report.lines()[3]).toContain('3 s ahead of Predoza');
    expect(transport.sent[0]).toMatchObject({ method: 'POST', url: 'https://play.predoza.com/v1/host-sign-in/check' });
    expect(transport.sent[0]!.headers['Content-Type']).toBe('application/json');
    expect(report.summary()).toBe('4 checks · 4 passed · 0 failed · 0 warnings');
  });

  it('fails an http origin and a clock out of step', async () => {
    const keys = await TestKeys.create();

    const report = await (await doctorFor(predoza(keys, -45), keys)).run({ pageOrigin: 'http://www.example.com' });

    expect(report.passed()).toBe(false);
    expect(report.results[1]!.status).toBe('failed');
    expect(report.results[3]!.status).toBe('failed');
    expect(report.results[3]!.detail).toContain('45 s behind Predoza');
  });

  it('fails an origin with a path', async () => {
    const keys = await TestKeys.create();

    const report = await (await doctorFor(predoza(keys, 0), keys)).run({ pageOrigin: 'https://www.example.com/shop' });

    expect(report.results[1]!.status).toBe('failed');
  });

  it('warns when the clock drifts towards the limit', async () => {
    const keys = await TestKeys.create();

    const report = await (await doctorFor(predoza(keys, 20), keys)).run();

    expect(report.results[2]).toMatchObject({ name: 'Clock', status: 'warning' });
    expect(report.passed()).toBe(true);
    expect(report.summary()).toBe('3 checks · 2 passed · 0 failed · 1 warnings');
  });

  it("shows Predoza's reason", async () => {
    const transport = new FakeTransport(() => new HttpResponse(422, {}, '{"ok":false,"reason":"unknown_site_key"}'));

    const report = await (await doctorFor(transport)).run();

    expect(report.results[1]!.detail).toBe('refused: unknown_site_key');
    expect(report.passed()).toBe(false);
  });

  it('reports an answer that is not Predoza', async () => {
    const report = await (await doctorFor(new FakeTransport(() => new HttpResponse(502, {}, '<html>')))).run();

    expect(report.results[1]!.detail).toBe('unexpected answer 502');
  });

  it('calls the handoff route as a browser would', async () => {
    const keys = await TestKeys.create();
    const check = predoza(keys, 0);
    const transport = new FakeTransport((request) => {
      if (request.url.startsWith('https://play.predoza.com')) {
        return check.send(request.method, request.url, request.headers, request.body);
      }
      if (request.method === 'OPTIONS') {
        return new HttpResponse(204, { 'Access-Control-Allow-Origin': '*' });
      }
      return new HttpResponse(request.headers['X-Predoza-Handoff'] === '1' ? 419 : 403);
    });

    const report = await (await doctorFor(transport, keys)).run({ handoffUrl: 'https://www.example.com/predoza/handoff' });
    const byName = Object.fromEntries(report.results.map((result) => [result.name, result]));

    expect(byName['Handoff route']!.detail).toContain('CSRF');
    expect(byName['Handoff guard']!.status).toBe('ok');
    expect(byName.CORS!.status).toBe('failed');
    const guest = transport.sent.find((request) => request.url.endsWith('/predoza/handoff') && request.headers['X-Predoza-Handoff'] === '1')!;
    expect(guest.headers).toMatchObject({ Origin: 'https://www.example.com', 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' });
    expect(JSON.parse(guest.body)).toStrictEqual({ challenge: 'A'.repeat(43), game: 'doctor' });
  });

  it('passes a handoff route built with the SDK', async () => {
    const keys = await TestKeys.create();
    const check = predoza(keys, 0);
    const site = HostSignIn.create(keys.envValue, () => null).handoff();
    const { HandoffInput } = await import('../src/index.js');
    const transport = new FakeTransport(async (request) => {
      if (request.url.startsWith('https://play.predoza.com')) {
        return check.send(request.method, request.url, request.headers, request.body);
      }
      const result = await site.handle(new HandoffInput(request.method, request.headers, request.body, 'https://www.example.com'), null);
      return new HttpResponse(result.status, result.headers, result.body);
    });

    const report = await (await doctorFor(transport, keys)).run({
      pageOrigin: 'https://www.example.com',
      handoffUrl: 'https://www.example.com/predoza/handoff',
    });

    expect(report.lines().join('\n')).toContain('POST https://www.example.com/predoza/handoff → 204 for a guest');
    expect(report.passed()).toBe(true);
    expect(report.results).toHaveLength(7);
  });

  it('reports an unreachable Predoza through fetch, without real network', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', fetchMock);

    const report = await (await doctorFor(new FetchTransport())).run();

    expect(report.results[1]).toMatchObject({ name: 'Predoza check', status: 'failed', detail: 'https://play.predoza.com/v1/host-sign-in/check could not be reached' });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('sends requests through fetch without following redirects', async () => {
    const keys = await TestKeys.create();
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      const { ticket } = JSON.parse(init.body as string) as { ticket: string };
      await keys.opener().check(ticket, NOW);
      return new Response('{"ok":true,"client":"protipster"}', {
        status: 200,
        headers: { Date: new Date(NOW * 1000).toUTCString(), 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const report = await (await doctorFor(new FetchTransport(), keys)).run();

    expect(report.passed()).toBe(true);
    expect(report.results[2]!.detail).toBe('in step with Predoza');
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'POST', redirect: 'manual' });
  });
});
