/**
 * Calls to the VaultScope storefront API made with a member's own API key (`vs_live_...`).
 * VAMOS enforces the key's permissions and channels; Vi only reads services and invoices
 * and sends power actions. The key is never logged and never leaves for another host
 * (redirects are refused, so the Authorization header cannot be forwarded).
 */

export const API_KEY_PATTERN = /^vs_live_[0-9a-fA-F]{16,120}$/;

/** Permissions the account commands use. */
export const VI_PERMISSIONS = ["services:read", "services:power", "billing:read"] as const;

export class AccountApiError extends Error {
    constructor(
        message: string,
        /** HTTP status, or undefined when VAMOS could not be reached. */
        public readonly status?: number,
    ) {
        super(message);
        this.name = "AccountApiError";
    }

    /** VAMOS no longer accepts the key (revoked, expired or unknown). */
    get invalidKey(): boolean {
        return this.status === 401;
    }

    /** The key lacks a permission or the `api` channel. */
    get forbidden(): boolean {
        return this.status === 403;
    }
}

export interface KeyInfo {
    auth_type: string;
    id: string | null;
    name: string | null;
    scopes: string[];
    /** Effective granular permissions after bundles are expanded. */
    permissions: string[];
    channels: string[];
    expires_at: string | null;
}

export type ServiceStatus = "running" | "suspended" | "pending" | "terminated";

export interface AccountService {
    id: string;
    name: string;
    status: ServiceStatus | string;
    ip: string;
    hostname: string;
    price: string;
    next_due: string | null;
    is_trial?: boolean;
    trial_ends_at?: string | null;
    cancel_at_period_end?: boolean;
    order_state?: string;
    product_category?: string | null;
    product_provider?: string | null;
    quota_gb?: number | null;
    created_at?: string;
}

export interface AccountInvoice {
    id: string;
    invoice_number: string;
    status: "pending" | "paid" | "overdue" | "void" | string;
    total: string;
    issue_date: string;
    due_date: string;
    paid_at: string | null;
}

export type PowerAction = "start" | "stop" | "restart" | "kill";
export const POWER_ACTIONS: readonly PowerAction[] = ["start", "restart", "stop", "kill"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 2 * 1024 * 1024;
const USER_AGENT = "Vi (VaultScope Discord bot; +https://vaultscope.de)";

export function isUuid(value: string): boolean {
    return UUID.test(value);
}

/**
 * One request to VaultScope. Redirects are refused, so a key can't reach another host, and
 * errors never name what was sent.
 */
export async function exchange(
    fetchImpl: typeof fetch,
    timeoutMs: number,
    url: string,
    init: RequestInit & { headers: Record<string, string> },
): Promise<{ ok: boolean; status: number; text: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        let response: Response;
        let text: string;
        try {
            response = await fetchImpl(url, {
                ...init,
                headers: { Accept: "application/json", "User-Agent": USER_AGENT, ...init.headers },
                redirect: "error",
                signal: controller.signal,
            });
            text = await response.text();
        } catch {
            throw new AccountApiError(controller.signal.aborted ? "VaultScope API timed out" : "VaultScope API unreachable");
        }
        if (Buffer.byteLength(text, "utf8") > MAX_BYTES) throw new AccountApiError("response too large", response.status);
        return { ok: response.ok, status: response.status, text };
    } finally {
        clearTimeout(timer);
    }
}

export class AccountApi {
    private readonly baseUrl: string;

    constructor(
        apiUrl: string,
        private readonly fetchImpl: typeof fetch = fetch,
        private readonly timeoutMs = 10_000,
    ) {
        this.baseUrl = apiUrl.replace(/\/+$/, "");
    }

    keyInfo(apiKey: string): Promise<KeyInfo> {
        return this.request<KeyInfo>("GET", "/storefront/api-keys/self", apiKey);
    }

    async services(apiKey: string): Promise<AccountService[]> {
        const list = await this.request<unknown>("GET", "/storefront/services", apiKey);
        return Array.isArray(list) ? (list as AccountService[]) : [];
    }

    service(apiKey: string, id: string): Promise<AccountService> {
        if (!isUuid(id)) return Promise.reject(new AccountApiError("invalid service id", 404));
        return this.request<AccountService>("GET", `/storefront/services/${id}`, apiKey);
    }

    power(apiKey: string, id: string, action: PowerAction): Promise<{ job_id?: string; status?: string }> {
        if (!isUuid(id)) return Promise.reject(new AccountApiError("invalid service id", 404));
        if (!POWER_ACTIONS.includes(action)) return Promise.reject(new AccountApiError("invalid power action", 400));
        return this.request("POST", `/storefront/services/${id}/${action}`, apiKey, {});
    }

    async invoices(apiKey: string): Promise<AccountInvoice[]> {
        const list = await this.request<unknown>("GET", "/storefront/invoices", apiKey);
        return Array.isArray(list) ? (list as AccountInvoice[]) : [];
    }

    private async request<T>(method: "GET" | "POST", path: string, apiKey: string, body?: unknown): Promise<T> {
        if (!API_KEY_PATTERN.test(apiKey)) throw new AccountApiError("not a VaultScope API key", 401);
        const { ok, status, text } = await exchange(this.fetchImpl, this.timeoutMs, `${this.baseUrl}${path}`, {
            method,
            headers: { Authorization: `Bearer ${apiKey}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        if (!ok) throw new AccountApiError(errorMessage(text, status), status);
        try {
            return (text ? JSON.parse(text) : {}) as T;
        } catch {
            throw new AccountApiError("invalid JSON from VaultScope API", status);
        }
    }
}

function errorMessage(text: string, status: number): string {
    try {
        const parsed = JSON.parse(text) as { error?: unknown; message?: unknown };
        const msg = parsed.error ?? parsed.message;
        if (typeof msg === "string" && msg.trim()) return msg.trim().slice(0, 300);
    } catch {
        // not JSON
    }
    return `VaultScope API answered HTTP ${status}`;
}
