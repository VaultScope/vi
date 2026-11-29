
import {
    createCipheriv,
    createDecipheriv,
    randomBytes,
} from "node:crypto";

export interface DiscordTokens {
    access_token: string;
    refresh_token: string;
    expires_at: number;
}

const tokenStore = new Map<string, string>();

function getEncryptionKey(): Buffer {
    const secret = process.env.LINKED_ROLE_ENCRYPTION_KEY;

    if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
        throw new Error(
            "LINKED_ROLE_ENCRYPTION_KEY must be a 64-character hex string."
        );
    }

    return Buffer.from(secret, "hex");
}

function encrypt(data: DiscordTokens): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);

    const encrypted = Buffer.concat([
        cipher.update(JSON.stringify(data), "utf8"),
        cipher.final(),
    ]);

    const authTag = cipher.getAuthTag();

    return Buffer.concat([
        iv,
        authTag,
        encrypted,
    ]).toString("base64");
}

function decrypt(payload: string): DiscordTokens {
    const buffer = Buffer.from(payload, "base64");

    if (buffer.length < 29) {
        throw new Error("Invalid encrypted token payload.");
    }

    const iv = buffer.subarray(0, 12);
    const authTag = buffer.subarray(12, 28);
    const encrypted = buffer.subarray(28);

    const decipher = createDecipheriv(
        "aes-256-gcm",
        getEncryptionKey(),
        iv,
    );

    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([
        decipher.update(encrypted),
        decipher.final(),
    ]);

    return JSON.parse(decrypted.toString("utf8")) as DiscordTokens;
}

export async function storeDiscordTokens(
    userId: string,
    tokens: DiscordTokens,
): Promise<void> {
    tokenStore.set(userId, encrypt(tokens));
}

export async function getDiscordTokens(
    userId: string,
): Promise<DiscordTokens | null> {
    const encrypted = tokenStore.get(userId);

    if (!encrypted) {
        return null;
    }

    return decrypt(encrypted);
}

export async function deleteDiscordTokens(
    userId: string,
): Promise<void> {
    tokenStore.delete(userId);
}

export async function hasDiscordConnection(
    userId: string,
): Promise<boolean> {
    return tokenStore.has(userId);
}
