import { hsalsa, xsalsa20poly1305 } from '@noble/ciphers/salsa';
import { u32 } from '@noble/ciphers/utils';
import { blake2b } from '@noble/hashes/blake2b';
import { decode } from './base64url.js';

const ED25519_PKCS8_PREFIX = Uint8Array.of(0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20);
const X25519_PKCS8_PREFIX = Uint8Array.of(0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20);
const SIGMA = u32(new TextEncoder().encode('expand 32-byte k'));

export const PUBLIC_KEY_BYTES = 32;
export const SEED_BYTES = 32;
export const SIGNATURE_BYTES = 64;
const SEAL_OVERHEAD = 32 + 16;

function subtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (subtle === undefined) {
    throw new Error('Predoza needs the Web Crypto API (globalThis.crypto.subtle): Node.js 20 or later, or a runtime with Web Crypto');
  }
  return subtle;
}

function buffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function randomBytes(length: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await subtle().digest('SHA-256', buffer(bytes)));
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let difference = 0;
  for (let i = 0; i < a.length; i++) {
    difference |= a[i]! ^ b[i]!;
  }
  return difference === 0;
}

async function publicHalf(privateKey: CryptoKey): Promise<Uint8Array> {
  const jwk = await subtle().exportKey('jwk', privateKey);
  const publicKey = typeof jwk.x === 'string' ? decode(jwk.x) : null;
  if (publicKey === null || publicKey.length !== PUBLIC_KEY_BYTES) {
    throw new Error('Web Crypto returned no public key');
  }
  return publicKey;
}

export interface SigningKey {
  readonly publicKey: Uint8Array;
  sign(message: Uint8Array): Promise<Uint8Array>;
}

export async function signingKeyFromSeed(seed: Uint8Array): Promise<SigningKey> {
  const pkcs8 = buffer(concat(ED25519_PKCS8_PREFIX, seed));
  const exportable = await subtle().importKey('pkcs8', pkcs8, { name: 'Ed25519' }, true, ['sign']);
  const publicKey = await publicHalf(exportable);
  const privateKey = await subtle().importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
  return {
    publicKey,
    sign: async (message) => new Uint8Array(await subtle().sign({ name: 'Ed25519' }, privateKey, buffer(message))),
  };
}

export async function verifyDetached(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): Promise<boolean> {
  if (signature.length !== SIGNATURE_BYTES || publicKey.length !== PUBLIC_KEY_BYTES) {
    return false;
  }
  try {
    const key = await subtle().importKey('raw', buffer(publicKey), { name: 'Ed25519' }, false, ['verify']);
    return await subtle().verify({ name: 'Ed25519' }, key, buffer(signature), buffer(message));
  } catch {
    return false;
  }
}

async function importX25519Secret(secretKey: Uint8Array, extractable: boolean): Promise<CryptoKey> {
  return subtle().importKey('pkcs8', buffer(concat(X25519_PKCS8_PREFIX, secretKey)), { name: 'X25519' }, extractable, ['deriveBits']);
}

export async function boxPublicKey(secretKey: Uint8Array): Promise<Uint8Array> {
  return publicHalf(await importX25519Secret(secretKey, true));
}

async function boxKey(secretKey: CryptoKey, publicKey: Uint8Array): Promise<Uint8Array> {
  const peer = await subtle().importKey('raw', buffer(publicKey), { name: 'X25519' }, false, []);
  const shared = new Uint8Array(await subtle().deriveBits({ name: 'X25519', public: peer } as unknown as AlgorithmIdentifier, secretKey, 256));
  const key = new Uint32Array(8);
  hsalsa(SIGMA, u32(shared), new Uint32Array(4), key);
  return new Uint8Array(key.buffer);
}

function sealNonce(ephemeralPublicKey: Uint8Array, recipientPublicKey: Uint8Array): Uint8Array {
  return blake2b(concat(ephemeralPublicKey, recipientPublicKey), { dkLen: 24 });
}

export async function seal(message: Uint8Array, recipientPublicKey: Uint8Array): Promise<Uint8Array> {
  const ephemeral = (await subtle().generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
  const ephemeralPublicKey = new Uint8Array(await subtle().exportKey('raw', ephemeral.publicKey));
  const key = await boxKey(ephemeral.privateKey, recipientPublicKey);
  const box = xsalsa20poly1305(key, sealNonce(ephemeralPublicKey, recipientPublicKey)).encrypt(message);
  return concat(ephemeralPublicKey, box);
}

export async function sealOpen(sealed: Uint8Array, secretKey: Uint8Array): Promise<Uint8Array | null> {
  if (sealed.length < SEAL_OVERHEAD) {
    return null;
  }
  try {
    const recipientPublicKey = await boxPublicKey(secretKey);
    const ephemeralPublicKey = sealed.subarray(0, 32);
    const key = await boxKey(await importX25519Secret(secretKey, false), ephemeralPublicKey);
    return xsalsa20poly1305(key, sealNonce(ephemeralPublicKey, recipientPublicKey)).decrypt(sealed.subarray(32));
  } catch {
    return null;
  }
}
