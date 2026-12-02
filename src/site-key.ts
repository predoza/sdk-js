import { decode, encode } from './base64url.js';
import { PUBLIC_KEY_BYTES, SEED_BYTES, sha256, signingKeyFromSeed, type SigningKey } from './crypto.js';

const PREFIX = 'pzsk';
const PREDOZA_KID = /^[a-z0-9]{1,16}$/;
const SECRET = Symbol('secret');

export class InvalidSiteKey extends Error {
  override name = 'InvalidSiteKey';
}

export interface SiteKeyParts {
  readonly predozaKid: string;
  readonly predozaPublicKey: Uint8Array;
  readonly seed: Uint8Array;
}

export function parseSiteKey(envValue: string | undefined | null): SiteKeyParts {
  if (envValue === undefined || envValue === null || envValue.trim() === '') {
    throw new InvalidSiteKey('PREDOZA_SITE_KEY is not set; copy it from your Auto sign-in page in the Predoza client panel');
  }
  const parts = envValue.trim().split('.');
  if (parts.length !== 4 || parts[0] !== PREFIX || !PREDOZA_KID.test(parts[1]!)) {
    throw new InvalidSiteKey('PREDOZA_SITE_KEY is not a Predoza site key; copy it again from your Auto sign-in page');
  }
  const predozaPublicKey = decode(parts[2]!);
  const seed = decode(parts[3]!);
  if (predozaPublicKey === null || predozaPublicKey.length !== PUBLIC_KEY_BYTES || seed === null || seed.length !== SEED_BYTES) {
    throw new InvalidSiteKey('PREDOZA_SITE_KEY is damaged; copy it again from your Auto sign-in page');
  }
  return { predozaKid: parts[1]!, predozaPublicKey, seed };
}

export class SiteKey {
  private readonly [SECRET]: SigningKey;

  private constructor(
    readonly id: string,
    readonly predozaKid: string,
    readonly predozaPublicKey: Uint8Array,
    signingKey: SigningKey,
  ) {
    this[SECRET] = signingKey;
  }

  static async from(envValue: string | undefined | null): Promise<SiteKey> {
    const parts = parseSiteKey(envValue);
    const signingKey = await signingKeyFromSeed(parts.seed);
    return new SiteKey(await SiteKey.idOf(signingKey.publicKey), parts.predozaKid, parts.predozaPublicKey, signingKey);
  }

  static async idOf(publicKey: Uint8Array): Promise<string> {
    return encode((await sha256(publicKey)).subarray(0, 12));
  }

  get publicKey(): Uint8Array {
    return this[SECRET].publicKey;
  }

  sign(message: Uint8Array): Promise<Uint8Array> {
    return this[SECRET].sign(message);
  }

  toJSON(): { id: string; predozaKid: string } {
    return { id: this.id, predozaKid: this.predozaKid };
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return `SiteKey { id: '${this.id}', predozaKid: '${this.predozaKid}', secretKey: [redacted] }`;
  }
}
