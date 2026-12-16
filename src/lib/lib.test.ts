import { describe, expect, it, vi } from "vitest";

import { loadConfig, publicLinks } from "../config.js";
import { TtlCache } from "./cache.js";
import { categoryOf, minTierFor, searchTemplates, specLine } from "./catalog.js";
import { fetchJson, UpstreamError } from "./http.js";
import { langOf, sitePath } from "./i18n.js";
import { kumaPage, summarizeStatus, type OcdApp } from "./vaultscope.js";

describe("TtlCache", () => {
    it("caches, shares one load, and serves the last good value when a refresh fails", async () => {
        let now = 0;
        const load = vi.fn<() => Promise<number>>().mockResolvedValueOnce(1).mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(3);
        const cache = new TtlCache(1000, load, () => now, 100);
        const [a, b] = await Promise.all([cache.get(), cache.get()]);
        expect([a, b]).toEqual([1, 1]);
        expect(load).toHaveBeenCalledTimes(1);
        now = 2000;
        expect(await cache.get()).toBe(1); // refresh failed: stale value
        expect(load).toHaveBeenCalledTimes(2);
        now = 2050;
        expect(await cache.get()).toBe(1); // within the back-off: no new load
        expect(load).toHaveBeenCalledTimes(2);
        now = 2200;
        expect(await cache.get()).toBe(3);
    });

    it("throws when there is nothing cached yet", async () => {
        const cache = new TtlCache(1000, () => Promise.reject(new Error("down")));
        await expect(cache.get()).rejects.toThrow("down");
    });
});

