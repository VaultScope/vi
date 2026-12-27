import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MessageFlags } from "discord.js";
import { describe, expect, it, vi } from "vitest";

import { allText, countComponents, toJson, type V2Reply } from "../lib/layout.js";
import type { Lang } from "../lib/i18n.js";
import { failureReply } from "../commands/account.js";
import { AccountApi, AccountApiError, type AccountInvoice, type AccountService, type KeyInfo } from "./api.js";
import { Account, AccountFailureError, type AccountFailure } from "./index.js";
import {
    confirmReply,
    connectedReply,
    dashboardUrl,
    disconnectedReply,
    extraPermissions,
    ids,
    invoicesReply,
    linkReply,
    permissionsReply,
    powerActionsFor,
    serviceReply,
    servicesListReply,
} from "./replies.js";
import { SealError, generateKeyring, open, parseKeyring, seal } from "./seal.js";
import { KeyStore } from "./store.js";

const KEY = "vs_live_0123456789abcdef0123456789abcdef";
const USER = "123456789012345678";
const OTHER = "876543210987654321";
const SITE = "https://vaultscope.de";
const API = "https://api.vaultscope.de/api";
const SVC_ID = "6f1c2b9e-1d2a-4c3b-9a8e-0123456789ab";

const ring = generateKeyring();

describe("seal (ML-KEM-768 + X25519, AES-256-GCM)", () => {
    it("round-trips a key for its owner", () => {
        const record = seal(KEY, USER, ring.keyring);
        expect(record.startsWith(`vi1.${ring.keyring.id}.`)).toBe(true);
        expect(record).not.toContain(KEY);
        expect(open(record, USER, ring.keyring)).toBe(KEY);
    });

    it("uses fresh randomness for every record", () => {
        expect(seal(KEY, USER, ring.keyring)).not.toBe(seal(KEY, USER, ring.keyring));
    });

    it("refuses a record moved to another user", () => {
        const record = seal(KEY, USER, ring.keyring);
        expect(() => open(record, OTHER, ring.keyring)).toThrow(SealError);
    });

    it("refuses tampered parts", () => {
        const parts = seal(KEY, USER, ring.keyring).split(".");
        for (const i of [2, 3, 4, 5]) {
            const changed = [...parts];
            const bytes = Buffer.from(changed[i]!, "base64url");
            bytes[0] = bytes[0]! ^ 1;
            changed[i] = bytes.toString("base64url");
            expect(() => open(changed.join("."), USER, ring.keyring), `part ${i}`).toThrow(SealError);
        }
    });

    it("refuses a record from another keyring", () => {
        const record = seal(KEY, USER, generateKeyring().keyring);
        expect(() => open(record, USER, ring.keyring)).toThrow(/another keyring/);
    });

    it("reads the keyring back from its VI_KEYRING value", () => {
        const parsed = parseKeyring(ring.value);
        expect(parsed.id).toBe(ring.keyring.id);
        expect(open(seal(KEY, USER, ring.keyring), USER, parsed)).toBe(KEY);
        expect(() => parseKeyring("v1.abc")).toThrow(SealError);
        expect(() => parseKeyring("v1.AAAA.BBBB")).toThrow(SealError);
    });
});

describe("KeyStore", () => {
    it("stores only the sealed key and deletes it", () => {
        const store = new KeyStore(":memory:", ring.keyring);
        expect(store.get(USER)).toBeUndefined();
        store.put(USER, KEY, 1000);
        expect(store.sealedFor(USER)).not.toContain(KEY);
        expect(store.get(USER)).toEqual({ apiKey: KEY, connectedAt: 1000 });
        store.put(USER, `${KEY}ff`, 2000);
        expect(store.get(USER)?.apiKey).toBe(`${KEY}ff`);
        expect(store.delete(USER)).toBe(true);
        expect(store.delete(USER)).toBe(false);
        store.close();
    });
});

function fakeFetch(status: number, body: unknown) {
    return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
}

