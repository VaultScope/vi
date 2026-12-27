/** Reply cards for the account commands. Pure functions: data in, Components V2 reply out. */
import { categoryLabel, categoryOf, type CategoryKey } from "../lib/catalog.js";
import { BRAND_COLOR, DOWN_COLOR, WARN_COLOR, escapeMd, euro } from "../lib/embeds.js";
import { sitePath, type Lang } from "../lib/i18n.js";
import { Card, markUrl, type Link, type V2Reply } from "../lib/layout.js";
import { VI_PERMISSIONS, type AccountInvoice, type AccountService, type KeyInfo, type PowerAction } from "./api.js";
import { at } from "./text.js";

export const OK_COLOR = 0x16a34a;

const STATUS_ICON: Record<string, string> = { running: "🟢", suspended: "🟠", pending: "🟡", terminated: "⚫" };
const POWER_ICON: Record<PowerAction, string> = { start: "▶️", restart: "🔄", stop: "⏹️", kill: "⚡" };
const INVOICE_ICON: Record<string, string> = { pending: "🟡", overdue: "🔴", paid: "🟢", void: "⚪" };

/** Custom IDs of the buttons. */
export const ids = {
    /** Get a (new) link to connect with. */
    link: "vi:connect:link",
    /** Open the form for an API key. */
    key: "vi:connect:key",
    list: "vi:services:list",
    show: (id: string) => `vi:services:show:${id}`,
    ask: (action: PowerAction, id: string) => `vi:services:ask:${action}:${id}`,
    run: (action: PowerAction, id: string) => `vi:services:run:${action}:${id}`,
};

function keyLinks(lang: Lang, siteUrl: string): Link[] {
    const s = at(lang);
    return [
        { label: s.createKey, url: `${siteUrl}/dashboard/api`, emoji: "🔑" },
        { label: s.apiKeyDocs, url: sitePath(siteUrl, "/docs/api/keys", lang) },
    ];
}

/** How a member can connect: with a link, or with a key they make in the dashboard. */
export type Connecting = "link" | "key";

/** A short account notice; `connect` adds the buttons a member needs to connect. */
export function accountNotice(message: string, lang: Lang, siteUrl: string, opts: { color?: number; connect?: Connecting } = {}): V2Reply {
    const s = at(lang);
    const card = new Card(opts.color ?? WARN_COLOR).text(message);
    if (opts.connect === "link") {
        card.actions([
            { id: ids.link, label: s.getLink, emoji: "🔗", style: "primary" },
            { id: ids.key, label: s.enterKey, emoji: "🔑" },
        ]);
    }
    return card.buttons(opts.connect === "key" ? keyLinks(lang, siteUrl) : []).done();
}

/** The answer to /connect: the link to the page where the member says yes or no. */
export function linkReply(link: string, endsAt: number, lang: Lang, siteUrl: string): V2Reply {
    const s = at(lang);
    return new Card()
        .header({ kicker: s.kicker, title: s.linkTitle, lead: s.linkLead, thumbnail: markUrl(siteUrl), thumbnailAlt: "VaultScope" })
        .divider()
        .text(`**${s.linkAsks}**\n${[s.canServices, s.canPower, s.canInvoices].map((it) => `- ${it}`).join("\n")}`)
        .buttons([{ label: s.openLink, url: link, emoji: "🔗" }], [{ id: ids.key, label: s.enterKey, emoji: "🔑" }])
        .footer(s.linkEnds(Math.floor(endsAt / 1000)))
        .done();
}

function unix(iso: string | null | undefined): number | undefined {
    if (!iso) return undefined;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? Math.floor(ms / 1000) : undefined;
}

function code(value: string): string {
    return `\`${value.replace(/`/g, "'")}\``;
}

function permList(perms: readonly string[], lang: Lang): string {
    return perms.length ? perms.map(code).join(" ") : at(lang).nonePerms;
}

