/**
 * Members' connected API keys, one row per Discord user. Only the sealed key is stored
 * (see seal.ts); the plaintext key exists in memory just for the length of a request.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { open, seal, type Keyring } from "./seal.js";

export class KeyStore {
    private readonly db: DatabaseSync;

    constructor(
        path: string,
        private readonly ring: Keyring,
    ) {
        if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
        this.db = new DatabaseSync(path);
        this.db.exec(`
            PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS connected_keys (
                discord_user_id TEXT PRIMARY KEY,
                sealed_key      TEXT NOT NULL,
                connected_at    INTEGER NOT NULL
            ) STRICT;
        `);
    }

    /** Stores (or replaces) a member's key, sealed to their Discord user ID. */
    put(discordUserId: string, apiKey: string, now = Date.now()): void {
        this.db
            .prepare(
                `INSERT INTO connected_keys (discord_user_id, sealed_key, connected_at) VALUES (?, ?, ?)
                 ON CONFLICT (discord_user_id) DO UPDATE SET sealed_key = excluded.sealed_key, connected_at = excluded.connected_at`,
            )
            .run(discordUserId, seal(apiKey, discordUserId, this.ring), now);
    }

    /** The member's key, or undefined when none is connected. Throws SealError if the row cannot be decrypted. */
    get(discordUserId: string): { apiKey: string; connectedAt: number } | undefined {
        const row = this.db.prepare("SELECT sealed_key, connected_at FROM connected_keys WHERE discord_user_id = ?").get(discordUserId) as
            | { sealed_key: string; connected_at: number }
            | undefined;
        if (!row) return undefined;
        return { apiKey: open(row.sealed_key, discordUserId, this.ring), connectedAt: row.connected_at };
    }

    /** Removes the member's key; true when one was stored. */
    delete(discordUserId: string): boolean {
        return Number(this.db.prepare("DELETE FROM connected_keys WHERE discord_user_id = ?").run(discordUserId).changes) > 0;
    }

    /** How many members have a key connected. */
    count(): number {
        return Number((this.db.prepare("SELECT COUNT(*) AS n FROM connected_keys").get() as { n: number }).n);
    }

    /** Raw sealed value, for tests. */
    sealedFor(discordUserId: string): string | undefined {
        const row = this.db.prepare("SELECT sealed_key FROM connected_keys WHERE discord_user_id = ?").get(discordUserId) as
            | { sealed_key: string }
            | undefined;
        return row?.sealed_key;
    }

    close(): void {
        this.db.close();
    }
}
