/** Small JSON-over-HTTPS helper: timeout, size cap, JSON content-type check, readable errors. */

export class UpstreamError extends Error {
    constructor(
        message: string,
        public readonly status?: number,
    ) {
        super(message);
        this.name = "UpstreamError";
    }
}

export interface FetchJsonOptions {
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
}

const MAX_BYTES = 4 * 1024 * 1024;
const USER_AGENT = "Vi (VaultScope Discord bot; +https://vaultscope.de)";

export async function fetchJson<T>(url: string, options: FetchJsonOptions = {}): Promise<T> {
    const fetchImpl = options.fetchImpl ?? fetch;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
    try {
        let response: Response;
        try {
            response = await fetchImpl(url, {
                headers: { Accept: "application/json", "User-Agent": USER_AGENT },
                signal: controller.signal,
            });
        } catch (error) {
            const why = controller.signal.aborted ? "timed out" : error instanceof Error ? error.message : String(error);
            throw new UpstreamError(`${hostOf(url)} unreachable: ${why}`);
        }
        const text = await response.text();
        if (Buffer.byteLength(text, "utf8") > MAX_BYTES) {
            throw new UpstreamError(`${hostOf(url)} answered with more than ${MAX_BYTES} bytes`, response.status);
        }
        if (!response.ok) {
            throw new UpstreamError(`${hostOf(url)} answered HTTP ${response.status}`, response.status);
        }
        const type = response.headers.get("content-type") ?? "";
        if (!type.includes("json")) {
            // A single-page app answers unknown paths with its HTML shell and status 200.
            throw new UpstreamError(`${hostOf(url)} answered ${type || "no content type"} instead of JSON`, response.status);
        }
        try {
            return JSON.parse(text) as T;
        } catch {
            throw new UpstreamError(`${hostOf(url)} answered invalid JSON`, response.status);
        }
    } finally {
        clearTimeout(timer);
    }
}

function hostOf(url: string): string {
    try {
        return new URL(url).host;
    } catch {
        return url;
    }
}