describe("fetchJson", () => {
    const respond = (body: string, init: ResponseInit) => (() => Promise.resolve(new Response(body, init))) as unknown as typeof fetch;

    it("parses JSON", async () => {
        const r = await fetchJson<{ a: number }>("https://x.test/a", { fetchImpl: respond('{"a":1}', { headers: { "content-type": "application/json" } }) });
        expect(r.a).toBe(1);
    });

    it("refuses an HTML page served with status 200", async () => {
        await expect(
            fetchJson("https://x.test/docs-index.json", { fetchImpl: respond("<!doctype html>", { headers: { "content-type": "text/html" } }) }),
        ).rejects.toBeInstanceOf(UpstreamError);
    });

    it("reports HTTP errors and network failures without the body", async () => {
        await expect(fetchJson("https://x.test/a", { fetchImpl: respond("secret", { status: 500 }) })).rejects.toThrow("x.test answered HTTP 500");
        const broken = (() => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
        await expect(fetchJson("https://x.test/a", { fetchImpl: broken })).rejects.toThrow("x.test unreachable");
    });
});

describe("i18n", () => {
    it("uses German for German clients only", () => {
        expect(langOf("de")).toBe("de");
        expect(langOf("en-US")).toBe("en");
        expect(langOf(undefined)).toBe("en");
    });

    it("prefixes German links with /de", () => {
        expect(sitePath("https://vaultscope.de", "/docs/ocd", "de")).toBe("https://vaultscope.de/de/docs/ocd");
        expect(sitePath("https://vaultscope.de", "/docs/ocd", "en")).toBe("https://vaultscope.de/docs/ocd");
        expect(sitePath("https://vaultscope.de", "/", "de")).toBe("https://vaultscope.de/de");
    });
});

describe("catalog helpers", () => {
    it("buckets products by category first, then provider", () => {
        expect(categoryOf({ category: "odp", provider: "ocd_engine" })).toBe("ocd");
        expect(categoryOf({ category: "Storage", provider: "sftpgo" })).toBe("storage");
        // Live game server plans run on the OCD engine.
        expect(categoryOf({ category: "gameserver", provider: "ocd_engine" })).toBe("games");
        expect(categoryOf({ category: "", provider: "ocd_engine" })).toBe("ocd");
        expect(categoryOf({ category: "dedicated", provider: "reliablesite" })).toBe("dedicated");
    });

    it("turns the detail HTML into one spec line", () => {
        expect(specLine({ specs: { detail: "4 vCPU (Shared)<br />8 GB RAM<br/>100 GB &amp; more" } })).toBe("4 vCPU (Shared) · 8 GB RAM · 100 GB & more");
    });

    const app = (over: Partial<OcdApp>): OcdApp => ({
        slug: "x", name: "X", category: "tools", description: "", spdx_license: "MIT",
        min_cpu_cores: "1", min_ram_mb: 512, min_disk_gb: 5, ...over,
    });

    it("picks the smallest tier meeting both the minimums and the verified tier", () => {
        expect(minTierFor(app({}))?.key).toBe("starter");
        expect(minTierFor(app({ min_ram_mb: 2048 }))?.key).toBe("standard");
        expect(minTierFor(app({ compose_template: { tier_verification: { verified_min_tier: "pro" } } }))?.key).toBe("pro");
        expect(minTierFor(app({ min_ram_mb: 64_000 }))).toBeUndefined();
    });

    it("ranks app name matches first", () => {
        const list = [app({ slug: "nextcloud", name: "Nextcloud" }), app({ slug: "n8n", name: "n8n", description: "like nextcloud" })];
        expect(searchTemplates(list, "next").map((a) => a.slug)).toEqual(["nextcloud", "n8n"]);
        expect(searchTemplates(list, "nope")).toEqual([]);
    });
});

describe("status page", () => {
    it("maps an Uptime Kuma page URL to its API", () => {
        expect(kumaPage("https://status.vaultscope.de/status/vs")).toEqual({ origin: "https://status.vaultscope.de", slug: "vs" });
    });

    it("summarizes monitors from the last heartbeat", () => {
        const s = summarizeStatus(
            { config: { title: "S" }, publicGroupList: [{ name: "APIs", monitorList: [{ id: 1, name: "VAMOS" }, { id: 2, name: "MCP" }, { id: 3, name: "New" }] }] },
            { heartbeatList: { "1": [{ status: 0 }, { status: 1 }], "2": [{ status: 0 }] }, uptimeList: { "1_24": 0.999 } },
        );
        expect(s.groups[0]!.monitors.map((m) => m.state)).toEqual(["up", "down", "unknown"]);
        expect(s.groups[0]!.monitors[0]!.uptime24h).toBe(0.999);
    });
});

describe("config", () => {
    const base = { DISCORD_TOKEN: "t", DISCORD_APP_ID: "123456789012345678" };

    it("applies defaults and trims trailing slashes", () => {
        const c = loadConfig({ ...base, VAULTSCOPE_SITE_URL: "https://example.test/" });
        expect(c.VAULTSCOPE_SITE_URL).toBe("https://example.test");
        expect(c.VAULTSCOPE_API_URL).toBe("https://api.vaultscope.de/api");
        expect(c.DISCORD_DEV_GUILD_ID).toBeUndefined();
        expect(c.PORT).toBe(3000);
        expect(publicLinks(c).docsIndexUrl).toBe("https://example.test/docs-index.json");
        expect(publicLinks(loadConfig({ ...base, DOCS_INDEX_URL: "http://localhost:5173/docs-index.json" })).docsIndexUrl).toBe(
            "http://localhost:5173/docs-index.json",
        );
    });

    it("lists every problem", () => {
        expect(() => loadConfig({ DISCORD_APP_ID: "abc" })).toThrow(/DISCORD_TOKEN[\s\S]*DISCORD_APP_ID/);
    });
});

describe("escapeMd", () => {
    it("neutralises formatting but keeps plain punctuation readable", async () => {
        const { escapeMd } = await import("./embeds.js");
        expect(escapeMd("a *b* _c_ `d` ||e|| [f](g)")).toBe("a \\*b\\* \\_c\\_ \\`d\\` \\|\\|e\\|\\| \\[f\\](g)");
        expect(escapeMd("Falkenstein, DE (DE-FSN1)")).toBe("Falkenstein, DE (DE-FSN1)");
        expect(escapeMd("# title\n- item\n> quote")).toBe("\\# title\n\\- item\n\\> quote");
    });
});
