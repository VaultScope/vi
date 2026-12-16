/**
 * Registers Vi's slash commands: to DISCORD_DEV_GUILD_ID when set (instant), otherwise
 * globally (can take up to an hour to show everywhere). Run after changing a command.
 *
 * This replaces the application's command list only. It never touches the linked-role
 * fields (role-connections metadata), which VAMOS owns.
 */
import "dotenv/config";

import { REST, Routes } from "discord.js";

import { COMMANDS } from "./commands/index.js";
import { loadConfig } from "./config.js";
import log from "./logger.js";

const config = loadConfig();
const rest = new REST({ version: "10" }).setToken(config.DISCORD_TOKEN);
const body = COMMANDS.map((c) => c.data.toJSON());

const route = config.DISCORD_DEV_GUILD_ID
    ? Routes.applicationGuildCommands(config.DISCORD_APP_ID, config.DISCORD_DEV_GUILD_ID)
    : Routes.applicationCommands(config.DISCORD_APP_ID);

try {
    const result = (await rest.put(route, { body })) as unknown[];
    log.success(
        `Registered ${result.length} command(s) ${config.DISCORD_DEV_GUILD_ID ? `in server ${config.DISCORD_DEV_GUILD_ID}` : "globally"}: ${body.map((c) => `/${c.name}`).join(" ")}`,
    );
} catch (error) {
    log.error("Registering commands failed", error);
    process.exitCode = 1;
}
