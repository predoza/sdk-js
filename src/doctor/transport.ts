export class HttpResponse {
  readonly headers: ReadonlyMap<string, string>;

  constructor(
    readonly status: number,
    headers: Record<string, string> | ReadonlyMap<string, string> = {},
    readonly body: string = '',
  ) {
    const entries = headers instanceof Map ? [...headers.entries()] : Object.entries(headers);
    this.headers = new Map(entries.map(([name, value]) => [name.toLowerCase(), value]));
  }

  header(name: string): string | null {
    return this.headers.get(name.toLowerCase()) ?? null;
  }
}

export class TransportError extends Error {
  override name = 'TransportError';
}

export interface HttpTransport {
  send(method: string, url: string, headers?: Record<string, string>, body?: string): Promise<HttpResponse>;
}

export interface FetchTransportOptions {
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

export class FetchTransport implements HttpTransport {
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof globalThis.fetch | undefined;

  constructor(options: FetchTransportOptions = {}) {
    this.fetchFn = options.fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  async send(method: string, url: string, headers: Record<string, string> = {}, body = ''): Promise<HttpResponse> {
    const fetchFn = this.fetchFn ?? globalThis.fetch;
    let response: Response;
    try {
      response = await fetchFn(url, {
        method,
        headers,
        body: body === '' ? undefined : body,
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new TransportError(`${url} could not be reached`);
    }
    let text: string;
    try {
      text = await response.text();
    } catch {
      throw new TransportError(`${url} answered nothing readable`);
    }
    const responseHeaders = new Map<string, string>();
    response.headers.forEach((value, name) => responseHeaders.set(name, value));
    return new HttpResponse(response.status, responseHeaders, text);
  }
}
