import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { searchReply } from "../commands/docs.js";
import { allText, toJson } from "../lib/layout.js";
import { SiteIndex, parseSitemap } from "./index.js";
import { parsePage, type Article } from "./page.js";
import { autocompleteChoices, findExact, search } from "./search.js";

// Built pages and the sitemap of the two sites.
const fixture = (name: string) => readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), "utf8");
const mods = parsePage(fixture("kb-satisfactory-mods.html"), "/satisfactory/mods")!;
const keys = parsePage(fixture("docs-api-keys.html"), "/api/keys")!;
const page = (path: string, title: string, content = ""): Article => ({
    path,
    title,
    category: "Test",
    description: content,
    sections: [],
});
const index = [keys, mods, page("/minecraft/mods", "Install mods (Fabric, Forge, NeoForge)"), page("/rust/admin", "Admins and RCON", "version on")];
const BASE = "https://kb.vaultscope.de";

describe("parsePage", () => {
    it("reads title, category, description and sections", () => {
        expect(mods.title).toBe("Install mods on Satisfactory");
        expect(mods.category).toBe("Satisfactory");
        expect(mods.description).toContain("Satisfactory Mod Manager");
        expect(mods.sections.map((s) => s.id)).toEqual([
            "before-you-start", "add-your-server-to-the-mod-manager", "install", "mod-settings", "after-a-game-update",
        ]);
        expect(mods.sections[2]!.content).toContain("the same mods in the same versions");
        expect(keys.title).toBeTruthy();
        expect(JSON.stringify([mods, keys])).not.toMatch(/<[a-z/]|&amp;|&#39;/);
    });

    it("skips pages without an article", () => {
        expect(parsePage("<!doctype html><h1>Not found</h1>", "/nope")).toBeUndefined();
    });
});

describe("search", () => {
    it("puts the page about all the words first, ignoring filler words", () => {
        expect(search(index, "how do I install mods on satisfactory")[0]?.article.path).toBe("/satisfactory/mods");
        expect(search(index, "api keys")[0]?.article.path).toBe("/api/keys");
    });

    it("matches word starts only and needs half of the words", () => {
        expect(search(index, "ers")).toEqual([]);
        expect(search(index, "satisfactory zzzz qqqq")).toEqual([]);
        expect(search(index, "   ")).toEqual([]);
    });

    it("points to the section that matches best", () => {
        expect(search([mods], "mod settings")[0]?.section?.id).toBe("mod-settings");
    });

    it("finds a page by path, URL or full title", () => {
        expect(findExact(index, "/satisfactory/mods")).toBe(mods);
        expect(findExact(index, `${BASE}/satisfactory/mods/#install`)).toBe(mods);
        expect(findExact(index, "install mods on satisfactory")).toBe(mods);
        expect(findExact(index, "install")).toBeUndefined();
    });

    it("offers autocomplete choices that resolve", () => {
        for (const q of ["", "mods", "zzzz"]) {
            for (const c of autocompleteChoices(index, q)) expect(findExact(index, c.value)).toBeDefined();
        }
        expect(autocompleteChoices(index, "")).toHaveLength(index.length);
        expect(autocompleteChoices(index, "zzzz")).toEqual([]);
    });
});

describe("search reply", () => {
    const links = { baseUrl: BASE, siteUrl: "https://vaultscope.de" };

    it("links the page and its matching section", () => {
        const json = JSON.stringify(toJson(searchReply("kb", index, "satisfactory mod settings", "en", links)));
        expect(json).toContain("Knowledgebase - Install mods on Satisfactory");
        expect(json).toContain(`"url":"${BASE}/satisfactory/mods#mod-settings"`);
    });

    it("uses German labels and says when nothing matches", () => {
        const text = allText(toJson(searchReply("kb", index, "zzzz", "de", links)));
        expect(text).toContain("Kein Artikel passt zu");
    });
});

describe("SiteIndex", () => {
    const sitemap = (...paths: string[]) =>
        `<urlset>${["/", ...paths].map((p) => `<url><loc>${BASE}${p}</loc><lastmod>2026-12-23</lastmod></url>`).join("")}</urlset>`;

    /** A fake site; `requests` records what was downloaded. */
    function site(pages: Record<string, string>) {
        const requests: string[] = [];
        const state = { pages, sitemap: sitemap(...Object.keys(pages)), clock: 0 };
        const fetchImpl = (async (input: string | URL | Request) => {
            const path = new URL(String(input)).pathname;
            requests.push(path);
            const isMap = path === "/sitemap.xml";
            const body = isMap ? state.sitemap : state.pages[path];
            return new Response(body ?? "gone", { status: body ? 200 : 404, headers: { "content-type": isMap ? "application/xml" : "text/html" } });
        }) as typeof fetch;
        return { state, requests, index: new SiteIndex("http://localhost:4001", { fetchImpl }, () => state.clock) };
    }
    const html = (title: string) => `<article><h1>${title}</h1><p>Text.</p></article>`;

    it("reads the real sitemap, without the home page and other hosts", () => {
        const entries = parseSitemap(fixture("kb-sitemap.xml"));
        expect(entries.length).toBeGreaterThan(50);
        expect(entries.every((e) => e.path.startsWith("/") && e.path !== "/")).toBe(true);
        expect(parseSitemap("<url><loc>https://evil.example/a</loc></url>")).toEqual([{ path: "/a", lastmod: "" }]);
        expect(() => parseSitemap("<!doctype html>")).toThrow();
    });

    it("downloads each page once, then only what is old, new or changed", async () => {
        const s = site({ "/a": html("A"), "/b": html("B") });
        expect((await s.index.get()).map((a) => a.title)).toEqual(["A", "B"]);
        expect(s.requests.sort()).toEqual(["/a", "/b", "/sitemap.xml"]);

        s.requests.length = 0;
        s.state.clock += 61 * 60_000;
        s.state.pages["/c"] = html("C");
        s.state.sitemap = sitemap("/a", "/c");
        expect((await s.index.get()).map((a) => a.title)).toEqual(["A", "C"]);
        expect(s.requests.sort()).toEqual(["/c", "/sitemap.xml"]);
    });

    it("keeps the old copy of a page that fails", async () => {
        const s = site({ "/a": html("A") });
        await s.index.get();
        delete s.state.pages["/a"];
        s.state.clock += 7 * 60 * 60_000;
        expect((await s.index.get()).map((a) => a.title)).toEqual(["A"]);
    });
});
