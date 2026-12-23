/** /pricing, /status, /blog and /help. */
import { MessageFlags, SlashCommandBuilder } from "discord.js";

import { OCD_TIERS, specsText, tiersWithCatalogPrices } from "../lib/catalog.js";
import { BRAND_COLOR, DOWN_COLOR, WARN_COLOR, clip, escapeMd, euro } from "../lib/embeds.js";
import { langOf, sitePath, t, type Lang } from "../lib/i18n.js";
import { Card, markUrl, type V2Reply } from "../lib/layout.js";
import type { BlogPost, MonitorState, Product, StatusSummary } from "../lib/vaultscope.js";
import { replyUnreachable } from "./util.js";
import type { PublicLinks } from "../config.js";
import type { Command } from "./types.js";

const TIER_ICONS: Record<string, string> = { starter: "🌱", standard: "⚡", pro: "🚀" };

export function pricingReply(products: readonly Product[], lang: Lang, siteUrl: string): V2Reply {
    const s = t(lang);
    const tiers = products.length ? tiersWithCatalogPrices(products) : [...OCD_TIERS];
    const order = `${siteUrl}/dashboard/new`;
    const card = new Card().header({
        kicker: s.kickerPricing,
        title: s.pricingTitle,
        lead: s.pricingIntro,
        thumbnail: markUrl(siteUrl),
        thumbnailAlt: "VaultScope",
    });
    card.divider();
    for (const tier of tiers) {
        card.row(`### ${TIER_ICONS[tier.key] ?? ""} ${tier.name} · ${euro(tier.price)}${s.perMonth}\n${specsText(tier.cpu, tier.ramMb, tier.diskGb)}`, {
            label: s.orderNow,
            url: order,
        });
    }
    return card.divider().buttons([{ label: s.appsBrowse, url: sitePath(siteUrl, "/deploy", lang), emoji: "📦" }]).footer().done();
}

const ICON: Record<MonitorState, string> = { up: "🟢", down: "🔴", pending: "🟡", maintenance: "🔧", unknown: "⚪" };

export function statusReply(status: StatusSummary, apiHealthy: boolean, lang: Lang, statusPageUrl: string, now = Date.now()): V2Reply {
    const s = t(lang);
    const monitors = status.groups.flatMap((g) => g.monitors);
    const notUp = monitors.filter((m) => m.state !== "up").length;
    const down = !apiHealthy || monitors.some((m) => m.state === "down");
    const headline = down || notUp ? `${down ? ICON.down : ICON.pending} ${s.statusSomeDown(notUp + (apiHealthy ? 0 : 1))}` : `${ICON.up} ${s.statusAllUp}`;
    const card = new Card(down ? DOWN_COLOR : notUp ? WARN_COLOR : BRAND_COLOR).header({
        kicker: s.kickerStatus,
        title: headline,
        lead: `${apiHealthy ? ICON.up : ICON.down} ${s.statusApi}: **${apiHealthy ? s.statusOk : s.statusFailing}**`,
    });
    if (status.incident) {
        card.divider().text(`### ⚠️ ${s.statusIncident}: ${escapeMd(clip(status.incident.title, 200))}\n${escapeMd(clip(status.incident.content, 600))}`);
    }
    if (status.maintenance.length) {
        card.divider().text(`### 🔧 ${s.statusMaintenance}\n${status.maintenance.map((m) => `- ${escapeMd(m)}`).join("\n")}`);
    }
    card.divider();
    // Two groups per text block keeps the message well under Discord's 40 components.
    const blocks = status.groups.filter((g) => g.monitors.length).map((g) => {
        const lines = g.monitors.map((m) => `${ICON[m.state]} ${escapeMd(m.name)}${typeof m.uptime24h === "number" ? ` · ${(m.uptime24h * 100).toFixed(2)}%` : ""}`);
        return `**${escapeMd(g.name)}**\n${lines.join("\n")}`;
    });
    for (let i = 0; i < blocks.length; i += 2) {
        if (i > 0) card.gap();
        card.text(blocks.slice(i, i + 2).join("\n\n"), 1500);
    }
    return card
        .divider()
        .buttons([{ label: s.statusOpen, url: statusPageUrl, emoji: "📡" }])
        .footer(`${s.updated(Math.floor(now / 1000))} · 24 h uptime`)
        .done();
}

function postDate(p: BlogPost): string {
    const ms = Date.parse(p.published_at);
    return Number.isFinite(ms) ? `<t:${Math.floor(ms / 1000)}:D>` : "";
}

