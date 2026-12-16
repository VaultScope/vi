/**
 * A single cached value with a time-to-live. Concurrent callers share one in-flight load.
 * When a refresh fails the last good value is served (stale), and no new load is tried
 * for `retryMs`, so a broken upstream isn't hit on every request.
 */
export class TtlCache<T> {
    private value: T | undefined;
    private loadedAt = 0;
    private failedAt = Number.NEGATIVE_INFINITY;
    private lastError: unknown;
    private inFlight: Promise<T> | undefined;

    constructor(
        private readonly ttlMs: number,
        private readonly load: () => Promise<T>,
        private readonly now: () => number = Date.now,
        private readonly retryMs = 30_000,
    ) {}

    /** Fresh value, a new load when expired, or the stale value when loading fails. */
    async get(): Promise<T> {
        const now = this.now();
        if (this.value !== undefined && now - this.loadedAt < this.ttlMs) return this.value;
        if (now - this.failedAt < this.retryMs) {
            if (this.value !== undefined) return this.value;
            throw this.lastError;
        }
        try {
            return await this.refresh();
        } catch (error) {
            if (this.value !== undefined) return this.value;
            throw error;
        }
    }

    /** Loads now (sharing a load that is already running), ignoring TTL and back-off. */
    refresh(): Promise<T> {
        if (!this.inFlight) {
            this.inFlight = this.load()
                .then((v) => {
                    this.value = v;
                    this.loadedAt = this.now();
                    this.failedAt = Number.NEGATIVE_INFINITY;
                    return v;
                })
                .catch((error: unknown) => {
                    this.failedAt = this.now();
                    this.lastError = error;
                    throw error;
                })
                .finally(() => {
                    this.inFlight = undefined;
                });
        }
        return this.inFlight;
    }

    /** The last good value without loading, if any. */
    peek(): T | undefined {
        return this.value;
    }
}
