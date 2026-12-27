# Vi (VaultScope Discord bot)

## Verified commands
- Install: `npm install`
- Dev: `npm run dev` (`tsx watch src/index.ts`)
- Test: `npm test` (vitest, no network)
- Typecheck: `npm run typecheck`
- Build: `npm run build` (`tsc -p tsconfig.build.json` → `dist/`)
- Slash commands sync on every start (`src/lib/sync.ts`: dev guild if `DISCORD_DEV_GUILD_ID` is set, else global); `npm run register` does the same without starting the bot
- New keyring for account commands: `npm run keygen` (prints `VI_KEYRING=...`)
- Node 24.7+ (ML-KEM `crypto.encapsulate`, `node:sqlite`)

## Layout
- `src/index.ts`: client (Guilds intent only), interaction router, `GET /health` (Hono).
- `src/commands/*`: one `Command` each (`data`, `execute`, optional `autocomplete`, `button`, `modal`). Buttons and modals use custom IDs `vi:<command>:...`; `commandOfCustomId()` routes them. Reply builders (`docsReply`, `productsReply`, …) are pure functions; test those. Add new commands to `src/commands/index.ts`.
- `src/docs/*`: search for `/docs` (docs.vaultscope.de) and `/kb` (kb.vaultscope.de). `index.ts` (`SiteIndex`) lists pages from `sitemap.xml` and refreshes hourly, `page.ts` reads title, description and headings out of the page HTML, `search.ts` ranks. Both commands come from `searchCommand()` in `src/commands/docs.ts`.
- `src/lib/vaultscope.ts`: public storefront API, Uptime Kuma status page and health check, each behind a `TtlCache` (`src/lib/cache.ts`; on failure it serves the stale value, with a 30 s back-off).
- `src/account/*`: account commands' back end. `seal.ts` (hybrid ML-KEM-768 + X25519 → AES-256-GCM, record bound to the Discord user ID), `store.ts` (`node:sqlite`, sealed keys only), `api.ts` (calls with the member's `vs_live_` key, `redirect: "error"`), `signin.ts` (`/connect` with a link: RFC 8628 against VAMOS `/api/oauth/{device,token,revoke}`, on when `VI_APP_SECRET` is set), `index.ts` (`Account.run()`: per-member rate limit, error → `AccountFailure`), `replies.ts`, `text.ts` (EN/DE). Commands are in `src/commands/account.ts`.
- `src/lib/i18n.ts`: every reply text in EN and DE. German is used when `interaction.locale` starts with `de`, and links get the `/de` prefix.

## Invariants
- Account features only through the member's own VaultScope API key; no other account access. With the link, VAMOS creates that key only after the member's yes in the dashboard; `VI_APP_SECRET` can only ask. No ticket or ordering commands.
- Stored API keys are always sealed (`seal.ts`): post-quantum or elliptic-curve encryption only, never plaintext and never RSA. The plaintext key never goes into logs, custom IDs or replies.
- Account replies are always ephemeral. VAMOS enforces key permissions; Vi checks `services:power` only to hide buttons.
- A 401 from VAMOS means the key is revoked or expired: delete it (`Account.run()` does).
- Never register Discord role-connection metadata or touch linked roles. VAMOS (`discord_roles.rs`) owns them on the same Discord application.
- `page.ts` depends on the markup of the two static sites (`<article>`, `<h1>`, `h2`/`h3` with `id`, `p.crumbs`, meta description). If their `src/render.mjs` changes, update `page.ts` and the HTML fixtures.
- Autocomplete must answer within 3 s: use in-memory data (`SiteIndex.current()`, `TtlCache.peek()`), never a slow fetch.
- Upstream errors are logged. The user only sees the localized "can't reach VaultScope" text.
- Game server plans are `gameserver` products on the `ocd_engine` provider: check the category before the provider (`categoryOf`).
