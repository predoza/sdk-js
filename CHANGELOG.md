# Changelog

## 1.0.0 - 2026-12-02

First release.

- `HostSignIn`, `Member` and `MemberDirectory`: tickets signed with your site key and sealed to Predoza's key
  (auto sign-in protocol v1, `sdk` claim `js/1.0.0`).
- The handoff endpoint with every check of the protocol: `POST` only, `X-Predoza-Handoff`, `Origin` and
  `Sec-Fetch-Site`, a JSON body with `challenge` and `game`, `204` for guests, `Cache-Control: no-store` on every answer.
- Adapters: `predoza/express` (also plain `node:http`), `predoza/next` (App Router route handlers) and `predoza/fetch`
  (any Fetch API runtime).
- `EmbedSnippet` for embed.js and the element of a game (`render()`, `element()`) or a hub (`renderHub()`,
  `hubElement()`).
- `predoza/react`: `PredozaProvider`, `PredozaGame` and `PredozaHub` client components for React 18 and later. An element React removes is handed to `Predoza.unmount()`, so embed.js keeps no removed frames.
- `npx predoza doctor`: site key, page origin, Predoza's setup check, clock, and the handoff route.
- `predoza/testing`: `TestKeys`, `FakeFrame` and `TicketOpener` for your own tests.
