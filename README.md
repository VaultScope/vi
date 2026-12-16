# Vi

Vi is VaultScope's Discord bot. It answers questions about VaultScope in English or German (it follows each member's Discord language):

| Command | What it does |
|---|---|
| `/docs query` | Searches every docs page (autocomplete on titles) and replies with **Docs - &lt;page title&gt;**, a link to the page, its summary and its sections |
| `/products [category]` | Products and starting prices, or the plans of one category |
| `/apps app` | An OCD app: licence, smallest tier, minimum specs, version |
| `/games game` | A game server type: minimums and the smallest plan that runs it |
| `/pricing` | OCD tiers and prices |
| `/status` | Live status from [status.vaultscope.de](https://status.vaultscope.de/status/vs) plus the API health check |
| `/blog` | The five latest blog posts |
| `/help` | Commands and links |

Vi only reads public data (the storefront API, `vaultscope.de/docs-index.json` and the status page). It has no access to accounts, and it keeps no data.

## Linked roles are not Vi's job

Discord linked roles (OCD/VPS/dedicated/SFTP/game-server counts, plus the Verified Customer and Partner roles) are run by **VAMOS** (`VaultScope-API/crates/api/src/discord_roles.rs`) and configured in CAMOS → Settings → Discord. Vi runs as the bot user of **the same Discord application**, but it never registers linked-role fields. **Do not** change these in the Developer Portal for Vi:

- the Linked Roles Verification URL (`https://vaultscope.de/discord/link`), or
- the OAuth2 redirect (`https://vaultscope.de/dashboard/discord/callback`).

CAMOS "Check setup" verifies both.

## Requirements

- Node.js 22 or newer
- The VaultScope Discord application's ID and bot token (the same token CAMOS has)

## Set-up

```powershell
git clone https://github.com/VaultScope/vi.git
cd vi
npm install
Copy-Item .env.example .env   # then fill in DISCORD_TOKEN and DISCORD_APP_ID
```

Vi needs no privileged gateway intents. If the bot isn't on the server yet, invite it with the scopes `bot applications.commands`. Vi's commands need no permissions. The bot role still needs **Manage Roles** for VAMOS's role sync.

Register the slash commands after any command change:

```powershell
npm run register
```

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
| `VAULTSCOPE_SITE_URL` | `https://vaultscope.de` | Links and `docs-index.json` |
| `STATUS_PAGE_URL` | `https://status.vaultscope.de/status/vs` | Uptime Kuma status page |
| `BLOG_API_URL` | `VAULTSCOPE_API_URL` | Where `/blog` reads posts, e.g. the public API when running against a local VAMOS without posts |
| `DOCS_INDEX_URL` | `<VAULTSCOPE_SITE_URL>/docs-index.json` | Where `/docs` reads its index (links still use the site URL), e.g. `http://localhost:5173/docs-index.json` |
| `PORT` | `3000` | `GET /health` for the container healthcheck |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |

## Docker

```powershell
docker compose up -d --build
docker compose run --rm vi node dist/register.js   # register commands
```

The health endpoint is published on `127.0.0.1:3005`. It returns 200 once the bot is connected to Discord.

## Contact

For any questions about this project, contact us at [opensource@vaultscope.de](mailto:opensource@vaultscope.de).

## License

Copyright (C) 2026 VaultScope

This project is licensed under the **GNU Affero General Public License v3.0 only (AGPL-3.0-only)**.

You are free to use, study, modify, and distribute this software under the terms of the license.

Any modified version made available to users over a network must also make its complete corresponding source code available under the AGPL-3.0 terms.

See [LICENSE](./LICENSE) for the full license text.

SPDX-License-Identifier: AGPL-3.0-only
