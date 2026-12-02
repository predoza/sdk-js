import { isPlainObject, parseJson } from './json.js';
import { Member, toMemberDirectory, type MemberDirectory, type MemberMapper } from './member.js';
import type { TicketSealer } from './ticket-sealer.js';

const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
const GAME = /^[A-Za-z0-9_-]{1,64}$/;
const BODY_DEPTH = 3;

export const DEFAULT_HANDOFF_PATH = '/predoza/handoff';

export type HeaderValue = string | readonly string[] | undefined | null;

export type HeadersLike =
  | Headers
  | Record<string, HeaderValue>
  | Iterable<readonly [string, string]>;

function normalizeHeaders(headers: HeadersLike): Map<string, string> {
  const normalized = new Map<string, string>();
  const entries: Iterable<readonly [string, HeaderValue]> =
    typeof (headers as Headers).forEach === 'function' && typeof (headers as Headers).get === 'function'
      ? (headers as Headers).entries()
      : Symbol.iterator in headers
        ? (headers as Iterable<readonly [string, string]>)
        : Object.entries(headers as Record<string, HeaderValue>);
  for (const [name, value] of entries) {
    const first = Array.isArray(value) ? value[0] : value;
    const key = name.toLowerCase();
    if (!normalized.has(key)) {
      normalized.set(key, typeof first === 'string' ? first : '');
    }
  }
  return normalized;
}

export function normalizeOrigin(origin: string): string {
  try {
    const url = new URL(origin);
    return url.origin === 'null' ? origin : url.origin;
  } catch {
    return origin;
  }
}

export class HandoffInput {
  readonly method: string;
  readonly headers: ReadonlyMap<string, string>;
  readonly rawBody: string;
  readonly pageOrigin: string;

  constructor(method: string, headers: HeadersLike, rawBody: string, pageOrigin: string) {
    this.method = method;
    this.headers = normalizeHeaders(headers);
    this.rawBody = rawBody;
    this.pageOrigin = normalizeOrigin(pageOrigin);
  }

  header(name: string): string | null {
    return this.headers.get(name.toLowerCase()) ?? null;
  }
}

export class EndpointResult {
  constructor(
    readonly status: number,
    readonly headers: Readonly<Record<string, string>>,
    readonly body: string = '',
  ) {}

  static empty(status: number, headers: Record<string, string> = {}): EndpointResult {
    return new EndpointResult(status, { 'Cache-Control': 'no-store', ...headers });
  }

  static json(status: number, data: Record<string, unknown>): EndpointResult {
    return new EndpointResult(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' }, JSON.stringify(data));
  }

  toResponse(): Response {
    return new Response(this.body === '' ? null : this.body, { status: this.status, headers: this.headers });
  }
}

export interface HandoffRequest {
  challenge: string;
  game: string;
}

export class HandoffEndpoint<User> {
  private readonly members: MemberDirectory<User>;

  constructor(
    private readonly sealer: Promise<TicketSealer>,
    members: MemberDirectory<User> | MemberMapper<User>,
  ) {
    this.members = toMemberDirectory(members);
  }

  async handle(input: HandoffInput, user: User | null | undefined): Promise<EndpointResult> {
    if (input.method.toUpperCase() !== 'POST') {
      return EndpointResult.empty(405, { Allow: 'POST' });
    }
    if (!isSameOriginCall(input)) {
      return EndpointResult.empty(403);
    }
    if (!isJson(input)) {
      return EndpointResult.empty(415);
    }
    const request = parseHandoffBody(input.rawBody);
    if (request === null) {
      return EndpointResult.empty(400);
    }
    const found = user === null || user === undefined ? null : await this.members.memberFor(user);
    if (found === null || found === undefined) {
      return EndpointResult.empty(204);
    }
    const ticket = await (await this.sealer).seal(Member.from(found), request.challenge, request.game);
    return EndpointResult.json(200, { ticket });
  }
}

function isSameOriginCall(input: HandoffInput): boolean {
  const fetchSite = input.header('Sec-Fetch-Site');
  return (
    input.header('X-Predoza-Handoff') === '1' &&
    input.header('Origin') === input.pageOrigin &&
    (fetchSite === null || fetchSite === 'same-origin')
  );
}

function isJson(input: HandoffInput): boolean {
  return (input.header('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase() === 'application/json';
}

export function parseHandoffBody(rawBody: string): HandoffRequest | null {
  const body = parseJson(rawBody, BODY_DEPTH);
  if (!isPlainObject(body)) {
    return null;
  }
  const { challenge, game } = body;
  if (typeof challenge !== 'string' || !CHALLENGE.test(challenge) || typeof game !== 'string' || !GAME.test(game)) {
    return null;
  }
  return { challenge, game };
}
