import { readFileSync } from 'node:fs';
import { base64UrlDecode, type Clock, type MemberDirectory, type MemberInit } from '../src/index.js';
import { TicketOpener } from '../src/testing/index.js';

export const NOW = 1763290000;

export function frozenClock(timestamp: number): Clock {
  return { now: () => new Date(timestamp * 1000) };
}

export interface SiteUser {
  id: string;
  nickname?: string | null;
  emailConfirmed?: boolean;
  banned?: boolean;
}

export const staticMembers: MemberDirectory<SiteUser> = {
  memberFor(user: SiteUser): MemberInit | null {
    if (user.banned) {
      return null;
    }
    return {
      id: user.id,
      nickname: user.nickname === undefined ? 'catenaccio' : user.nickname,
      locale: 'pl',
      confirmedEmail: user.emailConfirmed === false ? null : 'cat@example.com',
    };
  },
};

export interface Vectors {
  now: number;
  game: string;
  page_origin: string;
  predoza_keys: { kid: string; secret_key: string; public_key: string }[];
  site_key: { seed: string; public_key: string; key_id: string; env_value: string };
  pkce: { verifier: string; challenge: string };
  open: { name: string; ticket: string; verifier: string; expect: Record<string, unknown> }[];
  check: { name: string; ticket: string; expect: Record<string, unknown> }[];
  replay: { ticket: string; verifier: string; expect: string[] };
  handoff: {
    name: string;
    method: string;
    headers: Record<string, string>;
    body: string;
    member: boolean;
    expect_status: number;
  }[];
}

export const vectors: Vectors = JSON.parse(readFileSync(new URL('./fixtures/vectors.json', import.meta.url), 'utf8'));

export function bytes(base64url: string): Uint8Array {
  const decoded = base64UrlDecode(base64url);
  if (decoded === null) {
    throw new Error(`not base64url: ${base64url}`);
  }
  return decoded;
}

export function vectorOpener(): TicketOpener {
  const predoza = vectors.predoza_keys[0]!;
  return new TicketOpener({ [predoza.kid]: bytes(predoza.secret_key) }, [bytes(vectors.site_key.public_key)]);
}