export function blogReply(posts: readonly BlogPost[], lang: Lang, siteUrl: string): V2Reply {
    const s = t(lang);
    const all = sitePath(siteUrl, "/resources/blog", lang);
    const latest = [...posts].sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)).slice(0, 5);
    const url = (p: BlogPost) => sitePath(siteUrl, `/resources/blog/${encodeURIComponent(p.slug)}`, lang);
    const card = new Card().header({ kicker: s.kickerBlog, title: s.blogTitle, ...(latest.length ? {} : { lead: s.blogEmpty }) });
    const [first, ...rest] = latest;
    if (first) {
        card.image(first.image_url, first.title);
        const meta = [postDate(first), first.author_name ? s.by(escapeMd(first.author_name)) : ""].filter(Boolean).join(" · ");
        card.text(`### [${escapeMd(first.title)}](${url(first)})\n${meta ? `-# ${meta}\n` : ""}${escapeMd(clip(first.excerpt ?? "", 400))}`, 700);
    }
    if (rest.length) card.divider();
    rest.forEach((p, i) => {
        if (i > 0) card.gap();
        card.rowWithImage(
            `**[${escapeMd(p.title)}](${url(p)})**\n${postDate(p) ? `-# ${postDate(p)}\n` : ""}${escapeMd(clip(p.excerpt ?? "", 180))}`,
            p.image_url,
            p.title,
        );
    });
    return card
        .divider()
        .buttons([
            ...(first ? [{ label: s.read, url: url(first), emoji: "📰" }] : []),
            { label: s.blogAll, url: all },
        ])
        .footer()
        .done();
}

export function helpReply(lang: Lang, links: Pick<PublicLinks, "siteUrl" | "statusPageUrl" | "docsUrl" | "kbUrl">): V2Reply {
    const { siteUrl, statusPageUrl } = links;
    const s = t(lang);
    const icons: Record<string, string> = { docs: "📘", kb: "📗", products: "🛒", apps: "📦", games: "🎮", pricing: "💶", status: "📡", blog: "📰", help: "❓", connect: "🔑", permissions: "🛡️", services: "🖥️", invoices: "🧾", disconnect: "🔌" };
    const lines = Object.entries(s.helpCommands).map(([name, what]) => `${icons[name] ?? "•"} \`/${name}\` · ${what}`);
    return new Card()
        .header({ kicker: s.kickerHelp, title: s.helpTitle, lead: s.helpIntro, thumbnail: markUrl(siteUrl), thumbnailAlt: "VaultScope" })
        .divider()
        .text(lines.join("\n"))
        .divider()
        .buttons([
            { label: s.linkSite, url: sitePath(siteUrl, "/", lang) },
            { label: s.linkDashboard, url: `${siteUrl}/dashboard` },
            { label: s.linkDocs, url: links.docsUrl },
            { label: s.linkKb, url: links.kbUrl },
            { label: s.linkStatus, url: statusPageUrl },
        ])
        .footer()
        .done();
}

export const pricing: Command = {
    data: new SlashCommandBuilder()
        .setName("pricing")
        .setDescription("OCD tiers and prices")
        .setDescriptionLocalizations({ de: "OCD-Tarife und Preise" }),
    async execute(interaction, ctx) {
        const lang = langOf(interaction.locale);
        await interaction.deferReply();
        // Falls back to the built-in tier list when the catalog can't be reached.
        const products = await ctx.api.products.get().catch(() => [] as Product[]);
        await interaction.editReply(pricingReply(products, lang, ctx.links.siteUrl));
    },
};

export const status: Command = {
    data: new SlashCommandBuilder()
        .setName("status")
        .setDescription("Live VaultScope system status")
        .setDescriptionLocalizations({ de: "Aktueller VaultScope-Systemstatus" }),
    async execute(interaction, ctx) {
        const lang = langOf(interaction.locale);
        await interaction.deferReply();
        try {
            const [summary, healthy] = await Promise.all([ctx.api.status.get(), ctx.api.apiHealthy()]);
            await interaction.editReply(statusReply(summary, healthy, lang, ctx.links.statusPageUrl));
        } catch (error) {
            await replyUnreachable(interaction, lang, error);
        }
    },
};

export const blog: Command = {
    data: new SlashCommandBuilder()
        .setName("blog")
        .setDescription("Latest VaultScope blog posts")
        .setDescriptionLocalizations({ de: "Neueste VaultScope-Blogbeiträge" }),
    async execute(interaction, ctx) {
        const lang = langOf(interaction.locale);
        await interaction.deferReply();
        try {
            await interaction.editReply(blogReply(await ctx.api.blog.get(), lang, ctx.links.siteUrl));
        } catch (error) {
            await replyUnreachable(interaction, lang, error);
        }
    },
};

export const help: Command = {
    data: new SlashCommandBuilder()
        .setName("help")
        .setDescription("What Vi can do")
        .setDescriptionLocalizations({ de: "Was Vi kann" }),
    async execute(interaction, ctx) {
        const lang = langOf(interaction.locale);
        const reply = helpReply(lang, ctx.links);
        await interaction.reply({ components: reply.components, flags: [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral] });
    },
};
