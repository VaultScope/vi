
const DISCORD_API = "https://discord.com/api/v10";
const DISCORD_OAUTH = `${DISCORD_API}/oauth2/token`;

const clientId = process.env.DISCORD_BOT_ID!;
const clientSecret = process.env.DISCORD_BOT_SECRET!;
const redirectUri = process.env.DISCORD_REDIRECT_URI!;

export function getOAuthUrl(state: string): string {
    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "identify role_connections.write",
        state,
    });

    return `https://discord.com/oauth2/authorize?${params}`;
}

export async function getOAuthTokens(code: string) {
    const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
    });

    const response = await fetch(DISCORD_OAUTH, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(`OAuth token exchange failed: ${JSON.stringify(data)}`);
    }

    return data as {
        access_token: string;
        refresh_token: string;
        expires_in: number;
        token_type: string;
        scope: string;
    };
}

export async function refreshOAuthTokens(refreshToken: string) {
    const body = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
    });

    const response = await fetch(DISCORD_OAUTH, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(`Token refresh failed: ${JSON.stringify(data)}`);
    }

    return data as {
        access_token: string;
        refresh_token: string;
        expires_in: number;
        token_type: string;
        scope: string;
    };
}

export async function getUserData(accessToken: string) {
    const response = await fetch(`${DISCORD_API}/users/@me`, {
        headers: {
            Authorization: `Bearer ${accessToken}`,
        },
    });

    if (!response.ok) {
        throw new Error("Failed to retrieve Discord user.");
    }

    return await response.json() as {
        id: string;
        username: string;
        global_name: string | null;
    };
}
