/** Product categories, OCD tiers and display helpers shared by the catalog commands. */
import type { OcdApp, Product } from "./vaultscope.js";
import type { Lang } from "./i18n.js";

export type CategoryKey = "ocd" | "games" | "vps" | "dedicated" | "storage";

export const CATEGORIES: Record<CategoryKey, { en: string; de: string; page: string }> = {
    ocd: { en: "OCD apps", de: "OCD-Apps", page: "/deploy" },
    games: { en: "Game servers", de: "Gameserver", page: "/infrastructure/gameservers" },
    vps: { en: "Cloud VPS", de: "Cloud-VPS", page: "/infrastructure/cloud" },
    dedicated: { en: "Dedicated servers", de: "Dedizierte Server", page: "/infrastructure/dedicated" },
    storage: { en: "SFTP storage", de: "SFTP-Speicher", page: "/infrastructure/storage" },
};

export const CATEGORY_ORDER: CategoryKey[] = ["ocd", "games", "vps", "dedicated", "storage"];

/**
 * Product buckets. The category is checked before the provider: game server plans are
 * `gameserver` products on the `ocd_engine` provider, so the provider alone would call them OCD.
 */
export function categoryOf(p: Pick<Product, "category" | "provider">): CategoryKey | undefined {
    const c = p.category.trim().toLowerCase();
    const prov = p.provider.trim().toLowerCase();
    if (["game", "games", "gameserver", "gameservers", "game_server", "game_servers"].includes(c)) return "games";
    if (c === "odp" || c === "ocd" || prov === "ocd_engine" || prov === "pelican") return "ocd";
    if (c === "dedicated" || prov === "reliablesite" || prov === "hetzner_robot") return "dedicated";
    if (c === "sftp" || c === "storage" || prov === "sftpgo") return "storage";
    if (c === "vps" || c === "cloud" || prov === "hetzner_cloud") return "vps";
    return undefined;
}

export function categoryLabel(key: CategoryKey, lang: Lang): string {
    return CATEGORIES[key][lang];
}

export function price(p: Pick<Product, "price">): number {
    const n = Number.parseFloat(p.price);
    return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

/** Orderable: unlimited stock (-1) or some left. */
export function inStock(p: Pick<Product, "stock">): boolean {
    return p.stock < 0 || p.stock > 0;
}

/** One line of specs from the product's `detail` HTML (or its plain spec values). */
export function specLine(p: Pick<Product, "specs">, max = 140): string {
    const detail = p.specs?.detail;
    let parts: string[];
    if (typeof detail === "string" && detail.trim()) {
        parts = detail
            .split(/<br\s*\/?>|\r?\n/i)
            .map((s) => s.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim())
            .filter(Boolean);
    } else {
        parts = ["cpu", "ram", "memory", "disk", "storage", "location"]
            .map((k) => p.specs?.[k])
            .filter((v): v is string => typeof v === "string" && v.trim() !== "");
    }
    const line = parts.join(" · ");
    return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

export interface OcdTier {
    key: "starter" | "standard" | "pro";
    name: string;
    cpu: number;
    ramMb: number;
    diskGb: number;
    price: number;
}

/** OCD tiers (VaultScope/src/lib/ocdTiers.ts, VaultScope-MCP/src/tiers.ts); prices from the catalog when present. */
export const OCD_TIERS: readonly OcdTier[] = [
    { key: "starter", name: "Starter", cpu: 1, ramMb: 1024, diskGb: 15, price: 2.49 },
    { key: "standard", name: "Standard", cpu: 2, ramMb: 4096, diskGb: 40, price: 5.99 },
    { key: "pro", name: "Pro", cpu: 4, ramMb: 8192, diskGb: 100, price: 9.99 },
];

export function tiersWithCatalogPrices(products: readonly Product[]): OcdTier[] {
    return OCD_TIERS.map((tier) => {
        const p = products.find((x) => categoryOf(x) === "ocd" && x.target === `ocd-${tier.key}`);
        const n = p ? price(p) : Number.NaN;
        return Number.isFinite(n) ? { ...tier, price: n } : tier;
    });
}

/** Smallest tier that meets the app's verified minimum and its CPU/RAM/disk minimums. */
export function minTierFor(app: OcdApp, tiers: readonly OcdTier[] = OCD_TIERS): OcdTier | undefined {
    const verified = app.compose_template?.tier_verification?.verified_min_tier?.toLowerCase();
    const from = Math.max(0, tiers.findIndex((t) => t.key === verified));
    const cpu = Number(app.min_cpu_cores) || 0;
    return tiers.slice(from).find((t) => t.cpu >= cpu && t.ramMb >= (app.min_ram_mb || 0) && t.diskGb >= (app.min_disk_gb || 0));
}

export function specsText(cpu: number | string, ramMb: number, diskGb: number): string {
    const c = Number(cpu) || 0;
    const ram = ramMb >= 1024 ? `${+(ramMb / 1024).toFixed(1)} GB RAM` : `${ramMb} MB RAM`;
    return `${c} vCPU · ${ram} · ${diskGb} GB`;
}

/** Case-insensitive match on name/slug/category/description, best first. */
export function searchTemplates(list: readonly OcdApp[], query: string): OcdApp[] {
    const q = query.trim().toLowerCase();
    if (!q) return [...list];
    const scored = list
        .map((a) => {
            const name = a.name.toLowerCase();
            const slug = a.slug.toLowerCase();
            let score = 0;
            if (slug === q || name === q) score += 100;
            else if (name.startsWith(q) || slug.startsWith(q)) score += 60;
            else if (name.includes(q) || slug.includes(q)) score += 40;
            if (a.category?.toLowerCase().includes(q)) score += 10;
            if (a.description?.toLowerCase().includes(q) || a.description_de?.toLowerCase().includes(q)) score += 5;
            return { a, score };
        })
        .filter((x) => x.score > 0);
    return scored.sort((x, y) => y.score - x.score || x.a.name.localeCompare(y.a.name)).map((x) => x.a);
}
