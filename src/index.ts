
import "dotenv/config";

import { Client, GatewayIntentBits, Events } from "discord.js";
import { Hono } from "hono";
import { serve } from "@hono/node-server";

import logger from "./logger.js";
import linkedRoles from "./routes/linked_roles.js";
import { updateRoleConnectionsMetadata } from "./functions/role_connect.js";

// Initialize Hono
const app = new Hono();

// Register routes
app.route("/", linkedRoles);

// Start HTTP server
const port = Number(process.env.PORT || 3000);

const server = serve({
    fetch: app.fetch,
    port,
});

logger({
    type: "success",
    message: `HTTP server listening on port ${port}`,
    date: true,
});

// Initialize Discord bot
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
    ],
});

client.once(Events.ClientReady, async (c) => {
    logger({
        type: "success",
        message: `Logged in as ${c.user.tag}!`,
        date: true,
    });

    try {
        await updateRoleConnectionsMetadata();

        logger({
            type: "success",
            message: "Role connection metadata registered.",
            date: true,
        });
    } catch (error) {
        logger({
            type: "error",
            message: `Metadata registration failed: ${String(error)}`,
            date: true,
        });
    }
});

// Start Discord bot
client.login(process.env.DISCORD_BOT_TOKEN).catch((error) => {
    logger({
        type: "error",
        message: `Discord login failed: ${error.message}`,
        date: true,
    });

    process.exit(1);
});