function capabilityLines(perms: readonly string[], lang: Lang): string {
    const s = at(lang);
    const has = (p: string) => perms.includes(p);
    return [
        `${has("services:read") ? "✅" : "❌"} ${s.canServices} · ${code("services:read")}`,
        `${has("services:power") ? "✅" : "❌"} ${s.canPower} · ${code("services:power")}`,
        `${has("billing:read") ? "✅" : "❌"} ${s.canInvoices} · ${code("billing:read")}`,
    ].join("\n");
}

/** Permissions on the key that Vi never uses. */
export function extraPermissions(info: KeyInfo): string[] {
    return info.permissions.filter((p) => !(VI_PERMISSIONS as readonly string[]).includes(p));
}

/** `byLink`: the member never saw the key, so what they hear about is the access. */
export function connectedReply(info: KeyInfo, lang: Lang, siteUrl: string, byLink = false): V2Reply {
    const s = at(lang);
    const extra = extraPermissions(info);
    const card = new Card(OK_COLOR)
        .header({
            kicker: s.kicker,
            title: byLink ? s.linkedTitle : s.connectedTitle(escapeMd(info.name ?? "API key")),
            lead: byLink ? s.linkedLead : s.connectedLead,
            thumbnail: markUrl(siteUrl),
            thumbnailAlt: "VaultScope",
        })
        .divider()
        .text(`**${s.viCan}**\n${capabilityLines(info.permissions, lang)}`);
    if (extra.length) card.text(`⚠️ ${s.extraPerms}\n${permList(extra, lang)}`);
    return card
        .divider()
        .buttons([{ label: byLink ? s.manageAccess : s.manageKeys, url: `${siteUrl}/dashboard/api`, emoji: "🔑" }])
        .footer(byLink ? s.linkedEnds : s.neverShare)
        .done();
}

export function permissionsReply(info: KeyInfo, connectedAt: number, lang: Lang, siteUrl: string): V2Reply {
    const s = at(lang);
    const expires = unix(info.expires_at);
    const facts = [
        `**${s.keyName}** · ${escapeMd(info.name ?? "API key")}`,
        `**${s.channels}** · ${permList(info.channels, lang)}`,
        `**${s.expires}** · ${expires ? `<t:${expires}:D> (<t:${expires}:R>)` : s.never}`,
        `**${s.connectedSince}** · <t:${Math.floor(connectedAt / 1000)}:R>`,
    ];
    const extra = extraPermissions(info);
    const card = new Card()
        .header({ kicker: s.kicker, title: s.permissionsTitle, lead: facts.join("\n"), thumbnail: markUrl(siteUrl), thumbnailAlt: "VaultScope" })
        .divider()
        .text(`**${s.viCan}**\n${capabilityLines(info.permissions, lang)}`)
        .divider()
        .text(`**${s.allPerms}**\n${permList(info.permissions, lang)}`);
    if (extra.length) card.text(`-# ⚠️ ${s.extraPerms} ${permList(extra, lang)}`);
    return card
        .divider()
        .buttons([
            { label: s.manageKeys, url: `${siteUrl}/dashboard/api`, emoji: "🔑" },
            { label: s.apiKeyDocs, url: sitePath(siteUrl, "/docs/api/keys", lang) },
        ])
        .footer()
        .done();
}

/** `ended`: VaultScope no longer accepts the key either. */
export function disconnectedReply(hadKey: boolean, ended: boolean, lang: Lang, siteUrl: string): V2Reply {
    const s = at(lang);
    if (!hadKey) return accountNotice(s.nothingToDisconnect, lang, siteUrl, { color: BRAND_COLOR });
    return new Card(BRAND_COLOR)
        .header({ kicker: s.kicker, title: s.disconnectedTitle, lead: ended ? s.accessEnded : s.disconnected })
        .buttons([{ label: s.manageKeys, url: `${siteUrl}/dashboard/api`, emoji: "🔑" }])
        .done();
}

// -- Services ----------------------------------------------------------------------------

