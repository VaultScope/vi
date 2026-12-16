/**
 * Docs search over the storefront's docs index (https://vaultscope.de/docs-index.json, built
 * from VaultScope/src/pages/docs/docsNav.ts). The ranking is a port of `searchDocs()` in
 * VaultScope/src/pages/docs/search/docsIndex.ts: keep the two in step.
 */
import type { Lang } from "../lib/i18n.js";

export type Bi = { en: string; de?: string };

export interface IndexSection {
    id: string;
    title: Bi;
    content: Bi;
}

export interface IndexArticle {
    id: string;
    title: Bi;
    category: Bi;
    path: string;
    description: Bi;
    keywords: string[];
    sections: IndexSection[];
}

export interface DocSection {
    id: string;
    title: string;
    content: string;
}

export interface DocArticle {
    id: string;
    title: string;
    category: string;
    path: string;
    description: string;
    keywords: string[];
    sections: DocSection[];
}

export interface SearchMatch {
    article: DocArticle;
    matchedSection?: DocSection;
    matchedField: "title" | "description" | "section-title" | "section-content" | "keyword";
    matchSnippet: string;
    score: number;
}

const pick = (b: Bi, lang: Lang) => (lang === "de" && b.de ? b.de : b.en);

export function resolve(a: IndexArticle, lang: Lang): DocArticle {
    return {
        id: a.id,
        title: pick(a.title, lang),
        category: pick(a.category, lang),
        path: a.path,
        description: pick(a.description, lang),
        keywords: a.keywords,
        sections: a.sections.map((s) => ({ id: s.id, title: pick(s.title, lang), content: pick(s.content, lang) })),
    };
}

/** Searches titles, descriptions, keywords and sections in both languages; results use `lang`. */
export function searchDocs(index: readonly IndexArticle[], query: string, lang: Lang = "en"): SearchMatch[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const terms = q.split(/\s+/).filter(Boolean);
    const has = (b: Bi, t: string) => b.en.toLowerCase().includes(t) || (b.de ?? "").toLowerCase().includes(t);
    const results: SearchMatch[] = [];

    for (const raw of index) {
        const article = resolve(raw, lang);
        let score = 0;
        let matchedField: SearchMatch["matchedField"] = "description";
        let snippet = article.description;
        let bestSection: DocSection | undefined;

        if (terms.every((t) => has(raw.title, t))) score += 100;
        else if (terms.some((t) => has(raw.title, t))) score += 50;
        if (score > 0) matchedField = "title";

        const kw = raw.keywords.filter((k) => terms.some((t) => k.includes(t)));
        if (raw.keywords.some((k) => k === q || (terms.length > 1 && k.includes(q)))) score += 80;
        if (kw.length) {
            score += 30 * kw.length;
            if (matchedField !== "title") matchedField = "keyword";
        }

        if (terms.some((t) => has(raw.description, t))) score += 25;

        raw.sections.forEach((sec, i) => {
            const resolved = article.sections[i]!;
            if (terms.some((t) => has(sec.title, t))) {
                score += 40;
                if (!bestSection || matchedField !== "section-title") {
                    bestSection = resolved;
                    matchedField = "section-title";
                    snippet = resolved.content;
                }
            } else if (terms.some((t) => has(sec.content, t))) {
                score += 20;
                if (!bestSection) {
                    bestSection = resolved;
                    if (matchedField !== "title") matchedField = "section-content";
                    snippet = resolved.content;
                }
            }
        });

        if (score > 0) {
            results.push({ article, ...(bestSection ? { matchedSection: bestSection } : {}), matchedField, matchSnippet: snippet, score });
        }
    }

    return results.sort((a, b) => b.score - a.score);
}

/** Exact page for a query: an autocomplete pick (the path) or a full title in either language. */
export function findExact(index: readonly IndexArticle[], query: string): IndexArticle | undefined {
    const q = query.trim().toLowerCase();
    if (!q) return undefined;
    const path = q.replace(/^https?:\/\/[^/]+/, "").replace(/^\/de(?=\/docs)/, "").replace(/[#?].*$/, "").replace(/\/+$/, "");
    return (
        index.find((a) => a.path.toLowerCase() === path) ??
        index.find((a) => a.title.en.toLowerCase() === q || (a.title.de ?? "").toLowerCase() === q)
    );
}

/**
 * The page's summary. Pages without their own summary fall back to the label in the index,
 * so use the section texts instead when the description only repeats the title.
 */
export function summaryOf(a: DocArticle): string {
    if (a.description.trim().toLowerCase() !== a.title.trim().toLowerCase()) return a.description;
    const fromSections = a.sections.map((s) => s.content).filter(Boolean).join(" ");
    return fromSections || a.description;
}

export interface Choice {
    name: string;
    value: string;
}

/**
 * Autocomplete choices (max 25, names max 100 chars): ranked search results, or the
 * pages in navigation order when nothing is typed yet.
 */
export function autocompleteChoices(index: readonly IndexArticle[], query: string, lang: Lang): Choice[] {
    const articles = query.trim()
        ? searchDocs(index, query, lang).map((m) => m.article)
        : index.map((a) => resolve(a, lang));
    return articles.slice(0, 25).map((a) => ({ name: choiceName(`${a.category} › ${a.title}`), value: a.path.slice(0, 100) }));
}

function choiceName(s: string): string {
    return s.length <= 100 ? s : `${s.slice(0, 99)}…`;
}

/** Light shape check for the downloaded index; drops malformed entries. */
export function parseIndex(raw: unknown): IndexArticle[] {
    const list = Array.isArray(raw) ? raw : (raw as { articles?: unknown } | null)?.articles;
    if (!Array.isArray(list)) throw new Error("docs index has no articles");
    const bi = (v: unknown): Bi | undefined => {
        if (typeof v === "string") return { en: v };
        const o = v as { en?: unknown; de?: unknown } | null;
        if (!o || typeof o.en !== "string") return undefined;
        return typeof o.de === "string" ? { en: o.en, de: o.de } : { en: o.en };
    };
    const out: IndexArticle[] = [];
    for (const item of list as Array<Record<string, unknown>>) {
        const title = bi(item?.title);
        const path = item?.path;
        if (!title || typeof path !== "string" || !path.startsWith("/docs")) continue;
        const sections = Array.isArray(item.sections) ? (item.sections as Array<Record<string, unknown>>) : [];
        out.push({
            id: typeof item.id === "string" ? item.id : path,
            title,
            category: bi(item.category) ?? { en: "Docs" },
            path,
            description: bi(item.description) ?? title,
            keywords: Array.isArray(item.keywords) ? item.keywords.filter((k): k is string => typeof k === "string") : [],
            sections: sections.flatMap((s) => {
                const st = bi(s?.title);
                const sc = bi(s?.content) ?? { en: "" };
                return st && typeof s.id === "string" ? [{ id: s.id, title: st, content: sc }] : [];
            }),
        });
    }
    if (out.length === 0) throw new Error("docs index is empty");
    return out;
}
