import { unixSeconds } from '../clock.js';
import type { HostSignIn } from '../host-sign-in.js';
import type { CheckResult } from './report.js';
import { DoctorReport } from './report.js';
import { FetchTransport, type HttpResponse, type HttpTransport } from './transport.js';

const CLOCK_WARNING_SECONDS = 15;
const CLOCK_LIMIT_SECONDS = 30;

export interface DoctorRunOptions {
  pageOrigin?: string | null;
  handoffUrl?: string | null;
}

function check(name: string, status: CheckResult['status'], detail: string): CheckResult {
  return { name, status, detail };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class Doctor {
  private readonly transport: HttpTransport;

  constructor(
    private readonly hostSignIn: HostSignIn<any>,
    transport?: HttpTransport,
  ) {
    this.transport = transport ?? new FetchTransport();
  }

  async run(options: DoctorRunOptions = {}): Promise<DoctorReport> {
    const siteKey = await this.hostSignIn.siteKey();
    const results: CheckResult[] = [check('Site key', 'ok', `${siteKey.id} · Predoza key ${siteKey.predozaKid}`)];
    if (options.pageOrigin) {
      results.push(this.pageOrigin(options.pageOrigin));
    }
    results.push(...(await this.predoza()));
    if (options.handoffUrl) {
      results.push(...(await this.handoffRoute(options.handoffUrl)));
    }
    return new DoctorReport(results);
  }

  private pageOrigin(pageOrigin: string): CheckResult {
    let url: URL | null = null;
    try {
      url = new URL(pageOrigin);
    } catch {
      url = null;
    }
    if (url === null || url.protocol !== 'https:' || (url.pathname !== '' && url.pathname !== '/') || url.search !== '' || url.hash !== '') {
      return check('Page origin', 'failed', `${pageOrigin}: pages must be https; behind a proxy, set trusted proxies`);
    }
    return check('Page origin', 'ok', url.origin);
  }

  private async predoza(): Promise<CheckResult[]> {
    let response: HttpResponse;
    try {
      const ticket = await (await this.hostSignIn.sealer()).sealCheck();
      response = await this.transport.send(
        'POST',
        this.hostSignIn.checkUrl,
        { 'Content-Type': 'application/json', Accept: 'application/json' },
        JSON.stringify({ ticket }),
      );
    } catch (error) {
      return [check('Predoza check', 'failed', errorMessage(error))];
    }
    let answer: unknown;
    try {
      answer = JSON.parse(response.body);
    } catch {
      answer = null;
    }
    const data = answer !== null && typeof answer === 'object' && !Array.isArray(answer) ? (answer as Record<string, unknown>) : null;
    const results: CheckResult[] = [];
    if (data !== null && data.ok === true) {
      results.push(check('Predoza check', 'ok', `ticket opened · client ${typeof data.client === 'string' ? data.client : '?'}`));
    } else if (data !== null && typeof data.reason === 'string') {
      results.push(check('Predoza check', 'failed', `refused: ${data.reason}`));
    } else {
      results.push(check('Predoza check', 'failed', `unexpected answer ${response.status}`));
    }
    const date = response.header('Date');
    const predozaTime = date === null ? Number.NaN : Date.parse(date);
    if (!Number.isNaN(predozaTime)) {
      results.push(this.clock(Math.floor(predozaTime / 1000)));
    }
    return results;
  }

  private clock(predozaSeconds: number): CheckResult {
    const drift = unixSeconds(this.hostSignIn.clock) - predozaSeconds;
    const distance = Math.abs(drift);
    const detail = drift === 0 ? 'in step with Predoza' : `${distance} s ${drift < 0 ? 'behind' : 'ahead of'} Predoza`;
    if (distance >= CLOCK_LIMIT_SECONDS) {
      return check('Clock', 'failed', `${detail}; tickets are refused at ${CLOCK_LIMIT_SECONDS} s`);
    }
    if (distance >= CLOCK_WARNING_SECONDS) {
      return check('Clock', 'warning', `${detail}; fails at ${CLOCK_LIMIT_SECONDS} s`);
    }
    return check('Clock', 'ok', detail);
  }

  private async handoffRoute(handoffUrl: string): Promise<CheckResult[]> {
    let origin: string;
    try {
      origin = new URL(handoffUrl).origin;
    } catch {
      return [check('Handoff route', 'failed', `${handoffUrl} is not a URL`)];
    }
    const json = JSON.stringify({ challenge: 'A'.repeat(43), game: 'doctor' });
    let guest: HttpResponse;
    let unmarked: HttpResponse;
    let preflight: HttpResponse;
    try {
      guest = await this.transport.send(
        'POST',
        handoffUrl,
        { 'Content-Type': 'application/json', Origin: origin, 'X-Predoza-Handoff': '1', 'Sec-Fetch-Site': 'same-origin' },
        json,
      );
      unmarked = await this.transport.send('POST', handoffUrl, { 'Content-Type': 'application/json', Origin: origin }, json);
      preflight = await this.transport.send('OPTIONS', handoffUrl, {
        Origin: 'https://doctor.invalid',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type,x-predoza-handoff',
      });
    } catch (error) {
      return [check('Handoff route', 'failed', errorMessage(error))];
    }
    const route =
      guest.status === 204
        ? check('Handoff route', 'ok', `POST ${handoffUrl} → 204 for a guest`)
        : guest.status === 419
          ? check('Handoff route', 'failed', '419: the route checks a CSRF token; register it without')
          : guest.status === 403
            ? check('Handoff route', 'failed', 'a guest got 403, expected 204; does a CSRF check, login or firewall guard the route, or does --handoff-url differ from your page origin?')
            : check('Handoff route', 'failed', `a guest got ${guest.status}, expected 204; is the route behind a login or firewall?`);
    return [
      route,
      unmarked.status === 403
        ? check('Handoff guard', 'ok', 'a call without X-Predoza-Handoff → 403')
        : check('Handoff guard', 'failed', `a call without X-Predoza-Handoff got ${unmarked.status}, expected 403`),
      preflight.header('Access-Control-Allow-Origin') === null
        ? check('CORS', 'ok', 'no CORS headers for another site')
        : check('CORS', 'failed', 'another site gets Access-Control-Allow-Origin; exclude the handoff path from CORS'),
    ];
  }
}
