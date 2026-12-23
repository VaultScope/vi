import { TtlCache } from "../lib/cache.js";
import { fetchText, type FetchOptions } from "../lib/http.js";
import log from "../logger.js";
import { parsePage, type Article } from "./page.js";

const ONE_HOUR = 60 * 60_000;
/** Sitemap dates have day precision, so an unchanged date is only trusted this long. */
const PAGE_MAX_AGE = 6 * ONE_HOUR;
const PARALLEL = 6;
const MAX_PAGES = 1000;

interface Entry {
    path: string;
    lastmod: string;
}

/** The pages listed in a sitemap. The home page is left out: it is only a list of links. */
export function parseSitemap(xml: string): Entry[] {
    const entries: Entry[] = [];
    for (const [, block] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
        const loc = /<loc>\s*([^<\s]+)\s*<\/loc>/.exec(block!)?.[1];
        if (!loc || !URL.canParse(loc)) continue;
        // Only the path is used, so a sitemap can't send Vi to another host.
        const path = new URL(loc).pathname.replace(/\/+$/, "");
        if (path) entries.push({ path, lastmod: /<lastmod>\s*([^<\s]+)/.exec(block!)?.[1] ?? "" });
    }
    if (!entries.length) throw new Error("sitemap has no pages");
    return entries.slice(0, MAX_PAGES);
}

/**
 * A searchable copy of one site: the pages come from its sitemap.xml, the text from the
 * pages themselves. Refreshed hourly; only new, changed or old pages are downloaded again.
 */
export class SiteIndex {
    private readonly cache: TtlCache<Article[]>;
    private readonly pages = new Map<string, { article: Article; lastmod: string; loadedAt: number }>();

    /** `baseUrl`: e.g. https://docs.vaultscope.de, without a trailing slash. */
    constructor(
        readonly baseUrl: string,
        private readonly http: FetchOptions = {},
        private readonly now: () => number = Date.now,
    ) {
        this.cache = new TtlCache(ONE_HOUR, () => this.load(), now);
    }

    private async load(): Promise<Article[]> {
        const entries = parseSitemap(await fetchText(`${this.baseUrl}/sitemap.xml`, "xml", this.http));
        const due = entries.filter((e) => {
            const known = this.pages.get(e.path);
            return !known || known.lastmod !== e.lastmod || this.now() - known.loadedAt >= PAGE_MAX_AGE;
        });
        let failed = 0;
        let next = 0;
        const worker = async (): Promise<void> => {
            for (let e = due[next++]; e; e = due[next++]) {
                try {
                    const article = parsePage(await fetchText(`${this.baseUrl}${e.path}`, "html", this.http), e.path);
                    if (!article) throw new Error("no article on the page");
                    this.pages.set(e.path, { article, lastmod: e.lastmod, loadedAt: this.now() });
                } catch (error) {
                    // The previous copy, if any, stays; the next refresh tries again.
                    failed++;
                    log.debug(`Could not index ${this.baseUrl}${e.path}`, error);
                }
            }
        };
        await Promise.all(Array.from({ length: PARALLEL }, worker));
        if (failed) log.warn(`${this.baseUrl}: ${failed} of ${due.length} pages could not be loaded`);

        const listed = new Set(entries.map((e) => e.path));
        for (const path of this.pages.keys()) if (!listed.has(path)) this.pages.delete(path);
        const articles = entries.flatMap((e) => this.pages.get(e.path)?.article ?? []);
        if (!articles.length) throw new Error(`no pages of ${this.baseUrl} could be loaded`);
        return articles;
    }

    /** Loads now; logs instead of throwing so startup never fails on it. */
    async warm(): Promise<void> {
        try {
            const articles = await this.cache.refresh();
            log.success(`Indexed ${articles.length} pages of ${this.baseUrl}`);
        } catch (error) {
            log.warn(`${this.baseUrl} not indexed yet`, error);
        }
    }

    /** For replies: may download. */
    get(): Promise<Article[]> {
        return this.cache.get();
    }

    /**
     * For autocomplete, which must answer within 3 seconds: the copy in memory only. A load
     * is started in the background when there is none or it is old.
     */
    current(): Article[] {
        void this.cache.get().catch(() => undefined);
        return this.cache.peek() ?? [];
    }
}
