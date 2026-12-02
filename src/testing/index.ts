import { decode, encode } from '../base64url.js';
import { boxPublicKey, equalBytes, randomBytes, sealOpen, sha256, SIGNATURE_BYTES, signingKeyFromSeed, verifyDetached } from '../crypto.js';
import { isPlainObject, parseJson } from '../json.js';
import { SiteKey } from '../site-key.js';

const FORMAT = /^v1\.([a-z0-9]{1,16})\.([A-Za-z0-9_-]{100,4096})$/;
const MAX_AGE_SECONDS = 90;
const MAX_EARLY_SECONDS = 30;
const CLAIMS_DEPTH = 4;
const BASE_PATTERNS: Record<string, RegExp> = {
  jti: /^[A-Za-z0-9_-]{22}$/,
  sk: /^[A-Za-z0-9_-]{16}$/,
  sdk: /^[a-z0-9-]{1,16}\/[0-9A-Za-z.+-]{1,32}$/,
};
const MEMBER_PATTERNS: Record<string, RegExp> = {
  sub: /^[A-Za-z0-9_-]{1,64}$/,
  challenge: /^[A-Za-z0-9_-]{43}$/,
  game: /^[A-Za-z0-9_-]{1,64}$/,
};

export type RefusalReason =
  | 'malformed'
  | 'unknown_predoza_key'
  | 'not_for_predoza'
  | 'unknown_site_key'
  | 'bad_signature'
  | 'wrong_game'
  | 'verifier_mismatch'
  | 'expired'
  | 'not_yet_valid';

export class TicketRefused extends Error {
  override name = 'TicketRefused';

  constructor(readonly reason: RefusalReason) {
    super(`Ticket refused: ${reason}`);
  }
}

export interface OpenedTicket {
  readonly claims: Record<string, unknown>;
  readonly siteKeyId: string;
  readonly issuedAt: number;
}

function matches(claims: Record<string, unknown>, patterns: Record<string, RegExp>): boolean {
  return Object.entries(patterns).every(([key, pattern]) => typeof claims[key] === 'string' && pattern.test(claims[key] as string));
}

function ensureFresh(issuedAt: number, now: number): void {
  if (issuedAt < now - MAX_AGE_SECONDS) {
    throw new TicketRefused('expired');
  }
  if (issuedAt > now + MAX_EARLY_SECONDS) {
    throw new TicketRefused('not_yet_valid');
  }
}

export class TicketOpener {
  private siteKeys: Promise<Map<string, Uint8Array>> | null = null;

  constructor(
    private readonly predozaSecretKeys: Readonly<Record<string, Uint8Array>>,
    private readonly sitePublicKeys: readonly Uint8Array[],
  ) {
    for (const publicKey of sitePublicKeys) {
      if (publicKey.length !== 32) {
        throw new TypeError('A site public key is 32 bytes');
      }
    }
  }

  async open(ticket: string, game: string, verifier: string, now: number): Promise<OpenedTicket> {
    const opened = await this.unseal(ticket);
    const { claims } = opened;
    if (claims.check === true || !matches(claims, MEMBER_PATTERNS)) {
      throw new TicketRefused('malformed');
    }
    if (claims.game !== game) {
      throw new TicketRefused('wrong_game');
    }
    const expected = encode(await sha256(new TextEncoder().encode(verifier)));
    if (!equalBytes(new TextEncoder().encode(claims.challenge as string), new TextEncoder().encode(expected))) {
      throw new TicketRefused('verifier_mismatch');
    }
    ensureFresh(opened.issuedAt, now);
    return opened;
  }

  async check(ticket: string, now: number): Promise<OpenedTicket> {
    const opened = await this.unseal(ticket);
    if (opened.claims.check !== true) {
      throw new TicketRefused('malformed');
    }
    ensureFresh(opened.issuedAt, now);
    return opened;
  }

  private async unseal(ticket: string): Promise<OpenedTicket> {
    const parts = FORMAT.exec(ticket);
    if (parts === null) {
      throw new TicketRefused('malformed');
    }
    const secretKey = Object.hasOwn(this.predozaSecretKeys, parts[1]!) ? this.predozaSecretKeys[parts[1]!] : undefined;
    if (secretKey === undefined) {
      throw new TicketRefused('unknown_predoza_key');
    }
    const sealed = decode(parts[2]!);
    const opened = sealed === null ? null : await sealOpen(sealed, secretKey);
    if (opened === null || opened.length <= SIGNATURE_BYTES) {
      throw new TicketRefused('not_for_predoza');
    }
    const signature = opened.subarray(0, SIGNATURE_BYTES);
    const json = opened.subarray(SIGNATURE_BYTES);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(json);
    } catch {
      throw new TicketRefused('malformed');
    }
    const claims = parseJson(text, CLAIMS_DEPTH);
    if (!isPlainObject(claims) || claims.v !== 1 || !Number.isInteger(claims.iat) || !matches(claims, BASE_PATTERNS)) {
      throw new TicketRefused('malformed');
    }
    const siteKeyId = claims.sk as string;
    const publicKey = (await this.siteKeyIds()).get(siteKeyId);
    if (publicKey === undefined) {
      throw new TicketRefused('unknown_site_key');
    }
    if (!(await verifyDetached(signature, json, publicKey))) {
      throw new TicketRefused('bad_signature');
    }
    return { claims, siteKeyId, issuedAt: claims.iat as number };
  }

  private siteKeyIds(): Promise<Map<string, Uint8Array>> {
    this.siteKeys ??= Promise.all(this.sitePublicKeys.map(async (key) => [await SiteKey.idOf(key), key] as const)).then(
      (entries) => new Map(entries),
    );
    return this.siteKeys;
  }
}

export class TestKeys {
  static readonly KID = 'test';

  private constructor(
    readonly envValue: string,
    private readonly predozaSecretKey: Uint8Array,
    readonly sitePublicKey: Uint8Array,
  ) {}

  static async create(): Promise<TestKeys> {
    const predozaSecretKey = randomBytes(32);
    const seed = randomBytes(32);
    const envValue = ['pzsk', TestKeys.KID, encode(await boxPublicKey(predozaSecretKey)), encode(seed)].join('.');
    return new TestKeys(envValue, predozaSecretKey, (await signingKeyFromSeed(seed)).publicKey);
  }

  opener(): TicketOpener {
    return new TicketOpener({ [TestKeys.KID]: this.predozaSecretKey }, [this.sitePublicKey]);
  }
}

export class FakeFrame {
  private constructor(
    readonly game: string,
    readonly verifier: string,
    readonly challenge: string,
  ) {}

  static async create(game = 'sf_testgame'): Promise<FakeFrame> {
    const verifier = encode(randomBytes(32));
    return new FakeFrame(game, verifier, encode(await sha256(new TextEncoder().encode(verifier))));
  }

  headers(pageOrigin: string): Record<string, string> {
    return { 'Content-Type': 'application/json', Origin: pageOrigin, 'Sec-Fetch-Site': 'same-origin', 'X-Predoza-Handoff': '1' };
  }

  body(): string {
    return JSON.stringify({ challenge: this.challenge, game: this.game });
  }

  request(url: string, init: { origin?: string; cookie?: string } = {}): Request {
    const headers = new Headers(this.headers(init.origin ?? new URL(url).origin));
    if (init.cookie !== undefined) {
      headers.set('Cookie', init.cookie);
    }
    return new Request(url, { method: 'POST', headers, body: this.body() });
  }
}
