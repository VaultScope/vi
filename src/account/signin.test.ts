import { MessageFlags } from "discord.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { connect, disconnect } from "../commands/account.js";
import type { Context } from "../commands/types.js";
import { loadConfig } from "../config.js";
import { allText, toJson, type V2Reply } from "../lib/layout.js";
import { AccountApi } from "./api.js";
import { Account } from "./index.js";
import { ids } from "./replies.js";
import { generateKeyring } from "./seal.js";
import { AppSignIn } from "./signin.js";
import { KeyStore } from "./store.js";

const API = "https://api.vaultscope.de/api";
const SITE = "https://vaultscope.de";
const SECRET = "s".repeat(40);
const KEY = `vs_live_${"ab".repeat(32)}`;
const USER = "123456789012345678";
const LINK = `${SITE}/dashboard/api?action=new_key&permissions=262&key_name=Vi&key_application_connected=true&request=r1`;

/** VaultScope as Vi sees it: what `token` and the other addresses answer, in this order; the last answer stays. */
function vaultscope(routes: Record<string, Array<[number, unknown] | "away">>) {
    const asked: Array<{ path: string; form: Record<string, string>; auth?: string }> = [];
    const f = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const path = String(url).slice(API.length);
        asked.push({ path, form: Object.fromEntries(new URLSearchParams(String(init?.body ?? ""))), auth: (init?.headers as Record<string, string>).Authorization });
        const answers = routes[path] ?? [[404, {}]];
        const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
        if (answer === "away") throw new TypeError("fetch failed");
        return new Response(JSON.stringify(answer[1]), { status: answer[0] });
    });
    return { fetch: f as unknown as typeof fetch, asked, of: (path: string) => asked.filter((it) => it.path === path) };
}

const DEVICE: [number, unknown] = [200, { device_code: "secret-code", user_code: "r1", verification_uri: `${SITE}/dashboard/api`, verification_uri_complete: LINK, expires_in: 600, interval: 5 }];
const PENDING: [number, unknown] = [400, { error: "authorization_pending" }];
const GIVEN: [number, unknown] = [200, { access_token: KEY, token_type: "Bearer", scope: "services:read billing:read" }];

/** Time that passes only when somebody waits. */
function clock() {
    let now = 0;
    const waited: number[] = [];
    return {
        waited,
        now: () => now,
        wait: async (ms: number, signal: AbortSignal) => {
            await Promise.resolve();
            signal.throwIfAborted();
            waited.push(ms);
            now += ms;
        },
        /** Waits for ever, unless it is aborted. */
        never: (_ms: number, signal: AbortSignal) => new Promise((_, no) => signal.addEventListener("abort", () => no(signal.reason as Error), { once: true })),
    };
}

