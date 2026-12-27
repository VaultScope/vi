/**
 * /connect with a link (RFC 8628). Vi asks VaultScope for access, the member answers in their
 * dashboard, and only after a yes does VaultScope hand out a key. Vi's own secret
 * (VI_APP_SECRET) is only good for asking: it opens no account.
 */
import { setTimeout as sleep } from "node:timers/promises";

import { API_KEY_PATTERN, AccountApiError, VI_PERMISSIONS, exchange } from "./api.js";

export type Answer =
    | { kind: "allowed"; apiKey: string }
    | { kind: "refused" }
    | { kind: "expired" }
    /** The member asked for a newer link. */
    | { kind: "replaced" }
    /** The member connected in another way, or disconnected. */
    | { kind: "stopped" };

export interface Question {
    /** The page where the member answers. Only for them. */
    link: string;
    /** Until when, in ms. */
    endsAt: number;
    /** Settles once and never rejects. */
    answer: Promise<Answer>;
}

/** Waits until the time is over, or rejects once `signal` is aborted. */
type Wait = (ms: number, signal: AbortSignal) => Promise<unknown>;

const TIMEOUT_MS = 10_000;

export class AppSignIn {
    private readonly baseUrl: string;
    /** Whose links are open. */
    private readonly open = new Map<string, AbortController>();

    constructor(
        apiUrl: string,
        private readonly secret: string,
        private readonly fetchImpl: typeof fetch = fetch,
        private readonly wait: Wait = (ms, signal) => sleep(ms, undefined, { signal, ref: false }),
        private readonly now: () => number = Date.now,
    ) {
        this.baseUrl = apiUrl.replace(/\/+$/, "");
    }

    /** Gets a link for a member. An older one of theirs stops working. */
    async ask(userId: string, userName: string): Promise<Question> {
        const { status, data } = await this.post("/oauth/device", {
            ...this.itself(),
            scope: VI_PERMISSIONS.join(" "),
            user_id: userId,
            user_name: userName,
        });
        const { device_code: code, verification_uri_complete: link, expires_in: seconds, interval } = data;
        if (status !== 200 || typeof code !== "string" || typeof link !== "string" || !/^https?:\/\//.test(link) || typeof seconds !== "number") {
            throw new AccountApiError(`VaultScope gave no link: ${typeof data.error === "string" ? data.error : `HTTP ${status}`}`, status);
        }
        this.stop(userId, "replaced");
        const mine = new AbortController();
        this.open.set(userId, mine);
        const endsAt = this.now() + seconds * 1000;
        const answer = this.poll(code, (typeof interval === "number" ? interval : 5) * 1000, endsAt, mine.signal).finally(() => {
            if (this.open.get(userId) === mine) this.open.delete(userId);
        });
        return { link, endsAt, answer };
    }

    /** Nobody waits for the member's open link any more. */
    stop(userId: string, kind: "replaced" | "stopped" = "stopped"): void {
        this.open.get(userId)?.abort({ kind } satisfies Answer);
        this.open.delete(userId);
    }

    /** Ends the access that a key gives, if it came through a link. Keys that members made themselves stay. */
    async giveBack(apiKey: string): Promise<void> {
        const { status } = await this.post("/oauth/revoke", { token: apiKey });
        if (status !== 200) throw new AccountApiError(`VaultScope didn't take the key back: HTTP ${status}`, status);
    }

    private async poll(code: string, every: number, endsAt: number, signal: AbortSignal): Promise<Answer> {
        while (this.now() < endsAt) {
            try {
                await this.wait(every, signal);
            } catch {
                return signal.reason as Answer;
            }
            let got;
            try {
                got = await this.post("/oauth/token", { ...this.itself(), grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: code });
            } catch {
                continue; // VaultScope is away for a moment. The link still works.
            }
            const apiKey = got.data.access_token;
            if (typeof apiKey === "string" && API_KEY_PATTERN.test(apiKey)) {
                if (!signal.aborted) return { kind: "allowed", apiKey };
                await this.giveBack(apiKey).catch(() => undefined);
            }
            if (signal.aborted) return signal.reason as Answer;
            switch (got.data.error) {
                case "access_denied":
                    return { kind: "refused" };
                case "expired_token":
                case "invalid_grant":
                    return { kind: "expired" };
                case "slow_down":
                    every += 5_000;
            }
        }
        return { kind: "expired" };
    }

    private itself(): Record<string, string> {
        return { client_id: "vi", client_secret: this.secret };
    }

    private async post(path: string, form: Record<string, string>): Promise<{ status: number; data: Record<string, unknown> }> {
        const { status, text } = await exchange(this.fetchImpl, TIMEOUT_MS, `${this.baseUrl}${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams(form).toString(),
        });
        try {
            return { status, data: (JSON.parse(text) ?? {}) as Record<string, unknown> };
        } catch {
            return { status, data: {} };
        }
    }
}
