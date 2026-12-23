/** Reads the parts Vi searches out of a page of docs.vaultscope.de or kb.vaultscope.de. */

export interface Section {
    id: string;
    title: string;
    content: string;
}

export interface Article {
    path: string;
    title: string;
    category: string;
    description: string;
    sections: Section[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(s: string): string {
    return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
        if (!name.startsWith("#")) return ENTITIES[name.toLowerCase()] ?? whole;
        const hex = name[1] === "x" || name[1] === "X";
        const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
        return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    });
}

/** Visible text of an HTML fragment, on one line. Icons are dropped. */
function textOf(html: string): string {
    const bare = html.replace(/<(svg|script|style)\b[\s\S]*?<\/\1>/gi, " ");
    // Block ends separate words; inline tags (<strong>, <code>) must not split them.
    const spaced = bare.replace(/<\/(p|li|h[1-6]|tr|td|th|pre|div|button|summary)>|<br\s*\/?>/gi, " ");
    return decode(spaced.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
}

/** The article on a page, or undefined when the page has none (e.g. an error page). */
export function parsePage(html: string, path: string): Article | undefined {
    const body = /<article>([\s\S]*?)<\/article>/.exec(html)?.[1];
    if (!body) return undefined;
    // The inline "In this article" list repeats the headings, so it is left out.
    const content = body.replace(/<div class="drop toc-inline">[\s\S]*?<\/ul><\/div><\/div><\/div>/, "");
    const title = textOf(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(content)?.[1] ?? "");
    if (!title) return undefined;

    const sections: Section[] = [];
    const headings = [...content.matchAll(/<h[23] id="([^"]+)"[^>]*>([\s\S]*?)<\/h[23]>/g)];
    headings.forEach((h, i) => {
        const end = headings[i + 1]?.index ?? content.length;
        sections.push({ id: decode(h[1]!), title: textOf(h[2]!), content: textOf(content.slice(h.index + h[0].length, end)) });
    });

    const lead = content.slice(0, headings[0]?.index ?? content.length).replace(/<h1[^>]*>[\s\S]*?<\/h1>/, "");
    return {
        path,
        title,
        category: textOf(/<p class="crumbs">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? ""),
        description: decode(/<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "") || textOf(lead),
        sections,
    };
}
