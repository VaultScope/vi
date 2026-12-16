import { SlashCommandBuilder, type AutocompleteInteraction } from "discord.js";

import { OCD_TIERS, minTierFor, searchTemplates, specsText, tiersWithCatalogPrices } from "../lib/catalog.js";
import { WARN_COLOR, clip, escapeMd, euro } from "../lib/embeds.js";
import { langOf, sitePath, t, type Lang } from "../lib/i18n.js";
import { Card, markUrl, notice, type Link, type V2Reply } from "../lib/layout.js";
import type { OcdApp, Product } from "../lib/vaultscope.js";
import { replyUnreachable } from "./util.js";
import type { Command, Context } from "./types.js";

/** Choices for an app/game option: matches by name, value is the slug. */
export function templateChoices(list: readonly OcdApp[], query: string) {
    return searchTemplates(list, query)
        .slice(0, 25)
        .map((a) => ({ name: clip(`${a.name} (${a.category})`, 100), value: a.slug.slice(0, 100) }));
}

export async function respondTemplates(interaction: AutocompleteInteraction, cache: Context["api"]["apps"]): Promise<void> {
    const focused = String(interaction.options.getFocused() ?? "");
    let list = cache.peek();
    if (!list) {
        // First use: wait briefly for the list, autocomplete must answer within 3 seconds.
        list = await Promise.race([cache.get().catch(() => [] as OcdApp[]), new Promise<OcdApp[]>((r) => setTimeout(() => r([]), 2000))]);
    } else {
        void cache.get().catch(() => undefined);
    }
    await interaction.respond(templateChoices(list, focused));
}

/** "**Label** value" lines; empty values are left out. */
export function facts(rows: Array<[string, string | null | undefined]>): string {
    return rows
        .filter((r): r is [string, string] => Boolean(r[1]))
        .map(([k, v]) => `**${k}** · ${v}`)
        .join("\n");
}

export function appReply(apps: readonly OcdApp[], products: readonly Product[], query: string, lang: Lang, siteUrl: string): V2Reply {
    const s = t(lang);
    const store = sitePath(siteUrl, "/deploy", lang);
    const app = searchTemplates(apps, query)[0];
    if (!app) return notice(`🔎 ${s.appsNoMatch(escapeMd(query.slice(0, 100)))}`, WARN_COLOR, [{ label: s.appsBrowse, url: store }]);

    const description = (lang === "de" && app.description_de?.trim() ? app.description_de : app.description) || "";
    const tier = minTierFor(app, products.length ? tiersWithCatalogPrices(products) : OCD_TIERS);
    const links: Link[] = [
        { label: s.deploy, url: `${siteUrl}/dashboard/new`, emoji: "🚀" },
        { label: s.appsBrowse, url: store },
    ];
    if (app.source_code_url && /^https:\/\//i.test(app.source_code_url)) links.push({ label: s.source, url: app.source_code_url });

    return new Card()
        .header({
            kicker: s.kickerApps(escapeMd(app.category)),
            title: escapeMd(app.name),
            lead: escapeMd(clip(description, 700)),
            thumbnail: markUrl(siteUrl),
            thumbnailAlt: app.name,
        })
        .divider()
        .text(
            facts([
                [s.minTier, tier ? `${tier.name} · **${euro(tier.price)}**${s.perMonth}` : s.tierTooSmall],
                [s.minSpecs, specsText(app.min_cpu_cores, app.min_ram_mb, app.min_disk_gb)],
                [s.license, app.spdx_license ? `\`${app.spdx_license}\`` : null],
                [s.version, app.latest_version ? `\`${String(app.latest_version)}\`` : null],
            ]),
        )
        .gap()
        .buttons(links)
        .footer()
        .done();
}

export const apps: Command = {
    data: new SlashCommandBuilder()
        .setName("apps")
        .setDescription("Look up an app in the OCD App Store")
        .setDescriptionLocalizations({ de: "Eine App im OCD App Store nachschlagen" })
        .addStringOption((o) =>
            o
                .setName("app")
                .setDescription("App name, e.g. Nextcloud")
                .setDescriptionLocalizations({ de: "App-Name, z. B. Nextcloud" })
                .setRequired(true)
                .setMaxLength(100)
                .setAutocomplete(true),
        ),

    async autocomplete(interaction, ctx) {
        await respondTemplates(interaction, ctx.api.apps);
    },

    async execute(interaction, ctx) {
        const lang = langOf(interaction.locale);
        await interaction.deferReply();
        try {
            const [list, products] = await Promise.all([ctx.api.apps.get(), ctx.api.products.get().catch(() => [] as Product[])]);
            await interaction.editReply(appReply(list, products, interaction.options.getString("app", true), lang, ctx.links.siteUrl));
        } catch (error) {
            await replyUnreachable(interaction, lang, error);
        }
    },
};
