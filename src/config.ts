import { z } from "zod";

const url = (fallback: string) =>
    z
        .string()
        .trim()
        .default(fallback)
        .transform((s) => (s === "" ? fallback : s))
        .pipe(z.url({ protocol: /^https?$/ }))
        .transform((s) => s.replace(/\/+$/, ""));

const snowflake = z.string().trim().regex(/^\d{15,21}$/, "must be a Discord ID (snowflake)");

const schema = z.object({
    DISCORD_TOKEN: z.string().trim().min(1, "is required"),
    DISCORD_APP_ID: snowflake,
    DISCORD_DEV_GUILD_ID: z
        .string()
        .trim()
        .optional()
        .transform((s) => (s ? s : undefined))
        .pipe(snowflake.optional()),
    VAULTSCOPE_API_URL: url("https://api.vaultscope.de/api"),
    VAULTSCOPE_SITE_URL: url("https://vaultscope.de"),
    STATUS_PAGE_URL: url("https://status.vaultscope.de/status/vs"),
    /**
     * Where /blog reads posts; default VAULTSCOPE_API_URL. Lets a local setup show the public
     * blog (https://api.vaultscope.de/api) while everything else comes from local VAMOS.
     */
    BLOG_API_URL: z
        .string()
        .trim()
        .optional()
        .transform((s) => (s ? s.replace(/\/+$/, "") : undefined))
        .pipe(z.url({ protocol: /^https?$/ }).optional()),
    /** The site /docs searches, through its sitemap.xml. */
    DOCS_URL: url("https://docs.vaultscope.de"),
    /** The site /kb searches, through its sitemap.xml. */
    KB_URL: url("https://kb.vaultscope.de"),
    /**
     * Keyring that seals members' API keys (ML-KEM-768 + X25519). Generate one with
     * `npm run keygen`. Without it the account commands reply that they are not set up.
     */
    VI_KEYRING: z
        .string()
        .trim()
        .optional()
        .transform((s) => (s ? s : undefined)),
    /**
     * Lets /connect answer with a link to the dashboard instead of asking for a key. The same
     * value as VAMOS's VI_APP_SECRET. Without it members enter a key.
     */
    VI_APP_SECRET: z
        .string()
        .trim()
        .optional()
        .transform((s) => (s ? s : undefined))
        .pipe(z.string().min(32, "must have at least 32 characters").optional()),
    /** Where Vi keeps its SQLite file (connected keys, sealed). */
    DATA_DIR: z.string().trim().min(1).default("./data"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Config = z.infer<typeof schema>;

/** Reads and validates the environment; throws one readable error listing every problem. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
    const parsed = schema.safeParse(env);
    if (!parsed.success) {
        const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
        throw new Error(`Invalid configuration:\n${problems}`);
    }
    return parsed.data;
}

/** The parts of the configuration the commands need (no secrets). */
export interface PublicLinks {
    apiUrl: string;
    siteUrl: string;
    statusPageUrl: string;
    docsUrl: string;
    kbUrl: string;
    blogApiUrl: string;
}

export function publicLinks(
    c: Pick<Config, "VAULTSCOPE_API_URL" | "VAULTSCOPE_SITE_URL" | "STATUS_PAGE_URL" | "DOCS_URL" | "KB_URL" | "BLOG_API_URL">,
): PublicLinks {
    return {
        apiUrl: c.VAULTSCOPE_API_URL,
        siteUrl: c.VAULTSCOPE_SITE_URL,
        statusPageUrl: c.STATUS_PAGE_URL,
        docsUrl: c.DOCS_URL,
        kbUrl: c.KB_URL,
        blogApiUrl: c.BLOG_API_URL ?? c.VAULTSCOPE_API_URL,
    };
}
