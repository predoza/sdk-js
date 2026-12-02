import { describe, expect, it } from 'vitest';
import { base64UrlDecode, HostSignIn, Member, SDK } from '../src/index.js';
import { FakeFrame, TestKeys, TicketRefused } from '../src/testing/index.js';
import { frozenClock, NOW, staticMembers } from './support.js';

describe('TicketSealer', () => {
  it('seals the member signed with the site key for Predoza', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const sealer = await HostSignIn.create(keys.envValue, staticMembers, { clock: frozenClock(NOW) }).sealer();

    const ticket = await sealer.seal(
      new Member({ id: '01JD3QW7T0XGZ8F5N2K4M6P9RA', nickname: 'Łukasz K', locale: 'pt_BR', confirmedEmail: 'lukasz@example.com' }),
      frame.challenge,
      frame.game,
    );
    const { claims } = await keys.opener().open(ticket, frame.game, frame.verifier, NOW);

    expect(Object.keys(claims)).toStrictEqual(['v', 'jti', 'sk', 'sub', 'nickname', 'locale', 'email', 'challenge', 'game', 'iat', 'sdk']);
    expect(claims).toMatchObject({
      v: 1,
      sub: '01JD3QW7T0XGZ8F5N2K4M6P9RA',
      nickname: 'Łukasz K',
      locale: 'pt_BR',
      email: 'lukasz@example.com',
      iat: NOW,
      sdk: SDK,
    });
    expect(claims.jti).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(SDK).toMatch(/^[a-z0-9-]{1,16}\/[0-9A-Za-z.+-]{1,32}$/);
    expect(ticket.length).toBeLessThan(4096);
  });

  it('makes every ticket different and unreadable without Predoza key', async () => {
    const keys = await TestKeys.create();
    const frame = await FakeFrame.create();
    const sealer = await HostSignIn.create(keys.envValue, staticMembers).sealer();
    const member = new Member({ id: '48213', nickname: 'catenaccio', confirmedEmail: 'cat@example.com' });

    const first = await sealer.seal(member, frame.challenge, frame.game);
    const second = await sealer.seal(member, frame.challenge, frame.game);

    expect(first).not.toBe(second);
    expect(new TextDecoder().decode(base64UrlDecode(first.split('.')[2]!)!)).not.toContain('cat@example.com');
  });

  it('is refused by another site', async () => {
    const frame = await FakeFrame.create();
    const ticket = await (await HostSignIn.create((await TestKeys.create()).envValue, staticMembers).sealer()).seal(
      new Member({ id: '1' }),
      frame.challenge,
      frame.game,
    );

    await expect((await TestKeys.create()).opener().open(ticket, frame.game, frame.verifier, Math.floor(Date.now() / 1000))).rejects.toBeInstanceOf(
      TicketRefused,
    );
  });

  it('makes check tickets that name no member', async () => {
    const keys = await TestKeys.create();

    const ticket = await (await HostSignIn.create(keys.envValue, staticMembers).sealer()).sealCheck();
    const { claims } = await keys.opener().check(ticket, Math.floor(Date.now() / 1000));

    expect(claims.check).toBe(true);
    expect(claims).not.toHaveProperty('sub');
    expect(Object.keys(claims)).toStrictEqual(['v', 'jti', 'sk', 'check', 'iat', 'sdk']);
  });
});

describe('Member', () => {
  it('refuses an id outside the protocol before any ticket is made', () => {
    expect(() => new Member({ id: 'email:cat@example.com' })).toThrow(TypeError);
    expect(() => new Member({ id: '' })).toThrow(TypeError);
    expect(() => new Member({ id: 'a'.repeat(65) })).toThrow(TypeError);
  });

  it('takes numeric ids and defaults the rest to null', () => {
    expect(new Member({ id: 48213 })).toStrictEqual(Object.assign(Object.create(Member.prototype), { id: '48213', nickname: null, locale: null, confirmedEmail: null }));
  });

  it('refuses values that are not text', () => {
    expect(() => new Member({ id: '1', nickname: 42 as unknown as string })).toThrow(TypeError);
  });
});
