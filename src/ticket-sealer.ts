import { encode } from './base64url.js';
import { unixSeconds, type Clock } from './clock.js';
import { concat, randomBytes, seal } from './crypto.js';
import type { Member } from './member.js';
import type { SiteKey } from './site-key.js';
import { SDK } from './version.js';

export class TicketSealer {
  constructor(
    private readonly siteKey: SiteKey,
    private readonly clock: Clock,
    private readonly sdk: string = SDK,
  ) {}

  seal(member: Member, challenge: string, game: string): Promise<string> {
    return this.sealClaims({
      ...this.baseClaims(),
      sub: member.id,
      nickname: member.nickname,
      locale: member.locale,
      email: member.confirmedEmail,
      challenge,
      game,
      iat: unixSeconds(this.clock),
      sdk: this.sdk,
    });
  }

  sealCheck(): Promise<string> {
    return this.sealClaims({
      ...this.baseClaims(),
      check: true,
      iat: unixSeconds(this.clock),
      sdk: this.sdk,
    });
  }

  private async sealClaims(claims: Record<string, unknown>): Promise<string> {
    const json = new TextEncoder().encode(JSON.stringify(claims));
    const sealed = await seal(concat(await this.siteKey.sign(json), json), this.siteKey.predozaPublicKey);
    return `v1.${this.siteKey.predozaKid}.${encode(sealed)}`;
  }

  private baseClaims(): Record<string, unknown> {
    return { v: 1, jti: encode(randomBytes(16)), sk: this.siteKey.id };
  }
}
