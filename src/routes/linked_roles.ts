
import { Hono } from "hono";
import {
    getCookie,
    setCookie,
    deleteCookie,
} from "hono/cookie";

import {
    createHmac,
    randomBytes,
    timingSafeEqual,
} from "node:crypto";

import * as oauth from "../services/discord_oauth.js";
import * as storage from "../storage/discord_tokens.js";
import { updateLinkedRoleMetadata } from "../services/linked_roles.js";

const app = new Hono();

const cookieSecret = process.env.COOKIE_SECRET;
const syncSecret = process.env.LINKED_ROLE_SYNC_SECRET;

if (!cookieSecret || !syncSecret) {
    throw new Error("Missing Linked Roles security configuration.");
}

function signState(state: string): string {
    return createHmac("sha256", cookieSecret!)
        .update(state)
        .digest("hex");
}

function verifyState(state: string, signature: string): boolean {
    const expected = Buffer.from(signState(state), "hex");
    const received = Buffer.from(signature, "hex");

    return (
        expected.length === received.length &&
        timingSafeEqual(expected, received)
    );
}

function isAuthorized(authorization: string | undefined): boolean {
    if (!authorization) return false;

    const expected = `Bearer ${syncSecret}`;

    if (Buffer.byteLength(authorization) !== Buffer.byteLength(expected)) {
        return false;
    }

    return timingSafeEqual(
        Buffer.from(authorization),
        Buffer.from(expected),
    );
}

/**
 * Health check
 */
app.get("/", (c) => {
    return c.json({
        status: "ok",
        service: "Vaulty Linked Roles",
    });
});

/**
 * Start Discord OAuth2 authorization.
 */
app.get("/linked-role", (c) => {
    const state = randomBytes(32).toString("hex");
    const signature = signState(state);

    setCookie(c, "linked_role_state", `${state}.${signature}`, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "Lax",
        path: "/",
        maxAge: 300,
    });

    return c.redirect(oauth.getOAuthUrl(state));
});

/**
 * Discord OAuth2 callback.
 */
app.get("/discord-oauth-callback", async (c) => {
    try {
        const code = c.req.query("code");
        const state = c.req.query("state");
        const discordError = c.req.query("error");

        if (discordError) {
            return c.text(`Discord authorization failed: ${discordError}`, 400);
        }

        if (!code || !state) {
            return c.text("Missing OAuth2 parameters.", 400);
        }

        const cookie = getCookie(c, "linked_role_state");

        deleteCookie(c, "linked_role_state", {
            path: "/",
        });

        if (!cookie) {
            return c.text("Missing OAuth2 state cookie.", 403);
        }

        const [storedState, signature] = cookie.split(".");

        if (
            !storedState ||
            !signature ||
            storedState !== state ||
            !verifyState(storedState, signature)
        ) {
            return c.text("OAuth2 state verification failed.", 403);
        }

        // Exchange authorization code for tokens.
        const tokens = await oauth.getOAuthTokens(code);

        // Verify that the requested OAuth2 permissions were granted.
        const scopes = tokens.scope.split(" ");

        if (!scopes.includes("identify") ||
            !scopes.includes("role_connections.write")) {
            return c.text("Required Discord permissions were not granted.", 403);
        }

        // Retrieve authenticated Discord user.
        const user = await oauth.getUserData(tokens.access_token);

        // Store encrypted OAuth2 tokens.
        await storage.storeDiscordTokens(user.id, {
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_at: Date.now() + tokens.expires_in * 1000,
        });

        // Push initial metadata (subs_active = 4).
        await updateLinkedRoleMetadata(user.id);

        return c.html(`
            <!DOCTYPE html>
            <html lang="en">
                <head>
                    <meta charset="UTF-8">
                    <title>Vaulty - Connected</title>
                </head>
                <body style="font-family: sans-serif; text-align: center; padding: 60px;">
                    <h1>Successfully connected!</h1>
                    <p>Your Discord account has been connected to Vaulty.</p>
                    <p>You can now return to Discord.</p>
                </body>
            </html>
        `);
    } catch (error) {
        console.error("Linked Roles callback failed:", error);

        return c.text("Failed to connect your Discord account.", 500);
    }
});

/**
 * Manually synchronize a user's metadata.
 * Intended for trusted internal requests only.
 */
app.post("/internal/linked-roles/:userId/sync", async (c) => {
    if (!isAuthorized(c.req.header("Authorization"))) {
        return c.text("Unauthorized.", 401);
    }

    try {
        const userId = c.req.param("userId");

        if (!/^\d{17,20}$/.test(userId)) {
            return c.text("Invalid Discord user ID.", 400);
        }

        const result = await updateLinkedRoleMetadata(userId);

        return c.json({
            success: true,
            userId,
            metadata: result,
        });
    } catch (error) {
        console.error("Metadata synchronization failed:", error);

        return c.json({
            success: false,
            error: "Metadata synchronization failed.",
        }, 500);
    }
});

/**
 * Disconnect a user's stored OAuth2 connection.
 */
app.delete("/internal/linked-roles/:userId", async (c) => {
    if (!isAuthorized(c.req.header("Authorization"))) {
        return c.text("Unauthorized.", 401);
    }

    const userId = c.req.param("userId");

    if (!/^\d{17,20}$/.test(userId)) {
        return c.text("Invalid Discord user ID.", 400);
    }

    await storage.deleteDiscordTokens(userId);

    return c.json({
        success: true,
        message: "Stored Discord tokens deleted.",
    });
});

export default app;
