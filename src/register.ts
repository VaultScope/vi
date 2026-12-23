/**
 * Registers Vi's slash commands without starting the bot: to DISCORD_DEV_GUILD_ID when set,
 * otherwise globally. The bot does the same on every start, so this is rarely needed.
 */
import "dotenv/config";

import { REST } from "discord.js";

import { COMMANDS } from "./commands/index.js";
import { loadConfig } from "./config.js";
import { syncCommands } from "./lib/sync.js";
import log from "./logger.js";

const config = loadConfig();
const rest = new REST({ version: "10" }).setToken(config.DISCORD_TOKEN);

try {
    await syncCommands({
        rest,
        appId: config.DISCORD_APP_ID,
        devGuildId: config.DISCORD_DEV_GUILD_ID,
        guildIds: [],
        commands: COMMANDS.map((c) => c.data.toJSON()) as unknown as Array<Record<string, unknown>>,
    });
} catch (error) {
    log.error("Registering commands failed", error);
    process.exitCode = 1;
}