export function kindOf(svc: Pick<AccountService, "product_category" | "product_provider">): CategoryKey | undefined {
    return categoryOf({ category: svc.product_category ?? "", provider: svc.product_provider ?? "" });
}

export function dashboardUrl(svc: AccountService, siteUrl: string): string {
    const paths: Record<CategoryKey, string> = {
        vps: `/dashboard/vps/${svc.id}`,
        dedicated: `/dashboard/ds/${svc.id}`,
        ocd: `/dashboard/odp/${svc.id}`,
        games: `/dashboard/games/${svc.id}`,
        storage: "/dashboard/sftp",
    };
    const kind = kindOf(svc);
    return `${siteUrl}${kind ? paths[kind] : "/dashboard"}`;
}

function statusText(svc: AccountService, lang: Lang): string {
    return `${STATUS_ICON[svc.status] ?? "⚪"} ${at(lang).statusNames[svc.status] ?? escapeMd(svc.status)}`;
}

function kindText(svc: AccountService, lang: Lang): string {
    const kind = kindOf(svc);
    return kind ? categoryLabel(kind, lang) : escapeMd(svc.product_category ?? "");
}

/** Overview of the member's services, newest first; at most `max` get a Manage button. */
export function servicesListReply(services: readonly AccountService[], lang: Lang, siteUrl: string, max = 8): V2Reply {
    const s = at(lang);
    const visible = services.filter((svc) => svc.status !== "terminated");
    const card = new Card().header({ kicker: s.kicker, title: s.servicesTitle, thumbnail: markUrl(siteUrl), thumbnailAlt: "VaultScope" });
    card.divider();
    if (!visible.length) {
        card.text(s.servicesEmpty);
    } else {
        for (const svc of visible.slice(0, max)) {
            const due = unix(svc.next_due);
            const second = [statusText(svc, lang), kindText(svc, lang), svc.ip ? code(svc.ip) : "", due ? `${s.renews} <t:${due}:D>` : ""]
                .filter(Boolean)
                .join(" · ");
            card.rowWithAction(`**${escapeMd(svc.name)}**\n${second}`, { id: ids.show(svc.id), label: s.manage, emoji: "⚙️" });
        }
        if (visible.length > max) card.text(`-# ${s.servicesMore(visible.length - max)}`);
    }
    return card
        .divider()
        .buttons([{ label: s.openDashboard, url: `${siteUrl}/dashboard` }])
        .footer()
        .done();
}

/**
 * Power actions per service type, as the dashboard offers them. SFTP storage has none (its
 * connector treats restart/kill as no-ops and start/stop would toggle the account); dedicated
 * servers have no kill (VAMOS power-cycles them for both restart and kill).
 */
const POWER_BY_KIND: Record<CategoryKey, PowerAction[]> = {
    vps: ["start", "restart", "stop"],
    dedicated: ["start", "restart", "stop"],
    ocd: ["start", "restart", "stop", "kill"],
    games: ["start", "restart", "stop", "kill"],
    storage: [],
};

/** Power actions offered for this service: only for running services of a known type. */
export function powerActionsFor(svc: AccountService): PowerAction[] {
    const kind = kindOf(svc);
    if (svc.status !== "running" || !kind) return [];
    return POWER_BY_KIND[kind];
}