describe("a link to connect with", () => {
    it("asks with Vi's own secret, and gets the key after the member's yes", async () => {
        const site = vaultscope({ "/oauth/device": [DEVICE], "/oauth/token": [PENDING, "away", [429, {}], [400, { error: "slow_down" }], GIVEN] });
        const time = clock();
        const question = await new AppSignIn(API, SECRET, site.fetch, time.wait, time.now).ask(USER, "robin_h");
        expect(question).toMatchObject({ link: LINK, endsAt: 600_000 });
        expect(await question.answer).toEqual({ kind: "allowed", apiKey: KEY });
        expect(site.asked[0]!.form).toEqual({ client_id: "vi", client_secret: SECRET, scope: "services:read services:power billing:read", user_id: USER, user_name: "robin_h" });
        expect(site.of("/oauth/token")[0]!.form).toEqual({ client_id: "vi", client_secret: SECRET, grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: "secret-code" });
        // Asked to slow down, it waits five seconds longer.
        expect(time.waited).toEqual([5000, 5000, 5000, 5000, 10_000]);
    });

    it.each([
        ["access_denied", "refused"],
        ["expired_token", "expired"],
        ["invalid_grant", "expired"],
    ])("ends with %s", async (error, kind) => {
        const site = vaultscope({ "/oauth/device": [DEVICE], "/oauth/token": [PENDING, [400, { error }]] });
        const time = clock();
        const question = await new AppSignIn(API, SECRET, site.fetch, time.wait, time.now).ask(USER, "robin_h");
        expect(await question.answer).toEqual({ kind });
    });

    it("gives up when the link's time is over", async () => {
        const site = vaultscope({ "/oauth/device": [DEVICE], "/oauth/token": [PENDING] });
        const time = clock();
        const question = await new AppSignIn(API, SECRET, site.fetch, time.wait, time.now).ask(USER, "robin_h");
        expect(await question.answer).toEqual({ kind: "expired" });
        expect(site.of("/oauth/token")).toHaveLength(120);
    });

    it("waits for a member's newest link only", async () => {
        const site = vaultscope({ "/oauth/device": [DEVICE], "/oauth/token": [PENDING] });
        const signIn = new AppSignIn(API, SECRET, site.fetch, clock().never);
        const first = await signIn.ask(USER, "robin_h");
        const second = await signIn.ask(USER, "robin_h");
        const other = await signIn.ask("876543210987654321", "mia");
        expect(await first.answer).toEqual({ kind: "replaced" });
        signIn.stop(USER);
        expect(await second.answer).toEqual({ kind: "stopped" });
        signIn.stop(USER);
        signIn.stop("876543210987654321");
        expect(await other.answer).toEqual({ kind: "stopped" });
    });

    it("gives a key back that comes when nobody waits for it any more", async () => {
        const signals: AbortSignal[] = [];
        const site = vaultscope({ "/oauth/device": [DEVICE], "/oauth/token": [GIVEN], "/oauth/revoke": [[200, {}]] });
        const signIn: AppSignIn = new AppSignIn(API, SECRET, site.fetch, async (_ms, signal) => {
            signals.push(signal);
            queueMicrotask(() => signIn.stop(USER));
        });
        const question = await signIn.ask(USER, "robin_h");
        expect(await question.answer).toEqual({ kind: "stopped" });
        expect(site.of("/oauth/revoke")[0]!.form).toEqual({ token: KEY });
    });

    it("fails without a proper answer, and never names the secret", async () => {
        for (const answer of [[401, { error: "invalid_client" }], [404, {}], [200, { device_code: "x", verification_uri_complete: "javascript:alert(1)", expires_in: 600 }], "away"] as const) {
            const site = vaultscope({ "/oauth/device": [answer as [number, unknown]] });
            const error = await new AppSignIn(API, SECRET, site.fetch).ask(USER, "robin_h").catch((e: unknown) => e as Error);
            expect(error).toBeInstanceOf(Error);
            expect(String((error as Error).message)).not.toContain(SECRET);
        }
    });
});

