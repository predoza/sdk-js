import { systemClock, type Clock } from './clock.js';
import { HandoffEndpoint } from './handoff.js';
import type { MemberDirectory, MemberMapper } from './member.js';
import { parseSiteKey, SiteKey } from './site-key.js';
import { TicketSealer } from './ticket-sealer.js';
import { SDK } from './version.js';

export const CHECK_URL = 'https://play.predoza.com/v1/host-sign-in/check';

export interface HostSignInOptions {
  clock?: Clock;
  checkUrl?: string;
  sdk?: string;
}

export class HostSignIn<User = unknown> {
  readonly clock: Clock;
  readonly checkUrl: string;
  private readonly sealerPromise: Promise<TicketSealer>;
  private readonly siteKeyPromise: Promise<SiteKey>;

  constructor(
    siteKey: SiteKey | Promise<SiteKey>,
    private readonly members: MemberDirectory<User> | MemberMapper<User>,
    options: HostSignInOptions = {},
  ) {
    this.clock = options.clock ?? systemClock;
    this.checkUrl = options.checkUrl ?? CHECK_URL;
    this.siteKeyPromise = Promise.resolve(siteKey);
    this.sealerPromise = this.siteKeyPromise.then((key) => new TicketSealer(key, this.clock, options.sdk ?? SDK));
    this.sealerPromise.catch(() => undefined);
  }

  static create<User = unknown>(
    siteKey: string | undefined | null,
    members: MemberDirectory<User> | MemberMapper<User>,
    options: HostSignInOptions = {},
  ): HostSignIn<User> {
    parseSiteKey(siteKey);
    return new HostSignIn(SiteKey.from(siteKey), members, options);
  }

  handoff(): HandoffEndpoint<User> {
    return new HandoffEndpoint(this.sealerPromise, this.members);
  }

  sealer(): Promise<TicketSealer> {
    return this.sealerPromise;
  }

  siteKey(): Promise<SiteKey> {
    return this.siteKeyPromise;
  }
}
