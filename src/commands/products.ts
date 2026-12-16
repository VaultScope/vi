import { SlashCommandBuilder } from "discord.js";

import { CATEGORIES, CATEGORY_ORDER, categoryLabel, categoryOf, inStock, price, specLine, type CategoryKey } from "../lib/catalog.js";
import { escapeMd, euro } from "../lib/embeds.js";
import { langOf, sitePath, t, type Lang } from "../lib/i18n.js";
import { Card, markUrl, type V2Reply } from "../lib/layout.js";
import type { Product } from "../lib/vaultscope.js";
import { replyUnreachable } from "./util.js";
import type { Command } from "./types.js";

/** Plans listed per category before "+N more" (each plan is one text block plus a gap). */
const MAX_PLANS = 10;

const ICONS: Record<CategoryKey, string> = { ocd: "📦", games: "🎮", vps: "☁️", dedicated: "🖥️", storage: "🗄️" };

function cycle(p: Product, lang: Lang): string {
    return p.billing_cycle === "monthly" ? t(lang).perMonth : `/${p.billing_cycle}`;
}

/** Overview (one row per category) or the plans of one category. */
export function productsReply(products: readonly Product[], category: CategoryKey | null, lang: Lang, siteUrl: string): V2Reply {
    const s = t(lang);
    const order = `${siteUrl}/dashboard/new`;
    if (!category) {
        const card = new Card().header({
            kicker: s.kickerProducts,
            title: s.productsTitle,
            lead: s.productsLead,
            thumbnail: markUrl(siteUrl),
            thumbnailAlt: "VaultScope",
        });
        card.divider();
        for (const key of CATEGORY_ORDER) {
            const list = products.filter((p) => categoryOf(p) === key);
            if (!list.length) continue;
            const available = list.filter(inStock);
            const cheapest = Math.min(...(available.length ? available : list).map(price));
            card.row(
                `### ${ICONS[key]} ${categoryLabel(key, lang)}\n${s.from} **${euro(cheapest)}**${s.perMonth} · ${s.plans(list.length)}`,
                { label: s.viewPage, url: sitePath(siteUrl, CATEGORIES[key].page, lang) },
            );
        }
        return card.divider().buttons([{ label: s.orderNow, url: order, emoji: "🛒" }]).footer().done();
    }

    const list = products.filter((p) => categoryOf(p) === category).sort((a, b) => price(a) - price(b));
    const page = sitePath(siteUrl, CATEGORIES[category].page, lang);
    const card = new Card().header({
        kicker: s.kickerProducts,
        title: `${ICONS[category]} ${categoryLabel(category, lang)}`,
        lead: list.length ? `${s.from} **${euro(Math.min(...list.map(price)))}**${s.perMonth} · ${s.plans(list.length)}` : s.productsEmpty,
        thumbnail: markUrl(siteUrl),
        thumbnailAlt: "VaultScope",
    });
    if (list.length) card.divider();
    list.slice(0, MAX_PLANS).forEach((p, i) => {
        const tags = [p.trial_days ? `🎁 ${s.trial(p.trial_days)}` : "", inStock(p) ? "" : `⛔ ${s.outOfStock}`].filter(Boolean);
        const spec = specLine(p, 160);
        if (i > 0) card.gap();
        card.text(
            `**${escapeMd(p.name.trim())}** · **${euro(p.price)}**${cycle(p, lang)}${tags.length ? ` · ${tags.join(" · ")}` : ""}${spec ? `\n-# ${escapeMd(spec)}` : ""}`,
            400,
        );
    });
    if (list.length > MAX_PLANS) card.gap().text(`-# ${s.moreOnSite(list.length - MAX_PLANS)}`);
    return card
        .divider()
        .buttons([
            { label: s.orderNow, url: order, emoji: "🛒" },
            { label: s.viewPage, url: page },
        ])
        .footer()
        .done();
}

export const products: Command = {
    data: new SlashCommandBuilder()
        .setName("products")
        .setDescription("VaultScope products and prices")
        .setDescriptionLocalizations({ de: "VaultScope-Produkte und Preise" })
        .addStringOption((o) =>
            o
                .setName("category")
                .setNameLocalizations({ de: "kategorie" })
                .setDescription("Show the plans of one category")
                .setDescriptionLocalizations({ de: "Die Tarife einer Kategorie zeigen" })
                .addChoices(
                    ...CATEGORY_ORDER.map((k) => ({ name: CATEGORIES[k].en, name_localizations: { de: CATEGORIES[k].de }, value: k })),
                ),
        ),

    async execute(interaction, ctx) {
        const lang = langOf(interaction.locale);
        await interaction.deferReply();
        const category = interaction.options.getString("category") as CategoryKey | null;
        try {
            const list = await ctx.api.products.get();
            await interaction.editReply(productsReply(list, category, lang, ctx.links.siteUrl));
        } catch (error) {
            await replyUnreachable(interaction, lang, error);
        }
    },
};
