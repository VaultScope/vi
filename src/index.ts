import "dotenv/config";

import { serve } from "@hono/node-server";
import { Client, Events, GatewayIntentBits, MessageFlags, type Interaction } from "discord.js";
import { Hono } from "hono";

import { join } from "node:path";

import { Account } from "./account/index.js";
import { AccountApi } from "./account/api.js";
import { parseKeyring } from "./account/seal.js";
import { KeyStore } from "./account/store.js";
import { COMMANDS_BY_NAME } from "./commands/index.js";
import { commandOfCustomId, type Context } from "./commands/types.js";
import { loadConfig, publicLinks } from "./config.js";
import { SiteIndex } from "./docs/index.js";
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
    docs: new SiteIndex(links.docsUrl),
    kb: new SiteIndex(links.kbUrl),
    account: config.VI_KEYRING
        ? new Account(new KeyStore(join(config.DATA_DIR, "vi.sqlite"), parseKeyring(config.VI_KEYRING)), new AccountApi(links.apiUrl))
        : undefined,
};
if (ctx.account) log.info("Account commands enabled (keys sealed with ML-KEM-768 + X25519)");
else log.warn("VI_KEYRING is not set: account commands will reply that they are not set up");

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
    if (!interaction.isChatInputCommand() && !interaction.isButton() && !interaction.isModalSubmit()) return;
    const name = interaction.isChatInputCommand() ? interaction.commandName : commandOfCustomId(interaction.customId);
    const command = name ? COMMANDS_BY_NAME.get(name) : undefined;
    if (!command) return;
    const started = Date.now();
    try {
        if (interaction.isChatInputCommand()) await command.execute(interaction, ctx);
        else if (interaction.isButton()) await command.button?.(interaction, ctx);
        else await command.modal?.(interaction, ctx);
        log.debug(`${name} interaction answered in ${Date.now() - started} ms`);
    } catch (error) {
        log.error(`${name} interaction failed`, error);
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

const warmSites = () => void Promise.all([ctx.docs.warm(), ctx.kb.warm()]);
warmSites();
// Refresh hourly so new and changed pages appear without a restart.
const siteTimer = setInterval(warmSites, 60 * 60_000);
siteTimer.unref();

client.login(config.DISCORD_TOKEN).catch((error: unknown) => {
    log.error("Discord login failed", error);
    process.exit(1);
});

function shutdown(signal: string): void {
    log.info(`${signal} received, shutting down`);
    clearInterval(siteTimer);
    server.close();
    ctx.account?.store.close();
    void client.destroy().finally(() => process.exit(0));
}
process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
