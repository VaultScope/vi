# Vi (VaultScope Discord bot)

## Verified commands
- Install: `npm install`
- Dev: `npm run dev` (`tsx watch src/index.ts`)
- Test: `npm test` (vitest, no network)
- Typecheck: `npm run typecheck`
- Build: `npm run build` (`tsc -p tsconfig.build.json` → `dist/`)
- Register slash commands: `npm run register` (dev guild if `DISCORD_DEV_GUILD_ID` is set, else global)

## Layout
- `src/index.ts`: client (Guilds intent only), interaction router, `GET /health` (Hono).
- `src/commands/*`: one `Command` each (`data`, `execute`, optional `autocomplete`). Reply builders (`docsReply`, `productsReply`, …) are pure functions; test those. Add new commands to `src/commands/index.ts`.
- `src/docs/search.ts`: a port of `searchDocs()` from `VaultScope/src/pages/docs/search/docsIndex.ts`. Keep the two in step. `src/test/fixtures/docs-search-expected.json` pins the ranking.
- `src/lib/vaultscope.ts`: public storefront API, Uptime Kuma status page and health check, each behind a `TtlCache` (`src/lib/cache.ts`; on failure it serves the stale value, with a 30 s back-off).
- `src/lib/i18n.ts`: every reply text in EN and DE. German is used when `interaction.locale` starts with `de`, and links get the `/de` prefix.

## Invariants
- Public data only: no API keys, no account access, no stored user data.
- Never register Discord role-connection metadata or touch linked roles. VAMOS (`discord_roles.rs`) owns them on the same Discord application.
- The docs index comes from `https://vaultscope.de/docs-index.json`, which the storefront build emits (`docsIndexJson()` in `VaultScope/vite.config.ts`). If the published shape changes, regenerate the fixtures from the storefront source.
- Autocomplete must answer within 3 s: use in-memory data (`DocsIndex.current()`, `TtlCache.peek()`), never a slow fetch.
- Upstream errors are logged. The user only sees the localized "can't reach VaultScope" text.
- Game server plans are `gameserver` products on the `ocd_engine` provider: check the category before the provider (`categoryOf`).