export function serviceReply(svc: AccountService, canPower: boolean, lang: Lang, siteUrl: string, note?: string): V2Reply {
    const s = at(lang);
    const due = unix(svc.next_due);
    const trialEnds = unix(svc.trial_ends_at);
    const facts = [
        `**${s.status}** · ${statusText(svc, lang)}`,
        svc.ip ? `**${s.ip}** · ${code(svc.ip)}` : "",
        svc.hostname ? `**${s.hostname}** · ${code(svc.hostname)}` : "",
        kindOf(svc) === "storage" && svc.quota_gb ? `**${s.storage}** · ${svc.quota_gb} GB` : "",
        `**${s.price}** · ${euro(svc.price)}${lang === "de" ? "/Monat" : "/mo"}`,
        svc.is_trial && trialEnds ? `**${s.trialEnds}** · <t:${trialEnds}:D>` : due ? `**${s.renews}** · <t:${due}:D>` : "",
        svc.order_state && !["active", "completed", "provisioned"].includes(svc.order_state) ? `**${s.order}** · ${escapeMd(svc.order_state)}` : "",
        svc.cancel_at_period_end ? `⚠️ ${s.cancels}` : "",
    ].filter(Boolean);
    const card = new Card(svc.status === "running" ? BRAND_COLOR : svc.status === "terminated" ? DOWN_COLOR : WARN_COLOR).header({
        kicker: `${s.kicker} · ${kindText(svc, lang)}`,
        title: escapeMd(svc.name),
        lead: facts.join("\n"),
        thumbnail: markUrl(siteUrl),
        thumbnailAlt: "VaultScope",
    });
    if (note) card.divider().text(note);
    const actions = powerActionsFor(svc);
    if (actions.length) {
        card.divider();
        if (canPower) {
            card.actions(
                actions.map((a) => ({
                    id: ids.ask(a, svc.id),
                    label: s.power[a] ?? a,
                    emoji: POWER_ICON[a],
                    style: a === "kill" ? "danger" : a === "start" ? "success" : "secondary",
                })),
            );
        } else {
            card.text(s.noPowerPerm);
        }
    }
    return card
        .divider()
        .actions([{ id: ids.list, label: s.allServices, emoji: "📋" }])
        .buttons([{ label: s.openDashboard, url: dashboardUrl(svc, siteUrl) }])
        .footer()
        .done();
}

export function confirmReply(svc: AccountService, action: PowerAction, lang: Lang): V2Reply {
    const s = at(lang);
    const label = s.power[action] ?? action;
    return new Card(action === "kill" ? DOWN_COLOR : WARN_COLOR)
        .header({ kicker: s.kicker, title: s.confirmTitle(label, escapeMd(svc.name)), lead: s.confirmLead[action] ?? "" })
        .actions([
            { id: ids.run(action, svc.id), label: `${s.confirm}: ${label}`, emoji: POWER_ICON[action], style: action === "kill" ? "danger" : "primary" },
            { id: ids.show(svc.id), label: s.cancel },
        ])
        .done();
}

// -- Invoices ----------------------------------------------------------------------------

export function invoicesReply(invoices: readonly AccountInvoice[], lang: Lang, siteUrl: string, max = 10): V2Reply {
    const s = at(lang);
    const open = invoices.filter((i) => i.status === "pending" || i.status === "overdue");
    const openTotal = open.reduce((sum, i) => sum + (Number.parseFloat(i.total) || 0), 0);
    const overdue = open.some((i) => i.status === "overdue");
    const card = new Card(overdue ? DOWN_COLOR : open.length ? WARN_COLOR : OK_COLOR).header({
        kicker: s.kicker,
        title: s.invoicesTitle,
        lead: invoices.length ? (open.length ? s.outstanding(euro(openTotal), open.length) : s.allPaid) : s.invoicesEmpty,
        thumbnail: markUrl(siteUrl),
        thumbnailAlt: "VaultScope",
    });
    if (invoices.length) {
        const lines = invoices.slice(0, max).map((i) => {
            const when = i.status === "paid" ? unix(i.paid_at) : unix(`${i.due_date}T00:00:00Z`);
            const whenText = when ? ` · ${i.status === "paid" ? s.paid : s.due} <t:${when}:D>` : "";
            return `${INVOICE_ICON[i.status] ?? "⚪"} ${code(i.invoice_number)} · **${euro(i.total)}** · ${s.invoiceStatus[i.status] ?? escapeMd(i.status)}${whenText}`;
        });
        card.divider().text(lines.join("\n"));
        if (invoices.length > max) card.text(`-# +${invoices.length - max}`);
    }
    return card
        .divider()
        .buttons([{ label: s.billing, url: `${siteUrl}/dashboard/profile/billing`, emoji: "💳" }])
        .footer()
        .done();
}
