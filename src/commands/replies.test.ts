import { readFileSync } from "node:fs";
import { MessageFlags } from "discord.js";
import { describe, expect, it } from "vitest";

import { parsePage } from "../docs/page.js";
import { CATEGORY_ORDER } from "../lib/catalog.js";
import type { Lang } from "../lib/i18n.js";
import { allText, countComponents, toJson, type V2Reply } from "../lib/layout.js";
import { absoluteUrl, summarizeStatus, type BlogPost, type OcdApp, type Product } from "../lib/vaultscope.js";
import { appReply } from "./apps.js";
import { searchReply } from "./docs.js";
import { gameIcon, gameReply } from "./games.js";
import { blogReply, helpReply, pricingReply, statusReply } from "./info.js";
import { productsReply } from "./products.js";

// Snapshots of the public API and status page (src/test/fixtures).
const fixture = <T>(name: string) => JSON.parse(readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), "utf8")) as T;
const products = fixture<Product[]>("api-catalog.json");
const apps = fixture<OcdApp[]>("api-ocd-apps.json");
const games = fixture<OcdApp[]>("api-ocd-games.json");
const API = "https://api.vaultscope.de/api";
const posts = fixture<BlogPost[]>("api-blog.json").map((p) => ({ ...p, image_url: absoluteUrl(p.image_url, API) }));
const status = summarizeStatus(fixture("kuma-page.json"), fixture("kuma-heartbeat.json"));
const page = (name: string, path: string) => parsePage(readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), "utf8"), path)!;
const docs = [page("docs-api-keys.html", "/api/keys"), page("kb-satisfactory-mods.html", "/satisfactory/mods")];
const SITE = "https://vaultscope.de";
const SITES = { baseUrl: "https://kb.vaultscope.de", siteUrl: SITE };
const STATUS = "https://status.vaultscope.de/status/vs";

function everyReply(lang: Lang): Array<[string, V2Reply]> {
    return [
        ["docs exact", searchReply("docs", docs, "/api/keys", lang, SITES)],
        ["docs search", searchReply("docs", docs, "mods", lang, SITES)],
        ["kb search", searchReply("kb", docs, "satisfactory mods", lang, SITES)],
        ["kb none", searchReply("kb", docs, "zzzz", lang, SITES)],
        ["products", productsReply(products, null, lang, SITE)],
        ...CATEGORY_ORDER.map((c): [string, V2Reply] => [`products ${c}`, productsReply(products, c, lang, SITE)]),
        ...apps.map((a): [string, V2Reply] => [`app ${a.slug}`, appReply(apps, products, a.slug, lang, SITE)]),
        ["app none", appReply(apps, products, "zzzz", lang, SITE)],
        ...games.map((g): [string, V2Reply] => [`game ${g.slug}`, gameReply(games, products, g.slug, lang, SITE)]),
        ["pricing", pricingReply(products, lang, SITE)],
        ["pricing offline", pricingReply([], lang, SITE)],
        ["status", statusReply(status, true, lang, STATUS)],
        ["status api down", statusReply(status, false, lang, STATUS)],
        ["blog", blogReply(posts, lang, SITE)],
        ["blog empty", blogReply([], lang, SITE)],
        ["help", helpReply(lang, { siteUrl: SITE, statusPageUrl: STATUS, docsUrl: "https://docs.vaultscope.de", kbUrl: "https://kb.vaultscope.de" })],
    ];
}

describe.each(["en", "de"] as const)("every reply (%s)", (lang) => {
    it.each(everyReply(lang))("%s fits Discord's Components V2 limits", (_name, reply) => {
        expect(reply.flags).toBe(MessageFlags.IsComponentsV2);
        const nodes = toJson(reply);
        expect(nodes).toHaveLength(1);
        expect(nodes[0]!.type).toBe(17); // container
        expect(countComponents(nodes)).toBeLessThanOrEqual(40);
        expect(allText(nodes).length).toBeLessThanOrEqual(4000);
        // Only public https images: Discord fetches them itself.
        for (const url of JSON.stringify(nodes).match(/"url":"[^"]+"/g) ?? []) expect(url).toMatch(/"url":"https:\/\//);
    });
});

describe("blog", () => {
    it("shows the latest post with its image, then four more with thumbnails", () => {
        const nodes = toJson(blogReply(posts, "en", SITE));
        const json = JSON.stringify(nodes);
        const latest = [...posts].sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
        expect(allText(nodes)).toContain(`### [${latest[0]!.title.replace(/([*_`~|[\]])/g, "\\$1")}](https://vaultscope.de/resources/blog/${latest[0]!.slug})`);
        expect(json).toContain('"type":12'); // media gallery
        expect((json.match(/"type":11/g) ?? []).length).toBeGreaterThanOrEqual(1); // thumbnails
        expect(json).toContain("https://api.vaultscope.de/uploads/blog/");
        expect(allText(nodes)).not.toContain(latest[5]?.title ?? "\u0000");
    });

    it("turns upload paths into absolute URLs on the API's origin", () => {
        expect(absoluteUrl("/uploads/blog/x.webp", API)).toBe("https://api.vaultscope.de/uploads/blog/x.webp");
        expect(absoluteUrl("https://i.example/x.png", API)).toBe("https://i.example/x.png");
        expect(absoluteUrl(null, API)).toBeNull();
    });
});

describe("games", () => {
    it("uses the game's icon from the storefront when there is one", () => {
        const mc = games.find((g) => g.game?.game === "minecraft")!;
        expect(gameIcon(mc, SITE)).toBe("https://vaultscope.de/games/minecraft.png");
        expect(gameIcon({ ...mc, game: { game: "unknown" } }, SITE)).toBe("https://vaultscope.de/logos/vaultscope-mark.png");
    });
});
