/** Search over the pages of one site. */
import type { Article, Section } from "./page.js";

export interface SearchMatch {
    article: Article;
    section?: Section;
    score: number;
}

/** Words that say nothing about the topic. Ignored unless the query is only made of them. */
const STOPWORDS = new Set("a an and are can do does for how i in is it my of on or the to what with".split(" "));

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Matches the start of a word, so "mod" finds "mods" but "on" does not find "version". */
function has(text: readonly string[], term: string): boolean {
    return text.some((w) => w.startsWith(term));
}

function termsOf(query: string): string[] {
    const all = words(query);
    const useful = all.filter((w) => !STOPWORDS.has(w));
    // "mods" should also find "mod".
    return (useful.length ? useful : all).map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

/** Best matches first. A page must match at least half of the words in the query. */
export function search(index: readonly Article[], query: string): SearchMatch[] {
    const terms = termsOf(query);
    if (!terms.length) return [];
    const phrase = words(query).join(" ");
    const results: SearchMatch[] = [];

    for (const article of index) {
        const title = words(article.title);
        const path = words(article.path);
        const name = words(article.path.slice(article.path.lastIndexOf("/") + 1));
        const category = words(article.category);
        const description = words(article.description);
        const sections = article.sections.map((s) => ({ section: s, title: words(s.title), content: words(s.content), score: 0 }));

        let score = title.join(" ").includes(phrase) ? 20 : 0;
        // The page is named after the query: /general/backups for "backup".
        if (name.join(" ").startsWith(phrase)) score += 20;
        let matched = 0;
        for (const term of terms) {
            let points = 0;
            if (has(title, term)) points += 10;
            if (has(path, term)) points += 6;
            if (has(name, term)) points += 4;
            if (has(category, term)) points += 4;
            if (has(description, term)) points += 3;
            let inSections = 0;
            for (const s of sections) {
                const p = has(s.title, term) ? 5 : has(s.content, term) ? 1 : 0;
                s.score += p;
                inSections = Math.max(inSections, p);
            }
            points += inSections;
            if (points) matched++;
            score += points;
        }
        if (matched * 2 < terms.length) continue;
        const best = sections.reduce<(typeof sections)[number] | undefined>((a, b) => (b.score > (a?.score ?? 0) ? b : a), undefined);
        results.push({ article, section: best?.section, score: score * (matched / terms.length) ** 2 });
    }
    return results.sort((a, b) => b.score - a.score);
}

/** A page picked by its path, its URL or its full title. */
export function findExact(index: readonly Article[], query: string): Article | undefined {
    const q = query.trim().toLowerCase();
    if (!q) return undefined;
    const path = q.replace(/^https?:\/\/[^/]+/, "").replace(/[#?].*$/, "").replace(/\/+$/, "");
    return index.find((a) => a.path.toLowerCase() === path) ?? index.find((a) => a.title.toLowerCase() === q);
}

export interface Choice {
    name: string;
    value: string;
}

/** Autocomplete choices (max 25, names max 100 chars): search results, or the pages in sitemap order. */
export function autocompleteChoices(index: readonly Article[], query: string): Choice[] {
    const articles = query.trim() ? search(index, query).map((m) => m.article) : index;
    return articles.slice(0, 25).map((a) => {
        const name = a.category ? `${a.category} › ${a.title}` : a.title;
        return { name: name.length <= 100 ? name : `${name.slice(0, 99)}…`, value: a.path.slice(0, 100) };
    });
}
