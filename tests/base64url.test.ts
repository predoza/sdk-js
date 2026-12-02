import { describe, expect, it } from 'vitest';
import { base64UrlDecode, base64UrlEncode } from '../src/index.js';

describe('base64url', () => {
  it('round-trips every length without padding', () => {
    for (let length = 0; length < 70; length++) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + length) & 0xff);
      const text = base64UrlEncode(bytes);

      expect(text).toBe(Buffer.from(bytes).toString('base64url'));
      expect(base64UrlDecode(text)).toStrictEqual(bytes);
    }
  });

  it('refuses other alphabets, padding and impossible lengths', () => {
    expect(base64UrlDecode('ab+/')).toBeNull();
    expect(base64UrlDecode('YQ==')).toBeNull();
    expect(base64UrlDecode('abcde')).toBeNull();
  });
});
