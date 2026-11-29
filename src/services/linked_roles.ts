
import * as storage from "../storage/discord_tokens.js";
import * as oauth from "./discord_oauth.js";

const DISCORD_API = "https://discord.com/api/v10";

interface LinkedRoleMetadata {
    [key: string]: string;
}

interface VaultyAccount {
    username: string;
    subs_active: number;
}

async function getVaultyAccount(
    discordUserId: string,
): Promise<VaultyAccount> {
    return {
        username: `${discordUserId}`,
        subs_active: 4,
    };
}

/**
 * Retrieves valid Discord OAuth tokens.
 * Automatically refreshes expired tokens.
 */
async function getValidTokens(userId: string) {
    const tokens = await storage.getDiscordTokens(userId);

    if (!tokens) {
        throw new Error(`No Discord connection found for user ${userId}`);
    }

    if (tokens.expires_at <= Date.now() + 60_000) {
        const refreshed = await oauth.refreshOAuthTokens(
            tokens.refresh_token,
        );

        const updatedTokens = {
            access_token: refreshed.access_token,
            refresh_token: refreshed.refresh_token,
            expires_at: Date.now() + refreshed.expires_in * 1000,
        };

        await storage.storeDiscordTokens(userId, updatedTokens);

        return updatedTokens;
    }

    return tokens;
}

/**
 * Pushes Vaulty account metadata to Discord.
 */
export async function updateLinkedRoleMetadata(userId: string) {
    const tokens = await getValidTokens(userId);

    const account = await getVaultyAccount(userId);

    const metadata: LinkedRoleMetadata = {
        subs_active: String(account?.subs_active ?? 0),
    };

    const response = await fetch(
        `${DISCORD_API}/users/@me/applications/${process.env.DISCORD_BOT_ID}/role-connection`,
        {
            method: "PUT",
            headers: {
                Authorization: `Bearer ${tokens.access_token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                platform_name: "Vaulty",
                platform_username: account?.username ?? "Unknown",
                metadata,
            }),
        },
    );

    if (!response.ok) {
        const error = await response.text();

        throw new Error(
            `Discord metadata update failed (${response.status}): ${error}`,
        );
    }

    return response.json();
}
