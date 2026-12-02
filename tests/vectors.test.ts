import { describe, expect, it } from 'vitest';
import { base64UrlEncode, HandoffInput, HostSignIn, SiteKey } from '../src/index.js';
import { sealOpen, SIGNATURE_BYTES, boxPublicKey } from '../src/crypto.js';
import { TicketRefused } from '../src/testing/index.js';
import { bytes, frozenClock, staticMembers, vectorOpener, vectors } from './support.js';

async function outcome<T>(action: () => Promise<T>, onOk: (value: T) => Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    return onOk(await action());
  } catch (error) {
    if (error instanceof TicketRefused) {
      return { ok: false, reason: error.reason };
    }
    throw error;
  }
}

describe('test vectors', () => {
  it('derives the site key id and public key from the env value', async () => {
    const siteKey = await SiteKey.from(vectors.site_key.env_value);

    expect(siteKey.id).toBe(vectors.site_key.key_id);
    expect(siteKey.predozaKid).toBe(vectors.predoza_keys[0]!.kid);
    expect(base64UrlEncode(siteKey.publicKey)).toBe(vectors.site_key.public_key);
    expect(base64UrlEncode(siteKey.predozaPublicKey)).toBe(vectors.predoza_keys[0]!.public_key);
  });

  it('derives the Predoza public key from its secret key', async () => {
    const predoza = vectors.predoza_keys[0]!;

    expect(base64UrlEncode(await boxPublicKey(bytes(predoza.secret_key)))).toBe(predoza.public_key);
  });

  it('signs claims byte for byte as the vectors were signed', async () => {
    const siteKey = await SiteKey.from(vectors.site_key.env_value);
    const sealed = bytes(vectors.open[0]!.ticket.split('.')[2]!);
    const opened = (await sealOpen(sealed, bytes(vectors.predoza_keys[0]!.secret_key)))!;
    const signature = opened.subarray(0, SIGNATURE_BYTES);
    const json = opened.subarray(SIGNATURE_BYTES);

    expect(base64UrlEncode(await siteKey.sign(json))).toBe(base64UrlEncode(signature));
    expect(new TextDecoder().decode(json)).toBe(JSON.stringify(vectors.open[0]!.expect.claims));
  });

  it.each(vectors.open.map((testCase) => [testCase.name, testCase] as const))('opens "%s" as Predoza does', async (_, testCase) => {
    const result = await outcome(
      () => vectorOpener().open(testCase.ticket, vectors.game, testCase.verifier, vectors.now),
      (opened) => ({ ok: true, claims: opened.claims }),
    );

    expect(result).toStrictEqual(testCase.expect);
    if (result.ok === true) {
      expect(Object.keys(result.claims as object)).toStrictEqual(Object.keys(testCase.expect.claims as object));
    }
  });

  it.each(vectors.check.map((testCase) => [testCase.name, testCase] as const))('answers the check "%s" as Predoza does', async (_, testCase) => {
    const result = await outcome(
      () => vectorOpener().check(testCase.ticket, vectors.now),
      (opened) => ({ ok: true, site_key: opened.siteKeyId }),
    );

    expect(result).toStrictEqual(testCase.expect);
  });

  it('accepts a ticket once and refuses it replayed', async () => {
    const opener = vectorOpener();
    const seen = new Set<string>();
    const answers: string[] = [];
    for (let i = 0; i < 2; i++) {
      const opened = await opener.open(vectors.replay.ticket, vectors.game, vectors.replay.verifier, vectors.now);
      const jti = opened.claims.jti as string;
      answers.push(seen.has(jti) ? 'replayed' : 'ok');
      seen.add(jti);
    }

    expect(answers).toStrictEqual(vectors.replay.expect);
  });

  it.each(vectors.handoff.map((testCase) => [testCase.name, testCase] as const))('answers the handoff "%s" as the spec says', async (_, testCase) => {
    const hostSignIn = HostSignIn.create(vectors.site_key.env_value, staticMembers, { clock: frozenClock(vectors.now) });

    const result = await hostSignIn
      .handoff()
      .handle(new HandoffInput(testCase.method, testCase.headers, testCase.body, vectors.page_origin), testCase.member ? { id: '48213' } : null);

    expect(result.status).toBe(testCase.expect_status);
    expect(result.headers['Cache-Control']).toBe('no-store');
    expect(Object.keys(result.headers).filter((name) => name.toLowerCase().startsWith('access-control-'))).toStrictEqual([]);
    if (result.status === 200) {
      const { ticket } = JSON.parse(result.body) as { ticket: string };
      const opened = await vectorOpener().open(ticket, vectors.game, vectors.pkce.verifier, vectors.now);
      expect(opened.claims.sub).toBe('48213');
    }
  });
});
