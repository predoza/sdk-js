import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { HostSignIn, InvalidSiteKey, SiteKey } from '../src/index.js';
import { TestKeys } from '../src/testing/index.js';

describe('SiteKey', async () => {
  const parts = (await TestKeys.create()).envValue.split('.');

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['a v1 secret', 'a'.repeat(64)],
    ['wrong prefix', ['pzpk', ...parts.slice(1)].join('.')],
    ['uppercase Predoza key id', [parts[0], 'TEST', parts[2], parts[3]].join('.')],
    ['seed cut short', [...parts.slice(0, 3), parts[3]!.slice(0, 20)].join('.')],
    ['Predoza key cut short', [parts[0], parts[1], parts[2]!.slice(0, 20), parts[3]].join('.')],
    ['not base64url', [parts[0], parts[1], parts[2], `${parts[3]!.slice(0, 42)}+`].join('.')],
  ])('refuses %s with a hint, as soon as HostSignIn is created', (_, value) => {
    expect(() => HostSignIn.create(value, () => null)).toThrow(InvalidSiteKey);
    expect(() => HostSignIn.create(value, () => null)).toThrow(/Auto sign-in page/);
  });

  it('accepts surrounding whitespace', async () => {
    await expect(SiteKey.from(`  ${parts.join('.')}\n`)).resolves.toBeInstanceOf(SiteKey);
  });

  it('never prints its private half', async () => {
    const envValue = parts.join('.');
    const seed = parts[3]!;
    const siteKey = await SiteKey.from(envValue);

    expect(inspect(siteKey, { showHidden: true, depth: 5 })).not.toContain(seed);
    expect(JSON.stringify(siteKey)).not.toContain(seed);
    expect(JSON.stringify(siteKey)).toContain(siteKey.id);
  });
});
