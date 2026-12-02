import { EndpointResult, HandoffInput, type HeaderValue } from './handoff.js';
import type { HostSignIn } from './host-sign-in.js';

const MAX_BODY_BYTES = 16 * 1024;

type Awaitable<T> = T | Promise<T>;

export interface NodeRequest extends AsyncIterable<Uint8Array | string> {
  method?: string;
  url?: string;
  headers: Record<string, HeaderValue>;
  protocol?: string;
  body?: unknown;
  readableEnded?: boolean;
  complete?: boolean;
}

export interface NodeResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(body?: string): unknown;
}

export interface ExpressHandoffOptions<User, Req extends NodeRequest = NodeRequest> {
  hostSignIn: HostSignIn<User>;
  currentUser: (request: Req) => Awaitable<User | null | undefined>;
  pageOrigin?: string | ((request: Req) => string);
}

function originOf(request: NodeRequest): string {
  const protocol = request.protocol ?? 'http';
  const hostHeader = request.headers.host;
  return `${protocol}://${Array.isArray(hostHeader) ? hostHeader[0] : (hostHeader ?? '')}`;
}

async function rawBody(request: NodeRequest): Promise<string | null> {
  const { body } = request;
  if (typeof body === 'string') {
    return body;
  }
  if (body instanceof Uint8Array) {
    return new TextDecoder().decode(body);
  }
  if (request.readableEnded === true || (request as { _body?: unknown })._body === true) {
    return body === undefined ? '' : JSON.stringify(body);
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  const encoder = new TextEncoder();
  for await (const chunk of request) {
    const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
    length += bytes.length;
    if (length > MAX_BODY_BYTES) {
      return null;
    }
    chunks.push(bytes);
  }
  const all = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(all);
}

function send(response: NodeResponse, result: EndpointResult): void {
  response.statusCode = result.status;
  for (const [name, value] of Object.entries(result.headers)) {
    response.setHeader(name, value);
  }
  response.end(result.body);
}

export function handoffMiddleware<User, Req extends NodeRequest = NodeRequest>(
  options: ExpressHandoffOptions<User, Req>,
): (request: Req, response: NodeResponse, next?: (error?: unknown) => void) => Promise<void> {
  const endpoint = options.hostSignIn.handoff();
  return async (request, response, next) => {
    try {
      const method = request.method ?? 'GET';
      const isPost = method.toUpperCase() === 'POST';
      const pageOrigin = typeof options.pageOrigin === 'function' ? options.pageOrigin(request) : (options.pageOrigin ?? originOf(request));
      const body = isPost ? await rawBody(request) : '';
      if (body === null) {
        send(response, EndpointResult.empty(400));
        return;
      }
      const user = isPost ? await options.currentUser(request) : null;
      send(response, await endpoint.handle(new HandoffInput(method, request.headers, body, pageOrigin), user));
    } catch (error) {
      if (next !== undefined) {
        next(error);
        return;
      }
      console.error(error);
      send(response, EndpointResult.empty(500));
    }
  };
}
