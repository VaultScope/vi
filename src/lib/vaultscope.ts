/**
 * Public VaultScope data: the storefront API (no authentication), the status page and the
 * health check. Every list is cached for a few minutes so a busy server stays far below
 * the storefront rate limit (120 requests per minute per IP).
 */
import { TtlCache } from "./cache.js";
import { fetchJson, type FetchJsonOptions } from "./http.js";

/** Prices are decimal strings in EUR, e.g. "5.99". */
export interface Product {
    id: string;
    name: string;
    category: string;
    provider: string;
    target?: string;
    specs: Record<string, unknown>;
    price: string;
    setup_fee: string;
    stock: number;
    billing_cycle: string;
    trial_days: number | null;
}

export interface OcdApp {
    slug: string;
    name: string;
    category: string;
    description: string;
    description_de?: string;
    spdx_license: string;
    license_tier?: string;
    source_code_url?: string;
    min_cpu_cores: string | number;
    min_ram_mb: number;
    min_disk_gb: number;
    featured?: boolean;
    latest_version?: string | null;
    deployable?: boolean;
    kind?: string;
    game?: { game?: string | null; variant?: string | null; eula?: string | null; min_disk_gb?: number | null; ports?: number };
    unavailable_reason?: string | null;
    compose_template?: { tier_verification?: { verified_min_tier?: string } };
}

export interface BlogPost {
    title: string;
    slug: string;
    excerpt: string;
    /** Absolute after loading (the API returns /uploads/... paths). */
    image_url?: string | null;
    tags: string[];
    published_at: string;
    author_name?: string | null;
}

export type MonitorState = "up" | "down" | "pending" | "maintenance" | "unknown";

export interface StatusGroup {
    name: string;
    monitors: Array<{ id: number; name: string; state: MonitorState; uptime24h?: number }>;
}

export interface StatusSummary {
    title: string;
    groups: StatusGroup[];
    incident?: { title: string; content: string } | undefined;
    maintenance: string[];
}

interface KumaStatusPage {
    config?: { title?: string };
    incident?: { title?: string; content?: string } | null;
    incidents?: Array<{ title?: string; content?: string }>;
    publicGroupList?: Array<{ name: string; monitorList: Array<{ id: number; name: string }> }>;
    maintenanceList?: Array<{ title?: string }>;
}

interface KumaHeartbeats {
    heartbeatList?: Record<string, Array<{ status: number }>>;
    uptimeList?: Record<string, number>;
}

const FIVE_MINUTES = 5 * 60_000;
const ONE_MINUTE = 60_000;

const KUMA_STATES: Record<number, MonitorState> = { 0: "down", 1: "up", 2: "pending", 3: "maintenance" };

export class VaultScopePublic {
    readonly products: TtlCache<Product[]>;
    readonly apps: TtlCache<OcdApp[]>;
    readonly games: TtlCache<OcdApp[]>;
    readonly blog: TtlCache<BlogPost[]>;
    readonly status: TtlCache<StatusSummary>;

    constructor(
        private readonly apiUrl: string,
        private readonly statusPageUrl: string,
        private readonly http: FetchJsonOptions = {},
        private readonly blogApiUrl: string = apiUrl,
    ) {
        this.products = new TtlCache(FIVE_MINUTES, () => this.get<Product[]>("/storefront/catalog").then((v) => asArray(v)));
        this.apps = new TtlCache(FIVE_MINUTES, () => this.get<OcdApp[]>("/storefront/ocd/apps").then((v) => asArray(v)));
        this.games = new TtlCache(FIVE_MINUTES, () => this.get<OcdApp[]>("/storefront/ocd/games").then((v) => asArray(v)));
        this.blog = new TtlCache(FIVE_MINUTES, () =>
            fetchJson<unknown>(`${this.blogApiUrl}/storefront/blog`, this.http).then((v) =>
                asArray<BlogPost>(v).map((p) => ({ ...p, image_url: absoluteUrl(p.image_url, this.blogApiUrl) })),
            ),
        );
        this.status = new TtlCache(ONE_MINUTE, () => this.loadStatus());
    }

    private get<T>(path: string): Promise<T> {
        return fetchJson<T>(`${this.apiUrl}${path}`, this.http);
    }

    /** True when VAMOS answers its health check. */
    async apiHealthy(): Promise<boolean> {
        try {
            const r = await fetchJson<{ status?: string }>(`${this.apiUrl}/health`, { ...this.http, timeoutMs: 5_000 });
            return r.status === "ok";
        } catch {
            return false;
        }
    }

    /** Uptime Kuma status page: https://host/status/<slug> -> /api/status-page/<slug>. */
    private async loadStatus(): Promise<StatusSummary> {
        const { origin, slug } = kumaPage(this.statusPageUrl);
        const [page, beats] = await Promise.all([
            fetchJson<KumaStatusPage>(`${origin}/api/status-page/${slug}`, this.http),
            fetchJson<KumaHeartbeats>(`${origin}/api/status-page/heartbeat/${slug}`, this.http),
        ]);
        return summarizeStatus(page, beats);
    }
}

/** "/uploads/blog/x.webp" -> "https://api.vaultscope.de/uploads/blog/x.webp" (origin of the API). */
export function absoluteUrl(path: string | null | undefined, apiUrl: string): string | null {
    if (!path) return null;
    try {
        return new URL(path, new URL(apiUrl).origin).toString();
    } catch {
        return null;
    }
}

function asArray<T>(v: unknown): T[] {
    return Array.isArray(v) ? (v as T[]) : [];
}

export function kumaPage(statusPageUrl: string): { origin: string; slug: string } {
    const u = new URL(statusPageUrl);
    const slug = u.pathname.split("/").filter(Boolean).pop() ?? "default";
    return { origin: u.origin, slug: encodeURIComponent(slug) };
}

export function summarizeStatus(page: KumaStatusPage, beats: KumaHeartbeats): StatusSummary {
    const groups: StatusGroup[] = (page.publicGroupList ?? []).map((g) => ({
        name: g.name,
        monitors: g.monitorList.map((m) => {
            const last = beats.heartbeatList?.[String(m.id)]?.at(-1);
            const uptime = beats.uptimeList?.[`${m.id}_24`];
            return {
                id: m.id,
                name: m.name,
                state: last ? (KUMA_STATES[last.status] ?? "unknown") : "unknown",
                ...(typeof uptime === "number" ? { uptime24h: uptime } : {}),
            };
        }),
    }));
    const raw = page.incident ?? page.incidents?.[0];
    const incident = raw?.title ? { title: raw.title, content: raw.content ?? "" } : undefined;
    return {
        title: page.config?.title ?? "Status",
        groups,
        incident,
        maintenance: (page.maintenanceList ?? []).map((m) => m.title ?? "").filter(Boolean),
    };
}
