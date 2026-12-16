import { readFileSync } from "node:fs";
import { MessageFlags } from "discord.js";
import { describe, expect, it } from "vitest";

import { docsReply } from "../commands/docs.js";
import { allText, toJson } from "../lib/layout.js";
import { autocompleteChoices, findExact, parseIndex, resolve, searchDocs, summaryOf } from "./search.js";

// Generated from VaultScope/src/pages/docs/search/docsIndex.ts (DOCS_INDEX and searchDocs).
const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../test/fixtures/${name}`, import.meta.url), "utf8")) as unknown;
const index = parseIndex(fixture("docs-index.json"));
const expected = fixture("docs-search-expected.json") as Record<"en" | "de", Record<string, string[]>>;
const SITE = "https://vaultscope.de";

describe("docs search", () => {
    it("loads every page of the storefront index", () => {
        expect(index.length).toBe(35);
        expect(index.every((a) => a.path.startsWith("/docs") && a.title.en && a.title.de)).toBe(true);
    });

    it.each(["en", "de"] as const)("ranks exactly like the storefront's searchDocs (%s)", (lang) => {
        for (const [query, want] of Object.entries(expected[lang])) {
            const got = searchDocs(index, query, lang).map((m) => `${m.article.path}|${m.score}|${m.article.title}`);
            expect(got, query).toEqual(want);
        }
    });

    it("finds a page by path, docs URL or full title in either language", () => {
        expect(findExact(index, "/docs/getting-started")?.path).toBe("/docs/getting-started");
        expect(findExact(index, "https://vaultscope.de/de/docs/getting-started/#steps")?.path).toBe("/docs/getting-started");
        expect(findExact(index, "Loslegen")?.path).toBe("/docs/getting-started");
        expect(findExact(index, "getting")).toBeUndefined();
    });

    it("uses the page summary, or the section texts when a page only has its label", () => {
        const overview = resolve(findExact(index, "/docs")!, "en");
        expect(summaryOf(overview)).toBe(overview.description);
        expect(summaryOf({ ...overview, description: overview.title })).toBe(overview.sections.map((s) => s.content).join(" "));
    });

    it("gives at most 25 autocomplete choices of at most 100 characters", () => {
        for (const q of ["", "a", "ocd", "zzzz-nothing"]) {
            const choices = autocompleteChoices(index, q, "en");
            expect(choices.length).toBeLessThanOrEqual(25);
            for (const c of choices) {
                expect(c.name.length).toBeLessThanOrEqual(100);
                expect(c.value.length).toBeLessThanOrEqual(100);
                expect(findExact(index, c.value)).toBeDefined();
            }
        }
        expect(autocompleteChoices(index, "", "en")[0]).toEqual({ name: "Getting started › Overview", value: "/docs" });
        expect(autocompleteChoices(index, "zzzz-nothing", "en")).toEqual([]);
    });

    it("rejects an index that isn't one (e.g. the SPA's HTML shell)", () => {
        expect(() => parseIndex("<!doctype html>")).toThrow();
        expect(() => parseIndex({ articles: [] })).toThrow();
    });
});

describe("/docs reply", () => {
    const json = (q: string, lang: "en" | "de" = "en") => toJson(docsReply(index, q, lang, SITE));
    const buttons = (nodes: ReturnType<typeof json>) =>
        JSON.stringify(nodes).match(/"style":5,"label":"[^"]*","url":"[^"]*"|"label":"[^"]*","style":5[^}]*"url":"[^"]*"/g) ?? [];

    it('is titled "Docs - <Title>" with the summary, sections and a link', () => {
        const nodes = json("/docs/getting-started");
        const text = allText(nodes);
        expect(text).toContain("## Docs - Getting started");
        expect(text).toContain("four steps");
        expect(text).toContain("📘 VaultScope Docs · Getting started");
        expect(text).toContain("(https://vaultscope.de/docs/getting-started#steps)");
        expect(JSON.stringify(nodes)).toContain('"url":"https://vaultscope.de/docs/getting-started"');
        expect(JSON.stringify(nodes)).toContain("vaultscope-mark.png");
        expect(buttons(nodes).length).toBeGreaterThan(0);
    });

    it("answers in German with /de links for German clients", () => {
        const nodes = json("getting started", "de");
        expect(allText(nodes)).toContain("## Docs - Loslegen");
        expect(JSON.stringify(nodes)).toContain('"url":"https://vaultscope.de/de/docs/getting-started"');
    });

    it("lists other matches for free text", () => {
        const text = allText(json("2fa"));
        expect(text).toContain("## Docs - Secure your account");
        expect(text).toContain("**Other matches**");
    });

    it("says so when nothing matches", () => {
        const nodes = json("zzzz-nothing");
        expect(allText(nodes)).toContain("No docs page matches");
        expect(JSON.stringify(nodes)).toContain('"url":"https://vaultscope.de/docs"');
    });

    it("uses Components V2", () => {
        expect(docsReply(index, "sftp", "en", SITE).flags).toBe(MessageFlags.IsComponentsV2);
    });
});
