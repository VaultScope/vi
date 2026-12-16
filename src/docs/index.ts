import { TtlCache } from "../lib/cache.js";
import { fetchJson, type FetchJsonOptions } from "../lib/http.js";
import log from "../logger.js";
import { parseIndex, type IndexArticle } from "./search.js";

const ONE_HOUR = 60 * 60_000;

/**
 * The storefront's docs index, downloaded at startup and refreshed hourly. The last good
 * copy is kept when a refresh fails.
 */
export class DocsIndex {
    private readonly cache: TtlCache<IndexArticle[]>;

    /** `indexUrl`: usually https://vaultscope.de/docs-index.json. */
    constructor(
        readonly indexUrl: string,
        http: FetchJsonOptions = {},
    ) {
        this.cache = new TtlCache(ONE_HOUR, async () => parseIndex(await fetchJson<unknown>(indexUrl, http)));
    }

    /** Loads now; logs instead of throwing so startup never fails on it. */
    async warm(): Promise<void> {
        try {
            const index = await this.cache.refresh();
            log.success(`Docs index loaded: ${index.length} pages`);
        } catch (error) {
            log.warn("Docs index not loaded yet", error);
        }
    }

    /** For replies: may download. */
    get(): Promise<IndexArticle[]> {
        return this.cache.get();
    }

    /**
     * For autocomplete, which must answer within 3 seconds: the copy in memory only. A load
     * is started in the background when there is none or it is old.
     */
    current(): IndexArticle[] {
        void this.cache.get().catch(() => undefined);
        return this.cache.peek() ?? [];
    }
}
