/**
 * Account features: a member's own VaultScope API key, stored sealed, used for their
 * services and invoices. Enabled only when VI_KEYRING is configured.
 */
import { AccountApi, AccountApiError, type AccountService } from "./api.js";
import { SealError } from "./seal.js";
import type { AppSignIn } from "./signin.js";
import type { KeyStore } from "./store.js";

/** Why an account call could not run; each maps to a reply. */
export type AccountFailure =
    | { kind: "not-connected" }
    | { kind: "key-gone" }
    | { kind: "key-unreadable" }
    | { kind: "mcp-only" }
    | { kind: "forbidden"; permission: string }
    | { kind: "not-found" }
    | { kind: "slow-down" }
    | { kind: "unreachable"; cause: unknown };

export class AccountFailureError extends Error {
    constructor(readonly failure: AccountFailure) {
        super(failure.kind);
        this.name = "AccountFailureError";
    }
}

const WINDOW_MS = 60_000;
const MAX_CALLS_PER_WINDOW = 20;
const SERVICES_TTL_MS = 30_000;

export class Account {
    private readonly calls = new Map<string, number[]>();
    private readonly servicesCache = new Map<string, { at: number; list: AccountService[] }>();

    constructor(
        readonly store: KeyStore,
        readonly api: AccountApi,
        private readonly now: () => number = Date.now,
        /** Lets members connect with a link. Unset without VI_APP_SECRET: they enter a key. */
        readonly signIn?: AppSignIn,
    ) {}

    /** Per-member limit so one person can't spend the bot's shared API rate limit. */
    allow(userId: string): boolean {
        const t = this.now();
        const recent = (this.calls.get(userId) ?? []).filter((c) => t - c < WINDOW_MS);
        if (recent.length >= MAX_CALLS_PER_WINDOW) {
            this.calls.set(userId, recent);
            return false;
        }
        recent.push(t);
        this.calls.set(userId, recent);
        return true;
    }

    /** Stores a member's key in place of an older one. */
    connect(userId: string, apiKey: string): void {
        this.store.put(userId, apiKey);
        this.invalidate(userId);
    }

    /** Forgets a member's key and cached data. */
    forget(userId: string): boolean {
        this.servicesCache.delete(userId);
        return this.store.delete(userId);
    }

    /**
     * Forgets a member's key and gives the access back if it came through a link.
     * `ended` tells whether VaultScope no longer accepts the key.
     */
    async disconnect(userId: string): Promise<{ had: boolean; ended: boolean }> {
        this.signIn?.stop(userId);
        let apiKey: string | undefined;
        try {
            apiKey = this.store.get(userId)?.apiKey;
        } catch (error) {
            if (!(error instanceof SealError)) throw error;
        }
        const had = this.forget(userId);
        if (!apiKey || !this.signIn) return { had, ended: false };
        try {
            await this.signIn.giveBack(apiKey);
            await this.api.keyInfo(apiKey);
            return { had, ended: false };
        } catch (error) {
            return { had, ended: error instanceof AccountApiError && error.invalidKey };
        }
    }

    connectedAt(userId: string): number | undefined {
        try {
            return this.store.get(userId)?.connectedAt;
        } catch {
            return undefined;
        }
    }

    /**
     * Runs `fn` with the member's key and turns every failure into an AccountFailureError.
     * `permission` names what the call needs, for the "missing permission" reply.
     */
    async run<T>(userId: string, permission: string, fn: (apiKey: string) => Promise<T>): Promise<T> {
        let stored: { apiKey: string } | undefined;
        try {
            stored = this.store.get(userId);
        } catch (error) {
            if (error instanceof SealError) {
                this.forget(userId);
                throw new AccountFailureError({ kind: "key-unreadable" });
            }
            throw error;
        }
        if (!stored) throw new AccountFailureError({ kind: "not-connected" });
        if (!this.allow(userId)) throw new AccountFailureError({ kind: "slow-down" });
        try {
            return await fn(stored.apiKey);
        } catch (error) {
            throw this.translate(userId, permission, error);
        }
    }

    /** Services for autocomplete and the list, cached briefly per member. */
    async services(userId: string, fresh = false): Promise<AccountService[]> {
        const cached = this.servicesCache.get(userId);
        if (!fresh && cached && this.now() - cached.at < SERVICES_TTL_MS) return cached.list;
        const list = await this.run(userId, "services:read", (key) => this.api.services(key));
        this.servicesCache.set(userId, { at: this.now(), list });
        return list;
    }

    /** Services for autocomplete: served from the 30 s cache, so typing calls VAMOS at most once per 30 s. Never throws. */
    async servicesForAutocomplete(userId: string, waitMs = 2_000): Promise<AccountService[]> {
        // Discord drops autocomplete answers after 3 s; a slow lookup still fills the cache for the next keystroke.
        const lookup = this.services(userId).catch(() => [] as AccountService[]);
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<AccountService[]>((resolve) => {
            timer = setTimeout(() => resolve([]), waitMs);
        });
        try {
            return await Promise.race([lookup, timeout]);
        } finally {
            clearTimeout(timer);
        }
    }

    invalidate(userId: string): void {
        this.servicesCache.delete(userId);
    }

    private translate(userId: string, permission: string, error: unknown): AccountFailureError {
        if (error instanceof AccountFailureError) return error;
        if (error instanceof AccountApiError) {
            if (error.invalidKey) {
                this.forget(userId);
                return new AccountFailureError({ kind: "key-gone" });
            }
            if (error.forbidden) {
                return new AccountFailureError(/MCP server/i.test(error.message) ? { kind: "mcp-only" } : { kind: "forbidden", permission });
            }
            if (error.status === 404) return new AccountFailureError({ kind: "not-found" });
            if (error.status === 429) return new AccountFailureError({ kind: "slow-down" });
        }
        return new AccountFailureError({ kind: "unreachable", cause: error });
    }
}

export { AccountApi, AccountApiError };
