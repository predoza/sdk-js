import { EndpointResult, HandoffInput } from './handoff.js';
import type { HostSignIn } from './host-sign-in.js';

const MAX_BODY_BYTES = 16 * 1024;

type Awaitable<T> = T | Promise<T>;

export interface FetchHandoffOptions<User, Context extends unknown[] = []> {
  hostSignIn: HostSignIn<User>;
  currentUser: (request: Request, ...context: Context) => Awaitable<User | null | undefined>;
  pageOrigin?: string | ((request: Request, ...context: Context) => string);
}

export async function readBody(request: Request): Promise<string | null> {
  if (request.body === null) {
    return '';
  }
  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > MAX_BODY_BYTES) {
    return null;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    length += value.length;
    if (length > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(bytes);
}

export function handoffHandler<User, Context extends unknown[] = []>(
  options: FetchHandoffOptions<User, Context>,
): (request: Request, ...context: Context) => Promise<Response> {
  const endpoint = options.hostSignIn.handoff();
  return async (request, ...context) => {
    const pageOrigin =
      typeof options.pageOrigin === 'function'
        ? options.pageOrigin(request, ...context)
        : (options.pageOrigin ?? new URL(request.url).origin);
    const isPost = request.method.toUpperCase() === 'POST';
    const body = isPost ? await readBody(request) : '';
    if (body === null) {
      return EndpointResult.empty(400).toResponse();
    }
    const input = new HandoffInput(request.method, request.headers, body, pageOrigin);
    const user = isPost ? await options.currentUser(request, ...context) : null;
    return (await endpoint.handle(input, user)).toResponse();
  };
}

export { EndpointResult, HandoffInput };
