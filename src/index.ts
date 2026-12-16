import "dotenv/config";

import { serve } from "@hono/node-server";
import { Client, Events, GatewayIntentBits, MessageFlags, type Interaction } from "discord.js";
import { Hono } from "hono";

import { COMMANDS_BY_NAME } from "./commands/index.js";
import type { Context } from "./commands/types.js";
import { loadConfig, publicLinks } from "./config.js";
import { DocsIndex } from "./docs/index.js";
import { WARN_COLOR } from "./lib/embeds.js";
import { langOf, t } from "./lib/i18n.js";
import { notice } from "./lib/layout.js";
import { VaultScopePublic } from "./lib/vaultscope.js";
import log, { setLogLevel } from "./logger.js";

const config = loadConfig();
setLogLevel(config.LOG_LEVEL);

const links = publicLinks(config);
const ctx: Context = {
    links,
    api: new VaultScopePublic(links.apiUrl, links.statusPageUrl, {}, links.blogApiUrl),
    docs: new DocsIndex(links.docsIndexUrl),
};

// Only the Guilds intent: slash commands need no message content or member data.
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once(Events.ClientReady, (c) => {
    log.success(`Logged in as ${c.user.tag} in ${c.guilds.cache.size} server(s)`);
});

client.on(Events.InteractionCreate, (interaction) => {
    void handle(interaction);
});

client.on(Events.Error, (error) => log.error("Discord client error", error));
client.on(Events.ShardDisconnect, (_event, shard) => log.warn(`Shard ${shard} disconnected`));

async function handle(interaction: Interaction): Promise<void> {
    if (interaction.isAutocomplete()) {
        const command = COMMANDS_BY_NAME.get(interaction.commandName);
        try {
            await command?.autocomplete?.(interaction, ctx);
        } catch (error) {
            log.debug(`Autocomplete for /${interaction.commandName} failed`, error);
            if (!interaction.responded) await interaction.respond([]).catch(() => undefined);
        }
        return;
    }
    if (!interaction.isChatInputCommand()) return;
    const command = COMMANDS_BY_NAME.get(interaction.commandName);
    if (!command) return;
    const started = Date.now();
    try {
        await command.execute(interaction, ctx);
        log.debug(`/${interaction.commandName} answered in ${Date.now() - started} ms`);
    } catch (error) {
        log.error(`/${interaction.commandName} failed`, error);
        const reply = notice(`⚠️ ${t(langOf(interaction.locale)).unreachable}`, WARN_COLOR);
        try {
            if (interaction.deferred || interaction.replied) await interaction.editReply(reply);
            else await interaction.reply({ components: reply.components, flags: [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral] });
        } catch {
            // The interaction token may have expired; nothing more to do.
        }
    }
}

// Health endpoint for the container healthcheck: up once the gateway connection is ready.
const app = new Hono();
app.get("/health", (c) => {
    const ready = client.isReady();
    return c.json({ status: ready ? "ok" : "starting", service: "vi", ping_ms: ready ? client.ws.ping : null }, ready ? 200 : 503);
});
const server = serve({ fetch: app.fetch, port: config.PORT, hostname: "0.0.0.0" });
log.info(`Health endpoint on :${config.PORT}/health`);

void ctx.docs.warm();
// Refresh the docs index hourly so new pages appear without a restart.
const docsTimer = setInterval(() => void ctx.docs.warm(), 60 * 60_000);
docsTimer.unref();

client.login(config.DISCORD_TOKEN).catch((error: unknown) => {
    log.error("Discord login failed", error);
    process.exit(1);
});

function shutdown(signal: string): void {
    log.info(`${signal} received, shutting down`);
    clearInterval(docsTimer);
    server.close();
    void client.destroy().finally(() => process.exit(0));
}
process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