describe("/connect and /disconnect", () => {
    const stores: KeyStore[] = [];
    afterEach(() => stores.splice(0).forEach((it) => it.close()));

    function bot(routes: Parameters<typeof vaultscope>[0], withLink = true) {
        const site = vaultscope(routes);
        const store = new KeyStore(":memory:", generateKeyring().keyring);
        stores.push(store);
        const time = clock();
        const account = new Account(store, new AccountApi(API, site.fetch), Date.now, withLink ? new AppSignIn(API, SECRET, site.fetch, time.wait, time.now) : undefined);
        return { site, store, account, ctx: { links: { siteUrl: SITE }, account } as unknown as Context };
    }

    /** An interaction that keeps what it was answered with. */
    function interaction(more: Record<string, unknown> = {}) {
        const said: string[] = [];
        const it = {
            user: { id: USER, username: "robin_h" },
            locale: "en-GB",
            deferred: false,
            replied: false,
            said,
            sent: [] as string[],
            deferReply: vi.fn(async () => void (it.deferred = true)),
            deferUpdate: vi.fn(async () => void (it.deferred = true)),
            showModal: vi.fn(async () => undefined),
            reply: vi.fn(async (r: V2Reply) => void said.push(allText(toJson(r)))),
            editReply: vi.fn(async (r: V2Reply) => {
                said.push(allText(toJson(r)));
                it.sent.push(JSON.stringify(toJson(r)));
            }),
            ...more,
        };
        return it;
    }
    const run = (command: typeof connect, it: ReturnType<typeof interaction>, ctx: Context) => command.execute(it as never, ctx);

    it("answers with a link, and says so once the member allowed the access", async () => {
        const self = { auth_type: "api_key", id: "k", name: "Vi", scopes: [], permissions: ["services:read", "billing:read"], channels: ["api"], expires_at: null };
        const { ctx, store, site } = bot({ "/oauth/device": [DEVICE], "/oauth/token": [PENDING, GIVEN], "/storefront/api-keys/self": [[200, self]] });
        const it = interaction();
        await run(connect, it, ctx);
        expect(it.deferReply).toHaveBeenCalledWith({ flags: MessageFlags.Ephemeral });
        expect(it.sent[0]).toContain(JSON.stringify(LINK));
        expect(it.said[0]).toContain("I only get access if you allow it.");
        await vi.waitFor(() => expect(it.said).toHaveLength(2));
        expect(it.said[1]).toContain("Your account is connected");
        expect(it.said[1]).toContain("❌ Start, restart");
        expect(store.get(USER)?.apiKey).toBe(KEY);
        expect(site.of("/storefront/api-keys/self")[0]!.auth).toBe(`Bearer ${KEY}`);
        expect(it.sent.join()).not.toContain(KEY);
    });

    it("connects nothing after a no, and offers a new link", async () => {
        const { ctx, store } = bot({ "/oauth/device": [DEVICE], "/oauth/token": [[400, { error: "access_denied" }]] });
        const it = interaction({ locale: "de" });
        await run(connect, it, ctx);
        await vi.waitFor(() => expect(it.said).toHaveLength(2));
        expect(it.said[1]).toContain("Du hast den Zugriff nicht erlaubt");
        expect(it.sent[1]).toContain(ids.link);
        expect(store.get(USER)).toBeUndefined();
    });

    it("keeps the way with a key: when VaultScope gives no link, and without VI_APP_SECRET", async () => {
        const { ctx } = bot({ "/oauth/device": [[404, {}]] });
        const it = interaction();
        await run(connect, it, ctx);
        expect(it.said[0]).toContain("I couldn't get a link");
        expect(it.sent[0]).toContain(ids.key);
        const click = interaction({ customId: ids.key });
        await connect.button!(click as never, ctx);
        expect(click.showModal).toHaveBeenCalledOnce();

        const old = interaction();
        await run(connect, old, bot({}, false).ctx);
        expect(old.showModal).toHaveBeenCalledOnce();
        expect(old.deferReply).not.toHaveBeenCalled();
    });

    it("ends the access at VaultScope too, and says when a key still works", async () => {
        const linked = bot({ "/oauth/revoke": [[200, {}]], "/storefront/api-keys/self": [[401, { error: "invalid api key" }]] });
        linked.store.put(USER, KEY);
        const it = interaction();
        await run(disconnect, it, linked.ctx);
        expect(linked.site.of("/oauth/revoke")[0]!.form).toEqual({ token: KEY });
        expect(it.said[0]).toContain("VaultScope no longer accepts it");
        expect(linked.store.get(USER)).toBeUndefined();

        const byHand = bot({ "/oauth/revoke": [[200, {}]], "/storefront/api-keys/self": [[200, {}]] });
        byHand.store.put(USER, KEY);
        const other = interaction();
        await run(disconnect, other, byHand.ctx);
        expect(other.said[0]).toContain("still works until you revoke it");

        // The own copy is gone even when VaultScope can't be reached.
        const away = bot({ "/oauth/revoke": ["away"] });
        away.store.put(USER, KEY);
        const third = interaction();
        await run(disconnect, third, away.ctx);
        expect(third.said[0]).toContain("still works until you revoke it");
        expect(away.store.get(USER)).toBeUndefined();
    });
});

describe("VI_APP_SECRET", () => {
    const base = { DISCORD_TOKEN: "x", DISCORD_APP_ID: USER };
    it("is optional, but not short", () => {
        expect(loadConfig(base).VI_APP_SECRET).toBeUndefined();
        expect(loadConfig({ ...base, VI_APP_SECRET: " " }).VI_APP_SECRET).toBeUndefined();
        expect(loadConfig({ ...base, VI_APP_SECRET: SECRET }).VI_APP_SECRET).toBe(SECRET);
        expect(() => loadConfig({ ...base, VI_APP_SECRET: "short" })).toThrow(/VI_APP_SECRET: must have at least 32 characters/);
    });
});
