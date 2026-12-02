# predoza

Sign your site's logged-in members in to embedded Predoza games, from JavaScript or TypeScript.

[![npm](https://img.shields.io/npm/v/predoza)](https://www.npmjs.com/package/predoza)
[![CI](https://img.shields.io/github/actions/workflow/status/predoza/sdk-js/ci.yml?branch=main&label=CI)](https://github.com/predoza/sdk-js/actions/workflows/ci.yml)
[![Node](https://img.shields.io/node/v/predoza)](https://nodejs.org/en/about/previous-releases)
[![License](https://img.shields.io/npm/l/predoza)](LICENSE)

Members logged in to your site play embedded [Predoza](https://play.predoza.com) games signed in, without logging in
twice. The game asks a route on your own site who is logged in; this package answers it with a signed, sealed ticket
that only Predoza can open.

One package for both languages: written in TypeScript, shipped as ES modules and CommonJS with type definitions.

## Contents

- [Install](#install)
- [Site key](#site-key)
- [Members](#members)
- [JavaScript](#javascript)
- [TypeScript](#typescript)
- [Other frameworks](#other-frameworks)
- [Embed the game](#embed-the-game)
- [Check your setup](#check-your-setup)
- [Testing](#testing)
- [Security](#security)
- [Requirements](#requirements)

## Install

```bash
npm install predoza
```

## Site key

On the **Auto sign-in** page of the Predoza client panel, turn auto sign-in on and press **Create site key**. Copy
the value into your server's environment as `PREDOZA_SITE_KEY`; it is shown only once.

```dotenv
PREDOZA_SITE_KEY=pzsk.…
```

Creating a new key replaces the old one immediately.

## Members

You decide who plays signed in: map your logged-in user to a member, or return `null` to let them play as a guest.

```js
const members = (user) => {
  if (user.disabled || user.banned) {
    return null;
  }

  return {
    id: user.id,
    nickname: user.username,
    locale: user.locale,
    confirmedEmail: user.emailVerified ? user.email : null,
  };
};
```

| Field | Description |
|---|---|
| `id` | Required. The member's permanent id on your site: 1-64 letters, digits, `_` or `-` (numbers are accepted). |
| `nickname` | The name shown in the game. |
| `locale` | The member's language, e.g. `pl` or `pt_BR`. |
| `confirmedEmail` | The member's email address, only once your site has confirmed it. |

Rules:

- **`id` is your user's permanent primary key, never the email address or the username.** Predoza keys the member's
  game account by it: if it changes, the member starts over; if it is reused, someone else gets their account. Map
  UUIDs or other ids with characters outside the allowed set (e.g. hash them) before passing them.
- **`nickname` is never an email address.** It is shown to other players on leaderboards. Use the public display name
  or `null`.
- **`confirmedEmail` only when your site has verified it.** Predoza keys accounts by address, so an unconfirmed address
  could claim someone else's account. Pass `null` otherwise.
- **No member for anyone who must not play as themselves:** return `null` for disabled or banned accounts and shared
  guest accounts, and from `currentUser` while staff are impersonating a member.

Instead of a function you can pass an object with a `memberFor(user)` method (a `MemberDirectory`). Either may be
async.

## JavaScript

The game calls `POST /predoza/handoff` on your own domain. Register the route on every HTTP method, without a CSRF
check and without a login requirement: guests must reach it too.

### Express

```js
import express from 'express';
import { HostSignIn } from 'predoza';
import { handoffMiddleware } from 'predoza/express';

const hostSignIn = HostSignIn.create(process.env.PREDOZA_SITE_KEY, (user) =>
  user.banned ? null : { id: user.id, nickname: user.username, confirmedEmail: user.emailVerified ? user.email : null },
);

const app = express();

app.all(
  '/predoza/handoff',
  handoffMiddleware({
    hostSignIn,
    currentUser: (req) => (req.session?.impersonatorId ? null : (req.user ?? null)),
    pageOrigin: 'https://www.example.com',
  }),
);

app.use(express.json());
```

- `currentUser` returns the logged-in user of the request (Passport's `req.user`, your session lookup), or `null`.
- `pageOrigin` is your site's origin as the browser sees it. Without it the request's own protocol and `Host` are
  used: behind a proxy or load balancer, set it (or Express's `trust proxy`).
- Register the route before body parsers such as `express.json()`; it reads the raw body itself. It also works after
  them.
- CommonJS works the same: `const { HostSignIn } = require('predoza')`.

`predoza/express` takes Node's own request and response, so it serves plain `node:http`, Connect and Polka too.

### Fetch API (Hono, Remix, SvelteKit, Cloudflare Workers)

`predoza/fetch` turns a `Request` into a `Response`:

```js
import { Hono } from 'hono';
import { HostSignIn } from 'predoza';
import { handoffHandler } from 'predoza/fetch';

const app = new Hono();

app.all('/predoza/handoff', (c) => {
  const handoff = handoffHandler({
    hostSignIn: HostSignIn.create(c.env.PREDOZA_SITE_KEY, members),
    currentUser: (request, context) => context.get('user') ?? null,
  });

  return handoff(c.req.raw, c);
});
```

Anything after the request is passed on to `currentUser`. Without `pageOrigin`, the origin of `request.url` is used.

## TypeScript

The same API, typed by your user model.

### Next.js (App Router)

`app/predoza/handoff/route.ts`:

```ts
import { HostSignIn, type MemberDirectory } from 'predoza';
import { handoffRoute } from 'predoza/next';
import { auth } from '@/auth';
import { db, type User } from '@/db';

const members: MemberDirectory<User> = {
  memberFor: (user) =>
    user.status !== 'active'
      ? null
      : {
          id: user.id,
          nickname: user.displayName,
          locale: user.locale,
          confirmedEmail: user.emailVerifiedAt ? user.email : null,
        },
};

const hostSignIn = HostSignIn.create<User>(process.env.PREDOZA_SITE_KEY, members);

export const { GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS } = handoffRoute({
  hostSignIn,
  currentUser: async () => {
    const session = await auth();
    if (!session?.user?.id || session.impersonating) {
      return null;
    }
    return db.user.findUnique({ where: { id: session.user.id } });
  },
  pageOrigin: process.env.NEXT_PUBLIC_SITE_URL,
});
```

Export every method so non-`POST` calls get the route's own `405` with `Cache-Control: no-store`. Leave the path out of
any middleware that redirects guests to a login page or adds CORS headers.

### Express

```ts
import express, { type Request } from 'express';
import { HostSignIn, type MemberMapper } from 'predoza';
import { handoffMiddleware } from 'predoza/express';
import type { User } from './models.js';

interface AuthedRequest extends Request {
  user?: User;
}

const members: MemberMapper<User> = (user) => (user.banned ? null : { id: user.id, nickname: user.username });

const hostSignIn = HostSignIn.create<User>(process.env.PREDOZA_SITE_KEY, members);

const app = express();

app.all(
  '/predoza/handoff',
  handoffMiddleware<User, AuthedRequest>({ hostSignIn, currentUser: (req) => req.user ?? null }),
);
```

### Fetch API

```ts
import { HostSignIn } from 'predoza';
import { handoffHandler } from 'predoza/fetch';
import { members, userFromSession, type Env, type User } from './app.js';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/predoza/handoff') {
      const handoff = handoffHandler<User, [Env]>({
        hostSignIn: HostSignIn.create<User>(env.PREDOZA_SITE_KEY, members),
        currentUser: (request, env) => userFromSession(request, env),
      });
      return handoff(request, env);
    }
    return new Response('Not found', { status: 404 });
  },
};
```

## Other frameworks

For anything else, pass the request's method, headers and raw body with your site's origin, and send back what the
endpoint returns:

```ts
import { HandoffInput, HostSignIn } from 'predoza';

const hostSignIn = HostSignIn.create(process.env.PREDOZA_SITE_KEY, members);

const result = await hostSignIn
  .handoff()
  .handle(new HandoffInput(method, headers, rawBody, 'https://www.example.com'), currentUser);

// send result.status, result.headers and result.body as they are (or result.toResponse())
```

- SvelteKit: `export const POST = ({ request, locals }) => handoff(request, locals)` and `export const fallback` the
  same, with `handoff` from `predoza/fetch`.
- Remix / React Router: `action` and `loader` both call `handoff(request)`.

## Embed the game

```js
import { EmbedSnippet } from 'predoza';

const snippet = new EmbedSnippet({ handoffUrl: '/predoza/handoff', loginUrl: '/login', registerUrl: '/register' });

const html = snippet.render('sf_CDSofyqv', { lang: 'pl' });
```

Use one `EmbedSnippet` per page render: it adds the game's script once, however many games and hubs the page shows.

| Option | Description |
|---|---|
| `lang` | Your page's language. The game uses it and hides its own language switcher. |
| `title` | The frame's title, for screen readers. |
| `theme` | `light`, `dark` or `auto`. |
| `className` | Classes for the element. |

`handoffUrl` defaults to `/predoza/handoff`; pass `null` for a page without auto sign-in. `loginUrl` and `registerUrl`
are where the game's "Log in" and "Create an account" buttons send the member; without them the game uses the pages
set on your Auto sign-in page.

`element()` and `script()` give the two parts separately.

### A hub

A hub shows all the games you put in it, in one frame. Embed it with its id from the client panel (`hb_…`), with the
same options:

```js
const html = snippet.renderHub('hb_K3v9QwLm', { lang: 'pl' });
```

`hubElement()` gives the element alone. Members sign in to the hub and every game opened from it through the same
handoff route.

### React

`predoza/react` has client components for React 18 and later (Next.js App Router included):

```tsx
import { PredozaGame, PredozaHub, PredozaProvider } from 'predoza/react';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <PredozaProvider loginUrl="/login" registerUrl="/register">
          {children}
        </PredozaProvider>
      </body>
    </html>
  );
}

export function GamesPage() {
  return (
    <>
      <PredozaGame game="sf_CDSofyqv" lang="pl" />
      <PredozaHub hub="hb_K3v9QwLm" theme="dark" className="mt-8" />
    </>
  );
}
```

- `PredozaProvider` turns auto sign-in on for every game and hub inside it. It takes `handoffUrl` (default
  `/predoza/handoff`), `loginUrl`, `registerUrl` and `scriptUrl`. Outside a provider, games play without auto sign-in.
- `PredozaGame` and `PredozaHub` take `lang`, `title`, `theme` and `className`. They load embed.js once per page
  with the provider's settings and mount their frame, also after client-side navigation. A new `game`, `hub`, `lang`,
  `title` or `theme` mounts a new frame.
- Don't also add embed.js's `<script>` tag to the page yourself: the script reads its settings once, from the first
  copy that loads.
- They render on the server as an empty element; the frame appears once the page is hydrated.

## Check your setup

Run the doctor on your server, where `PREDOZA_SITE_KEY` is set:

```bash
npx predoza doctor --origin=https://www.example.com --handoff-url=https://www.example.com/predoza/handoff
```

```
Predoza auto sign-in · predoza (npm) 1.0.0

 ✓ Site key       Xk3v9QmP2aLr7tYw · Predoza key p1
 ✓ Page origin    https://www.example.com
 ✓ Predoza check  ticket opened · client example
 ✓ Clock          in step with Predoza
 ✓ Handoff route  POST https://www.example.com/predoza/handoff → 204 for a guest
 ✓ Handoff guard  a call without X-Predoza-Handoff → 403
 ✓ CORS           no CORS headers for another site

7 checks · 7 passed · 0 failed · 0 warnings
```

It checks your key with Predoza without signing anyone in, and exits with `1` when a check fails. `--origin` and
`--handoff-url` are optional; `--env-file=.env` reads the key from a file when the environment has none.

From code: `await new Doctor(hostSignIn).run({ pageOrigin, handoffUrl })`.

## Testing

`predoza/testing` lets you test your handoff route without Predoza:

```ts
import { expect, it } from 'vitest';
import { HostSignIn } from 'predoza';
import { handoffHandler } from 'predoza/fetch';
import { FakeFrame, TestKeys } from 'predoza/testing';
import { members } from '../src/members.js';

it('signs a member in and leaves a guest out', async () => {
  const keys = await TestKeys.create();
  const frame = await FakeFrame.create();
  const handoff = handoffHandler({
    hostSignIn: HostSignIn.create(keys.envValue, members),
    currentUser: (request) => (request.headers.get('Cookie') === 'session=member' ? { id: 48213, username: 'catenaccio' } : null),
  });

  const response = await handoff(frame.request('https://www.example.com/predoza/handoff', { cookie: 'session=member' }));

  const { ticket } = await response.json();
  const { claims } = await keys.opener().open(ticket, frame.game, frame.verifier, Math.floor(Date.now() / 1000));
  expect(claims.sub).toBe('48213');
  expect((await handoff(frame.request('https://www.example.com/predoza/handoff'))).status).toBe(204);
});
```

`TestKeys` makes a throwaway site key and the Predoza key that opens its tickets; `FakeFrame` makes the request the
game sends (`headers()` and `body()` for other frameworks).

## Security

- `PREDOZA_SITE_KEY` is a secret: keep it in your server's environment or secret store, never in code, client bundles
  or `NEXT_PUBLIC_*` variables. If it leaks, create a new one; the old one stops working at once.
- The handoff route vouches for whoever the request's session cookie belongs to. It accepts only a same-origin call
  from your own pages (the `X-Predoza-Handoff` header, an exact `Origin` and `Sec-Fetch-Site`), which replaces a CSRF
  token. Don't add CORS headers to it, don't cache it (its answers carry `Cache-Control: no-store`), and don't put it
  behind a login.
- Tickets live 60 seconds, are single use and are bound to the game frame's PKCE challenge, so a ticket read from the
  page can't be used elsewhere.
- Report security problems to [dev@predoza.com](mailto:dev@predoza.com), not in a public issue.

## Requirements

- Node.js 20 or later. The cryptography uses the Web Crypto API (Ed25519, X25519, SHA-256) plus
  [`@noble/ciphers`](https://github.com/paulmillr/noble-ciphers) and [`@noble/hashes`](https://github.com/paulmillr/noble-hashes)
  for the parts of libsodium's sealed box Web Crypto lacks (XSalsa20-Poly1305 and BLAKE2b).
- `predoza/react` needs React 18 or later (an optional peer dependency).
- The core and `predoza/fetch` use no Node.js APIs, so they also run on runtimes with Web Crypto Ed25519 and X25519.

## Development

```bash
npm install
npm test            # Vitest, including Predoza's protocol test vectors
npm run typecheck
npm run build
```

`bin/sync-vectors ../predoza` copies the test vectors from a checkout of Predoza.

## Releasing

Set `version` in `package.json`, add the CHANGELOG entry, then push a tag with the same version (`git tag v1.2.3 &&
git push origin v1.2.3`). The Release workflow publishes it to npm with provenance through trusted publishing.

## License

MIT. See [LICENSE](LICENSE).