describe("AccountApi", () => {
    it("sends the key as a bearer token, never follows redirects", async () => {
        const f = fakeFetch(200, []);
        await new AccountApi(API, f as unknown as typeof fetch).services(KEY);
        const [url, init] = f.mock.calls[0]!;
        expect(url).toBe(`${API}/storefront/services`);
        expect((init!.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
        expect(init!.redirect).toBe("error");
    });

    it("posts power actions to the service", async () => {
        const f = fakeFetch(200, { job_id: "j", status: "queued" });
        await new AccountApi(API, f as unknown as typeof fetch).power(KEY, SVC_ID, "restart");
        expect(f.mock.calls[0]![0]).toBe(`${API}/storefront/services/${SVC_ID}/restart`);
        expect(f.mock.calls[0]![1]!.method).toBe("POST");
    });

    it("rejects malformed keys and ids without calling VAMOS", async () => {
        const f = fakeFetch(200, {});
        const api = new AccountApi(API, f as unknown as typeof fetch);
        await expect(api.services("not-a-key")).rejects.toBeInstanceOf(AccountApiError);
        await expect(api.service(KEY, "../admin")).rejects.toBeInstanceOf(AccountApiError);
        expect(f).not.toHaveBeenCalled();
    });

    it("reports VAMOS errors with status, without the key", async () => {
        const f = fakeFetch(401, { error: "invalid api key" });
        const err = await new AccountApi(API, f as unknown as typeof fetch).keyInfo(KEY).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(AccountApiError);
        expect((err as AccountApiError).invalidKey).toBe(true);
        expect(String((err as Error).message)).not.toContain(KEY);
    });
});

function accountWith(fetchImpl: ReturnType<typeof fakeFetch>, now = () => 0) {
    const store = new KeyStore(":memory:", ring.keyring);
    return { store, account: new Account(store, new AccountApi(API, fetchImpl as unknown as typeof fetch), now) };
}

async function failureOf(p: Promise<unknown>): Promise<AccountFailure> {
    const err = await p.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AccountFailureError);
    return (err as AccountFailureError).failure;
}

describe("Account", () => {
    it("asks members without a key to connect", async () => {
        const { account } = accountWith(fakeFetch(200, []));
        expect((await failureOf(account.services(USER))).kind).toBe("not-connected");
    });

    it("forgets a key VAMOS no longer accepts", async () => {
        const { account, store } = accountWith(fakeFetch(401, { error: "revoked" }));
        store.put(USER, KEY);
        expect((await failureOf(account.services(USER))).kind).toBe("key-gone");
        expect(store.get(USER)).toBeUndefined();
    });

    it("tells MCP-only keys from missing permissions", async () => {
        const mcp = accountWith(fakeFetch(403, { error: "This API key is restricted to the VaultScope MCP server and cannot call the REST API directly." }));
        mcp.store.put(USER, KEY);
        expect((await failureOf(mcp.account.services(USER))).kind).toBe("mcp-only");
        const perm = accountWith(fakeFetch(403, { error: "This API key does not have the permission required for this request." }));
        perm.store.put(USER, KEY);
        expect(await failureOf(perm.account.run(USER, "billing:read", (k) => perm.account.api.invoices(k)))).toEqual({
            kind: "forbidden",
            permission: "billing:read",
        });
    });

    it("forgets a key it can no longer decrypt (keyring replaced)", async () => {
        const file = join(mkdtempSync(join(tmpdir(), "vi-test-")), "vi.sqlite");
        const before = new KeyStore(file, generateKeyring().keyring);
        before.put(USER, KEY);
        before.close();
        const store = new KeyStore(file, ring.keyring);
        const account = new Account(store, new AccountApi(API, fakeFetch(200, []) as unknown as typeof fetch));
        expect((await failureOf(account.services(USER))).kind).toBe("key-unreadable");
        expect(store.sealedFor(USER)).toBeUndefined();
        store.close();
    });

    it("limits each member to 20 calls a minute", async () => {
        let t = 0;
        const { account, store } = accountWith(fakeFetch(200, []), () => t);
        store.put(USER, KEY);
        for (let i = 0; i < 20; i++) await account.run(USER, "services:read", (k) => account.api.services(k));
        expect((await failureOf(account.run(USER, "services:read", (k) => account.api.services(k)))).kind).toBe("slow-down");
        t = 61_000;
        await expect(account.run(USER, "services:read", (k) => account.api.services(k))).resolves.toEqual([]);
    });

    it("caches the service list briefly for autocomplete", async () => {
        let t = 0;
        const f = fakeFetch(200, []);
        const { account, store } = accountWith(f, () => t);
        store.put(USER, KEY);
        await account.servicesForAutocomplete(USER);
        await account.servicesForAutocomplete(USER);
        expect(f).toHaveBeenCalledTimes(1);
        t = 31_000;
        await account.servicesForAutocomplete(USER);
        expect(f).toHaveBeenCalledTimes(2);
    });
});

// -- Replies -----------------------------------------------------------------------------

const info: KeyInfo = {
    auth_type: "api_key",
    id: "k1",
    name: "Discord",
    scopes: ["full"],
    permissions: ["account:read", "billing:pay", "billing:read", "orders:create", "services:power", "services:read"],
    channels: ["api"],
    expires_at: "2027-06-01T00:00:00Z",
};

function service(i: number, extra: Partial<AccountService> = {}): AccountService {
    return {
        id: SVC_ID.replace(/ab$/, (i % 100).toString().padStart(2, "0")),
        name: `Server **${i}**`,
        status: "running",
        ip: `10.0.0.${i}`,
        hostname: `srv${i}.vaultscope.cloud`,
        price: "5.99",
        next_due: "2027-01-15T00:00:00Z",
        product_category: ["vps", "dedicated", "odp", "gameserver", "sftp"][i % 5]!,
        product_provider: ["hetzner_cloud", "reliablesite", "ocd_engine", "ocd_engine", "sftpgo"][i % 5]!,
        ...extra,
    };
}

const invoices: AccountInvoice[] = Array.from({ length: 30 }, (_, i) => ({
    id: `inv${i}`,
    invoice_number: `INV-202612-${String(i).padStart(6, "0")}`,
    status: (["pending", "paid", "overdue", "void"] as const)[i % 4]!,
    total: "12.50",
    issue_date: "2026-12-01",
    due_date: "2026-12-15",
    paid_at: i % 4 === 1 ? "2026-12-03T10:00:00Z" : null,
}));

function everyReply(lang: Lang): Array<[string, V2Reply]> {
    const many = Array.from({ length: 25 }, (_, i) => service(i));
    const failures: AccountFailure[] = [
        { kind: "not-connected" },
        { kind: "key-gone" },
        { kind: "key-unreadable" },
        { kind: "mcp-only" },
        { kind: "forbidden", permission: "services:power" },
        { kind: "not-found" },
        { kind: "slow-down" },
        { kind: "unreachable", cause: new Error("x") },
    ];
    return [
        ["connected", connectedReply(info, lang, SITE)],
        ["permissions", permissionsReply(info, 0, lang, SITE)],
        ["permissions none", permissionsReply({ ...info, permissions: [], expires_at: null }, 0, lang, SITE)],
        ["link", linkReply(`${SITE}/dashboard/api?request=${"x".repeat(32)}`, 1_800_000_000_000, lang, SITE)],
        ["connected by link", connectedReply({ ...info, name: "Vi", permissions: ["services:read"] }, lang, SITE, true)],
        ["disconnected", disconnectedReply(true, false, lang, SITE)],
        ["disconnected, access ended", disconnectedReply(true, true, lang, SITE)],
        ["nothing to disconnect", disconnectedReply(false, false, lang, SITE)],
        ["services many", servicesListReply(many, lang, SITE)],
        ["services empty", servicesListReply([], lang, SITE)],
        ["service with power", serviceReply(service(1, { is_trial: true, trial_ends_at: "2027-01-01T00:00:00Z", cancel_at_period_end: true }), true, lang, SITE, "✅ note")],
        ["service without power", serviceReply(service(2), false, lang, SITE)],
        ["service suspended", serviceReply(service(3, { status: "suspended" }), true, lang, SITE)],
        ["confirm kill", confirmReply(service(4), "kill", lang)],
        ["invoices", invoicesReply(invoices, lang, SITE)],
        ["invoices empty", invoicesReply([], lang, SITE)],
        ...failures.map((f): [string, V2Reply] => [`failure ${f.kind}`, failureReply(f, lang, SITE)]),
        ["failure with a link", failureReply({ kind: "not-connected" }, lang, SITE, "link")],
    ];
}

describe.each(["en", "de"] as const)("every account reply (%s)", (lang) => {
    it.each(everyReply(lang))("%s fits Discord's Components V2 limits", (_name, reply) => {
        expect(reply.flags).toBe(MessageFlags.IsComponentsV2);
        const nodes = toJson(reply);
        expect(nodes).toHaveLength(1);
        expect(countComponents(nodes)).toBeLessThanOrEqual(40);
        expect(allText(nodes).length).toBeLessThanOrEqual(4000);
        // Custom IDs stay within Discord's 100 characters and never carry a key.
        for (const id of JSON.stringify(nodes).match(/"custom_id":"[^"]+"/g) ?? []) {
            expect(id.length).toBeLessThanOrEqual(100 + 14);
            expect(id).not.toContain("vs_live_");
        }
    });
});

describe("account replies", () => {
    it("warn about permissions Vi never uses", () => {
        expect(extraPermissions(info)).toEqual(["account:read", "billing:pay", "orders:create"]);
        expect(allText(toJson(connectedReply(info, "en", SITE)))).toContain("`orders:create`");
        expect(extraPermissions({ ...info, permissions: ["services:read", "billing:read"] })).toEqual([]);
    });

    it("show power buttons only with services:power and only for running services", () => {
        const withPower = JSON.stringify(toJson(serviceReply(service(2), true, "en", SITE)));
        expect(withPower).toContain(ids.ask("restart", service(2).id));
        expect(withPower).toContain(ids.ask("kill", service(2).id));
        expect(JSON.stringify(toJson(serviceReply(service(1), false, "en", SITE)))).not.toContain("vi:services:ask");
        expect(JSON.stringify(toJson(serviceReply(service(1, { status: "suspended" }), true, "en", SITE)))).not.toContain("vi:services:ask");
    });

    it("offer only the power actions each service type supports", () => {
        const buttons = (svc: AccountService) =>
            [...JSON.stringify(toJson(serviceReply(svc, true, "en", SITE))).matchAll(/vi:services:ask:([a-z]+):/g)].map((m) => m[1]);
        expect(powerActionsFor(service(0))).toEqual(["start", "restart", "stop"]); // VPS
        expect(powerActionsFor(service(1))).toEqual(["start", "restart", "stop"]); // dedicated
        expect(powerActionsFor(service(2))).toEqual(["start", "restart", "stop", "kill"]); // OCD app
        expect(powerActionsFor(service(3))).toEqual(["start", "restart", "stop", "kill"]); // game server
        expect(powerActionsFor(service(4))).toEqual([]); // SFTP storage
        expect(buttons(service(4))).toEqual([]);
        expect(buttons(service(0))).toEqual(["start", "restart", "stop"]);
        expect(powerActionsFor(service(2, { product_category: "mystery", product_provider: "unknown" }))).toEqual([]);
    });

    it("show the storage quota for SFTP", () => {
        expect(allText(toJson(serviceReply(service(4, { quota_gb: 150 }), true, "en", SITE)))).toContain("**Storage** · 150 GB");
    });

    it("ask before a power action runs", () => {
        const json = JSON.stringify(toJson(confirmReply(service(1), "stop", "en")));
        expect(json).toContain(ids.run("stop", service(1).id));
        expect(json).toContain(ids.show(service(1).id));
    });

    it("escape service names and link each kind to its dashboard page", () => {
        expect(allText(toJson(servicesListReply([service(1)], "en", SITE)))).toContain("Server \\*\\*1\\*\\*");
        expect(dashboardUrl(service(0), SITE)).toBe(`${SITE}/dashboard/vps/${service(0).id}`);
        expect(dashboardUrl(service(3), SITE)).toBe(`${SITE}/dashboard/games/${service(3).id}`);
        expect(dashboardUrl(service(4), SITE)).toBe(`${SITE}/dashboard/sftp`);
    });

    it("sum open invoices", () => {
        const text = allText(toJson(invoicesReply(invoices, "en", SITE)));
        // 8 pending + 7 overdue of 30, €12.50 each.
        expect(text).toContain("**€187.50** open across 15 invoices.");
    });
});
