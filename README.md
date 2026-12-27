# Vi

Vi is VaultScope's Discord bot. It answers questions about VaultScope in English or German (it follows each member's Discord language):

| Command | What it does |
|---|---|
| `/docs query` | Searches [docs.vaultscope.de](https://docs.vaultscope.de) (autocomplete) and replies with the page, its summary, its sections and other matches |
| `/kb query` | The same for [kb.vaultscope.de](https://kb.vaultscope.de): games, apps and common problems |
| `/products [category]` | Products and starting prices, or the plans of one category |
| `/apps app` | An OCD app: licence, smallest tier, minimum specs, version |
| `/games game` | A game server type: minimums and the smallest plan that runs it |
| `/pricing` | OCD tiers and prices |
| `/status` | Live status from [status.vaultscope.de](https://status.vaultscope.de/status/vs) plus the API health check |
| `/blog` | The five latest blog posts |
| `/help` | Commands and links |

These commands read public data only: the storefront API, the two sites above and the status page.

`/docs` and `/kb` find the pages through each site's `sitemap.xml` and read their titles, descriptions and headings. They refresh hourly; a changed page is picked up at the next refresh, or within six hours if it changed twice on one day. Both sites are in English, so German members get German labels with English content.

### Account commands

Members can connect their own VaultScope account. Every reply below is visible only to that member.

| Command | What it does | Key permission |
|---|---|---|
| `/connect` | Answers with a private link to the dashboard. There the member sees which Discord account asks for what, and allows or refuses it. A member can also enter an API key they made themselves | any (a key that is entered needs the **API** channel) |
| `/permissions` | Shows the key's name, channels, expiry, what Vi can do with it, and every permission it has | any |
| `/services [service]` | Your services with status, IP and renewal date; one service with the power buttons the dashboard offers for its type: **Start / Restart / Stop / Kill** for OCD apps and game servers, **Start / Restart / Stop** for VPS and dedicated servers, none for SFTP storage (restart, stop and kill ask for confirmation) | `services:read`, buttons need `services:power` |
| `/invoices` | Your latest invoices and the open amount | `billing:read` |
| `/disconnect` | Deletes Vi's key. An access that came through the link ends at VaultScope too; a key the member made keeps working until they delete it under Dashboard → API keys | none |

There are no ticket or ordering commands. VAMOS enforces each key's permissions on every request; Vi also warns when a key has more permissions than it needs (`services:read`, `services:power`, `billing:read`). Members create keys at [vaultscope.de/dashboard/api](https://vaultscope.de/dashboard/api).

**How the link works.** It needs `VI_APP_SECRET`, the same value in Vi and in VAMOS (32 characters or more, e.g. `openssl rand -hex 32`). `/connect` asks VAMOS for a link (OAuth device authorization, RFC 8628, `POST /api/oauth/device`) and then asks every five seconds whether the member has answered, for up to ten minutes. VAMOS creates a key only after the member's yes, with no more permissions than Vi asked for, and hands it out once. The secret only lets Vi ask; it opens no account. Without `VI_APP_SECRET`, or when VAMOS gives no link, members enter a key.

**How keys are stored.** Each key is encrypted with a hybrid post-quantum scheme: a fresh AES-256-GCM key per record, derived (HKDF-SHA-256) from an **ML-KEM-768** (NIST FIPS 203) shared secret and an ephemeral **X25519** exchange, so an attacker has to break both. The record is bound to the member's Discord user ID, so it cannot be moved to another member. Only the sealed record is written to `DATA_DIR/vi.sqlite`; the private keys come from `VI_KEYRING`. Keep `VI_KEYRING` out of the data volume and out of git: the data file alone is useless without it. Replacing the keyring makes every stored key unreadable, and members have to `/connect` again. If VaultScope stops accepting a key (revoked or expired), Vi deletes it.

Each member may make 20 account calls a minute, so one person can't use up the bot's share of the API rate limit.

## Linked roles are not Vi's job

Discord linked roles (OCD/VPS/dedicated/SFTP/game-server counts, plus the Verified Customer and Partner roles) are run by **VAMOS** (`VaultScope-API/crates/api/src/discord_roles.rs`) and configured in CAMOS → Settings → Discord. Vi runs as the bot user of **the same Discord application**, but it never registers linked-role fields. **Do not** change these in the Developer Portal for Vi:

- the Linked Roles Verification URL (`https://vaultscope.de/discord/link`), or
- the OAuth2 redirect (`https://vaultscope.de/dashboard/discord/callback`).

CAMOS "Check setup" verifies both.

## Requirements

- Node.js 24.7 or newer (ML-KEM and `node:sqlite` are built in)
- The VaultScope Discord application's ID and bot token (the same token CAMOS has)

## Set-up

```powershell
git clone https://github.com/VaultScope/vi.git
cd vi
npm install
Copy-Item .env.example .env   # then fill in DISCORD_TOKEN and DISCORD_APP_ID
npm run keygen                 # prints VI_KEYRING=...; add it to .env to turn on account commands
```

Vi needs no privileged gateway intents. If the bot isn't on the server yet, invite it with the scopes `bot applications.commands`. Vi's commands need no permissions. The bot role still needs **Manage Roles** for VAMOS's role sync.

Register the slash commands after any command change:

```powershell
npm run register
```

The bot compares Discord's command list with its own on every start and replaces it when they differ, so `npm run register` is only needed to do that without starting the bot. In global mode it also removes per-server commands left over from testing.

With `DISCORD_DEV_GUILD_ID` set, commands register on that server only and appear at once. Without it they register globally, which can take up to an hour.

## Development

```powershell
npm run dev        # run with reload
npm test           # unit tests (vitest)
npm run typecheck  # tsc --noEmit
npm run build      # compile to dist/
```

| Variable | Default | |
|---|---|---|
| `DISCORD_TOKEN` | required | Bot token |
| `DISCORD_APP_ID` | required | Application ID |
| `DISCORD_DEV_GUILD_ID` | unset | Register commands on one server only |
| `VAULTSCOPE_API_URL` | `https://api.vaultscope.de/api` | Storefront API |
| `VAULTSCOPE_SITE_URL` | `https://vaultscope.de` | Storefront links and the logo |
| `STATUS_PAGE_URL` | `https://status.vaultscope.de/status/vs` | Uptime Kuma status page |
| `BLOG_API_URL` | `VAULTSCOPE_API_URL` | Where `/blog` reads posts, e.g. the public API when running against a local VAMOS without posts |
| `DOCS_URL` | `https://docs.vaultscope.de` | Site `/docs` searches, e.g. `http://localhost:4000` |
| `KB_URL` | `https://kb.vaultscope.de` | Site `/kb` searches, e.g. `http://localhost:4001` |
| `VI_KEYRING` | unset | Keyring for stored API keys (`npm run keygen`). Unset: account commands reply that they are not set up |
| `VI_APP_SECRET` | unset | Lets `/connect` answer with a link; the same value as VAMOS's `VI_APP_SECRET`. Unset: members enter an API key |
| `DATA_DIR` | `./data` (Docker: `/app/data`) | Where `vi.sqlite` with the sealed keys lives |
| `PORT` | `3000` | `GET /health` for the container healthcheck |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |

## Docker

```powershell
docker compose run --rm vi node dist/keygen.js     # once: put the printed VI_KEYRING in .env
docker compose up -d --build
# Commands are registered on every start; check `docker compose logs vi` to see the result.
```

The health endpoint is published on `127.0.0.1:3005`. It returns 200 once the bot is connected to Discord. Sealed keys live in the `vi-data` volume.

## Contact

For any questions about this project, contact us at [opensource@vaultscope.de](mailto:opensource@vaultscope.de).

## License

Copyright (C) 2026 VaultScope

This project is licensed under the **GNU Affero General Public License v3.0 only (AGPL-3.0-only)**.

You are free to use, study, modify, and distribute this software under the terms of the license.

Any modified version made available to users over a network must also make its complete corresponding source code available under the AGPL-3.0 terms.

See [LICENSE](./LICENSE) for the full license text.

SPDX-License-Identifier: AGPL-3.0-only
