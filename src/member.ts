const ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface MemberInit {
  id: string | number | bigint;
  nickname?: string | null;
  locale?: string | null;
  confirmedEmail?: string | null;
}

function optionalText(name: string, value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new TypeError(`A member's ${name} is a string or null`);
  }
  return value.toWellFormed();
}

export class Member {
  readonly id: string;
  readonly nickname: string | null;
  readonly locale: string | null;
  readonly confirmedEmail: string | null;

  constructor(init: MemberInit) {
    const id = typeof init.id === 'number' || typeof init.id === 'bigint' ? String(init.id) : init.id;
    if (typeof id !== 'string' || !ID.test(id)) {
      throw new TypeError('A member id is 1-64 letters, digits, "_" or "-"; map other ids before passing them');
    }
    this.id = id;
    this.nickname = optionalText('nickname', init.nickname);
    this.locale = optionalText('locale', init.locale);
    this.confirmedEmail = optionalText('confirmedEmail', init.confirmedEmail);
  }

  static from(member: Member | MemberInit): Member {
    return member instanceof Member ? member : new Member(member);
  }
}

type Awaitable<T> = T | Promise<T>;

export interface MemberDirectory<User> {
  memberFor(user: User): Awaitable<Member | MemberInit | null | undefined>;
}

export type MemberMapper<User> = (user: User) => Awaitable<Member | MemberInit | null | undefined>;

export function toMemberDirectory<User>(members: MemberDirectory<User> | MemberMapper<User>): MemberDirectory<User> {
  return typeof members === 'function' ? { memberFor: members } : members;
}
